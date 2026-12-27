"""Local structured/hybrid scanning. All request content stays transient."""
import asyncio
import hmac
import json
import os
import re
import time
from urllib.parse import urlsplit
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from helper.pairing import DEFAULT_PAIRING, FIXTURE_ORIGIN, load_pairing
from helper.structured.engine import detect, merge_findings
from helper.ner import NERService
from helper.policy import custom_candidates
from helper import vault, documents, sharing
from helper.repository import Repository, DEFAULT_DATABASE, DatabaseUnavailable, Conflict

MAX_BODY_BYTES = 65536
BODY_TIMEOUT_SECONDS = 2
PAGE_ORIGINS = (FIXTURE_ORIGIN, 'https://127.0.0.1:8765')
DESTINATION_ORIGINS = (*PAGE_ORIGINS, 'http://localhost:8765', 'https://localhost:8765', None)

def http_origin(value):
    """Context metadata, not an authorisation Origin; extension auth stays exact."""
    if not isinstance(value,str) or not 1 <= len(value) <= 2048 or not value.isascii() or any(ord(c)<=32 for c in value):
        return False
    try:
        parsed=urlsplit(value)
        return (parsed.scheme in ('http','https') and bool(parsed.hostname) and parsed.username is None and
            parsed.password is None and not any(c in parsed.netloc for c in ('%','\\')) and
            (parsed.port is None or 1 <= parsed.port <= 65535) and value==f'{parsed.scheme}://{parsed.netloc}' and
            not parsed.path and not parsed.query and not parsed.fragment)
    except ValueError:
        return False

def error(status, code):
    return JSONResponse({"error": code}, status_code=status, headers={"Cache-Control": "no-store"})

def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate key")
        result[key] = value
    return result

def validate_scan(value):
    if not isinstance(value, dict) or set(value) != {"schema_version", "request_id", "text", "page_origin", "form_action_origin"}:
        raise ValueError("Invalid request")
    if type(value["schema_version"]) is not int or value["schema_version"] != 1:
        raise ValueError("Invalid version")
    if not isinstance(value["request_id"], str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value["request_id"]):
        raise ValueError("Invalid request ID")
    text = value["text"]
    if not isinstance(text, str) or len(text) > 10000 or any(0xD800 <= ord(c) <= 0xDFFF for c in text):
        raise ValueError("Invalid text")
    if not http_origin(value["page_origin"]) or not (value["form_action_origin"] is None or http_origin(value["form_action_origin"])):
        raise ValueError("Unsupported origin")
    return value

def _context_for_scan(text, contextual, structured, enabled):
    # The model sometimes guesses an organisation spanning "bearer" and
    # the first token fragment. Only drop that guess when a complete header
    # was recognised and nothing else is in the span.
    headers = {}
    # A name guess may include a closing quote. Preserve the delimiters
    # only if the entire guess is inside one balanced, recognised secret.
    quoted_starts, quoted_ends = {}, {}
    quotes = {"'": "'", '"': '"', "‘": "’", "“": "”", chr(96): chr(96)}
    for item in structured:
        first, last = item['start'], item['end']
        if (item['category'] == 'credential' and first > 0 and last < len(text)
                and quotes.get(text[first-1]) == text[last]):
            quoted_starts[first-1] = last+1
            quoted_ends[last+1] = first-1
        if item['rule_id'] == 'credential.authorization_bearer':
            start = item['start']
            label = re.search(r'bearer[ \t]{1,8}\Z', text[max(0, start-14):start], re.ASCII | re.I)
            if label:
                headers[start-len(label.group())] = (start, item['end'])
    for item in contextual:
        if item['category'] not in enabled:
            continue
        first, last = item['start'], item['end']
        if (first+1 < last and (last <= quoted_starts.get(first, -1)
                                or first >= quoted_ends.get(last, len(text)))):
            continue
        bounds = headers.get(item['start'])
        if bounds and item['rule_id'] == 'ner.org' and bounds[0] < item['end'] <= bounds[1]:
            continue
        yield item


def create_app(pairing=None, *, ner=None, repository=None):
    # Dependency injection keeps the existing structured-only component tests
    # deterministic; the normal launcher uses the enabled production service.
    ner = ner if ner is not None else NERService(enabled=False)
    if repository is None:
        repository=Repository(':memory:')
        repository.initialize() # Isolated injectable app, including ASGI unit calls.
    @asynccontextmanager
    async def lifespan(application):
        try: repository.initialize()
        except DatabaseUnavailable: pass # Core browser fallback remains available.
        await ner.start()
        try:
            yield
        finally:
            await ner.close()
            if repository.path!=':memory:': repository.close()
    application = FastAPI(title="Privacy Guardian local helper", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    application.state.ner = ner
    application.state.repository = repository

    def ambiguous_headers(request):
        return any(len(request.headers.getlist(key))>1 for key in (
            'host','origin','authorization','x-privacy-guardian-extension','content-length',
            'content-type','x-privacy-guardian-configuration','access-control-request-method',
            'access-control-request-headers'))

    def authorised(request, body=False):
        headers=request.headers
        if ambiguous_headers(request): return error(400,'invalid_headers')
        if pairing is None: return error(503,'not_paired')
        if headers.get('host')!='127.0.0.1:8000' or headers.get('origin')!=pairing.origin or headers.get('x-privacy-guardian-extension')!=pairing.extension_id: return error(403,'forbidden_context')
        supplied=headers.get('authorization','')
        if not supplied.isascii() or not hmac.compare_digest(supplied,'Bearer '+pairing.token): return error(401,'unauthorised')
        if body and headers.get('content-type','').lower() not in ('application/json','application/json; charset=utf-8'): return error(415,'json_required')
        return None

    def response(value):
        return JSONResponse(value,headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':pairing.origin,'Vary':'Origin'})

    async def read_json(request, maximum=MAX_BODY_BYTES):
        length=request.headers.get('content-length')
        if length is not None and (len(length)>7 or not length.isascii() or not length.isdecimal()): return None,error(400,'invalid_headers')
        if length is not None and int(length)>maximum: return None,error(413,'body_too_large')
        body=bytearray()
        try:
            async with asyncio.timeout(BODY_TIMEOUT_SECONDS):
                async for chunk in request.stream():
                    if len(body)+len(chunk)>maximum: return None,error(413,'body_too_large')
                    body.extend(chunk)
            if length is not None and len(body)!=int(length): return None,error(400,'invalid_body')
            return json.loads(body.decode('utf-8'),object_pairs_hook=unique_object,
                parse_constant=lambda _: (_ for _ in ()).throw(ValueError())),None
        except TimeoutError: return None,error(408,'body_timeout')
        except Exception: return None,error(400,'invalid_request')
        finally: body.clear()

    @application.get("/health")
    async def health():
        try:
            policy=repository.snapshot(); configuration=True
            ner_state=ner.metadata() if policy['settings']['ner_enabled'] else ner.metadata(status='disabled',reason='disabled')
        except DatabaseUnavailable:
            configuration=False; ner_state=ner.metadata(status='unavailable',reason='configuration_unavailable')
        return JSONResponse({"status": "ok", "service": "privacy-guardian-helper", "scan_available": pairing is not None and configuration,
                             "structured_scan_available": pairing is not None and configuration,
                             "configuration_available":configuration,
                             "ner_available": ner_state['status'] == 'available', "ner": ner_state},
                            headers={"Cache-Control": "no-store"})

    @application.options("/scan")
    @application.options("/configuration")
    @application.options("/events")
    @application.options("/sharing")
    @application.options("/inspect")
    @application.options("/vault")
    async def preflight(request: Request):
        if ambiguous_headers(request): return error(400,'invalid_headers')
        if pairing is None or request.headers.get("host") != "127.0.0.1:8000" or request.headers.get("origin") != pairing.origin:
            return error(403, "forbidden_context")
        if request.headers.get("access-control-request-method") != "POST":
            return error(403, "forbidden_context")
        allowed = {"authorization", "content-type", "x-privacy-guardian-extension", "x-privacy-guardian-configuration"}
        requested = {v.strip().lower() for v in request.headers.get("access-control-request-headers", "").split(",") if v.strip()}
        if not requested <= allowed:
            return error(403, "forbidden_context")
        return Response(status_code=204, headers={"Access-Control-Allow-Origin": pairing.origin,
                        "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": ", ".join(sorted(allowed)),
                        "Cache-Control": "no-store", "Vary": "Origin"})

    @application.post('/sharing')
    async def recipient_file(request: Request):
        failure = authorised(request, True)
        if failure is not None:
            return failure
        value, failure = await read_json(request)
        if failure is not None:
            return failure
        try:
            return response(await asyncio.to_thread(sharing.operate, repository, value))
        finally:
            if isinstance(value, dict):
                value.clear()

    @application.post('/inspect')
    async def inspect_file(request: Request):
        failure = authorised(request, True)
        if failure is not None:
            return failure
        value, failure = await read_json(request, 5600000)
        if failure is not None:
            return failure
        return response(await asyncio.to_thread(documents.inspect, value))

    @application.post('/vault')
    async def recovery(request: Request):
        failure = authorised(request, True)
        if failure is not None:
            return failure
        value, failure = await read_json(request)
        if failure is not None:
            return failure
        try:
            return response(vault.operate(repository, value))
        except Exception:
            return error(503, 'recovery_unavailable')
        finally:
            if isinstance(value, dict):
                value.clear()

    @application.post("/scan")
    async def scan(request: Request):
        failure=authorised(request,True)
        if failure is not None: return failure
        value,failure=await read_json(request)
        if failure is not None: return failure
        try: value=validate_scan(value)
        except Exception: return error(400,'invalid_request')
        started=time.perf_counter()
        try:
            policy=repository.snapshot(); stamp=repository.stamp(policy)
            expected=request.headers.get('x-privacy-guardian-configuration')
            if expected is not None and expected!=stamp: return error(409,'configuration_changed')
            enabled=policy['settings']['enabled_categories']
            structured=detect(value['text'],enabled_categories=enabled)+custom_candidates(value['text'],policy['rules'],'custom_term' in enabled)
            if policy['settings']['ner_enabled']: contextual,ner_state=await ner.detect(value['text'])
            else: contextual,ner_state=[],ner.metadata(status='disabled',reason='disabled')
            contextual=list(_context_for_scan(value['text'], contextual, structured, enabled))
            findings=merge_findings(value['text'],structured+contextual)
            if repository.stamp(repository.snapshot())!=stamp: return error(409,'configuration_changed')
            return response({'schema_version':1,'request_id':value['request_id'],'offset_unit':'unicode_code_point',
                'findings':findings,'detector_status':{'regex':'available','rules':'available','ner':ner_state['status']},'ner':ner_state,
                'configuration_stamp':stamp,'processing_ms':max(0,round((time.perf_counter()-started)*1000))})
        except DatabaseUnavailable: return error(503,'configuration_unavailable')
        except Exception: return error(500,'scan_failed')
        finally: value.clear()

    @application.post('/configuration')
    async def configuration(request: Request):
        failure=authorised(request,True)
        if failure is not None: return failure
        value,failure=await read_json(request)
        if failure is not None: return failure
        try:
            if not isinstance(value,dict): raise ValueError('invalid_configuration')
            if value=={'operation':'read'}: return response({'configuration':repository.snapshot()})
            if value=={'operation':'summary'}: return response({'summary':repository.summary()})
            if set(value)=={'operation','days'} and value['operation']=='activity':
                return response({'activity':repository.activity(value['days'])})
            if set(value)=={'operation','days','today','action','risk','category'} and value['operation']=='comparison':
                return response({'comparison':repository.comparison(value['days'], value['today'], value['action'],
                                                                   value['risk'], value['category'])})
            if set(value)!={'operation','expected_stamp','data'} or not isinstance(value['operation'],str) or not isinstance(value['expected_stamp'],str): raise ValueError('invalid_configuration')
            result=repository.mutate(value['expected_stamp'],value['operation'],value['data'])
            return response({'configuration':result})
        except Conflict: return error(409,'configuration_changed')
        except DatabaseUnavailable: return error(503,'configuration_unavailable')
        except ValueError as exc:
            code=str(exc)
            return error(400,code if re.fullmatch('[a-z][a-z0-9_]{0,63}',code) else 'invalid_configuration')
        except Exception: return error(400,'invalid_configuration')
        finally:
            if isinstance(value,dict): value.clear()

    @application.post('/events')
    async def events(request: Request):
        failure=authorised(request,True)
        if failure is not None: return failure
        value,failure=await read_json(request)
        if failure is not None: return failure
        try: return response(repository.event(value))
        except DatabaseUnavailable: return error(503,'configuration_unavailable')
        except Exception: return error(400,'invalid_event')
        finally:
            if isinstance(value,dict): value.clear()

    return application


app = create_app(load_pairing(os.environ.get("PG_PAIRING_FILE", DEFAULT_PAIRING)), ner=NERService.from_environment(),
                 repository=Repository(os.environ.get('PG_DATABASE_FILE',DEFAULT_DATABASE)))
