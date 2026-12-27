'use strict';
const examples = {
  benign: 'Let us meet in the library tomorrow.',
  contact: 'Fictional contact: alex@example.com and 012-3456789.',
  credential: '🙂 api_key=DemoToken1234'
};
for (const button of document.querySelectorAll('[data-example]')) button.addEventListener('click', () => {
  const field = document.getElementById('message');
  field.value = examples[button.dataset.example]; field.dispatchEvent(new Event('input', {bubbles: true})); field.focus();
});
document.getElementById('fixture-destination').addEventListener('change', event => {
  const destination = new URL('/receive', location.href);
  if (event.target.value === 'different') destination.hostname = 'localhost';
  const action = event.target.value === 'unavailable' ? 'data:text/plain,fixture' : destination.href;
  for (const id of ['compose', 'quick']) document.getElementById(id).action = action;
});
window.addEventListener('message', event => {
  const receivers = ['http://127.0.0.1:8765', 'https://127.0.0.1:8765', 'http://localhost:8765', 'https://localhost:8765'];
  if (!receivers.includes(event.origin) || event.source !== document.getElementById('receipt').contentWindow || event.data?.type !== 'receipt') return;
  const output = document.getElementById('fixture-state');
  const count = Number(output.dataset.count || 0) + 1;
  output.dataset.count = String(count);
  output.textContent = `Received ${count} submission(s) in this page. Intended submitter: ${event.data.intent}.`;
});
