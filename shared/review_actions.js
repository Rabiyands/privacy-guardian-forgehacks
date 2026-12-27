/* Pure local M5A operations. Loaded in the isolated content world and worker. */
(() => {
  'use strict';
  const pages = ['http://127.0.0.1:8765', 'https://127.0.0.1:8765'];
  const destinations = [...pages, 'http://localhost:8765', 'https://localhost:8765'];
  const scalar = text => typeof text === 'string' && Array.from(text).length <= 10000 &&
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(text);
  function spans(text, findings) {
    if (!scalar(text) || !Array.isArray(findings) || findings.length > 2000) throw new Error('invalid_review');
    const chars = Array.from(text), ids = new Set();
    let end = 0;
    for (const f of findings) {
      if (!f || typeof f.finding_id !== 'string' || ids.has(f.finding_id) ||
          typeof f.category !== 'string' || !/^[a-z][a-z0-9_]*$/.test(f.category) ||
          !Number.isInteger(f.start) || !Number.isInteger(f.end) ||
          f.start < end || f.start < 0 || f.start >= f.end || f.end > chars.length) throw new Error('invalid_review');
      ids.add(f.finding_id); end = f.end;
    }
    return chars;
  }
  function maskedText(text, findings) {
    const chars = spans(text, findings);
    for (const f of [...findings].reverse()) chars.splice(f.start, f.end - f.start, `[${f.category.toUpperCase()}]`);
    return chars.join('');
  }
  function isReference(f) {
    return f.category === 'custom_term' && f.evidence.some(e =>
      ['support.customer_reference','support.matter_reference','support.sample_reference'].includes(e.rule_id));
  }
  // Group by kind, never infer that two people or companies are the same.
  function customerItems(findings) {
    return findings.filter(f => ['person','organisation','email','phone'].includes(f.category) ||
      isReference(f))
      .map(f => f.finding_id);
  }
  // Validate the actual output left-to-right against the original coordinates
  // and choices, independently of the plan's changes or a detector recheck.
  // Offsets into chars are code points. Offsets into output are UTF-16 units.
  function verifyEdits(text, findings, choices, output) {
    const chars = spans(text, findings);
    const fail = () => { throw new Error('unverified_edit'); };
    if (!scalar(output) || !Array.isArray(choices) || findings.length !== choices.length) fail();
    const removed = new Map(), secrets = new Set(), known = [];
    let cursor = 0, at = 0;
    const consume = expected => {
      if (!output.startsWith(expected, at)) fail();
      at += expected.length;
    };
    for (const [i, f] of findings.entries()) {
      consume(chars.slice(cursor, f.start).join(''));
      const before = at, value = chars.slice(f.start, f.end).join('');
      const choice = choices[i];
      if (choice === 'keep') consume(value);
      else {
        if (choice === 'mask') consume('•'.repeat(f.end - f.start));
        else if (choice === 'placeholder') consume('[REDACTED_' + f.category.toUpperCase() + ']');
        else if (choice === 'label') {
          const label = /^\[([A-Z0-9_]+)_[1-9][0-9]*\]/.exec(output.slice(at));
          if (!label || label[1] !== (isReference(f) ? 'REFERENCE' : f.category.toUpperCase())) fail();
          consume(label[0]);
        } else if (choice !== 'remove') fail();
        if (output.slice(before,at) === value) fail();
        if (f.category === 'credential') {
          secrets.add(value);
          // Reject apparent cut-throughs rather than approving a fragment
          // left just outside a selected password or grouped code.
          const left = chars.slice(Math.max(0, f.start-6), f.start).join('');
          const right = chars.slice(f.end, f.end+6).join('');
          if (/\w$/.test(left) && /^\w/.test(value) || /\w$/.test(value) && /^\w/.test(right)) fail();
          if (/^\d(?:[\d \t\u00a0\u2009\u202f\u2010\u2011-]*\d)?$/.test(value) &&
              (/\d[ \t\u00a0\u2009\u202f\u2010\u2011-]$/.test(left) ||
               /^[ \t\u00a0\u2009\u202f\u2010\u2011-]\d/.test(right))) fail();
        }
        if (value.length >= 4 || f.category === 'credential') {
          const dotted = f.category === 'phone' && f.evidence?.some(e=>e.rule_id==='phone.my_mobile_dotted');
          removed.set(value,Boolean(dotted) && removed.get(value)!==false);
        }
      }
      known.push([before,at]);
      cursor = f.end;
    }
    consume(chars.slice(cursor).join(''));
    if (at !== output.length) fail();
    // An unlabelled repeat can survive a perfect re-scan. Allow only
    // occurrences inside deliberately kept fields or generated replacements.
    for (const [value,dotted] of removed) {
      let k = 0;
      for (let i = output.indexOf(value); i !== -1; i = output.indexOf(value,i+1)) {
        while (k < known.length && known[k][1] <= i) k++;
        if (k < known.length && known[k][0] <= i && i+value.length <= known[k][1]) continue;
        // Same qualified non-contact as the scanner. The entire version
        // heading and digits must lie in a single untouched source gap.
        if (dotted && i+value.length <= (known[k]?.[0] ?? output.length) &&
            /\b(?:software|firmware|application|app|package)[ \t]{1,8}version[ \t]{0,8}[:=]?[ \t]{0,8}$/i
              .test(output.slice(Math.max(known[k-1]?.[1] ?? 0,i-64),i))) continue;
        // An edited repeat can still disclose the whole original credential.
        if (secrets.has(value)) fail();
        if (/\w/.test(value[0]) && /\w/.test(output[i-1] || '') ||
            /\w/.test(value.at(-1)) && /\w/.test(output[i+value.length] || '')) continue;
        fail();
      }
    }
    return true;
  }
  function prepareEdits(text, findings, selected, strategy) {
    const chars = spans(text, findings);
    if (!Array.isArray(selected) || !selected.length || selected.length > findings.length ||
        !['mask', 'placeholder', 'remove'].includes(strategy))
      throw new Error('invalid_selection');
    const validIds = new Set(findings.map(f => f.finding_id)), chosen = new Set();
    // Array.some skips holes, which previously allowed partial or no-op plans.
    // Require an explicit, unique known ID at every selected position.
    for (let i = 0; i < selected.length; i++) {
      const id = selected[i];
      if (!Object.hasOwn(selected, i) || typeof id !== 'string' || chosen.has(id) || !validIds.has(id))
        throw new Error('invalid_selection');
      chosen.add(id);
    }
    const changes = findings.filter(f => chosen.has(f.finding_id)).map(f => ({finding_id: f.finding_id,
      category: f.category, start: f.start, end: f.end,
      replacement: strategy === 'remove' ? '' : strategy === 'mask' ? '•'.repeat(f.end - f.start) : `[REDACTED_${f.category.toUpperCase()}]`}));
    // Original code-point coordinates, right to left. Never trim/rewrite gaps.
    for (const c of [...changes].reverse()) chars.splice(c.start, c.end - c.start, ...c.replacement);
    const result = chars.join('');
    if (!scalar(result)) throw new Error('replacement_too_large');
    verifyEdits(text, findings, findings.map(f => chosen.has(f.finding_id) ? strategy : 'keep'), result);
    // A separate safe preview also masks every unselected original finding.
    const preview = Array.from(text);
    for (const f of [...findings].reverse()) {
      const c = changes.find(c => c.finding_id === f.finding_id);
      preview.splice(f.start, f.end - f.start, ...(c ? c.replacement : `[${f.category.toUpperCase()}]`));
    }
    return {text: result, preview: preview.join(''), changes};
  }
  function httpURL(value, base) {
    try {
      if (typeof value !== 'string') return null;
      const url = new URL(value, base);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
    } catch { return null; }
  }
  function websiteInfo(pageURL, action) {
    const page = httpURL(pageURL), destination = httpURL(action, page?.href);
    return {origin: page?.origin ?? null, is_https: page ? page.protocol === 'https:' : null,
      destination_origin: destination?.origin ?? null,
      destination_path: destination?.pathname ?? null,
      cross_origin_destination: page && destination ? page.origin !== destination.origin : null,
      // Query/fragment values can contain text/secrets; the panel never echoes them.
      supported_destination: !!destination && destinations.includes(destination.origin) && destination.pathname === '/receive' &&
        !destination.search && !destination.hash};
  }
  globalThis.PrivacyGuardianReview = Object.freeze({pages: Object.freeze(pages), destinations: Object.freeze(destinations),
    spans, maskedText, isReference, customerItems, prepareEdits, verifyEdits, websiteInfo});
})();
