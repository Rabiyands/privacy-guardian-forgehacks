"""Reusable local spaCy worker with one bounded in-flight document and no history.

No dependency/model downloads occur here. Only primitive, masked evidence leaves
the worker. A separate process lets timeout/shutdown release a stuck inference.
"""
import asyncio
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import json
import multiprocessing
import os
from pathlib import Path

from helper.support import contextual_spans
from helper.matters import records, participants, private

CONFIG_PATH = Path(__file__).resolve().parents[1] / 'shared' / 'ner_config.json'
WEIGHTS = Path(__file__).with_name('models') / 'support-epoch6.bin'
WEIGHTS_SHA256 = '0368c45859c8cc1beece00c4fa182f439e7177609e00f76fe31106e05924bbfe'


def apply_support_weights(nlp, path=WEIGHTS):
    """Overlay the trained NER network only. The pinned action map is unchanged."""
    try:
        weights = path.read_bytes()
    except FileNotFoundError:
        return 'ready_stock'
    if hashlib.sha256(weights).hexdigest() != WEIGHTS_SHA256:
        raise ValueError('Unexpected support weights')
    nlp.get_pipe('ner').model.from_bytes(weights)
    return 'ready'


def load_ner_config():
    return json.loads(CONFIG_PATH.read_text(encoding='utf-8'))


def extract_candidates(nlp, text, config):
    """Called inside memory_zone. Never return a Doc/Span/Token or entity text."""
    doc = nlp(text)
    candidates = []
    for start,end,rule in records(text):
        candidates.append({'category':'custom_term', 'start':start, 'end':end,
            'confidence':0.9, 'source_detector':'regex', 'rule_id':rule,
            'explanation_key':'customer_reference_disclosure'})
    if len(candidates)>config['max_candidates']:
        raise ValueError('Too many contextual candidates')
    for label, start, end in contextual_spans(doc, text):
        category = config['labels'].get(label)
        if category:
            candidates.append({'category': category, 'start': start, 'end': end,
                'confidence': config['confidence'], 'source_detector': 'ner',
                'rule_id': 'ner.' + label.lower(), 'explanation_key': category + '_context'})
            if len(candidates) > config['max_candidates']:
                raise ValueError('Too many contextual candidates')
    for item,features in participants(text,candidates):
        if private(features):
            candidates.append({**item,'rule_id':'ner.work_'+item['category']})
            if len(candidates)>config['max_candidates']:
                raise ValueError('Too many contextual candidates')
    return candidates


def ner_worker(connection, config):
    # Third-party warnings/exceptions must never echo scanned content. Report
    # fixed, visible status codes through IPC instead of raw library diagnostics.
    with open(os.devnull, 'w', encoding='utf-8') as sink, redirect_stdout(sink), redirect_stderr(sink):
        import logging
        import warnings
        logging.disable(logging.CRITICAL)
        warnings.simplefilter('ignore')
        try:
            import importlib.metadata as metadata
            import spacy
            if metadata.version('spacy') != config['spacy_version']:
                raise ValueError('Incompatible dependency')
            try:
                version = metadata.version(config['model'])
            except metadata.PackageNotFoundError:
                connection.send({'status': 'unavailable', 'reason': 'model_missing'})
                return
            if version != config['model_version']:
                raise ValueError('Incompatible model')
            spacy.require_cpu()
            nlp = spacy.load(config['model'], exclude=['tagger', 'parser', 'senter', 'attribute_ruler', 'lemmatizer'])
            if nlp.pipe_names != ['tok2vec', 'ner'] or not callable(getattr(nlp, 'memory_zone', None)):
                raise ValueError('Unsupported pipeline')
            nlp.max_length = config['max_text_code_points']
            reason = apply_support_weights(nlp)
            connection.send({'status': 'available', 'reason': reason, 'model_version': version,
                             'spacy_version': spacy.__version__})
        except ImportError:
            connection.send({'status': 'unavailable', 'reason': 'dependency_missing'})
            return
        except Exception:
            connection.send({'status': 'unavailable', 'reason': 'model_load_failed'})
            return
        try:
            while True:
                text = connection.recv()
                try:
                    if not isinstance(text, str) or len(text) > config['max_text_code_points'] or any(0xD800 <= ord(c) <= 0xDFFF for c in text):
                        raise ValueError('Invalid text')
                    # Vocab/tokenizer caches must not become a transient scan history.
                    # All spaCy objects die within this scope; only primitives escape.
                    with nlp.memory_zone():
                        candidates = extract_candidates(nlp, text, config)
                    text = None
                    connection.send({'status': 'available', 'reason': 'completed', 'candidates': candidates})
                    candidates.clear()
                except Exception:
                    text = None
                    connection.send({'status': 'unavailable', 'reason': 'inference_failed', 'candidates': []})
        except (EOFError, OSError):
            pass
        finally:
            connection.close()


def wait_packet(connection, seconds):
    try:
        return connection.recv() if connection.poll(seconds) else None
    except (OSError, EOFError):
        return {'status': 'unavailable', 'reason': 'worker_stopped'}


class NERService:
    def __init__(self, *, enabled=True, config=None, worker_target=ner_worker):
        self.config = config if config is not None else load_ner_config()
        self.enabled = enabled
        self.status = 'unavailable' if enabled else 'disabled'
        self.reason = 'not_started' if enabled else 'disabled'
        self.model_version = None
        self.spacy_version = None
        self.process = None
        self.connection = None
        self.busy = False
        self.started = False
        self.load_count = 0
        self.worker_target = worker_target
        self._lifecycle_lock = asyncio.Lock()

    @classmethod
    def from_environment(cls):
        value = os.environ.get('PG_NER_ENABLED', '1')
        if value not in ('0', '1'):
            raise RuntimeError('PG_NER_ENABLED must be 0 or 1')
        return cls(enabled=value == '1')

    def metadata(self, *, status=None, reason=None):
        actual = status or self.status
        why = reason or self.reason
        if status is None and actual == 'available' and (not self.process or not self.process.is_alive()):
            actual, why = 'unavailable', 'worker_stopped'
        return {'status': actual, 'reason': why, 'model': self.config['model'],
                'model_version': self.model_version, 'spacy_version': self.spacy_version,
                'confidence_policy': self.config['confidence_policy']}

    async def start(self):
        async with self._lifecycle_lock:
            await self._start()

    async def _start(self):
        if self.started or not self.enabled:
            return
        self.started = True
        parent, child = multiprocessing.get_context('spawn').Pipe()
        self.connection = parent
        self.process = multiprocessing.get_context('spawn').Process(target=self.worker_target, args=(child, self.config), daemon=True)
        try:
            self.process.start()
            child.close()
            packet = await asyncio.to_thread(wait_packet, parent, self.config['startup_timeout_seconds'])
            if not packet:
                self.reason = 'model_startup_timeout'
            elif packet.get('status') != 'available':
                self.reason = packet.get('reason', 'model_load_failed')
            else:
                self.status, self.reason = 'available', packet.get('reason', 'ready')
                self.model_version, self.spacy_version = packet['model_version'], packet['spacy_version']
                self.load_count += 1
                return
        except asyncio.CancelledError:
            self.status, self.reason = 'unavailable', 'worker_start_failed'
            await asyncio.to_thread(self._dispose)
            self.started = False
            raise
        except Exception:
            self.reason = 'worker_start_failed'
        finally:
            child.close()
        self.status = 'unavailable'
        await asyncio.to_thread(self._dispose)

    def _dispose(self):
        process, connection = self.process, self.connection
        self.process, self.connection = None, None
        if process is not None:
            if process.pid is not None:
                if process.is_alive(): process.terminate()
                process.join(.5)
                if process.is_alive():
                    process.kill(); process.join(.5)
            process.close()
        if connection is not None:
            connection.close()

    async def close(self):
        async with self._lifecycle_lock:
            self.status, self.reason = ('unavailable', 'stopped') if self.enabled else ('disabled', 'disabled')
            await asyncio.to_thread(self._dispose)
            self.started = False
            self.model_version = self.spacy_version = None

    async def _worker_failure(self, connection, reason):
        async with self._lifecycle_lock:
            # A cancelled/late request belongs only to its original worker.
            # It must neither stop nor report completion for a replacement.
            if self.connection is not connection:
                return self.metadata(status='unavailable', reason='worker_stopped')
            self.status, self.reason = 'unavailable', reason
            await asyncio.to_thread(self._dispose)
            return self.metadata()

    async def detect(self, text):
        if not isinstance(text, str) or len(text) > self.config['max_text_code_points'] or any(0xD800 <= ord(c) <= 0xDFFF for c in text):
            raise ValueError('Invalid NER text')
        state = self.metadata()
        if state['status'] != 'available':
            return [], state
        if self.busy:
            return [], self.metadata(status='unavailable', reason='busy')
        # One active request, no waiting text queue and no per-document model load.
        self.busy = True
        connection = self.connection
        try:
            connection.send(text)
            packet = await asyncio.to_thread(wait_packet, connection, self.config['inference_timeout_seconds'])
            if self.connection is not connection or self.status != 'available':
                return [], self.metadata(status='unavailable', reason='worker_stopped')
            if packet is None:
                return [], await self._worker_failure(connection, 'inference_timeout')
            if packet.get('status') != 'available':
                reason = packet.get('reason', 'inference_failed')
                return [], self.metadata(status='unavailable', reason=reason)
            return packet['candidates'], self.metadata(status='available', reason='completed')
        except asyncio.CancelledError:
            await self._worker_failure(connection, 'inference_cancelled')
            raise
        except Exception:
            return [], await self._worker_failure(connection, 'worker_failed')
        finally:
            self.busy = False
