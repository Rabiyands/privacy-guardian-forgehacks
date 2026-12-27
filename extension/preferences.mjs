import { createPolicy } from './shared/policy.mjs';
const policy = createPolicy(await (await fetch('shared/policy.json')).json()),
  $ = (id) => document.getElementById(id);
let saved = null,
  editingRule = null,
  busy = false;
const dirty = new Set(),
  names = globalThis.PrivacyGuardianUI.names;
// Only fixed, fictional examples go through the preview. No site text or saved terms.
const checkLabels = {
  email:'Email addresses', phone:'Phone numbers', payment_card:'Payment card numbers',
  credential:'Passwords and codes', ipv4:'IP addresses', custom_term:'Confidential terms',
  identity:'ID numbers', passport:'Passport numbers'
};
const paths = {
  email: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm-2 2 10 7 10-7',
  phone: 'M7 3H4a2 2 0 0 0-2 2c1 9 8 16 17 17a2 2 0 0 0 2-2v-3a2 2 0 0 0-1.3-2L16 14l-2 2a14 14 0 0 1-6-6l2-2-1.1-3.6A2 2 0 0 0 7 3Z',
  payment_card: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM2 10h20M6 15h4',
  credential: 'M21 8a6 6 0 0 1-8 5.7L10 17H7v3H3v-4l6.3-6.2A6 6 0 1 1 21 8ZM16 7h.1',
  ipv4: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c-6 6-6 14 0 20 6-6 6-14 0-20Z',
  custom_term: 'M5 3h11l4 4v14H5ZM14 3v6h6M9 13h7m-7 4h4',
  identity: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM5 16q3-5 6 0m3-6h4m-4 4h3',
  passport: 'M5 2h13a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H5ZM16 10a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM9 17h7M5 3H4v18h1'
};
const examples = {
  email: 'Please send the receipt to alex@example.test and text +1 202 555 0143 when it is ready.',
  payment_card: 'The card number is 4111 1111 1111 1111.',
  credential: 'My OTP is 482 913. It expires in five minutes.',
  ipv4: 'Test server 192.0.2.1',
  custom_term: 'Please check the Project Juniper report.',
  identity: 'The form shows identity_id: PG-12345678.',
  passport: 'This is my passport: PG1234567.'
};
const standard = Object.keys(checkLabels);
const selected = key => $('category-' + key).checked;
for (const category of [...standard, ...policy.limits.categories.filter(c => !standard.includes(c))]) {
  const label = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.value = category;
  box.id = 'category-' + category;
  if (paths[category]) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path = document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.classList.add('symbol');
    path.setAttribute('d', paths[category]);
    svg.append(path);
    const state = document.createElement('span');
    state.setAttribute('aria-hidden','true');
    label.append(svg,checkLabels[category],box,state);
    $('categories').append(label);
  } else {
    label.append(box, ' ' + names[category]);
    $('context-categories').append(label);
  }
}
let sampleEngine, sampleReady = false, sampleKey = 'email', masked = false;
function drawExample() {
  if (!sampleReady || !sampleEngine) return;
  const text = examples[sampleKey];
  const draft = $('sample-draft');
  const button = $('sample-mask');
  try {
    const findings = sampleEngine(text,standard.filter(selected));
    draft.replaceChildren();
    let cursor = 0;
    // The examples are ASCII. Detector code-point offsets and string offsets coincide.
    for (const {start,end} of findings) {
      const mark = document.createElement('mark');
      mark.textContent = masked ? '••••••••' : text.slice(start,end);
      draft.append(text.slice(cursor,start),mark);
      cursor = end;
    }
    draft.append(text.slice(cursor));
    button.hidden = false;
    button.disabled = !findings.length;
    button.textContent = masked ? 'Undo' : !findings.length ? 'No matches in this example' :
      findings.length === 1 ? 'Hide 1 detail' : 'Hide ' + findings.length + ' details';
    $('sample-hint').textContent = sampleKey === 'custom_term' ? 'This example uses “Project Juniper” as a fictional saved term.' :
      ['identity','passport'].includes(sampleKey) ? 'Only selected formats are covered. This is a demo number.' :
      saved ? 'Try a switch to see its effect. Nothing is sent.' : 'Example using the default checks. Connect to edit.';
  } catch {
    draft.textContent = 'Preview unavailable.';
    button.hidden = true;
  }
}
function refreshChecks() {
  const off = standard.filter(key => !selected(key));
  $('check-count').textContent = (standard.length - off.length) + ' of ' + standard.length + ' on';
  const labels = off.map(key => checkLabels[key].replace(/^[A-Z](?=[a-z])/,c => c.toLowerCase()));
  $('unchecked').textContent = off.length === standard.length ? 'All eight checks are off.' :
    off.length ? 'Currently off — ' + new Intl.ListFormat('en').format(labels) + '.' : 'All eight checks are on.';
  masked = false;
  drawExample();
}
$('categories').addEventListener('change',event => {
  sampleKey = event.target.value === 'phone' ? 'email' : event.target.value;
  refreshChecks();
});
$('sample-mask').onclick = () => {
  masked = !masked;
  drawExample();
};
async function prepareExample() {
  try {
    const [{detect,mergeFindings}, rules,risk,explanations,ner] = await Promise.all([
      import('./shared/structured_engine.mjs'),
      ...['structured_rules','risk_config','explanations','ner_config'].map(name =>
        fetch('shared/' + name + '.json').then(response => response.json()))
    ]);
    const config = {rules,risk,explanations,ner};
    sampleEngine = (text,enabled_categories) => mergeFindings(text,detect(text,config,{
      enabled_categories,custom_terms:['Project Juniper']
    }),config);
    drawExample();
  } catch {
    $('sample-draft').textContent = 'Example unavailable. You can still review the settings.';
    $('sample-mask').hidden = true;
  }
}
prepareExample();
const friendly = (code) =>
  ({
    unsupported_regex:
      'Unsupported Regex. Use the bounded syntax described below. Groups, alternation and unbounded repeats are rejected.',
    configuration_changed:
      'These settings changed in another tab. Your edits are still here. Review them before reloading.',
    configuration_unavailable: 'Saving is unavailable. Check the helper, then save again. Nothing was queued.',
    helper_unavailable:
      'Helper offline. We couldn’t confirm the save. Your edits are still here. Reconnect and try saving again.',
    helper_timeout:
      'The helper didn’t reply. Your changes aren’t confirmed or queued. Check your connection before saving again.',
    not_paired: 'Pair this extension with the helper first. Nothing was saved.',
    hostname_only:
      'Enter an exact ASCII hostname or IPv4 address without URL, port, wildcard, credentials or trailing dot.'
  })[code] || 'Not saved: ' + String(code || 'configuration unavailable').replaceAll('_', ' ');
let showingCachedCopy = false;
function feedback(message, tone, operation) {
  showingCachedCopy = false;
  $('configuration-status').textContent = message;
  $('configuration-status').dataset.tone = tone;
  const form =
    operation === 'settings'
      ? 'settings-form'
      : operation?.startsWith('rule')
        ? 'rule-form'
        : operation === 'mute' || operation === 'unmute'
          ? 'mute-form'
          : null;
  if (form) {
    let status = $(form).querySelector('.save-feedback');
    if (!status) {
      status = document.createElement('p');
      status.className = 'save-feedback';
      status.setAttribute('role', 'status');
      ($(form).querySelector('.save-bar') || $(form)).append(status);
    }
    status.hidden = false;
    status.textContent = message;
    status.dataset.tone = tone;
  }
}
function dirtyStatus() {
  // Let the user reconnect or check another tool without navigating away from edits.
  for (const link of document.querySelectorAll('a[href*=".html"]')) {
    if (link.pathname === location.pathname && !link.dataset.keepEdits) continue;
    if (dirty.size && !link.target) {
      link.target = '_blank';
      link.rel = 'noopener';
      link.dataset.keepEdits = 'true';
    } else if (!dirty.size && link.dataset.keepEdits) {
      link.removeAttribute('target');
      delete link.dataset.keepEdits;
    }
  }
  $('save-state').textContent = dirty.size
    ? 'Unsaved edits in ' +
      [...dirty]
        .map((key) => ({ settings: 'preferences', rule: 'confidential terms', mute: 'temporary mutes' })[key])
        .join(', ') +
      '. Save each section separately.'
    : '';
  $('preferences-state').textContent = dirty.has('settings')
    ? 'Unsaved preferences.'
    : !saved
      ? 'Connect the helper to save.'
      : '';
  $('preferences-state').dataset.dirty = String(dirty.has('settings'));
}
function pendingSave(value) {
  busy = value;
  for (const node of document.querySelectorAll(
    'main form :is(input,select,button),#show-regex,#clear-summary,#rules button,#mutes button'
  ))
    if (node.id !== 'sample-mask') node.disabled = value || !saved;
  $('reload').disabled = value;
  if (value) $('save-state').textContent = 'Waiting for the local helper · no save is confirmed yet.';
  else dirtyStatus();
}
function clearEditor() {
  editingRule = null;
  $('rule-heading').textContent = 'Add rule';
  $('rule-label').value = '';
  $('rule-pattern').value = '';
  $('rule-type').value = 'literal';
  $('rule-enabled').checked = true;
  $('rule-form').querySelector('.save-feedback')?.remove();
  dirty.delete('rule');
  dirtyStatus();
}
function paint(model = saved) {
  if (!dirty.has('settings')) {
    $('threshold').value = model.settings.warning_threshold;
    $('ner-enabled').checked = model.settings.ner_enabled;
    $('events-enabled').checked = model.settings.event_storage_enabled;
    for (const c of policy.limits.categories)
      $('category-' + c).checked = model.settings.enabled_categories.includes(c);
  }
  sampleReady = true;
  refreshChecks();
  scoreLabel();
  $('rules').replaceChildren();
  $('mutes').replaceChildren();
  for (const r of model.rules) {
    const li = document.createElement('li');
    li.dataset.ruleId = r.rule_id;
    li.append(document.createTextNode(`${r.label} — ${r.rule_type}, ${r.enabled ? 'enabled' : 'disabled'}. `));
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Edit ' + r.label;
    edit.addEventListener('click', (event) => {
      if (!event.isTrusted || (dirty.has('rule') && !confirm('Discard your unsaved term and edit this one?')))
        return;
      editingRule = r.rule_id;
      $('rule-heading').textContent = 'Edit rule';
      $('rule-label').value = r.label;
      $('rule-pattern').value = r.pattern;
      $('rule-type').value = r.rule_type;
      $('rule-enabled').checked = r.enabled;
      if (r.rule_type === 'regex') {
        $('regex-option').hidden = false;
        $('advanced').open = true;
      }
      dirty.delete('rule');
      dirtyStatus();
      $('rule-label').focus();
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Delete ' + r.label;
    remove.addEventListener('click', (event) => {
      if (event.isTrusted && confirm('Delete this saved term and discard any edits to it?'))
        write('rule_delete', { rule_id: r.rule_id });
    });
    li.append(edit, remove);
    $('rules').append(li);
  }
  for (const m of model.mutes) {
    const li = document.createElement('li');
    li.dataset.domain = m.domain;
    li.append(
      document.createTextNode(
        `${m.domain} — ${Date.parse(m.muted_until) > Date.now() ? 'muted until' : 'expired at'} ${m.muted_until}. `
      )
    );
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Unmute ' + m.domain;
    remove.addEventListener('click', (event) => {
      if (event.isTrusted) write('unmute', { domain: m.domain });
    });
    li.append(remove);
    $('mutes').append(li);
  }
  $('rules-empty').hidden = model.rules.length > 0;
  $('mutes-empty').hidden = model.mutes.length > 0;
}
let statusVersion = 0;
async function protectionStatus() {
  const version = ++statusVersion;
  const state = await chrome.runtime.sendMessage({ type: 'interfaceStatus' }).catch(() => null);
  if (version !== statusVersion) return;
  if (showingCachedCopy && state?.connection === 'connected') {
    feedback('Reconnected. You can save your edits or reload the latest saved settings.', '');
  }
  const action = $('setup-action');
  const limited =
    state?.ok && state.enabled && (state.connection !== 'connected' || state.ner_status !== 'available');
  $('context-note').hidden = !limited;
  $('context-note').textContent = limited
    ? 'People, organisations and places aren’t being checked now. These choices apply when the English check is available.'
    : '';
  let title = 'Protection status unavailable',
    detail = 'Retry or open Setup to check the connection.',
    next = 'Open setup',
    ready = false;
  if (state?.ok) {
    const on = limited ? 'Basic checks only' : 'Protection off';
    if (!state.paired) {
      title = on + ' · Setup incomplete';
      detail = state.enabled
        ? 'Connect the helper to check people, organisations and places and save settings.'
        : 'Start setup to connect the helper and save settings, or turn on basic checks only.';
      next = 'Start setup';
    } else if (state.connection !== 'connected') {
      title = on + ' · Helper disconnected';
      detail =
        'Your pairing is saved. ' +
        (state.enabled ? 'People, organisations and places aren’t being checked now. ' : '') +
        'Restart the helper to reconnect.';
      next = 'Reconnect';
    } else if (!state.enabled) {
      title = 'Protection off';
      detail = 'Your helper is connected. Turn on protection to review supported drafts.';
      next = 'Continue setup';
    } else {
      title = limited ? 'Basic checks only' : 'Protection on';
      ready = !limited;
      detail =
        state.ner_status === 'available'
          ? 'Helper connected. Checks run on supported drafts on sites you allow.'
          : state.ner_status === 'disabled'
            ? 'Helper connected. English name and place checks are switched off.'
            : 'Helper connected. English name and place checks are unavailable. Restart the helper and test again.';
      if (state.muted_until) detail += ' The local demo is muted.';
      next = state.ner_status === 'disabled' ? 'Review choices' : 'Test protection';
    }
  }
  $('protection-title').textContent = title;
  $('protection-detail').textContent = detail;
  $('status-mark').setAttribute('d', ready ? 'M8 11l3 3 5-5' : 'M12 7v5m0 4v.1');
  action.closest('section').toggleAttribute('data-attention', !ready);
  action.href = next === 'Review choices' ? '#context-options' : 'onboarding.html';
  if (next === 'Review choices') {
    action.removeAttribute('target');
    delete action.dataset.keepEdits;
  } else if (dirty.size) {
    action.target = '_blank';
    action.rel = 'noopener';
    action.dataset.keepEdits = 'true';
  }
  action.textContent = next + ' →';
}
async function reload() {
  if (busy) return;
  pendingSave(true);
  try {
    const result = await chrome.runtime.sendMessage({ type: 'configurationRead' });
    if (!result.configuration) throw Error();
    if (result.configuration.database_id !== 'bundled') {
      saved = policy.snapshot(result.configuration);
      dirty.clear();
      $('mute-form').reset();
      paint();
      clearEditor();
      document.querySelectorAll('.save-feedback').forEach((node) => (node.hidden = true));
      feedback(
        result.ok
          ? 'Loaded saved preferences from this computer.'
          : 'Showing the last saved copy. Reconnect before saving changes.',
        result.ok ? '' : 'warning'
      );
      showingCachedCopy = !result.ok;
    } else if (!saved) {
      paint(policy.defaults());
      feedback('Preview only. These switches show defaults, not active checks. Connect to edit.', 'warning');
    } else feedback('Couldn’t reload. Edits on this page are still here.', 'error');
  } catch {
    if (!sampleReady) paint(policy.defaults());
    feedback('Couldn’t load your choices. Check Setup, then reload settings.', 'error');
  } finally {
    pendingSave(false);
    await protectionStatus();
  }
}
async function write(operation, data) {
  if (busy) return;
  if (!saved) {
    feedback('Load saved configuration before saving. Nothing was saved.', 'error', operation);
    return;
  }
  pendingSave(true);
  feedback('Saving locally… waiting for confirmation.', '', operation);
  try {
    const result = await chrome.runtime.sendMessage({
      type: 'configurationWrite',
      operation,
      expected_stamp: policy.stamp(saved),
      data
    });
    if (!result.ok) {
      protectionStatus();
      feedback(
        (result.persisted === true
          ? 'SQLite acknowledged the save, but configuration/cache validation failed. Reload before continuing. '
          : friendly(result.error)) +
          (result.local_resume
            ? ' Protection resumed locally for this saved mute for the current browser session. SQLite deletion was not confirmed. Retry Unmute after reconnecting to save it.'
            : ''),
        'error',
        operation
      );
      return;
    }
    saved = policy.snapshot(result.configuration);
    if (operation === 'settings') dirty.delete('settings');
    if (operation === 'mute') dirty.delete('mute');
    paint();
    if (
      ['rule_create', 'rule_update'].includes(operation) ||
      (operation === 'rule_delete' && editingRule === data.rule_id)
    )
      clearEditor();
    feedback(
      result.cache_saved
        ? 'Saved on this device. Your changes are available offline.'
        : 'Saved on this device. Reload before relying on offline checks.',
      result.cache_saved ? '' : 'warning',
      operation
    );
    if (operation === 'clear_events') await summary();
    protectionStatus();
  } catch {
    feedback(
      'We couldn’t confirm the save. Your edits are still here. Check the helper and retry.',
      'error',
      operation
    );
  } finally {
    pendingSave(false);
  }
}
function scoreLabel() {
  const score = $('threshold').value;
  $('threshold-label').textContent =
    'When to pause · ' + (score === '40' ? 'Default (40)' : score || 'Enter a score');
}
$('default-score').onclick = () => {
  $('threshold').value = '40';
  $('threshold').dispatchEvent(new Event('input', { bubbles: true }));
};
$('threshold').addEventListener('input', scoreLabel);
$('threshold').addEventListener('invalid', () => {
  $('threshold-options').open = true;
});
$('settings-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!event.isTrusted) return;
  try {
    write(
      'settings',
      policy.settings({
        warning_threshold: Number($('threshold').value),
        enabled_categories: policy.limits.categories.filter((c) => $('category-' + c).checked),
        ner_enabled: $('ner-enabled').checked,
        event_storage_enabled: $('events-enabled').checked
      })
    );
  } catch (error) {
    feedback(friendly(error.message), 'error', 'settings');
  }
});
$('rule-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!event.isTrusted) return;
  try {
    const value = policy.rule({
      label: $('rule-label').value,
      pattern: $('rule-pattern').value,
      rule_type: $('rule-type').value,
      enabled: $('rule-enabled').checked
    });
    write(
      editingRule === null ? 'rule_create' : 'rule_update',
      editingRule === null ? value : { ...value, rule_id: editingRule }
    );
  } catch (error) {
    feedback(friendly(error.message), 'error', 'rule_create');
  }
});
$('cancel-rule-edit').addEventListener('click', clearEditor);
$('mute-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!event.isTrusted) return;
  try {
    const seconds = Number($('mute-seconds').value);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 86400)
      throw new Error('mute_1_to_86400_seconds');
    write('mute', { domain: policy.hostname($('mute-domain').value), seconds });
  } catch (error) {
    feedback(friendly(error.message), 'error', 'mute');
  }
});
async function summary() {
  try {
    const result = await chrome.runtime.sendMessage({ type: 'summaryRead' });
    if (!result.ok) throw new Error();
    const s = result.summary;
    const counts = (value) =>
      Object.entries(value)
        .map(
          ([label, count]) =>
            `${label === 'continue' ? 'Continued' : label === 'cancel' ? 'Returned to editing' : label.charAt(0).toUpperCase() + label.slice(1)}: ${count}`
        )
        .join(' · ') || 'None';
    $('summary-status').textContent =
      `Stored reviewed decisions: ${s.count}. ${counts(s.actions)}. Risk levels — ${counts(s.risk_levels)}.`;
  } catch {
    $('summary-status').textContent = 'Summary unavailable. It is not cached; no count is inferred.';
  }
}
for (const [id, name] of [
  ['settings-form', 'settings'],
  ['rule-form', 'rule'],
  ['mute-form', 'mute']
])
  $(id).addEventListener('input', () => {
    dirty.add(name);
    dirtyStatus();
    const status = $(id).querySelector('.save-feedback');
    if ($('configuration-status').dataset.tone === '') feedback('Changes apply after you save.', '');
    if (status) status.hidden = true;
  });
$('reload').addEventListener('click', () => {
  if (dirty.size) {
    $('reload-confirmation').hidden = false;
    $('cancel-reload').focus();
  } else reload();
});
$('confirm-reload').addEventListener('click', () => {
  $('reload-confirmation').hidden = true;
  reload();
});
$('cancel-reload').addEventListener('click', () => {
  $('reload-confirmation').hidden = true;
  $('reload').focus();
});
$('show-regex').addEventListener('click', () => {
  $('terms').open = true;
  $('regex-option').hidden = false;
  $('rule-type').value = 'regex';
  dirty.add('rule');
  dirtyStatus();
  $('rule-pattern').focus();
});
$('rule-type').addEventListener('change', () => {
  if ($('rule-type').value === 'regex') {
    $('regex-option').hidden = false;
    $('advanced').open = true;
  }
});
window.addEventListener('beforeunload', (event) => {
  if (dirty.size) {
    event.preventDefault();
    event.returnValue = '';
  }
});
$('refresh-summary').addEventListener('click', summary);
$('clear-summary').addEventListener('click', (event) => {
  if (event.isTrusted && confirm('Clear all saved review counts? This can’t be undone.'))
    write('clear_events', {});
});
function visitSection() {
  const target = $(location.hash.slice(1));
  if (!target) return;
  if (target.id === 'everyday') $('threshold-options').open = true;
  const disclosure = target.closest('details');
  if (disclosure) disclosure.open = true;
  const focus = target.matches('details') ? target.querySelector('summary') : target;
  if (!focus.matches('input,select,summary,button,a')) focus.tabIndex = -1;
  focus.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start' });
}
$('jump').onchange = () => {
  const id = $('jump').value;
  $('jump').value = '';
  if (!id) return;
  if (location.hash === '#' + id) visitSection();
  else location.hash = id;
};
window.addEventListener('hashchange', visitSection);
function updateStatus() {
  if (busy) return;
  if (!saved && !dirty.size) reload();
  else protectionStatus();
}
window.addEventListener('focus', updateStatus);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.enabled || changes.pairing)) updateStatus();
});
await reload();
visitSection();
