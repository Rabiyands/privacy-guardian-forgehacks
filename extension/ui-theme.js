/* Shared presentation only. No detector, score, configuration or scan content. */
(() => {
  // Full pages, toolbar popup and the isolated review use one color system.
  const tokens = `
    color-scheme: light;
    /* The two shield colors anchor all actions and selections. */
    --pg-green:#123f39; --pg-mint:#8de8c7;
    --pg-action:var(--pg-green); --pg-action-hover:#1a6052; --pg-on-action:#fff;
    --pg-selected:#e0f4eb;
    --pg-ink:#242324; --pg-muted:#605e5a; --pg-primary:#a83e1f; --pg-primary-hover:#843018;
    --pg-on-primary:#fff; --pg-tint:#f9e9df; --pg-bg:#f8f7f4; --pg-surface:#fff;
    --pg-surface-soft:#f3efe8; --pg-line:#e7e4de; --pg-input-line:#89847e;
    --pg-warning:#884409; --pg-warning-bg:#fff1d7; --pg-warning-ink:#733d09;
    --pg-danger:#a3313d; --pg-danger-bg:#ffeded; --pg-danger-ink:#862936;
    --pg-focus:#136b58; --pg-disabled-bg:#ebe9e5; --pg-disabled-ink:#66635d;
    --pg-radius:16px; --pg-shadow:0 1px 3px #1e140908;
    --pg-peach:linear-gradient(138deg,#f8e5cd,#f7d7bb 51%,#eec5af);
    --pg-display:Georgia,'Times New Roman',serif;
    --pg-font:'Segoe UI',system-ui,sans-serif;
  `;
  const base = `
    :root[data-pg-dark],:host([data-pg-dark]) {
      color-scheme: dark;
      --pg-action:var(--pg-mint); --pg-action-hover:#aff5db; --pg-on-action:var(--pg-green);
      --pg-selected:#1a4840;
      --pg-ink:#fcf7ef; --pg-muted:#d1c8bc; --pg-primary:#ffb798; --pg-primary-hover:#ffccaf;
      --pg-on-primary:#3f1b0d; --pg-tint:#583326; --pg-bg:#231f1c; --pg-surface:#322e2a;
      --pg-surface-soft:#443b35; --pg-line:#554c45; --pg-input-line:#a99c90;
      --pg-warning:#f1c47b; --pg-warning-bg:#48351c; --pg-warning-ink:#ffe3ab;
      --pg-danger:#ffb3ba; --pg-danger-bg:#51282f; --pg-danger-ink:#ffd1d4;
      --pg-focus:var(--pg-mint); --pg-disabled-bg:#483e38; --pg-disabled-ink:#c1b4aa;
      --pg-shadow:0 2px 8px #0001;
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      background: var(--pg-bg);
      color: var(--pg-ink);
      font: 15px/1.5 var(--pg-font);
    }

    h1,h2,h3,h4 {
      line-height: 1.25;
      color: var(--pg-ink);
    }

    h1 {
      font-size: 2rem;
      letter-spacing: -.035em;
      margin: 0 0 12px;
    }

    h2 {
      font-size: 1.35rem;
      margin: 0 0 12px;
    }

    h3 {
      font-size: 1.1rem;
    }

    p {
      margin: 10px 0 16px;
    }

    a {
      color: var(--pg-primary);
      text-underline-offset: 3px;
    }

    button,input,select,textarea {
      font: inherit;
    }

    button,.button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 32px;
      padding: 4px 12px;
      font-size: 14px;
      border: 1px solid var(--pg-line);
      border-radius: 10px;
      background: var(--pg-surface);
      color: var(--pg-action);
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      line-height: 1.35;
      white-space: normal;
      max-width: 100%;
      overflow-wrap: anywhere;
    }

    button:hover,.button:hover {
      background: var(--pg-tint);
      border-color: var(--pg-primary);
    }

    button.primary,.button.primary {
      background: var(--pg-action);
      border-color: var(--pg-action);
      color: var(--pg-on-action);
    }

    button.primary:hover,.button.primary:hover {
      background: var(--pg-action-hover);
      border-color: var(--pg-action-hover);
    }

    button.danger {
      border-color: var(--pg-danger);
      color: var(--pg-danger);
    }

    button:disabled,button.primary:disabled,button.danger:disabled {
      background: var(--pg-disabled-bg);
      color: var(--pg-disabled-ink);
      border-color: var(--pg-line);
      cursor: not-allowed;
    }

    button:disabled:hover,button.primary:disabled:hover {
      background: var(--pg-disabled-bg);
    }

    input:not([type=checkbox]),select,textarea {
      border: 1px solid var(--pg-input-line);
      border-radius: 10px;
      background: var(--pg-surface);
      color: var(--pg-ink);
      padding: 4px 8px;
      max-width: 100%;
      min-height: 32px;
    }

    input[type=checkbox] {
      width: 20px;
      height: 20px;
      flex-shrink: 0;
      accent-color: var(--pg-action);
      vertical-align: middle;
    }

    select:not(:disabled) { color:var(--pg-action); }

    label {
      display: block;
      margin: 12px 0 6px;
    }

    fieldset {
      border: 1px solid var(--pg-line);
      border-radius: 10px;
      min-width: 0;
      padding: 16px;
    }

    legend {
      font-weight: 650;
      padding: 0 6px;
    }

    summary {
      min-height: 32px;
      padding: 10px 0;
      cursor: pointer;
      font-weight: 650;
      color: var(--pg-primary);
    }

    details {
      border-top: 1px solid var(--pg-line);
      margin-top: 16px;
    }

    details p:last-child {
      margin-bottom: 12px;
    }

    :focus-visible {
      outline: 3px solid var(--pg-focus);
      outline-offset: 3px;
    }

    code,pre {
      overflow-wrap: anywhere;
      white-space: pre-wrap;
      font-size: .88em;
    }

    pre {
      padding: 14px;
      background: var(--pg-surface-soft);
      border-radius: 10px;
    }

    small,.hint {
      font-size: .9rem;
      color: var(--pg-muted);
    }

    .eyebrow {
      font-size: .78rem;
      font-weight: 750;
      letter-spacing: .1em;
      text-transform: uppercase;
      color: var(--pg-primary);
      margin: 0 0 8px;
    }

    .muted {
      color: var(--pg-muted);
    }

    .card {
      border: 1px solid var(--pg-line);
      background: var(--pg-surface);
      box-shadow: var(--pg-shadow);
      border-radius: var(--pg-radius);
      padding: 24px;
      min-width: 0;
    }

    .notice {
      padding: 14px 16px;
      border: 1px solid var(--pg-line);
      border-color: var(--pg-line);
      border-radius: 10px;
      background: var(--pg-tint);
      overflow-wrap: anywhere;
    }

    .notice[data-tone=warning] {
      border-color: var(--pg-warning);
      background: var(--pg-warning-bg);
      color: var(--pg-warning-ink);
    }

    .notice[data-tone=error] {
      border-color: var(--pg-danger);
      background: var(--pg-danger-bg);
      color: var(--pg-danger-ink);
    }

    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 6px;
      background: var(--pg-tint);
      color: var(--pg-primary);
      font-size: .88rem;
      font-weight: 700;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }

    .check {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      line-height: 1.5;
      padding: 10px;
      border-radius: 10px;
    }

    .check:has(input:focus-visible) {
      background: var(--pg-tint);
    }

    button,.button,input,select,textarea,summary {
      touch-action: manipulation;
    }

    button:active:not(:disabled),.button:active {
      transform: translateY(1px);
    }

    input[type=checkbox] {
      margin: 3px 0;
    }

    details[open]>summary {
      margin-bottom: 8px;
    }

    button:focus-visible,.button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible {
      outline: 3px solid var(--pg-focus);
      outline-offset: 3px;
    }

    ::selection {
      background: var(--pg-tint);
      color: var(--pg-ink);
    }

    @media(pointer:coarse) {
      button,.button,input:not([type=checkbox]),select,summary {
        min-height: 44px;
      }
    }

    @media(forced-colors:active) {
      :focus-visible {
        outline: 3px solid Highlight;
      }
      button,.button,.card,.notice {
        border: 1px solid CanvasText;
      }
      mark {
        background: Mark;
        color: MarkText;
      }
    }

    [hidden] {
      display: none!important;
    }

    @media(prefers-reduced-motion:reduce) {
      * {
        scroll-behavior: auto!important;
      }
    }
  `;
  const names={email:'Email address',phone:'Phone number',payment_card:'Payment card number',identity:'Identity number (selected format)',passport:'Passport number (selected format)',ipv4:'IP address',credential:'Password or access key',custom_term:'Confidential term',person:'Person’s name',organisation:'Organisation name',location:'Place name'};
  function reviewGuidance(risk, manual, recheck, supported) {
    const reasons = {
      third_party_contact: 'This contact may belong to someone else.',
      external_disclosure: 'The wording suggests sharing personal details outside your team or in public.',
      phone_followup: 'A phone number is linked to a callback or booking request.',
      private_matter: 'A name or business may identify someone in a private request.',
      name_alias: 'A name and nickname together could identify someone.',
      affiliation: 'A name appears linked to an organisation.'
    };
    const context = manual ? 'Manual check. This cannot send.' :
      !supported ? 'The destination is unsupported.' :
      recheck ? 'Rechecked. Sending stays paused until you decide.' : '';
    const reason = risk.review_reason === 'threshold'
      ? `The risk score of ${risk.score} reached your review threshold of ${risk.review_threshold}.`
      : reasons[risk.review_reason] ? 'Context rule · '+reasons[risk.review_reason] :
        risk.review_recommended ? 'The current policy recommends review.' :
        'The current policy does not request automatic review.';
    return [context, reason].filter(Boolean).join(' ');
  }
  // Display only. A partial check or an intentionally retained value is never an all-clear.
  function reviewRating(result, kept = 0) {
    const {risk,findings,mode,skipped}=result;
    if(risk.strong_confirmation || risk.level==='high') return {tone:'high',label:'High risk'};
    if(risk.level==='moderate') return {tone:'medium',label:'Medium risk'};
    if(kept || findings.length || risk.review_recommended) return {tone:'medium',label:'Review'};
    if(mode!=='hybrid' || skipped.some(k=>k!=='identity' && k!=='passport')) return {tone:'limited',label:'Limited check'};
    return {tone:'normal',label:'Normal'};
  }
  globalThis.PrivacyGuardianUI=Object.freeze({tokens,base,names,reviewGuidance,reviewRating});
  if(document.currentScript?.hasAttribute('data-page')){
    const root = document.documentElement;
    function applyMode(mode) {
      const dark = mode === 'dark';
      root.toggleAttribute('data-pg-dark', dark);
      document.querySelectorAll('[data-appearance]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.appearance === (dark ? 'dark' : 'light')));
      });
    }
    const storage = chrome.storage.local;
    let changed = false;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.appearance) {
        changed = true;
        applyMode(changes.appearance.newValue);
      }
    });
    storage.get('appearance').then(({appearance}) => {
      if (!changed) applyMode(appearance);
    }).catch(() => {});
    document.addEventListener('click', event => {
      const choice = event.target.closest?.('[data-appearance]');
      if (!event.isTrusted || !choice) return;
      changed = true;
      applyMode(choice.dataset.appearance);
      storage.set({appearance:choice.dataset.appearance}).catch(() => {
        choice.title = 'Appearance changed for this tab only.';
      });
    });
    const style=document.createElement('style');style.textContent=`:root{${tokens}}${base}`;document.head.append(style);
  }
})();
