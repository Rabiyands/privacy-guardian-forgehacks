"""Public fictional regressions shared with the Chromium suite."""
import json
from pathlib import Path
import subprocess
import unittest

from helper.structured.engine import analyse


class PublicDisclosures(unittest.TestCase):
    def test_exact_ranges_and_decisions(self):
        path = Path(__file__).with_name('public_disclosures.json')
        cases = json.loads(path.read_text(encoding='utf-8'))
        fallback = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', """
            import {readFileSync} from 'node:fs';
            import {analyse} from './extension/shared/structured_engine.mjs';
            const read = path => JSON.parse(readFileSync(path,'utf8'));
            const config = {rules:read('extension/shared/structured_rules.json'),
                            risk:read('extension/shared/risk_config.json'),
                            explanations:read('extension/shared/explanations.json')};
            console.log(JSON.stringify(read('tests/public_disclosures.json').map(([t])=>analyse(t,config))));
        """], cwd=path.resolve().parents[1]))
        for (text, values), other in zip(cases, fallback, strict=True):
            with self.subTest(text=text):
                result = analyse(text)
                self.assertEqual(result, other)
                spans = [(f['category'], text[f['start']:f['end']]) for f in result['findings']]
                expected = [('email' if '@' in v else 'phone' if v.startswith(('01', '+60'))
                             else 'credential', v) for v in values]
                if '192.0.2.1' in text:
                    expected.append(('ipv4', '192.0.2.1'))
                self.assertEqual(spans, expected)
                self.assertEqual(result['risk']['review_recommended'], bool(values))
                if values:
                    reason = 'third_party_contact' if len(expected) == 1 and expected[0][0] == 'phone' else 'threshold'
                    self.assertEqual(result['risk']['review_reason'], reason)
                    for finding, value in reversed(list(zip(result['findings'], values, strict=True))):
                        start, end = finding['start'], finding['end']
                        self.assertEqual(start, text.rindex(value))
                        text = text[:start] + '•' * len(value) + text[end:]
                    self.assertEqual(analyse(text)['findings'], [])
