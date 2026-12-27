import { connectionHint, nerHint } from './helper_status.mjs';

const $ = (id) => document.getElementById(id);
const steps = [...document.querySelectorAll('.task > section')];
const markers = [...document.querySelectorAll('.progress li')];
const send = (type) => chrome.runtime.sendMessage({ type });
const modes = {
  hybrid:
    'The helper checked the sample for sensitive formats and ran the English language check on this device.',
  structured_only: 'The helper checked formats like email addresses. The English language check didn’t run.',
  javascript_fallback:
    'Basic checks verified. The extension checked formats like email addresses without the helper. English contextual checks did not run.'
};
let state,
  step = 0,
  verified = null,
  busy = false;
$('extension-id').textContent = chrome.runtime.id;
$('pair-command').textContent =
  '.\\.venv\\Scripts\\python.exe -m helper.pair --extension-id ' + chrome.runtime.id;
const connected = () => state.connection === 'connected';

function show(index, focus = true) {
  step = index;
  const complete = [state.paired, connected(), state.enabled, !!verified];
  const basic =
    state.enabled && (!connected() || state.ner_status !== 'available' || (verified && verified !== 'hybrid'));
  $('limited').hidden = !basic;
  const reconnect = state.paired && state.connection && !connected() && index === 1;
  $('setup-title').textContent = reconnect
    ? 'Reconnect your helper'
    : index === 3 && verified
      ? verified === 'hybrid'
        ? 'Setup complete'
        : 'Basic check passed'
      : state.enabled && index === 3
        ? 'Check your protection'
        : 'Set up protection';
  $('setup-progress').textContent =
    'Step ' +
    (index + 1) +
    ' of 4 · ' +
    (basic ? 'Basic checks only' : state.enabled ? 'Protection is on' : 'Protection is off') +
    (connected() ? ' · Helper connected' : state.paired ? ' · Pairing saved' : '');
  steps.forEach((section, i) => {
    section.hidden = i !== index;
    markers[i].dataset.complete = String(complete[i]);
    if (index === i) markers[i].setAttribute('aria-current', 'step');
    else markers[i].removeAttribute('aria-current');
  });
  $('pair-step').textContent = state.paired ? 'Imported' : 'Not imported';
  $('connection-step').textContent = connected()
    ? 'Verified'
    : state.connection
      ? 'Unavailable'
      : 'Not checked';
  $('enable-step').textContent = state.enabled ? 'On' : 'Off';
  $('check-step').textContent = verified ? 'Scan verified' : 'Not checked';
  $('continue').hidden = !state.paired;
  $('enable').hidden = state.enabled;
  $('next').hidden = $('disable').hidden = !state.enabled;
  $('back').hidden = !index;
  $('basic-option').hidden = index > 1 || connected();
  $('setup-mute').hidden = !state.muted_until;
  $('connect-title').textContent = 'Check the helper connection';
  $('connect-lead').textContent = connected()
    ? 'The helper is connected. Check again to continue.'
    : state.connection
      ? 'Your pairing is still saved. You don’t need to import the file again.'
      : 'File imported. If the launcher is running, check the connection now.';
  $('status').textContent = !connected()
    ? 'Basic checks only. People, organisations and places won’t be checked without the helper.'
    : state.ner_status === 'available'
      ? 'Your helper is ready to check supported drafts.'
      : nerHint(state.ner_status, state.ner_reason);
  $('test-title').textContent = verified ? 'Protection check complete' : 'Test protection';
  $('sample-intro').textContent = verified
    ? 'We checked this fictional contact on your device.'
    : 'Check this fictional contact on your device. Nothing goes to a website.';
  $('finish').hidden = !verified;
  $('test-protection').classList.toggle('primary', !verified);
  $('test-protection').textContent = verified ? 'Run again' : 'Run protection check';
  if (focus) {
    steps[index].querySelector('h2').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function message(id, text, tone = '') {
  $(id).textContent = text;
  $(id).dataset.tone = tone;
}
function resetCheck() {
  verified = null;
  message('test-status', '');
}
function connectionResult() {
  const offline = ['helper_unavailable', 'helper_timeout'].includes(state.connection_reason);
  message(
    'connection-status',
    connected()
      ? ''
      : offline
        ? 'The helper didn’t reply. Check that the launcher is running and has finished starting.'
        : connectionHint(state.connection_reason),
    'warning'
  );
  $('check-connection').textContent = connected() ? 'Check and continue' : 'Retry connection';
}
async function read() {
  const result = await send('interfaceStatus');
  if (!result?.ok) throw Error();
  state = result;
}
async function resume() {
  const initial = await send('setupStatus');
  if (typeof initial?.paired !== 'boolean') throw Error();
  state = initial;
  resetCheck();
  if (state.paired) {
    await read();
    connectionResult();
  }
  show(!state.paired ? 0 : !connected() ? 1 : state.enabled ? 3 : 2, false);
}
async function perform(action) {
  if (busy) return;
  busy = true;
  message('failure', '');
  $('retry').hidden = true;
  const controls = document.querySelectorAll('main button,#pairing');
  controls.forEach((node) => (node.disabled = true));
  try {
    await action();
  } catch {
    resetCheck();
    message(
      'failure',
      'Couldn’t confirm the current setup. Retry to check your saved state, or reload the extension.'
    );
    $('retry').hidden = false;
    $('finish').hidden = true;
  } finally {
    busy = false;
    controls.forEach((node) => (node.disabled = false));
    if (!$('retry').hidden) $('retry').focus();
    else if (step === 0 && $('pair-status').textContent) $('pairing').focus();
  }
}
$('retry').onclick = () => perform(resume);
$('back').onclick = () => show(step === 2 && !state.paired ? 0 : step - 1);
$('continue').onclick = () => show(1);
$('basic').onclick = () => show(state.enabled ? 3 : 2);
$('next').onclick = () => show(3);
$('pairing').onchange = () =>
  perform(async () => {
    const file = $('pairing').files[0];
    if (!file) return;
    try {
      if (file.size > 2048) throw Error();
      const reply = await chrome.runtime.sendMessage({ type: 'pair', pairing: JSON.parse(await file.text()) });
      if (!reply.ok) throw Error();
    } catch {
      message(
        'pair-status',
        'Couldn’t import this file. Choose .local/pairing.json created for this extension ID. Any existing pairing is unchanged.',
        'error'
      );
      return;
    } finally {
      $('pairing').value = '';
    }
    state = await send('setupStatus');
    if (!state.paired) throw Error();
    resetCheck();
    message('pair-status', '');
    message('connection-status', '');
    $('check-connection').textContent = 'Check helper connection';
    show(1);
  });
$('check-connection').onclick = () =>
  perform(async () => {
    message('connection-status', 'Checking your pairing and connection…');
    resetCheck();
    await read();
    connectionResult();
    show(!state.paired ? 0 : connected() ? (state.enabled ? 3 : 2) : 1);
  });
for (const [id, enabled] of [
  ['enable', true],
  ['disable', false]
]) {
  $(id).onclick = (event) => {
    if (!event.isTrusted) return;
    perform(async () => {
      const reply = await chrome.runtime.sendMessage({ type: 'setEnabled', enabled });
      if (!reply.ok) throw Error();
      resetCheck();
      Object.assign(state, await send('setupStatus'));
      show(state.enabled ? 3 : 2);
    });
  };
}
$('test-protection').onclick = (event) => {
  if (!event.isTrusted) return;
  perform(async () => {
    resetCheck();
    show(3, false);
    message('test-status', 'Checking the fictional contact…');
    const reply = await send('protectionCheck');
    if (reply.ok && Object.hasOwn(modes, reply.mode)) {
      verified = reply.mode;
      message(
        'test-status',
        modes[verified] + (verified === 'javascript_fallback' ? ' Go back to connect the helper.' : ''),
        verified === 'hybrid' ? '' : 'warning'
      );
    } else {
      message('test-status', 'The check didn’t finish. Check your connection and try again.', 'error');
      if (reply.error === 'protection_disabled') return resume();
    }
    await read();
    if (!state.enabled) return resume();
    show(3);
  });
};
for (const button of document.querySelectorAll('[data-copy]')) {
  const label = button.textContent;
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText($(button.dataset.copy).textContent);
      if (button.id === 'copy-id')
        $('copied').textContent = 'ID copied. Paste it into the launcher when asked.';
      else button.textContent = 'Command copied';
    } catch {
      if (button.id === 'copy-id') {
        const range = document.createRange();
        range.selectNodeContents($('extension-id'));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        $('copied').textContent = 'Press Ctrl+C to copy the selected extension ID.';
      } else button.textContent = 'Select the command and press Ctrl+C';
    }
    setTimeout(() => (button.textContent = label), 3000);
  };
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === 'local' &&
    !busy &&
    (changes.enabled || changes.pairing || (verified && changes.configuration_cache))
  )
    perform(resume);
});
perform(resume);
