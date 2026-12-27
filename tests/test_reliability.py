"""Public, fictional cases. Gold offsets come from the fixture, never the detector."""
import json
from pathlib import Path
import subprocess
import unittest

from helper.structured.engine import analyse
from helper.support import contextual_spans
from types import SimpleNamespace


def both_engines(name):
    path = Path(__file__).with_name(name + '.json')
    cases = json.loads(path.read_text(encoding='utf8'))
    js = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', """
        import {readFileSync} from 'node:fs';
        import {analyse} from './extension/shared/structured_engine.mjs';
        const read = path => JSON.parse(readFileSync(path,'utf8'));
        const config = {rules:read('extension/shared/structured_rules.json'),
                        risk:read('extension/shared/risk_config.json'),
                        explanations:read('extension/shared/explanations.json')};
        console.log(JSON.stringify(read(process.argv[1]).map(([text])=>analyse(text,config))));
    """, str(path.resolve())], cwd=path.resolve().parents[1]))
    return zip(cases, js, strict=True)


class Reliability(unittest.TestCase):
    def test_numbered_storage_slots_only_filter_whole_model_person_guesses(self):
        def guesses(text, *entities):
            doc = SimpleNamespace(ents=[
                SimpleNamespace(label_=label, start_char=text.index(value), end_char=text.index(value)+len(value))
                for label, value in entities
            ])
            return [text[a:b] for _,a,b in contextual_spans(doc,text)]

        for slot in ('bin 42','Shelf 4','rack 012','aisle 17'):
            for token in ('Harbor_6831','•••••••••••',''):
                text = f'📎 On the pad: ({token}), {slot}.'
                self.assertEqual(guesses(text, ('PERSON',slot)), [])
        for name in ('Adib bin Nabil', 'Nora binti Faiz', 'Bin Zafri', 'Lina Farina'):
            text = f'Nama pelanggan: {name}\n📎 On the pad: (Harbor_6831), bin 42.'
            self.assertEqual(guesses(text, ('PERSON',name), ('PERSON','bin 42')), [name])
        for label, value in [('ORG','Bin 42'), ('PERSON','Bin 42 Studio'), ('PERSON','Jamal 42')]:
            self.assertIn(value, guesses(value+'.', (label,value)))
        self.assertEqual(guesses('See bin 42A.', ('PERSON','bin 42')), ['bin 42'])

    def test_public_followup(self):
        self.check_public_cases('public_followup')

    def test_formatted_credentials(self):
        self.check_public_cases('public_formatted_credentials')

    def check_public_cases(self, name):
        for (text, expected, pause), js in both_engines(name):
            with self.subTest(text=text):
                result = analyse(text)
                self.assertEqual(result, js)
                self.assertEqual(result['risk']['review_recommended'], pause)
                self.assertEqual([[f['category'],text[f['start']:f['end']]] for f in result['findings']], expected)
                self.assertEqual(analyse(text,enabled_categories=['email'])['findings'], [])
                for f in reversed(result['findings']):
                    text = text[:f['start']] + '•'*(f['end']-f['start']) + text[f['end']:]
                self.assertEqual(analyse(text)['findings'], [])

    def test_descriptions_and_message_headers_have_narrow_boundaries(self):
        def model(text, label, value):
            start = text.index(value)
            entity = SimpleNamespace(label_=label, start_char=start, end_char=start+len(value))
            return [text[a:b] for _,a,b in contextual_spans(SimpleNamespace(ents=[entity]),text)]

        for text, label, value in [
            ('Company: not supplied\nEmail: pending', 'ORG', 'not supplied'),
            ('Nama pelanggan: belum diberikan', 'PERSON', 'belum diberikan'),
            ('Forward ke pembekal luar, sila semak.', 'ORG', 'luar'),
            ('📥 Received from the support desk', 'PERSON', 'Received'),
            ('📌 Pasted from a sign-in dialog', 'ORG', '📌 Pasted'),
            ('Nanti kami kembali.', 'PERSON', 'Nanti'),
            ('Cookie: demo=value', 'PERSON', 'Cookie'),
            ('The header reads Cookie: sessionid=Pear7Vine', 'PERSON', 'Cookie'),
            ('Tolong berikan talian terus rakan sekerja •••••••••••• kepada ejen.', 'GPE', 'berikan'),
            ('Jangan kirim kepada vendor luar nombor terus rakan setugas [PHONE_2].', 'PERSON', 'kirim kepada'),
            ('Kirim talian langsung rakan setugas  kepada vendor.', 'PERSON', 'rakan setugas  '),
            ('Jangan beri kepada ejen luar direct line rakan sekerja 03 5555 8364', 'PERSON', 'beri kepada'),
            ('Jangan beri kepada ejen luar direct number rakan sekerja ••••••••••••', 'PERSON', 'beri kepada'),
            ('Jangan kirim kepada pembekal luar talian terus 03 5555 0214.', 'PERSON', 'kirim kepada'),
            ('Beri nombor terus rakan setugas 04‑555 0148.', 'GPE', 'Beri'),
            ('Berikan talian langsung rakan setugas 04‑555 0148.', 'ORG', 'langsung rakan'),
        ]:
            with self.subTest(text=text):
                self.assertNotIn(value, model(text,label,value))
        for text,label,value,expected in [
            ('📄 Velvet Rose Ltd','ORG','📄 Velvet Rose Ltd','Velvet Rose Ltd'),
            ('Customer: Nanti Mira','PERSON','Nanti Mira','Nanti Mira'),
            ('Company: Pending Grove Ltd','ORG','Pending Grove Ltd','Pending Grove Ltd'),
            ('Vendor: Luar Trading','ORG','Luar Trading','Luar Trading'),
            ('Nama pelanggan: Beri Nuri\nTalian terus 04‑555 0148','PERSON','Beri Nuri','Beri Nuri'),
            ('Nama pelanggan: Beri Nuri\nDirect line rakan sekerja 04‑555 0148','PERSON','Beri Nuri','Beri Nuri'),
        ]:
            with self.subTest(text=text):
                self.assertIn(expected,model(text,label,value))

    def test_disclosure_evidence_and_controls(self):
        for (text, expected, review), js in both_engines('reliability_policy'):
            with self.subTest(text=text):
                result = analyse(text)
                self.assertEqual(result, js)
                self.assertEqual([[f['category'], text[f['start']:f['end']]]
                                  for f in result['findings']], expected)
                self.assertEqual(result['risk']['review_recommended'], review)
                self.assertFalse(analyse(text, threshold=85)['risk']['review_recommended'])
                self.assertFalse(analyse(text, enabled_categories=['credential'])['risk']['review_recommended'])

    def test_credential_bounds_and_adjacent_text(self):
        for (text, secrets), js in both_engines('reliability_credentials'):
            with self.subTest(text=text):
                result = analyse(text)
                self.assertEqual(result, js)
                cursor = 0
                expected = []
                for secret in secrets:
                    start = text.index(secret, cursor)
                    cursor = start + len(secret)
                    expected.append((start, cursor))
                spans = [(f['start'], f['end']) for f in result['findings'] if f['category'] == 'credential']
                self.assertEqual(spans, expected)
                self.assertEqual(result['risk']['review_recommended'], bool(secrets))
                self.assertFalse(any(f['category'] == 'credential' for f in
                                     analyse(text, enabled_categories=['email', 'phone'])['findings']))
                edited = text
                for start, end in reversed(spans):
                    edited = edited[:start] + '•' * (end-start) + edited[end:]
                for secret in secrets:
                    self.assertNotIn(secret, edited)
                self.assertFalse(any(f['category'] == 'credential' for f in analyse(edited)['findings']))
