// Bounded policy validation/matching. No storage, network or native user Regex.
export function createPolicy(P) {
  const blankCodePoints = new Set(P.blank_code_points);
  const nonblank = value => Array.from(value).some(c => !blankCodePoints.has(c.codePointAt(0)));
  const fail = code => { throw new Error(code); };
  const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join('|') === [...keys].sort().join('|');
  const scalar = (v, min, max) => typeof v === 'string' && Array.from(v).length >= min && Array.from(v).length <= max &&
    !Array.from(v).some(c => c.codePointAt(0) >= 0xD800 && c.codePointAt(0) <= 0xDFFF);
  const integer = (v, min = 1, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= min && v <= max;
  const lower = s => s.replace(/[A-Z]/g, c => c.toLowerCase());
  function settings(v) {
    if (!exact(v, Object.keys(P.defaults))) fail('invalid_settings');
    if (!integer(v.warning_threshold, 1, 100)) fail('threshold_1_to_100');
    if (!Array.isArray(v.enabled_categories) || new Set(v.enabled_categories).size !== v.enabled_categories.length ||
        v.enabled_categories.some(c => !P.categories.includes(c))) fail('invalid_categories');
    if (typeof v.ner_enabled !== 'boolean' || typeof v.event_storage_enabled !== 'boolean') fail('invalid_boolean');
    return {...v, enabled_categories: [...v.enabled_categories].sort()};
  }
  function hostname(v) {
    if (typeof v !== 'string' || !/^[\x00-\x7F]{1,253}$/.test(v)) fail('hostname_only');
    v = v.toLowerCase();
    if (/^[0-9.]+$/.test(v)) {
      const parts = v.split('.');
      if (parts.length !== 4 || parts.some(p => !/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255)) fail('hostname_only');
    } else if (v.split('.').some(p => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p))) fail('hostname_only');
    return v;
  }
  function compilePattern(pattern) {
    if (!scalar(pattern, 1, P.max_pattern_code_points) || !/^[\x00-\x7F]+$/.test(pattern)) fail('unsupported_regex');
    const atoms = [], classes = {'[A-Z]':['range','AZ'], '[a-z]':['range','az'], '[0-9]':['range','09'], '[A-Za-z]':['range','AZaz'], '[A-Za-z0-9]':['range','AZaz09']};
    let i = 0;
    while (i < pattern.length) {
      let kind, chars;
      if (pattern[i] === '[') {
        const key = Object.keys(classes).find(k => pattern.startsWith(k, i));
        if (!key) fail('unsupported_regex');
        [kind, chars] = classes[key]; i += key.length;
      } else if (pattern[i] === '\\') {
        i++;
        if (i >= pattern.length) fail('unsupported_regex');
        if (pattern[i] === 'd') { kind = 'range'; chars = '09'; }
        else if ('\\.^$*+?{}[]()|-/'.includes(pattern[i])) { kind = 'literal'; chars = pattern[i]; }
        else fail('unsupported_regex');
        i++;
      } else {
        if ('.^$*+?{}]()|('.includes(pattern[i]) || pattern.charCodeAt(i) < 32) fail('unsupported_regex');
        kind = 'literal'; chars = pattern[i++];
      }
      let lo = 1, hi = 1;
      if (pattern[i] === '{') {
        const m = /^\{([1-9][0-9]?)(?:,([1-9][0-9]?))?\}/.exec(pattern.slice(i));
        if (!m) fail('unsupported_regex');
        lo = Number(m[1]); hi = Number(m[2] || m[1]); i += m[0].length;
        if (lo > hi || hi > P.max_regex_repeat) fail('unsupported_regex');
      }
      atoms.push([kind, chars, lo, hi]);
      if (atoms.length > P.max_regex_atoms || atoms.reduce((n,a) => n+a[3],0) > P.max_regex_span) fail('unsupported_regex');
    }
    return atoms;
  }
  function rule(v) {
    if (!exact(v, ['label','pattern','rule_type','enabled'])) fail('invalid_rule');
    if (!scalar(v.label, 1, P.max_label_code_points) || !nonblank(v.label) || Array.from(v.label).some(c => c.codePointAt(0) < 32)) fail('label_1_to_64');
    if (!scalar(v.pattern, 2, P.max_pattern_code_points) || !nonblank(v.pattern)) fail('pattern_2_to_128');
    if (!['literal','keyword','regex'].includes(v.rule_type) || typeof v.enabled !== 'boolean') fail('invalid_rule_type');
    if (v.rule_type === 'regex') compilePattern(v.pattern);
    return {...v};
  }
  function customCandidates(text, rules, enabled = true) {
    if (!scalar(text,0,10000) || !Array.isArray(rules) || rules.length > P.max_rules) fail('invalid_custom_scan');
    const chars = Array.from(text), result = [], word = c => !!c && /[\p{L}\p{M}\p{N}_]/u.test(c);
    let steps = 0;
    for (const item of rules) {
      const v = rule(Object.fromEntries(['label','pattern','rule_type','enabled'].map(k => [k,item[k]])));
      if (!v.enabled || !enabled) continue;
      if (!integer(item.rule_id,1,2147483647)) fail('invalid_rule_id');
      const atoms = v.rule_type === 'regex' ? compilePattern(v.pattern) : null;
      const haystack = v.rule_type === 'keyword' ? lower(text) : text;
      const needle = v.rule_type === 'keyword' ? lower(v.pattern) : v.pattern;
      let start = 0;
      while (start < chars.length) {
        let end = start;
        if (atoms) {
          let positions = new Set([start]);
          for (const [kind, range, lo, hi] of atoms) {
            const next = new Set();
            for (const position of positions) for (let n=1; n<=hi; n++) {
              if (++steps > P.max_match_steps) fail('custom_rule_budget_exceeded');
              const at = position+n-1;
              if (at >= chars.length) break;
              const c = chars[at];
              let matches = c === range;
              if (kind === 'range') {
                matches = false;
                for (let k=0; k<range.length; k+=2) if (range[k] <= c && c <= range[k+1]) matches = true;
              }
              if (!matches) break;
              if (n >= lo) next.add(position+n);
            }
            positions = next;
            if (!positions.size) break;
          }
          if (positions.size) end = Math.max(...positions);
        } else {
          // String search uses UTF-16; convert at the boundary, never split emoji.
          const u = haystack.indexOf(needle, chars.slice(0,start).join('').length);
          if (u < 0) break;
          start = Array.from(haystack.slice(0,u)).length; end = start+Array.from(v.pattern).length;
          if (v.rule_type === 'keyword' && (word(chars[start-1]) || word(chars[end]))) { start++; continue; }
        }
        if (end > start) {
          result.push({category:'custom_term',start,end,confidence:1,source_detector:'rule',rule_id:'custom.'+item.rule_id,explanation_key:'custom_term_disclosure'});
          if (result.length > P.max_candidates) fail('custom_candidate_limit');
          start = end;
        } else start++;
      }
    }
    return result;
  }
  const iso = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v));
  function snapshot(v) {
    if (!exact(v,['schema_version','database_id','revision','settings','rules','mutes','event_epoch']) || v.schema_version !== 1 ||
        typeof v.database_id !== 'string' || !/^[a-f0-9]{32}$/.test(v.database_id) || !integer(v.revision) || !integer(v.event_epoch) ||
        !Array.isArray(v.rules) || v.rules.length > P.max_rules || !Array.isArray(v.mutes) || v.mutes.length > P.max_mutes) fail('invalid_configuration');
    settings(v.settings);
    const ids = new Set(), domains = new Set();
    for (const r of v.rules) {
      if (!exact(r,['rule_id','label','pattern','rule_type','enabled','created_at']) || !integer(r.rule_id,1,2147483647) || ids.has(r.rule_id) || !iso(r.created_at)) fail('invalid_configuration');
      rule(Object.fromEntries(['label','pattern','rule_type','enabled'].map(k => [k,r[k]]))); ids.add(r.rule_id);
    }
    for (const m of v.mutes) {
      if (!exact(m,['domain_id','domain','muted_until']) || !integer(m.domain_id) || hostname(m.domain) !== m.domain || domains.has(m.domain) || !iso(m.muted_until)) fail('invalid_configuration');
      domains.add(m.domain);
    }
    return structuredClone(v);
  }
  function defaults() {
    return {schema_version:1,database_id:'bundled',revision:0,settings:settings(P.defaults),rules:[],mutes:[],event_epoch:0};
  }
  const stamp = v => v.database_id+'.'+v.revision;
  const mutedUntil = (v, domain, now = Date.now()) => v.mutes.find(m => m.domain === domain && Date.parse(m.muted_until) > now)?.muted_until ?? null;
  return Object.freeze({settings,hostname,compilePattern,rule,customCandidates,snapshot,defaults,stamp,mutedUntil,limits:P});
}
