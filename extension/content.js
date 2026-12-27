/* Selected controlled forms/composers. No page messaging bridge or persistent text. */
(() => {
  'use strict';
  const integration=globalThis.PrivacyGuardianIntegration;
  const actions = globalThis.PrivacyGuardianReview;
  if (!/^https?:$/.test(location.protocol) || window !== window.top || globalThis.__pgContentInstalled) return;
  globalThis.__pgContentInstalled = true;
  integration?.stage('starting');
  try {
  const adapters = globalThis.PrivacyGuardianAdapters.create();
  if(!adapters.allowed()){integration?.stage('route_excluded');return;}
  let enabled = null, pending = null, permit = null, configurationStamp = null, mutedUntil = null, configurationSource = 'bundled', muteWasActive = false, lastScanMode = '';
  let pageRetired = false, accessLost=false, decisionInvalidated=false;
  const host = document.createElement('div'); host.id = 'privacy-guardian';
  if(!globalThis.PrivacyGuardianReview.pages.includes(location.origin) || !globalThis.PrivacyGuardianAdapters.paths.includes(location.pathname))host.dataset.web='true';
  const root = host.attachShadow({mode: 'open'});
  host.dataset.liveCheck='draft-1';host.dataset.draftIdleMs='800';
  host.dataset.captureRevision='full-text-1';
  const ui = globalThis.PrivacyGuardianUI;
  const categoryName = category => ui.names[category] || 'Detected information';
  const findingName = finding => {
    if (actions.isReference(finding)) return 'Customer reference';
    if (finding.category === 'person' && finding.evidence.some(e => e.rule_id === 'ner.support_alias')) return 'Customer alias';
    return categoryName(finding.category);
  };
  const maskedPreview = finding => '['+findingName(finding)+']';
  function findingReason(f) {
    if (actions.isReference(f)) return 'This ID could link to a customer record.';
    if (f.category==='person' && f.evidence.some(e=>e.rule_id==='ner.support_alias')) return 'This nickname or handle could identify someone.';
    return ({
      credential:'Someone could use this to access an account.',
      email:'Check who should see this email address.',
      phone:'Check who should have this number.',
      payment_card:'Someone could use this card number to make a payment.',
      identity:'This number could identify someone.',
      passport:'This number could identify someone.',
      person:'This looks like a person’s name.',
      location:'This could reveal where someone lives or works.',
      organisation:'This could reveal a business relationship.',
      ipv4:'This address could reveal network details.',
      custom_term:'This matches a term you marked private.'
    })[f.category] || 'Check who should see this detail.';
  }
  // Only describe an already detected credential. Never change the scan or its offsets.
  function isLoginCode(d,f) {
    if(f.category!=='credential') return false;
    const chars=Array.from(d.text);
    return /^[0-9\s-]+$/.test(chars.slice(f.start,f.end).join('')) &&
      /\b(?:otp|tac|one[ -]time (?:code|password)|(?:login|sign[ -]?in|verification|security) code|code to (?:sign in|verify my login)|kod (?:pengesahan|keselamatan))(?:\s+(?:is|saya|ialah|adalah))?[\s:="'‘“]*$/i.test(chars.slice(Math.max(0,f.start-72),f.start).join(''));
  }
  function reviewCopy(d) {
    const {findings,risk}=d.result;
    const f=findings[0], single=findings.length===1;
    const code=single && isLoginCode(d,f);
    const name=code?'One-time code':single?findingName(f).replace(' (selected format)',''):'';
    const heading=!f ? d.kept ? 'Some details were kept' : d.undo ? d.undo.maskRange?.code ? 'Code hidden' : 'Draft updated' :
      d.result.mode==='hybrid' ? 'No issues spotted' : 'No matches in limited checks' :
      single ? name+' found' : findings.length+' items to review';
    const hint=!f ? 'Checks can miss things. Read your draft before sending.' :
      risk.review_reason==='phone_followup' ? 'This phone number is linked to a callback or booking.' :
      code ? 'Someone could use it to sign in as you.' :
      !single ? 'Choose which details to hide before sharing.' : findingReason(f);
    const context=ui.reviewGuidance(risk,false,false,true);
    const why=!f ? d.kept ? 'You chose to keep details that may still be private.' : 'No matches in the checks that ran.' :
      code ? 'The number appears next to a sign-in code label.' :
      context.startsWith('Context rule · ') ? context.slice('Context rule · '.length) :
      findings.some(item=>item.category==='credential') ? 'This looks like a password, code or key.' :
      risk.strong_confirmation ? 'These details could be used to impersonate someone.' :
      'These details may identify someone, especially when shared together.';
    return {heading,hint,why,noun:code?'code':single && f.category==='phone'?'number':'detail'};
  }
  const style = document.createElement('style');
  style.textContent = `:host{${ui.tokens}font:16px/1.6 var(--pg-font);color:var(--pg-ink)}${ui.base}
    #status{position:fixed;bottom:12px;right:12px;max-width:min(440px,calc(100vw - 24px));background:var(--pg-surface);color:var(--pg-ink);border:1px solid var(--pg-line);border-radius:8px;padding:12px 16px;z-index:2147483646;box-shadow:0 8px 32px #291f1720;font-size:14px}
    :host([data-review-open]) #status,#status:empty{display:none}
    @media(max-width:1350px){#status{max-width:min(340px,calc(100vw - 24px));font-size:13px}}
    @media(max-width:920px){#status{position:static;margin:12px auto;max-width:calc(100vw - 32px)}}
    #review{position:fixed;inset:auto;margin:0;box-sizing:border-box;font:14px/1.45 var(--pg-font);background:var(--pg-surface);color:var(--pg-ink);border:1px solid var(--pg-line);border-radius:16px;overflow:auto;padding:12px;box-shadow:0 12px 40px #271a1133,0 2px 8px #271a1114;scroll-padding:64px 0 12px}
    #review::backdrop{background:transparent;pointer-events:none}
    h2{letter-spacing:-.035em;margin:0 0 8px}h3{margin:14px 0 8px;letter-spacing:-.02em}h4{margin:0 0 8px}
    mark{background:var(--pg-warning-bg);color:var(--pg-warning-ink);padding:3px 5px;border-radius:5px;box-decoration-break:clone}
    #preview,#change-preview,.exact-span{white-space:pre-wrap;overflow-wrap:anywhere;border-inline-start:2px solid var(--pg-line);padding:5px 10px;max-height:220px;overflow:auto;line-height:1.65}

    #review-summary .notice{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;font-size:14px;font-weight:700;margin:0;padding:0;border:0;background:transparent;color:var(--pg-ink)}
    .line-caption{display:inline-block;border-radius:8px;padding:2px 8px;font:650 12px/18px system-ui}
    #review #review-summary .notice{font-size:13px;font-weight:600;color:var(--pg-muted)}
    #review #review-summary .notice[data-tone=error]{color:var(--pg-danger-ink)}
    #risk-badge{gap:7px;min-height:32px;border-radius:24px;padding:5px 11px;font-size:13px;white-space:nowrap}
    #risk-badge::before{content:'';width:8px;height:8px;border-radius:50%;background:currentColor}
    #risk-badge::after{content:'';width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)}
    #risk-badge[aria-expanded=true]::after{transform:translateY(2px) rotate(225deg)}
    #risk-badge[data-level=high]{background:var(--pg-danger-bg);color:var(--pg-danger-ink);border-color:var(--pg-danger)}
    #risk-badge[data-level=medium]{background:#fff3b8;color:#634600;border-color:#c09b20}
    #risk-badge[data-level=normal]{background:#dcf8e6;color:#146038;border-color:#56a67d}

    :host([data-pg-dark]) #risk-badge[data-level=high]{background:#4b232e;color:#ffb4ba;border-color:#924453}
    :host([data-pg-dark]) #risk-badge[data-level=medium]{background:#413819;color:#ffe582;border-color:#8a7432}
    :host([data-pg-dark]) #risk-badge[data-level=normal]{background:#133c2c;color:#95eeb5;border-color:#327951}
    #rating-details{background:var(--pg-surface-soft);margin:8px 0;padding:10px 12px;border-radius:8px;font-size:13px}
    #rating-details p{margin:0}#rating-details #disabled-checks{margin-top:5px;color:var(--pg-muted)}
    #review #review-headline{font-size:20px;line-height:1.25;margin:12px 0 6px}
    #pause-reason,#edit-status{margin:4px 0 12px;color:var(--pg-muted);font-size:14px}
    #review .suggestion{padding:12px 14px;background:linear-gradient(120deg,var(--pg-tint),var(--pg-surface-soft));border:1px solid var(--pg-line);border-radius:10px;margin:14px 0}
    #review .suggestion h3{font-size:13px;color:var(--pg-muted);margin:0 0 6px}
    #review .suggestion .line-snippet{font-size:16px;max-height:120px;overflow:auto}
    #review .suggestion mark{background:var(--pg-surface);color:var(--pg-primary);padding:1px 5px;letter-spacing:1px}
    #review #undo-quick{flex:none;white-space:nowrap;color:var(--pg-primary);gap:4px}
    #review #quick-hide,#review #edit-draft,#review #other-options,#review .choices #continue{width:100%;min-height:42px;font-size:14px}
    #review #edit-draft{margin-top:8px}
    #review #other-options{border-color:transparent;background:transparent;color:var(--pg-muted)}
    #review #other-options::after{content:'⌄';margin-left:8px}
    #review #other-options[aria-expanded=true]::after{transform:rotate(180deg)}
    #review #continue.edited:enabled{background:var(--pg-primary);color:var(--pg-on-primary);border-color:var(--pg-primary)}
    #review [hidden]{display:none!important}
    #review footer{display:flex;gap:16px;justify-content:center;border-top:1px solid var(--pg-line);padding-top:8px;margin-top:12px;color:var(--pg-muted);font-size:12px}
    #review kbd{display:inline-block;padding:0 4px;font:600 12px/18px system-ui;background:var(--pg-surface-soft);border:1px solid var(--pg-line);border-radius:4px}
    #mode-summary,#destination-summary{font-size:.87rem;color:var(--pg-muted);margin:10px 0}#destination-summary{overflow-wrap:anywhere}#editor-coverage,#manual-unavailable,#no-masking-notice{font-size:.85rem;color:var(--pg-muted)}#reasons{padding-left:22px}li{margin:10px 0}section{border-top:1px solid var(--pg-line);margin-top:24px;padding-top:24px}
    .choices{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0 0}.choices button{flex:1 1 150px}.tools{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}.tools button{font-size:.85rem;min-height:44px;padding:9px 12px;background:var(--pg-bg)}.finding{padding:12px 0;margin:0}.finding p{margin:8px 0}fieldset{margin-top:18px}
    #action-panel select{display:block;width:100%;margin:4px 0 8px}.confirmation{color:var(--pg-warning-ink);border:0;border-radius:0;margin-top:12px}#scan-diagnostics{font-size:.85rem;margin-top:20px}#scan-diagnostics p{color:var(--pg-muted)}#change-summary,#edit-status{color:var(--pg-primary);margin:8px 0}.panel-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}#back-review{margin-top:20px}
    #failure-warning,#destination-warning{color:var(--pg-danger-ink);font-size:.9rem}#reduced-copy-text{display:block;width:100%;box-sizing:border-box;font:inherit;margin:8px 0;white-space:pre-wrap}
    #review-workspace{display:grid;gap:8px}
    #review-workspace:empty{display:none}
    .review-header-actions,.review-feedback{display:flex;align-items:center;gap:6px}
    #review .review-icon{min-width:32px;padding:4px;color:var(--pg-muted);background:transparent;border-color:transparent;font-size:18px}
    #review .review-icon:hover{background:var(--pg-tint)}
    #review-more,#review .line-explanation,#review .line-picker{border-block-start:1px solid var(--pg-line);padding:6px 0}
    #review-more .tools{margin:0}
    #review .line-explanation summary,#review .line-picker summary{font-size:.76rem;padding:5px 0}
    #review .line-picker .check{margin:0;padding:3px 0}
    #review .line-explanation ul{padding-inline-start:18px;margin:3px 0}
    #review .line-explanation li{margin:4px 0;font-size:.77rem}
    #quick-fixes,#review-draft{min-width:0;margin:0;padding:0;border:0;background:transparent}
    #quick-fixes h3,#draft-preview-title{margin:0;font-size:.86rem}
    #quick-fixes p,#review #why-review,#review #limited-check{margin:3px 0 6px;color:var(--pg-muted);font-size:.76rem}
    #customer-group{margin:12px 0;text-align:center}
    #customer-group button{width:100%}
    #review #customer-group p{margin:6px 0 0;line-height:1.45}

    #review #action-panel{padding:0;margin:0;border:none}
    #review #action-panel fieldset{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0;padding:0;border:0}
    #review #action-panel legend{padding:0;margin-bottom:8px;color:var(--pg-muted);font-size:13px}
    #review .group-item{display:flex;align-items:center;gap:8px;flex-wrap:wrap;max-width:100%}
    #review .group-item .check{align-items:center;gap:6px;margin:0;padding:4px 8px;min-height:32px;border:1px solid var(--pg-input-line);cursor:pointer;font-size:12px;font-weight:600}
    #review .group-item input{width:16px;height:16px;margin:0}
    #review .group-item .check:has(:checked){background:var(--pg-tint);border-color:var(--pg-primary);color:var(--pg-primary)}
    #review .group-item .check:has(:focus-visible){outline:3px solid var(--pg-focus);outline-offset:2px}
    #review .group-item button{background:var(--pg-surface);color:var(--pg-primary);font-size:13px;padding:4px 8px}
    #review #strategy{font-size:13px}
    #review label:has(#strategy){margin:8px 0 4px}
    #review #panel-title{font-size:16px;margin:8px 0}
    #review .review-feedback{justify-content:space-between;margin:8px 0}
    #review .review-feedback [role=status]{min-width:0;font-size:14px;font-weight:600;color:var(--pg-primary)}
    #review #back-review{margin:0}
    .line-list{border-block:1px solid var(--pg-line)}
    .line-entry+.line-entry{border-top:1px solid var(--pg-line)}
    .line-entry:has(.line-toggle[aria-expanded=true]){background:color-mix(in srgb,var(--pg-tint) 48%,transparent)}
    #quick-fixes .line-toggle{width:100%;min-height:44px;display:flex;justify-content:space-between;align-items:center;gap:8px;border:0;border-radius:0;padding:8px 4px;text-align:left;background:transparent}
    #quick-fixes .line-toggle:hover{background:var(--pg-tint)}
    .line-toggle::after{content:'';flex:none;width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
    .line-toggle[aria-expanded=true]::after{transform:rotate(225deg)}
    .line-toggle-label{display:block;min-width:0}
    .line-caption{margin-bottom:2px;color:var(--pg-primary);background:var(--pg-tint)}
    .line-reason{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
    #review #preview-customer{min-height:40px}
    #review #customer-group{margin:10px 0}
    #review #change-preview{background:var(--pg-bg);border-radius:8px;font-size:14px;padding:12px;line-height:1.5}
    #review #change-summary{font-size:14px;line-height:1.5;margin:0 0 8px}
    #review .panel-actions{margin-top:12px;gap:8px}#review .panel-actions button{flex:1 1 auto}
    #review #action-panel p{font-size:.85rem;margin:4px 0 8px}
    .line-snippet{display:block;overflow-wrap:anywhere;white-space:pre-wrap;font-size:.84rem;font-weight:500}
    .line-toggle[aria-expanded=false] .line-snippet{display:-webkit-box;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical}
    .line-snippet mark{padding:0;color:var(--pg-ink);font-weight:650;background:transparent}
    .line-expanded{padding:0 5px 5px}
    .line-actions{display:flex;flex-wrap:wrap;gap:5px}
    .line-actions button{min-height:32px;padding:4px 8px;font-size:.79rem}
    #review #preview{margin-top:6px;padding:4px 8px;max-height:78px;font-size:.8rem;line-height:1.55}
    #review .confirmation{margin-top:8px;padding:6px 0;font-size:.82rem}
    #review .choices{margin:8px 0;gap:6px}
    #review .choices #edit-draft{flex:1 0 100%;margin:0}
    #review .choices button{flex:1 1 0;min-width:0;min-height:32px;padding:4px 8px;border-radius:8px;font-size:14px}
    #review #close-review{background:transparent;border-color:transparent;color:var(--pg-muted)}
    #review .review-header-actions{gap:4px}
    #review #review-more-toggle{margin-right:4px}
    #review #close-review::before{content:'';height:16px;border-left:1px solid var(--pg-line);position:relative;left:-12px}
    #review #continue:disabled{background:var(--pg-disabled-bg);border-color:var(--pg-line);color:var(--pg-disabled-ink);cursor:not-allowed}
    #review #continue:enabled{color:var(--pg-danger-ink);border-color:var(--pg-danger)}
    #review #continue:enabled:hover{background:var(--pg-danger-bg)}
    #review:not(:has(#preview-customer)) #mask-line:enabled{background:var(--pg-primary);color:var(--pg-on-primary)}
    #review:has(#accept-fix) #preview-customer{background:var(--pg-surface);color:var(--pg-primary)}
    #review #close-review:hover:not(:disabled),#review .line-actions button:not(.primary):hover:not(:disabled),#review .choices button:not(.primary):not(.danger):hover:not(:disabled){background:var(--pg-tint)}
    #review .line-actions button:disabled,#review .choices button:not(.primary):not(.danger):disabled{color:var(--pg-disabled-ink)}
    #review .tools{margin:0;gap:4px 8px}
    #review .tools button{flex:0 1 auto;min-height:32px;padding:4px 8px;border-color:transparent;background:transparent;color:var(--pg-primary);font-size:.8rem}
    #review .tools button:hover:not(:disabled){background:var(--pg-tint)}
    #review .tools button:disabled{color:var(--pg-disabled-ink)}
    #review #scan-diagnostics{margin-top:4px}
    @media(pointer:coarse){#review .tools button,#review .choices button,.line-actions button{min-height:44px}}
    @media(max-width:360px){.panel-actions button{width:100%}}
    @media(forced-colors:active){#review{border-color:CanvasText}.line-snippet mark{color:LinkText;text-decoration-color:LinkText}}`;
  const status = document.createElement('div'); status.id = 'status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  root.append(style,status);
  // Install capture in this task. Only mounting needs to wait for the body.
  let retryNeeded=false,initialFailed=false;
  const say = text => {
    status.textContent = text + (retryNeeded && enabled!==null ?
      ' Earlier submission held. Nothing was sent. Review your draft and submit again when ready.' : '');
  };
  function mount() {
    if(!accessLost && document.body && !host.isConnected)document.body.append(host);
  }
  if(document.body)mount();
  else {
    const attaching=new MutationObserver(()=>{
      if(!document.body)return;
      attaching.disconnect();
      mount();
    });
    attaching.observe(document,{childList:true,subtree:true});
  }
  const badge = globalThis.PrivacyGuardianBadge.create({root,host,adapters,open:openManual});
  const scanChannel=createScanChannel(()=>draft.pump());
  const draft=createDraftChecking();
  // One physical scan request plus one bounded foreground waiter. A timeout
  // does not free the physical slot: never pile work onto a stuck worker.
  function createScanChannel(idle) {
    let active=null,waiting=null;
    function settle(job,value,error) {
      if(job.done)return;
      job.done=true;clearTimeout(job.timer);
      const resolve=job.resolve,reject=job.reject;
      job.resolve=job.reject=job.guard=job.message=null;
      if(waiting===job)waiting=null;
      if(error)reject(error);else resolve(value);
    }
    function start(job) {
      if(job.done)return;
      if(!job.guard()){settle(job,null,new Error('scan_cancelled'));return;}
      active=job;job.guard=null;
      let task;try{task=chrome.runtime.sendMessage(job.message);}catch{task=Promise.reject(new Error('scan_unreachable'));}
      job.message=null;
      Promise.resolve(task).then(value=>settle(job,value),()=>settle(job,null,new Error('scan_unreachable'))).finally(()=>{
        if(active===job)active=null;
        const next=waiting;waiting=null;if(next)start(next);
        queueMicrotask(idle);
      });
    }
    return {busy:()=>!!active || !!waiting,
      cancel(requestId){
        if(waiting?.requestId===requestId)settle(waiting,null,new Error('scan_cancelled'));
        if(active?.requestId===requestId)settle(active,null,new Error('scan_cancelled'));
      },
      send(message,foreground,guard) {return new Promise((resolve,reject)=>{
        const job={message,guard,resolve,reject,done:false,requestId:message.request_id};
        job.timer=setTimeout(()=>settle(job,null,new Error('scan_timeout')),5000);
        if(!active)start(job);
        else if(!foreground)settle(job,null,new Error('scan_busy'));
        else {if(waiting)settle(waiting,null,new Error('scan_cancelled'));waiting=job;}
      });}
    };
  }
  function createDraftChecking() {
    let timer=null,revision=0,last=null,inflight=null,dirty=false,due=0,composing=false;
    const IDLE_MS=800;
    function eligible() {
      if(enabled!==true || pending || pageRetired || accessLost || !host.isConnected || !adapters.allowed() ||
        !configurationStamp || composing || mutedUntil && Date.parse(mutedUntil)>Date.now())return null;
      const field=adapters.editor(document.activeElement);
      if(!field || !adapters.capability(field)?.manual)return null;
      try {
        const snapshot=capture(field,null);
        return {field,snapshot,fingerprint:adapters.fingerprint(snapshot.serial)};
      } catch {return null;}
    }
    function stop(mark=true) {
      revision++;dirty=false;clearTimeout(timer);timer=null;last=null;
      if(mark)badge.stale();
    }
    function changed(mark=true) {
      revision++;dirty=true;clearTimeout(timer);timer=null;due=performance.now()+IDLE_MS;
      if(mark)badge.stale();
      if(eligible())timer=setTimeout(pump,IDLE_MS);
    }
    function sync() {
      const state=eligible();
      if(!state){if(last || dirty || inflight)stop();return;}
      if(last && last.field===state.field && last.fingerprint===state.fingerprint && last.stamp===configurationStamp)return;
      last={field:state.field,fingerprint:state.fingerprint,stamp:configurationStamp};changed(false);
    }
    async function pump() {
      clearTimeout(timer);timer=null;
      if(!dirty || inflight)return;
      let state=eligible();if(!state){stop();return;}
      const remaining=due-performance.now();if(remaining>0){timer=setTimeout(pump,remaining);return;}
      if(scanChannel.busy())return;
      dirty=false;
      const token=revision,field=state.field,fingerprint=state.fingerprint,stamp=configurationStamp;
      const requestId='draft-'+crypto.randomUUID();inflight={token};badge.checking(field);
      try {
        const request=scanChannel.send({type:'draftScan',request_id:requestId,text:adapters.read(state.snapshot),
          page_origin:location.origin,form_action_origin:state.snapshot.info.destination_origin},false,()=>token===revision && !!eligible());
        state=null;
        const result=await request;
        const current=eligible();
        if(token!==revision || !current || current.field!==field || current.fingerprint!==fingerprint || configurationStamp!==stamp)return;
        if(!result?.ok || result.request_id!==requestId || result.configuration_stamp!==stamp ||
          result.availability?.structured!=='available' || !Array.isArray(result.findings) ||
          !['hybrid','structured_only','javascript_fallback'].includes(result.mode))throw new Error('draft_scan_failed');
        actions.spans(adapters.read(current.snapshot),result.findings);
        badge.result(field,result,fingerprint);
      }catch {
        const current=eligible();
        if(token===revision && current?.field===field && current.fingerprint===fingerprint && configurationStamp===stamp)badge.failed(field);
      }finally{inflight=null;if(dirty)queueMicrotask(pump);}
    }
    document.addEventListener('input',event=>{
      if(event.target===host || host.contains(event.target))return;
      const field=adapters.editor(event.target);
      if(field){
        if(adapters.editor(document.activeElement)!==field){sync();return;}
        const state=eligible();last=state?{field:state.field,fingerprint:state.fingerprint,stamp:configurationStamp}:null;
        changed();
      }
    },true);
    document.addEventListener('focusin',event=>{if(event.target!==host && !host.contains(event.target))sync();},true);
    document.addEventListener('focusout',()=>queueMicrotask(sync),true);
    document.addEventListener('compositionstart',()=>{composing=true;stop();},true);
    document.addEventListener('compositionend',()=>{composing=false;queueMicrotask(()=>{last=null;sync();});},true);
    new MutationObserver(records=>{
      if(records.every(r=>r.target===host || host.contains(r.target)))return;
      sync();
    }).observe(document,{childList:true,subtree:true,attributes:true,characterData:true});
    window.addEventListener('popstate',()=>{stop();sync();});window.addEventListener('hashchange',()=>{stop();sync();});
    return {sync,pump,pause:stop};
  }
  const element = (tag, text, id) => {
    const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (id) node.id = id; return node;
  };
  function finish(message, restore = true, action = null) {
    const old = pending; pending = null; permit = null;
    if (old) {
      scanChannel.cancel(old.requestId);
      if (action && old.intent !== 'manual' && old.hadReview && old.eventMeta?.event_storage_enabled) {
        const metadata = old.eventMeta;
        const event = {event_id:old.eventId,event_epoch:metadata.event_epoch,risk_level:metadata.risk_level,
          category_counts:metadata.category_counts,action_taken:action,processing_ms:metadata.processing_ms};
        chrome.runtime.sendMessage({type:'decisionEvent',event}).then(reply => {
          if (!reply?.ok && !pending) say((message || status.textContent)+' Optional summary was not saved; core decision is unchanged.');
        }).catch(() => { if (!pending) say('Optional summary was not saved. Your core decision is unchanged.'); });
      }
      clearInterval(old.timer);
      // Cancelling settles the local waiter. The physical Chrome request
      // retains its slot until it completes, so stale work cannot pile up.
      const restoreDraftFocus = !old.dialog || old.dialog.contains(root.activeElement);
      clearCopy(old);old.dialog?.close(); old.dialog?.remove();
      delete host.dataset.reviewOpen;
      if (restore && restoreDraftFocus && old.field?.isConnected) old.field.focus({preventScroll:true});
      // One bounded undo and preview, released with all decision content.
      for (const key of ['snapshot', 'text', 'dialog', 'field', 'submitter', 'form', 'result', 'undo', 'plan', 'template', 'quickCopy', 'selected','eventMeta']) old[key] = null;
    }
    if (message) say(message);
    badge.position();
    draft.sync();
  }
  const capture = (form, submitter) => adapters.capture(form, submitter);
  function unchanged(d) {
    if (!d?.snapshot || !host.isConnected) return false;
    try {
      const now = capture(d.form, d.submitter);
      return now.field === d.field && now.serial === d.snapshot.serial && now.controls.length === d.snapshot.controls.length &&
        now.controls.every((c, i) => c === d.snapshot.controls[i]);
    } catch { return false; }
  }
  function invalidate() {
    if (pending && !pending.writing && !unchanged(pending)) {decisionInvalidated=true;finish('The form changed. Nothing was sent. Check your text and submit again for a fresh scan.');}
  }
  document.addEventListener('input', invalidate, true); document.addEventListener('change', invalidate, true);
  document.addEventListener('focusin',event=>{
    if(pending?.intent==='manual' && adapters.editor(event.target) && adapters.editor(event.target)!==pending.field)finish(null,false);
  },true);
  new MutationObserver(invalidate).observe(document, {childList: true, subtree: true, attributes: true, characterData:true});
  window.addEventListener('popstate',invalidate); window.addEventListener('hashchange',invalidate);
  document.addEventListener('compositionstart',event=>{adapters.composition(event,true);invalidate();},true);
  document.addEventListener('compositionend',event=>adapters.composition(event,false),true);
  async function freshDecision(d) {
    let timer;
    try {
      const state = await Promise.race([chrome.runtime.sendMessage({type:'authorise',configuration_stamp:d.configurationStamp}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error()),5000);})]);
      if (pending !== d) return false;
      if (!state?.ok || state.configuration_stamp !== d.configurationStamp) {
        const code=['forbidden_extension_context','invalid_message','extension_operation_failed','extension_storage_unavailable','extension_assets_unavailable'].includes(state?.error)?state.error:
          state?.enabled===false?'protection_off':state?.configuration_stamp!==d.configurationStamp?'configuration_changed':'authorisation_rejected';
        finish(`One-time authorisation was refused [${code}]. Nothing was sent or changed. Check protection/settings and refresh this page if its extension context is stale; then submit for a fresh scan.`); return false;
      }
      if (!unchanged(d)) { invalidate(); return false; }
      return true;
    } catch {
      if (pending === d) finish('One-time authorisation could not reach the extension [authorisation_unavailable]. Nothing was sent or changed. Preserve your text, reopen or reload the extension/page, then submit for a fresh scan.');
      return false;
    } finally {clearTimeout(timer);}
  }
  async function resume(d, withoutScan = false) {
    if(d.intent==='manual')return; // Manual checking can never mint a submit permit.
    if (d.authorising || d.applying) return;
    const failedPermission = withoutScan && d.failed && d.confirmed && !d.result;
    if (pending !== d || !unchanged(d) || !d.result && !failedPermission || d.busy || !d.snapshot.info.supported_destination) {
      invalidate(); return;
    }
    const reviewedResult=d.result, reviewedRequest=d.requestId;
    const handoffContext=withoutScan?'Scan failed; risk unknown. ':reviewedResult?modeText(reviewedResult,false)+' '+(!reviewedResult.risk.review_recommended?'No automatic review recommended. ':''):'';
    d.authorising = true;
    if (d.dialog) render(d,'cancel');
    if (!await freshDecision(d)) return;
    if (pending !== d || !unchanged(d)) { invalidate(); return; }
    if (d.busy || d.applying || d.result!==reviewedResult || d.requestId!==reviewedRequest || withoutScan && !(d.failed && d.confirmed && !d.result)) {
      d.authorising=false;render(d);return;
    }
    if (withoutScan) {
      lastScanMode='Scan failed; risk unknown. One submission was explicitly authorised without a completed scan.';
      say(lastScanMode);
    }
    // End modality before dispatch, retaining the complete decision until its
    // exact private replay is consumed. Never retry a replay automatically.
    clearCopy(d);d.dialog?.close();d.dialog?.remove();d.dialog=null;delete host.dataset.reviewOpen;
    if(!unchanged(d)){invalidate();return;}
    permit = d;d.replayConsumed=false;
    let receipt=null,failed=false;
    try { receipt=adapters.replay(d); }
    catch {failed=true;}
    finally {
      if (pending === d) finish(receipt?.invalid?'Native validation prevented submission. Check the form inputs and try Send again for a fresh scan.':
        failed?'The authorised submission could not be dispatched. Your text is preserved. Return to the editor and try Send again for a fresh scan.':
        'The website submission route did not consume this one-time authorisation. Your text is preserved. Return to the editor and try Send again for a fresh scan.',true);
      else if(failed)say(handoffContext+'A replay error occurred after authorisation. Delivery is not confirmed. Check the chat before trying again; use a fresh submission if it remains unsent.');
      else if(d.replayConsumed)say(handoffContext+'One authorised submission was handed to the website. Check the chat for delivery. If it remains unsent, return to the editor and use Send again for a fresh review.');
      permit = null;
    }
  }
  function modeText(result, includeConfiguration = true) {
    let mode;
    if (result.mode === 'hybrid') mode = 'Hybrid check complete. Local rules and a language model looked for sensitive details. Names and places can be mistaken.';
    else if (result.mode === 'structured_only') mode = `Structured-only. Local helper structured scan completed. NER ${result.ner.status} (${result.ner.reason.replaceAll('_', ' ')}); contextual entities were not checked. ${result.ner.status==='disabled'?'Enable contextual checks in Settings if wanted.':'Retry checking; after a model timeout, stop and restart the helper. Recovery is not automatic.'}`;
    else mode = `JavaScript fallback — Degraded mode: JavaScript structured scan completed (${result.reason.replaceAll('_', ' ')}). Helper scanning unavailable; ${result.ner.status==='disabled'?'NER is disabled by preference; ':''}contextual entities were not checked.`;
    return mode+(includeConfiguration?' '+configurationText(result.configuration_source):'');
  }
  function fallbackReason(result) {
    return ({helper_unavailable:'The local helper could not be reached.',helper_timeout:'The local helper did not reply in time.',
      helper_not_ready:'The local helper was not ready to scan.',helper_rejected_request:'The local helper rejected this request.',
      helper_unauthorised:'The helper rejected authentication. Check the existing pairing in Setup; keep saved settings.',
      helper_forbidden_context:'The helper rejected this extension context. Check that the existing pairing matches this extension ID.',
      configuration_unavailable:'The helper configuration is unavailable. Cached extension rules were used; check the helper/database and retry.',
      invalid_response:'The helper reply could not be validated.',request_too_large:'This request exceeded the helper payload limit.'})[result.reason] ||
      'The Python scan could not be used.';
  }
  function button(d, id, label, run, disabled = false) {
    const node = element('button', label, id); node.type = 'button';
    if (['reduce','apply-changes','preview-changes','reveal-reduced-copy','copy-masked-draft','accept-fix'].includes(id) || id.startsWith('mask-f')) node.className='primary';
    if (id==='continue') node.className='danger';
    if (id==='undo') node.hidden=!d.undo;
    if(['details','integrity','reduce'].includes(id)){
      node.setAttribute('aria-expanded',String(d.panel===({details:'details',integrity:'integrity',reduce:'reduce'}[id])));
      node.setAttribute('aria-controls','action-panel');
    }
    const canInterrupt = ['close-review','integrity','review-settings'].includes(id);
    node.disabled = disabled || !!(d.applying || d.authorising) && !canInterrupt;
    node.addEventListener('click', event => {
      if (!event.isTrusted || pending !== d) return;
      if ((d.applying || d.authorising) && !canInterrupt) return;
      if (!unchanged(d)) { invalidate(); return; }
      run(node);
    });
    return node;
  }
  function panel(d, name) {
    d.confirmed = false;
    d.panel = name; d.plan = null; d.template = null; d.quickCopy = null; d.menuOpen=false;
    render(d, name === 'reduce' ? 'select-f1' : 'panel-title');
  }
  function clearCopy(d) {
    const field=d.dialog?.querySelector('#reduced-copy-text');
    if(field){field.value='';field.textContent='';}
  }
  async function revealCopy(d,container) {
    if(d.busy || d.applying || d.authorising || !d.plan)return;
    d.applying=true;
    if(!await freshDecision(d))return;
    if(pending!==d || !unchanged(d)) {invalidate();return;}
    d.applying=false;
    if(!d.plan || d.panel!=='reduce' || !container.isConnected)return;
    clearCopy(d);container.replaceChildren();
    if(d.plan.text==='') {
      const back=button(d,'return-to-paste','Return to Editing to Clear Draft',()=>
        finish('Clear the website draft, then open the badge to check again. Nothing was sent.',true,'cancel'));
      container.append(element('p','The reduced draft is empty. Return to editing and clear the draft.', 'empty-reduced-copy'),back);
      back.focus();return;
    }
    const label=element('label','Reduced text for manual copy'),field=element('textarea',undefined,'reduced-copy-text');
    field.readOnly=true;field.rows=6;field.value=d.plan.text;
    field.setAttribute('aria-describedby','copy-instructions');label.append(field);
    container.append(label,element('p','Select all text in this field and press Ctrl+C (or Command+C). Then return to editing, select your website draft and paste. Check the actual edited draft again before sending. Unselected sensitive text is included. Copying does not change, rescan or send your website draft.','copy-instructions'),
      button(d,'select-reduced-text','Select Reduced Text',()=>{field.focus();field.select();}),
      button(d,'return-to-paste','Return to Editing to Paste',()=>finish('Paste the reduced text into your draft, then open the badge to check again. Nothing was sent.',true,'cancel')));
    field.focus();field.select();
  }
  async function applyText(d, text, undo, inline = null, kept = 0) {
    if (d.applying || d.busy || d.authorising) return;
    d.editScroll=d.dialog?.scrollTop ?? 0;
    d.applying = true;
    render(d,'cancel');
    if (!await freshDecision(d)) return;
    if (pending !== d || !unchanged(d)) { invalidate(); return; }
    if(d.snapshot.writable===false && !inline){finish('Direct replacement is unavailable. Use Reduce Risk and the manual copy option. Nothing was changed.');return;}
    const originalSnapshot=d.snapshot;
    const previous = {text: d.text, kept:d.kept || 0, ...adapters.selection(d.snapshot)};
    const only=d.result?.findings.length===1 && d.result.findings[0];
    if(!undo && only && Array.from(text).slice(only.start,only.end).join('')==='•'.repeat(only.end-only.start))
      previous.maskRange={start:only.start,end:only.end,code:isLoginCode(d,only)};
    if (inline) {
      previous.inline = {
        start: inline.start, end: inline.start + Array.from(inline.replacement).length,
        replacement: Array.from(d.text).slice(inline.start, inline.end).join(''),
      };
    }
    try {
      d.writing = true;
      if (inline) {
        if (!adapters.replaceInline(originalSnapshot, d.text, inline, () => pending === d && unchanged(d))) throw new Error();
      } else adapters.write(d.snapshot, text);
    } catch {
      if (inline && pending === d && unchanged(d)) {
        d.applying = false;
        d.inlineDenied = true;
        d.quickMessage = 'This editor declined the change. Choose a template to copy the edited draft.';
        d.panel=null;
        render(d,'mask-line');
      } else finish('This editor could not confirm the replacement. Check your current draft.');
      return;
    } finally {
      d.writing = false;
    }
    try {
      d.snapshot = capture(d.form, d.submitter);
      if(d.snapshot.field!==d.field || !inline && d.snapshot.writable===false || adapters.read(d.snapshot)!==text)throw new Error();
    } catch {
      if (!inline) {
        adapters.rollback(originalSnapshot,text,previous.text);
        adapters.restore(originalSnapshot,previous);
      }
      finish('The editor changed during replacement. Check your current draft before trying again.');return;
    }
    d.undo = undo ? null : previous;
    d.text = adapters.read(d.snapshot);
    if (!inline) adapters.restore(d.snapshot, undo || previous);
    d.kept = undo ? undo.kept : kept;
    d.quickMessage = undo ? 'Edit undone.' : kept ? kept+' kept unchanged.' : 'Draft updated.';
    d.result = null; d.plan = null; d.selected = new Set(); d.panel = null; d.confirmed = false; d.manual = true;
    d.applying = false;
    if (!inline) d.field.dispatchEvent(new Event('input', {bubbles: true}));
    // A page input listener may have synchronously altered the field/form.
    if (pending!==d || !unchanged(d)) {
      const reverted=adapters.rollback(originalSnapshot,text,previous.text);
      if(reverted){adapters.restore(originalSnapshot,previous);originalSnapshot.field.dispatchEvent(new Event('input',{bubbles:true}));}
      if(pending===d)finish('The editor changed during replacement. The change was aborted. Check your current draft before trying again.');
      return;
    }
    scan(d, true);
  }
  function undoEdit(d) {
    const undo = d.undo;
    if (undo) applyText(d, undo.text, undo, undo.inline);
  }
  async function copyReducedDraft(d, text) {
    await navigator.clipboard.writeText(text);
    if (pending !== d) return;
    const field = d.field;
    finish('Edited draft copied. Paste it into your draft.',true,'cancel');
    if (!field?.isConnected || document.activeElement !== field) return;
    badge.copied(field);
    if (!field.isContentEditable) return;
    const selection = document.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(field);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  async function copyTemplate(d, plan) {
    d.applying = true;
    if (!await freshDecision(d)) return;
    if (plan.text) {
      try { await copyReducedDraft(d, plan.text); return; }
      catch { if (pending !== d) return; }
    }
    d.applying = false;
    d.quickCopy = plan.text;
    render(d,plan.text?'reduced-copy-text':'return-to-paste');
    root.getElementById('reduced-copy-text')?.select();
  }
  const templates = [['mask','Hide'],['placeholder','Use labels'],['remove','Remove']];
  function affectedLines(chars, findings) {
    const rows=[];
    let start=0;
    for (let i=0;i<chars.length;i++) {
      if (chars[i]!=='\r' && chars[i]!=='\n') continue;
      rows.push({start,end:i});
      if (chars[i]==='\r' && chars[i+1]==='\n') i++;
      start=i+1;
    }
    rows.push({start,end:chars.length});
    const groups=[];
    let row=0;
    for (const finding of findings) {
      while (rows[row].end<finding.start) row++;
      const first=row;
      while (rows[row].end<finding.end) row++;
      const previous=groups.at(-1);
      if (previous && previous.last>=first) {
        previous.last=row;
        previous.end=rows[row].end;
        previous.findings.push(finding);
      } else {
        groups.push({first,last:row,start:rows[first].start,end:rows[row].end,findings:[finding]});
      }
    }
    return groups;
  }
  function templateRange(findings, strategy) {
    const start=findings[0].start, end=findings.at(-1).end;
    const deletesRange=strategy==='remove' && findings.reduce((sum,f)=>sum+f.end-f.start,0)===end-start;
    return {start,end,replacement:deletesRange?'':undefined};
  }
  function canEditTemplate(d, range) {
    return d.snapshot.writable !== false || !d.inlineDenied && adapters.canReplaceInline(d.snapshot,d.text,range);
  }
  function editWarning(error) {
    return error.message==='unverified_edit' ?
      'Could not verify removal. Check for repeated values or partial matches. Edit manually and check again.' :
      'Check your selections and the 10,000 character limit. Nothing was changed.';
  }
  function selectTemplate(d, findings, strategy) {
    d.confirmed = false;
    d.template = null;
    d.quickMessage = null;
    try {
      const plan = actions.prepareEdits(d.text, d.result.findings, findings.map(f => f.finding_id), strategy);
      d.template = {strategy, plan};
    } catch (error) {
      d.quickMessage = editWarning(error);
    }
    render(d,d.template?'accept-fix':strategy+'-line');
  }
  function acceptTemplate(d, findings, selection) {
    if (d.template !== selection) return;
    const {strategy,plan}=selection;
    d.template=null;
    const range=templateRange(findings,strategy);
    if (!canEditTemplate(d,range)) { copyTemplate(d,plan); return; }
    const kept=d.result.findings.length-plan.changes.length;
    if (d.snapshot.writable!==false) { applyText(d,plan.text,null,null,kept); return; }
    // A single rich-text transaction may include gaps within the same text node.
    // Keep the unchanged suffix outside the replacement and preserve all gaps inside it.
    const edited=Array.from(plan.text), suffixLength=Array.from(d.text).length-range.end;
    range.replacement=edited.slice(range.start,edited.length-suffixLength).join('');
    applyText(d,plan.text,null,range,kept);
  }
  function lineSuggestion(d, chars, line, findings) {
    const expanded=d.reviewLine===line.first;
    const selection=expanded ? d.template : null;
    const id='finding-line-'+(line.first+1);
    const entry=element('div');
    entry.className='line-entry';
    const toggle=button(d,id,undefined,()=>{
      d.reviewLine=expanded ? null : line.first;
      d.lineItems=null;
      d.template=null;
      render(d,id);
    });
    toggle.className='line-toggle';
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.setAttribute('aria-controls',id+'-options');
    const label=element('span');
    label.className='line-toggle-label';
    const lineLabel=line.first===line.last?'Line '+(line.first+1):`Lines ${line.first+1}–${line.last+1}`;
    const categories=[...new Set(line.findings.map(f=>findingName(f)))];
    const caption=element('span',selection?lineLabel+' · Preview':lineLabel+' · '+categories.join(', '));
    caption.className='line-caption';
    const snippet=element('span',undefined,expanded?'review-line-text':undefined);
    snippet.className='line-snippet';
    snippet.toggleAttribute('data-preview',!!selection);
    const chosen=expanded && d.lineItems ? line.findings.filter(f=>d.lineItems.has(f.finding_id)) : line.findings;
    const replacements=new Map(selection?.plan.changes.map(c=>[c.finding_id,c.replacement]));
    let offset=line.start;
    line.findings.forEach(finding=>{
      snippet.append(document.createTextNode(chars.slice(offset,finding.start).join('')));
      const replacement=replacements.get(finding.finding_id) ?? maskedPreview(finding);
      if (replacement) snippet.append(element('mark',replacement));
      offset=finding.end;
    });
    snippet.append(document.createTextNode(chars.slice(offset,line.end).join('')));
    if (selection && !snippet.textContent) snippet.textContent='This line would be empty.';
    label.append(caption,snippet);toggle.append(label);
    if (!selection) {
      const reason = element('span',[...new Set(line.findings.map(f=>findingReason(f,d.result)))].join(' '),id+'-reason');
      reason.className='line-reason';
      caption.id=id+'-caption';
      snippet.id=id+'-snippet';
      toggle.setAttribute('aria-labelledby',caption.id+' '+snippet.id);
      toggle.setAttribute('aria-describedby',reason.id);
      label.append(reason);
    }
    const body=element('div',undefined,id+'-options');
    body.className='line-expanded';
    body.hidden=!expanded;
    entry.append(toggle,body);
    if (!expanded) return entry;
    const controls=element('div');
    controls.className='line-actions';
    body.append(controls);
    if (selection) {
      const direct=canEditTemplate(d,templateRange(chosen,selection.strategy));
      const accept=button(d,'accept-fix',direct?'Update draft':selection.plan.text?'Copy edited draft':'Back to draft',
        ()=>acceptTemplate(d,chosen,selection));
      accept.setAttribute('aria-describedby','review-line-text');
      controls.append(accept,button(d,'dismiss-fix','Dismiss',()=>{
        d.template=null;
        render(d,selection.strategy+'-line');
      }));
      const left=findings.length-chosen.length;
      body.append(element('p',direct?'This edits your draft without sending it.':
        'Paste the edited draft back into the editor and check again.'));
      if (left) body.append(element('p',`${left} unselected ${left===1?'item stays':'items stay'} in the draft, even where labels appear here.`));
    } else {
      for (const [id,label] of templates)
        controls.append(button(d,id+'-line',label,()=>selectTemplate(d,chosen,id),!chosen.length));
      const reasons=element('details');
      reasons.className='line-explanation';
      const list=element('ul');
      list.append(element('li','Hide replaces text with dots.'),element('li','Labels replace text with its category.'),element('li','Remove deletes the selected text.'));
      reasons.append(element('summary','How do these edits work?'),list);
      body.append(reasons);
      if (line.findings.length>1) {
        const picker=element('details');
        picker.className='line-picker';
        picker.open=!!d.lineItems;
        picker.append(element('summary','Choose items'));
        line.findings.forEach((f,i)=>{
          const label=element('label'), id='line-select-'+f.finding_id;
          const check=element('input',undefined,id);
          check.type='checkbox';check.checked=chosen.includes(f);label.className='check';
          label.append(check,` ${i+1}. ${findingName(f)}`);picker.append(label);
          check.addEventListener('change',event=>{
            if (!event.isTrusted || pending!==d || d.busy || d.applying || d.authorising) return;
            if (!unchanged(d)) { invalidate(); return; }
            d.lineItems ??= new Set(line.findings.map(item=>item.finding_id));
            if (check.checked) d.lineItems.add(f.finding_id);
            else d.lineItems.delete(f.finding_id);
            render(d,id);
          });
        });
        body.append(picker);
      }
    }
    return entry;
  }
  function lineSuggestions(d, section, findings) {
    const chars=Array.from(d.text), lines=affectedLines(chars,findings);
    const list=element('div');
    list.className='line-list';
    for (const line of lines) list.append(lineSuggestion(d,chars,line,findings));
    section.append(list);
  }
  // Use the verified plan's replacement, never the original value. Bound surrounding text.
  function editSnippet(text,start,end) {
    const chars=Array.from(text);
    const before=chars.slice(Math.max(0,start-48),start).join('').split(/[\r\n]/).at(-1);
    const after=chars.slice(end,end+48).join('').split(/[\r\n]/)[0];
    const line=element('div');
    line.className='line-snippet';
    line.append((start>Array.from(before).length?'…':'')+before,element('mark',chars.slice(start,end).join('')),
      after+(end+Array.from(after).length<chars.length?'…':''));
    return line;
  }
  function firstPreview(d,findings) {
    const [f]=findings;
    let plan;
    try { plan=actions.prepareEdits(d.text,findings,[f.finding_id],'mask'); }
    catch { return null; } // Keep the normal editor and its visible refusal path.
    const block=element('div');
    if(!d.otherOptions) {
      const card=element('div');
      card.className='suggestion';
      card.append(element('h3','Suggested edit'),editSnippet(plan.text,f.start,f.end));
      const direct=canEditTemplate(d,templateRange(findings,'mask'));
      const label=direct?'Hide '+reviewCopy(d).noun+' in draft':'Copy edited draft';
      const hide=button(d,'quick-hide',label,node=>{
        if(!node.isConnected || d.result?.findings!==findings || d.busy) return;
        d.confirmed=false;
        if(!direct) { copyTemplate(d,plan);return; }
        if(!canEditTemplate(d,templateRange(findings,'mask'))) {
          d.inlineDenied=true;d.quickMessage='This editor needs a manual copy.';render(d);return;
        }
        d.template={strategy:'mask',plan};
        acceptTemplate(d,findings,d.template);
      });
      hide.className='primary';
      block.append(card,hide);
      if(!direct) block.append(element('p','Paste it back into your draft to replace the original.'));
      block.append(button(d,'edit-draft','Back to editing',()=>finish(null,true,'cancel')));
    }
    const toggle=button(d,'other-options',d.otherOptions?'Back to suggestion':'Other options',()=>{
      d.otherOptions=!d.otherOptions;
      d.confirmed=false;d.template=null;d.lineItems=null;
      d.reviewLine=d.otherOptions?affectedLines(Array.from(d.text),findings)[0].first:null;
      render(d,d.otherOptions?'other-options':'quick-hide');
    });
    toggle.setAttribute('aria-expanded',String(!!d.otherOptions));
    block.append(toggle);
    return block;
  }
  function quickFixes(d) {
    const findings = d.result?.findings ?? [];
    if (d.panel || !findings.length && !d.undo && !d.quickMessage) return null;
    const section = element('section', undefined, 'quick-fixes');
    section.setAttribute('aria-label','Reduce risk');
    if (d.quickMessage || d.undo) {
      const showEdit=d.result && !findings.length && d.undo && d.quickMessage==='Draft updated.';
      const message = element('div', showEdit ? 'Undo your last change' : d.quickMessage ?? 'Draft updated.');
      message.setAttribute('role','status');
      const feedback=element('div');
      feedback.className='review-feedback';
      feedback.append(message);
      if (d.undo && !d.busy) feedback.append(button(d,'undo-quick','Undo',()=>undoEdit(d)));
      if(showEdit && d.undo.maskRange) {
        feedback.classList.add('suggestion');
        const {start,end}=d.undo.maskRange;
        message.replaceChildren(editSnippet(d.text,start,end));
      }
      section.append(feedback);
    }
    if (d.quickCopy != null) {
      if (!d.quickCopy) {
        section.append(element('p','The edited draft is empty. Return to your draft to clear it.'),
          button(d,'return-to-paste','Back to draft',()=>finish(null,true,'cancel')));
        return section;
      }
      const field = element('textarea',undefined,'reduced-copy-text');
      field.value = d.quickCopy;
      field.readOnly = true;
      field.rows = 4;
      field.setAttribute('aria-label','Edited draft');
      const status = element('p','Copy the selected text, then paste it into your draft.');
      status.setAttribute('role','status');
      section.append(element('h3','Edited draft'),status,field, button(d,'copy-masked-draft','Copy draft',async () => {
        d.applying=true;
        if(!await freshDecision(d))return;
        try {
          await copyReducedDraft(d, d.quickCopy);
        } catch {
          if (pending !== d) return;
          d.applying=false;
          status.textContent = 'Press Ctrl+C or Command+C to copy the selected text.';
          field.focus();
          field.select();
        }
      }),button(d,'return-to-paste','Back to draft',() => finish('Paste the edited text into your draft.',true,'cancel')));
    } else if (findings.length) {
      if (findings.length===1 && !d.busy && !d.applying && !d.authorising && !d.inlineDenied) {
        const suggestion=firstPreview(d,findings);
        if(suggestion) {
          section.append(suggestion);
          if(!d.otherOptions) return section;
        }
      }
      const ids = actions.customerItems(findings);
      if (ids.length > 1) {
        const group = element('div',undefined,'customer-group');
        const preview = button(d,'preview-customer','Preview hiding '+ids.length+' details',() => {
          d.selected = new Set(ids);
          d.strategy = 'mask';
          d.panel = 'reduce';
          d.template = null;
          d.menuOpen = false;
          d.confirmed = false;
          try { d.plan = actions.prepareEdits(d.text, findings, ids, d.strategy); }
          catch (error) {
            d.plan=null;d.panel=null;d.quickMessage=editWarning(error);render(d,'cancel');return;
          }
          render(d,'change-summary');
        },d.busy);
        preview.className = 'primary';
        group.append(preview);
        section.append(group);
      }
      lineSuggestions(d,section,findings);
    }
    return section;
  }
  function render(d, focusId = 'cancel') {
    if (pending !== d) return;
    let dialog = d.dialog;
    const keepReviewFocus = !dialog || dialog.contains(root.activeElement);
    if (!dialog) {
      dialog = element('dialog', undefined, 'review'); d.dialog = dialog;
      dialog.setAttribute('aria-labelledby', 'review-title'); dialog.setAttribute('aria-describedby', 'review-summary');
      dialog.popover='manual';
      dialog.addEventListener('cancel', event => { event.preventDefault(); cancel(); });
      dialog.addEventListener('keydown',event=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();event.stopPropagation();cancel();}});
      root.append(dialog); dialog.show(); dialog.showPopover();
      host.dataset.reviewOpen='true';
    }
    const cancel = () => finish('Review closed. Your current draft is unchanged.',true,'cancel');
    d.hadReview = true;
    const checkingOnly=d.intent==='manual';
    const header=element('div');header.className='review-heading';
    const title = element('h2', undefined, 'review-title');
    title.append(badge.logo('pg-review-mark'), element('span', 'Privacy Review'));
    const headerActions=element('div');headerActions.className='review-header-actions';
    const settings=button(d,'review-settings','⚙',()=>{
      chrome.runtime.sendMessage({type:'openReviewSettings'}).then(reply=>{
        if (reply?.ok!==true) throw Error();
      }).catch(()=>{if (pending===d) {
        d.quickMessage='Open Settings from the Privacy Guardian toolbar.';
        render(d,'review-settings');
      }});
    });
    settings.className='review-icon';settings.title='Settings';settings.setAttribute('aria-label','Settings');
    const more=button(d,'review-more-toggle','⋯',()=>{d.menuOpen=!d.menuOpen;render(d,'review-more-toggle');});
    more.className='review-icon';more.title='More actions';more.setAttribute('aria-label','More actions');
    more.setAttribute('aria-expanded',String(!!d.menuOpen));more.setAttribute('aria-controls','review-more');
    const close=button(d,'close-review',undefined,cancel);
    close.append(element('span','Close','cancel'));
    close.setAttribute('aria-label','Close Privacy Review and return to editing');
    headerActions.append(settings,more,close);header.append(title,headerActions);
    clearCopy(d);dialog.replaceChildren(header);
    const menu=element('div',undefined,'review-more');menu.hidden=!d.menuOpen;dialog.append(menu);
    const result = d.result;
    const statusRow=element('div',undefined,'review-summary');
    const summary=element('div');
    summary.className='notice';
    summary.dataset.tone=d.failed?'error':'';
    const ready=result && !d.busy && !d.applying && !d.authorising;
    const state=element('div',d.applying?'Updating draft…':d.authorising?'Checking your choice…':
      ready ? checkingOnly?'Manual check':d.undo?'Not sent':'Sending paused' :
      d.busy?'Checking your draft…':d.unchecked?'Ready to check':'Check failed · risk unknown');
    state.setAttribute('role','status');
    summary.append(state);
    statusRow.append(summary);dialog.append(statusRow);
    dialog.setAttribute('aria-describedby','review-summary');
    if (ready) {
      const rating=ui.reviewRating(result,d.kept);
      const copy=reviewCopy(d);
      const details=element('div',undefined,'rating-details');
      details.hidden=true;
      details.append(element('p',copy.why));
      if(result.skipped?.length) {
        const disabled=result.skipped.map(k=>({identity:'ID numbers',passport:'passport numbers'})[k] || categoryName(k));
        details.append(element('p','Checks off for '+disabled.join(', ')+'.','disabled-checks'));
      }
      const level=button(d,'risk-badge',rating.label,node=>{
        details.hidden=!details.hidden;
        node.setAttribute('aria-expanded',String(!details.hidden));
        badge.position(d.field);
      });
      level.dataset.level=rating.tone;
      level.title='Why this rating?';
      level.setAttribute('aria-expanded','false');
      level.setAttribute('aria-controls',details.id);
      summary.append(level);
      statusRow.append(details);
      if(!d.panel) {
        const heading=element('h3',copy.heading,'review-headline');
        const hint=element('p',copy.hint,'pause-reason');
        statusRow.append(heading,hint);
      }
    }
    const quick=quickFixes(d);
    if (quick) dialog.append(quick);
    const compact=!!quick?.querySelector('#other-options') && !d.otherOptions && !d.panel;
    const workspace=element('div',undefined,'review-workspace');
    if(d.blockedReason)dialog.append(element('p',d.blockedReason,'manual-unavailable'));
    const info = d.snapshot.info;
    const diagnostics=element('details',undefined,'scan-diagnostics');diagnostics.append(element('summary','Checked draft'));
    if(checkingOnly) {
      const capability=adapters.capability(d.field);
      const placement=capability?.automatic?diagnostics:statusRow;
      placement.append(element('p',capability?.reason || 'Automatic submission protection unavailable.','editor-coverage'));
    }
    diagnostics.append(element('p',result?result.mode==='hybrid'?'Hybrid · local rules, an English model and some Malay support phrases. Coverage varies by language.':result.mode==='structured_only'?
      'Structured-only · contextual names and places were not checked.':
      'JavaScript fallback · structured rules only. '+fallbackReason(result)+' Contextual names and places were not checked.':
      d.failed?'No completed scan. You can retry or return to editing.':d.unchecked?'Not checked yet. Choose Check this text.':'Local scan in progress.','mode-summary'));
    diagnostics.append(element('p',`Website: ${info.origin || 'Unavailable'} · Destination: ${info.destination_origin || 'Unavailable; a send button does not identify the recipient'}.`,'destination-summary'));
    const risk = element('p', d.applying ? 'Checking configuration before applying the confirmed edit. Nothing has been sent.' :
      d.authorising ? 'Checking the currently reviewed submission. Nothing has been sent.' : result ? `Provisional risk: ${result.risk.score}/100 — ${result.risk.level}. Review threshold: ${result.risk.review_threshold}. Nothing has been sent.` :
      d.busy ? 'Rescanning the actual field text. Nothing has been sent.' : d.unchecked?'This text has not been scanned. No score is available.':'Scan failed. Scanning did not complete. Risk is unknown; nothing has been sent.', 'risk');
    diagnostics.append(risk);
    dialog.setAttribute('aria-busy', String(d.busy));
    diagnostics.append(element('p', result ? modeText(result) : d.failed ?
      'Scanning did not complete. No clean result or risk score is available. Earlier findings and confirmations cannot authorise this text.' :
      'Awaiting a completed local scan. Earlier results and Continue confirmations are invalid.', 'mode'));
    if (d.failed) dialog.append(element('p','Try again or return to editing. Nothing was sent.', 'failure-warning'));

    if (result) {
      const draft=element('div',undefined,'review-draft');
      draft.hidden=!!d.panel || d.quickCopy!=null;
      draft.append(element('h3','Checked draft','draft-preview-title'));
      const categories=[...new Set(result.findings.map(f=>findingName(f)))];
      const why=categories.length ? categories.join(', ')+'.' : checkingOnly ? 'Checked on this device.' : 'Sending is paused.';
      draft.append(element('p',why,'why-review'));
      if (result.mode!=='hybrid') statusRow.append(element('p',
        'Limited check. Names, organisations and places weren’t checked.','limited-check'));
      else if (result.skipped?.some(k=>k!=='identity' && k!=='passport'))
        statusRow.append(element('p','Some checks are off. Open the badge for details.','limited-check'));
      diagnostics.append(element('p',ui.reviewGuidance(result.risk,checkingOnly,d.manual,info.supported_destination)));
      const preview = element('div', undefined, 'preview'), chars = Array.from(d.text);
      let end = 0;
      for (const f of result.findings) {
        preview.append(document.createTextNode(chars.slice(end, f.start).join('')));
        const mark = element('mark', maskedPreview(f));
        Object.assign(mark.dataset, {start: String(f.start), end: String(f.end), utf16Start: String(chars.slice(0, f.start).join('').length), utf16End: String(chars.slice(0, f.end).join('').length)});
        preview.append(mark); end = f.end;
      }
      preview.append(document.createTextNode(chars.slice(end).join('')));
      draft.append(preview);diagnostics.append(draft);
      const reasons=element('ul',undefined,'reasons');
      for(const [key,local] of Object.entries(result.explanations)){
        const li=element('li',`${local.category}: ${local.reason}`);li.dataset.reason=key;reasons.append(li);
      }
      diagnostics.append(reasons);
    }
    if (!info.supported_destination && !checkingOnly) dialog.append(element('p', 'Destination unavailable or outside the supported submission contract. Continue is disabled; return to editing and check the destination.', 'destination-warning'));
    const choices=element('div');choices.className='choices';
    const advancedReduction = button(d, 'reduce', 'Choose items across lines', () => panel(d, 'reduce'), !result?.findings.length || d.busy);
    advancedReduction.classList.remove('primary');
    advancedReduction.hidden=!result?.findings.length || d.panel==='reduce';
    const proceed = button(d, 'continue', d.failed?'Send once without a check':d.undo?'Send edited message':result?.findings.length?'Send as is once':'Send once', () => {
      if (d.busy || !d.result && !d.failed || (d.failed || d.result?.risk.strong_confirmation) && !d.confirmed) return;
      say(d.failed ? 'Scan failed; risk unknown. Explicitly authorised this current submission once without a completed scan.' : modeText(d.result) + ' Authorised this submission once.');
      resume(d, !!d.failed);
    }, d.busy || !info.supported_destination || (!result && !d.failed) || (d.failed || result?.risk.strong_confirmation) && !d.confirmed);
    if(d.undo && result && ui.reviewRating(result,d.kept).tone==='normal') proceed.className='edited';
    if(!checkingOnly && !compact && d.panel!=='reduce')choices.append(proceed);
    const recheck=button(d, 'rescan', d.failed?'Try again':d.unchecked?'Check draft':'Check again', () => scan(d, true), d.busy || !!d.blockedReason);
    if (!result) recheck.className='primary';
    if (d.failed || d.unchecked) choices.append(recheck);
    if (!checkingOnly && !compact && d.panel!=='reduce' && (d.failed || result?.risk.strong_confirmation)) {
      const label = element('label'), box = element('input', undefined, d.failed ? 'failure-confirm' : 'high-confirm'); label.className='check confirmation';box.type = 'checkbox'; box.checked = d.confirmed;
      box.disabled = !!(d.applying || d.authorising || d.busy);
      label.append(box, d.failed ? ' I want to send this draft once without a completed check.' :
        ' I understand the risk. Send this draft as is.');
      box.addEventListener('click', event => {
        // Programmatic input.click() can produce a trusted change event in
        // Chrome. Authorise only a trusted activation of the checkbox itself.
        if (!event.isTrusted) { box.checked = d.confirmed; return; }
        if (pending !== d || d.busy || d.applying || d.authorising) return;
        if (!unchanged(d)) { invalidate(); return; }
        d.confirmed = box.checked; proceed.disabled = !d.confirmed || !info.supported_destination;
      }); dialog.append(label);
    }
    if (d.panel) dialog.append(workspace);
    if (ready && !d.panel && !quick?.querySelector('#edit-draft'))
      choices.append(button(d,'edit-draft','Back to editing',cancel));
    if (choices.childElementCount) dialog.append(choices);
    const tools=element('div');tools.className='tools';tools.setAttribute('role','group');tools.setAttribute('aria-label','Review actions');
    tools.append(button(d, 'integrity', 'Website check', () => panel(d, 'integrity')),
      advancedReduction,button(d, 'details', 'All finding details', () => panel(d, 'details'), !result || d.busy),
      button(d, 'undo', 'Reverse Last Change', () => undoEdit(d), !d.undo || d.busy));
    if(!d.failed && !d.unchecked) tools.append(recheck);
    if (badge.isPlaced()) tools.append(button(d,'reset-badge-location','Reset badge position',() => {
      badge.resetPosition();
      render(d,'close-review');
    }));
    if (d.panel) {
      const section = element('section', undefined, 'action-panel');
      const names = {details: 'Finding details', integrity: 'Website indicators', reduce: 'Choose what to change'};
      const heading = element('h3', names[d.panel], 'panel-title'); heading.tabIndex = -1; section.append(heading);
      if (d.panel === 'integrity') {
        if(info.destination_note) section.append(element('p',info.destination_note));
        section.append(element('p', `Current origin: ${info.origin ?? 'Unavailable'}`),
          element('p', `HTTPS: ${info.is_https === null ? 'Unavailable' : info.is_https ? 'Yes (protocol indicator only)' : 'No (HTTP)'}`),
          element('p', `${info.destination_note?'Submission':'Form'} destination origin: ${info.destination_origin ?? 'Unavailable'}`),
          element('p', `${info.destination_note?'Submission':'Form'} destination path: ${info.destination_path ?? 'Unavailable'}. Query and fragment values are omitted.`),
          element('p', `Destination comparison: ${info.cross_origin_destination === null ? 'Unavailable' : info.cross_origin_destination ? 'Different origin' : 'Same origin'}`),
          element('p', 'These locally observable indicators do not establish website trustworthiness. No reputation request or certificate-chain analysis is performed. HTTPS alone does not prove a trustworthy website.'));
      } else if (d.panel === 'details' && result) {
        section.append(element('p', 'The local check can mistake ordinary words for names or places. Decide which details are private here.'));
        for (const f of result.findings) {
          const item = element('section'); item.dataset.finding = f.finding_id;item.className='finding';
          item.append(element('h4', findingName(f)),element('p',findingReason(f,result)));
          const technical=element('details');technical.append(element('summary','Detection sources & linked reasons'),
            element('p', `Original text code points [${f.start}, ${f.end}), end exclusive. Detector sources: ${[...new Set(f.evidence.map(e => e.source_detector))].join(', ')}.`));
          const list = element('ul');
          for (const key of f.explanation_keys) {
            const local = result.explanations[key]; const li = element('li');
            li.append(element('p', local.reason), element('p', `Safer alternative: ${local.safer_alternative}`));
            technical.append(element('p', `Linked reason ${key}; evidence: ${f.evidence.filter(e => e.explanation_key === key).map(e => `${e.source_detector}/${e.rule_id} [${e.start}, ${e.end})`).join('; ')}`));list.append(li);
          }
          const exact = element('p', undefined, 'exact-' + f.finding_id); exact.className = 'exact-span'; exact.hidden = true;
          const reveal = button(d, 'reveal-' + f.finding_id, 'Reveal exact text · ' + findingName(f), node => {
            const visible = exact.hidden; exact.hidden = !visible;
            exact.textContent = visible ? Array.from(d.text).slice(f.start, f.end).join('') : '';
            node.textContent = (visible ? 'Hide exact text · ' : 'Reveal exact text · ') + findingName(f);
            node.setAttribute('aria-expanded', String(visible));
          });
          reveal.setAttribute('aria-controls', exact.id); reveal.setAttribute('aria-expanded', 'false'); item.append(list, reveal, exact,technical); section.append(item);
        }
        if (!result.findings.length) section.append(element('p', 'No findings from the detectors that completed. This does not establish that all sensitive information is absent.'));
      } else if (d.panel === 'reduce' && result) {
        const set = element('fieldset'); set.append(element('legend', `Items to change · ${d.selected.size} of ${result.findings.length} selected`));
        const totals=new Map(), occurrences=new Map();
        const lines = new Map();
        for (const line of affectedLines(Array.from(d.text),result.findings)) {
          for (const f of line.findings) lines.set(f.finding_id,line.first+1);
        }
        for (const f of result.findings) totals.set(findingName(f),(totals.get(findingName(f)) ?? 0)+1);
        for (const [index,f] of result.findings.entries()) {
          const kind=findingName(f);
          const number=(occurrences.get(kind) ?? 0)+1;
          occurrences.set(kind,number);
          const name=kind+(totals.get(kind)>1?` ${number} of ${totals.get(kind)}`:'')+' · line '+lines.get(f.finding_id);
          const row=element('div');
          row.className='group-item';
          set.append(row);
          const label = element('label'), box = element('input', undefined, 'select-' + f.finding_id);
          box.type = 'checkbox'; box.checked = d.selected.has(f.finding_id);label.className='check';
          box.addEventListener('change', event => {
            if (!event.isTrusted || pending !== d || d.applying || d.busy || d.authorising) return;
            if (!unchanged(d)) { invalidate(); return; }
            if (box.checked) d.selected.add(f.finding_id); else d.selected.delete(f.finding_id);
            d.plan = null; render(d, box.id);
          }); label.append(box, ' '+name); row.append(label);
          if (!d.plan && !d.selected.size && index<8 && !d.inlineDenied && (d.snapshot.writable!==false || adapters.canReplaceInline(d.snapshot,d.text,f))) {
            const mask=button(d,'mask-'+f.finding_id,'Preview mask',()=>{
              d.panel=null;d.otherOptions=true;
              d.reviewLine=affectedLines(Array.from(d.text),result.findings).find(line=>line.findings.includes(f)).first;
              d.lineItems=new Set([f.finding_id]);
              selectTemplate(d,[f],'mask');
            });
            mask.setAttribute('aria-label','Preview mask for '+name);row.append(mask);
          }
        }
        section.append(set);
        const label = element('label', 'Replacement'), select = element('select', undefined, 'strategy');
        for (const [value, name] of [['mask', 'Mask · replace each character with a bullet'], ['placeholder', 'Category placeholder · e.g. [REDACTED_EMAIL]'], ['remove', 'Remove · delete selected text only']]) {
          const option = element('option', name); option.value = value; select.append(option);
        }
        select.value = d.strategy; label.append(select); section.append(label);
        select.addEventListener('change', event => { if (event.isTrusted) { d.strategy = select.value; d.plan = null; render(d, 'strategy'); } });
        if (!d.plan) {
          // The page status is intentionally hidden while this dialog is open.
          // Keep refusal feedback with its action, including keyboard focus.
          const warning = element('p', undefined, 'edit-refusal');
          warning.tabIndex = -1;
          warning.className = 'notice';
          warning.dataset.tone = 'error';
          warning.setAttribute('role','alert');
          warning.hidden = true;
          const preview = button(d, 'preview-changes', 'Preview changes', () => {
            try {
              d.plan = actions.prepareEdits(d.text, result.findings, [...d.selected], d.strategy);
            } catch (error) {
              d.plan = d.template = null;
              d.confirmed = false;
              warning.hidden = false;
              warning.textContent = editWarning(error) + ' Your draft is unchanged. Nothing was sent.';
              preview.setAttribute('aria-describedby',warning.id);
              // The newly visible warning can make a bottom-anchored dialog
              // taller than the space it occupied before the failed preview.
              badge.position(d.field);
              warning.focus({preventScroll:true});
              warning.scrollIntoView({block:'nearest'});
              return;
            }
            render(d, 'change-summary');
          }, !d.selected.size);
          section.append(preview, warning);
        }
        if (d.plan) {
          const count=d.plan.changes.length;
          const summary = element('p', `Preview · ${count} of ${result.findings.length} selected. Your draft has not changed.`+
            (count<result.findings.length?' Unchecked details appear as labels here but stay in your draft.':''), 'change-summary');
          summary.tabIndex = -1;
          const previewActions=element('div');previewActions.className='panel-actions';previewActions.append(
            button(d, 'discard-preview', 'Cancel Preview', () => { d.plan = null; render(d, 'preview-changes'); }),
            d.snapshot.writable===false?
              button(d,'reveal-reduced-copy','Show edited draft',node=>{node.disabled=true;revealCopy(d,copyArea);}):
              button(d, 'apply-changes', 'Apply and recheck', () => {
                if (d.plan) applyText(d,d.plan.text,null,null,result.findings.length-d.plan.changes.length);
              }));
          const copyArea=element('div',undefined,'reduced-copy-area');
          const previewText=element('div', d.plan.preview, 'change-preview');
          previewText.tabIndex=0;
          previewText.setAttribute('role','region');
          previewText.setAttribute('aria-label','Preview of your edited draft');
          section.prepend(summary, previewText,previewActions,
            element('p',d.snapshot.writable===false?'Manual copy reveals the full reduced text, including unselected findings. It stays local in this review until you copy it; closing the review clears this field. Paste it into the website draft and check again.':
              'Applying edits the website draft without sending it. You can undo the last change while this review is open.'),copyArea);
        }
      }
      section.append(button(d, 'back-review', 'Back to Review', () => panel(d, null))); workspace.append(section);
    }
    menu.append(tools,diagnostics);
    const hints=element('footer');
    const moveHint=element('span'),closeHint=element('span');
    moveHint.append(element('kbd','Tab'),' Move focus');
    closeHint.append(element('kbd','Esc'),' Close');
    hints.append(moveHint,closeHint);
    menu.append(hints);
    badge.position(d.field);
    const keepScroll=d.editScroll!=null;
    if (!keepReviewFocus) {
      if (keepScroll && !d.applying && !d.busy) {
        dialog.scrollTop=d.editScroll;
        delete d.editScroll;
      }
      return;
    }
    if (focusId==='cancel')focusId='close-review';
    (root.getElementById(focusId) || root.getElementById('close-review'))?.focus({preventScroll:focusId==='close-review'});
    if(focusId==='close-review') {
      dialog.scrollTop=d.editScroll ?? 0;
      if (!d.applying && !d.busy) delete d.editScroll;
    }
    if(focusId==='change-summary')dialog.scrollTop=0;
  }
  async function scan(d, manual = false) {
    if (pending !== d || d.busy) return;
    if (!unchanged(d)) { invalidate(); return; }
    d.otherOptions=false;d.unchecked=false;d.manual ||= manual; d.busy = true; d.result = null; d.failed = false; d.scanFailure=null;d.confirmed = false; d.eventMeta = null; d.panel = null; d.plan = null; d.template = null; d.reviewLine=null; d.lineItems=null;d.menuOpen=false; d.quickCopy = null; d.selected = new Set();
    const requestId = crypto.randomUUID(); d.requestId = requestId;
    d.text=adapters.read(d.snapshot); // Request and preview use the same actual editor text.
    lastScanMode='';
    badge.checking(d.field);
    say('Submission paused. Scanning locally…');
    if (d.dialog) render(d, 'cancel');
    let timer,stage='transport';
    try {
      const result = await Promise.race([
        scanChannel.send({type: 'scan', request_id: requestId, text:d.text, page_origin: location.origin,
          form_action_origin: d.snapshot.info.destination_origin},true,()=>pending===d && d.requestId===requestId && d.busy),
        new Promise((_, reject) => { timer = setTimeout(() => {d.scanFailure={stage:'transport',reason:'request_timeout'};reject(new Error());}, 5000); d.deadline = timer; })
      ]);
      if (pending !== d || d.requestId !== requestId) return;
      if (!unchanged(d)) { invalidate(); return; }
      stage='response';
      if(result?.ok===false){
        const reasons=['scan_failed','scan_busy','invalid_message','forbidden_extension_context','extension_operation_failed','extension_storage_unavailable','extension_assets_unavailable','protection_muted'];
        d.scanFailure={stage:'worker',reason:reasons.includes(result.error)?result.error:'request_rejected'};
        const f=result.scan_failure;
        if(f && ['fallback_detection','fallback_custom_rules','merge','scoring','scan'].includes(f.stage) && ['custom_candidate_limit','custom_rule_budget_exceeded','invalid_custom_scan','engine_error'].includes(f.reason))d.scanFailure={stage:f.stage,reason:f.reason};
      }
      if (result?.ok === false && result.error === 'scan_failed' && result.request_id === requestId) {
        if (configurationStamp && result.configuration_stamp !== configurationStamp) {
          finish('Configuration changed. Nothing was sent. Submit again for a fresh scan.'); return;
        }
        d.configurationStamp = result.configuration_stamp;
      }
      if (!result?.ok || result.request_id !== requestId || result.availability.structured !== 'available') throw new Error();
      // Reject a superseded policy before promoting any result to the badge
      // or decision. A rejected response must not briefly appear current.
      if (configurationStamp && result.configuration_stamp !== configurationStamp) {
        finish('Configuration changed. Nothing was sent. Submit again for a fresh scan.'); return;
      }
      const text = d.text;
      stage='offset_validation';actions.spans(text, result.findings);
      d.result = result; d.busy = false; say(modeText(result));
      badge.result(d.field,result,null,d.kept);
      configurationSource=result.configuration_source;
      lastScanMode=modeText(result,false); // Content-free status only; never retain findings/text.
      d.configurationStamp = result.configuration_stamp;
      d.eventMeta = {event_storage_enabled:result.event_storage_enabled,event_epoch:result.event_epoch,
        risk_level:result.risk.level==='informational'?'low':result.risk.level,
        category_counts:Object.fromEntries(result.risk.contributions.map(c=>[c.category,c.count])),processing_ms:result.processing_ms};
      stage='render';
      if (result.risk.review_recommended || d.manual || d.intent==='manual' || !d.snapshot.info.supported_destination) render(d);
      else { say(modeText(result) + ' No automatic review recommended. Submitting unchanged once.'); resume(d); }
    } catch(error) {
      if (pending === d && d.requestId === requestId) {
        d.busy = false; d.result = null; d.failed = true; d.confirmed = false; d.eventMeta = null;
        d.scanFailure ||= {stage,reason:stage==='transport'?(error?.message==='scan_timeout'?'request_timeout':'request_unreachable'):'response_unusable'};
        badge.failed(d.field);
        lastScanMode='Scan failed. Nothing was sent and no clean result is claimed.';
        say('Scan failed. Nothing was sent; risk is unknown. Retry scanning, Cancel, or explicitly confirm one submission without a completed scan.');
        render(d);
      }
    } finally { clearTimeout(timer); if (d.deadline === timer) d.deadline = null; }
  }
  function openManual(field) {
    if(pending){pending.dialog?.focus();return;}
    draft.pause(false);
    let snapshot;try{snapshot=capture(field,null);}catch{say('This editor cannot be read safely. No scan or submission occurred.');return;}
    const d={intent:'manual',form:field,submitter:null,snapshot,field,text:adapters.read(snapshot),unchecked:true,
      requestId:null,busy:false,manual:true,confirmed:false,undo:null,selected:new Set(),strategy:'mask',configurationStamp};
    d.blockedReason=enabled!==true?'Protection is off or its state is unverified. Check the toolbar and turn protection on before scanning.':
      mutedUntil && Date.parse(mutedUntil)>Date.now()?'Protection is muted for this hostname. Unmute in Settings or wait for expiry before scanning.':null;
    decisionInvalidated=false;pending=d;d.timer=setInterval(invalidate,200);
    if (!d.blockedReason) scan(d,true);
    if (!d.dialog) render(d,'close-review');
  }
  function intercept(event) {
    if(accessLost)return;
    const target=adapters.identify(event);
    if (target && pageRetired) {
      event.preventDefault();event.stopImmediatePropagation();
      say('This page was restored after navigation. Reload the fixture before sending so protection can refresh.');return;
    }
    if(!target)return;
    if(retryNeeded && enabled===false){retryNeeded=false;protection(false);}
    retryNeeded=false;
    if(enabled===false)return;
    const {form,submitter}=target;
    if (enabled === true && mutedUntil && Date.parse(mutedUntil)>Date.now()) {
      say('Protection muted for '+location.hostname+' until '+mutedUntil+'. This submission is not scanned.'); return;
    }
    if(target.composing){event.stopImmediatePropagation();return;} // Keep native IME commit; withhold the key from page Send handlers.
    if (permit && pending === permit && permit.form === form && permit.submitter === submitter && unchanged(permit)) {
      permit.replayConsumed=true;permit = null; finish(null, false,'continue'); return;
    }
    event.preventDefault(); event.stopImmediatePropagation();
    if(target.permitOnly){say('A native submission without the current one-time authorisation was paused. Use the recognised Send button or Enter for a fresh review.');return;}
    if(target.requiresTrusted && !event.isTrusted){say('Scripted Send was paused. Use the recognised Send button or Enter for a fresh review.');return;}
    if (target.blocked) { say('Composing or repeating a key: nothing was sent. Finish editing before sending.'); return; }
    if(enabled===null || !configurationStamp) {
      retryNeeded=true;
      say(initialFailed?'Protection status unavailable. Nothing was sent. Reload the extension and page before retrying.':
        'Protection status is loading. Nothing was sent. Wait for the status and submit again.');
      return;
    }
    if(pending?.intent==='manual')finish(null,false);
    if (pending) { say('A submission is already paused. Finish that decision first.'); pending.dialog?.focus(); return; }
    draft.pause(false);
    let snapshot;
    try { snapshot = capture(form, submitter); }
    catch { say('This form/editor has unsupported or oversized controls/destination. Nothing was sent. Return to editing.'); return; }
    const d = {form, submitter, snapshot, field: snapshot.field, text: adapters.read(snapshot),
      requestId: null, busy: false, manual: false, confirmed: false, undo: null, selected: new Set(), strategy: 'mask',
      configurationStamp,eventId:parseInt(crypto.randomUUID().replaceAll('-','').slice(0,13),16)||1};
    decisionInvalidated=false;pending = d; d.timer = setInterval(invalidate, 200); scan(d);
  }
  for (const trigger of ['submit','click','keydown']) window.addEventListener(trigger,intercept,true);
  function protection(value) {
    draft.pause();
    enabled = value === true;
    badge.status(enabled,!!mutedUntil&&Date.parse(mutedUntil)>Date.now());
    if (!enabled) lastScanMode='';
    if (pending) finish('Protection changed. Nothing was sent. Submit again when ready.');
    if (pageRetired || !adapters.allowed()) { routeStatus();return; }
    say(enabled ? mutedUntil && Date.parse(mutedUntil)>Date.now() ? 'Protection muted for '+location.hostname+' until '+mutedUntil+'. Submissions are not scanned. '+configurationText(configurationSource) :
      'Protection active on these selected forms/composers. The completed scan will identify hybrid, structured-only or JavaScript fallback mode. '+configurationText(configurationSource) :
      'Protection disabled. These submissions are not reviewed. Enable it through the extension setup.');
  }
  function configurationText(source) {
    if (source === 'sqlite') return 'Configuration loaded from SQLite.';
    if (source === 'memory_only') return 'SQLite saved; persistent offline cache unavailable.';
    if (source === 'cached') return 'Configuration unavailable: using the last saved configuration cache.';
    return 'Configuration unavailable: using bundled defaults, not saved preferences.';
  }
  function routeStatus() {
    say(pageRetired ? 'This page was restored after navigation. Reload the fixture before sending so protection can refresh.' :
      (decisionInvalidated?'The form changed. Nothing was sent. ':'')+'Protection unavailable: this route is outside the supported fixture URLs. Reload the exact fixture before sending.');
  }
  function configure(state) {
    const wasMuted = muteWasActive;
    const changed = configurationStamp !== state.configuration_stamp || configurationSource !== state.configuration_source;
    if(configurationStamp && configurationStamp!==state.configuration_stamp){badge.stale();draft.pause();}
    if (configurationStamp !== state.configuration_stamp) lastScanMode='';
    if (pending && configurationStamp && configurationStamp !== state.configuration_stamp)
      finish('Configuration changed. Nothing was sent. Submit again for a fresh scan.');
    configurationStamp = state.configuration_stamp; configurationSource = state.configuration_source; mutedUntil = state.muted_until;
    const isMuted = !!mutedUntil && Date.parse(mutedUntil)>Date.now();
    muteWasActive = isMuted;
    badge.status(enabled,isMuted);
    draft.sync();
    if (pageRetired || !adapters.allowed()) { routeStatus();return; }
    if (!pending && enabled && (changed || wasMuted !== isMuted)) {
      say(isMuted ? 'Protection muted for '+location.hostname+' until '+mutedUntil+'. Submissions are not scanned. '+configurationText(configurationSource) :
        'Protection active on these selected forms/composers. '+(lastScanMode?'Last scan status: '+lastScanMode+' ':'')+configurationText(configurationSource));
    }
  }
  chrome.runtime.onMessage.addListener((message,sender,respond) => {
    if(sender.id!==chrome.runtime.id)return;
    if(message?.type==='pageCapabilities') {
      badge.refreshDiscovery();
      const capability=!pageRetired && !accessLost && host.isConnected && adapters.allowed()?badge.capabilities():
        {manual:false,automatic:false,label:'Page unavailable',reason:'Reload this page before checking its editor.'};
      const review_check=pending?.dialog ? {
        mode:pending.result?.mode ?? (pending.failed?'failed':pending.busy?'checking':'unchecked'),
        capture_revision:pending.snapshot?.capture?.revision,
        failure_stage:pending.scanFailure?.stage,
        failure_reason:pending.scanFailure?.reason
      } : undefined;
      respond({integration_version:2,manual:capability.manual,integration_build:'chatgpt-send-1',protocol_revision:'discovery-2',automatic:capability.automatic,label:capability.label,reason:capability.reason,recognition:capability.recognition,review_check});return;
    }
    if (message?.type === 'protection') {consentRevision++;protection(message.enabled);}
    if (message?.type === 'configuration') configure(message);
    if (message?.type === 'appearance') {
      host.toggleAttribute('data-pg-mode-set',true);
      host.toggleAttribute('data-pg-dark',message.dark===true);
    }
    if (message?.type === 'badgePosition') badge.syncPosition(message.position);
    if(message?.type==='siteAccessChanged')checkAccess();
  });
  function checkAccess() {
    chrome.runtime.sendMessage({type:'status'}).then(state=>{
      if(state?.ok===false && state.error==='forbidden_extension_context') {
        accessLost=true;draft.pause();finish('Website access or current page identity could not be verified. Nothing was sent; reload this page.');badge.revoke();host.remove();
      }
    }).catch(()=>{});
  }
  let consentRevision=0;
  const startupRevision=consentRevision;
  chrome.runtime.sendMessage({type: 'status'}).then(state => {
    if(state?.ok===false && state.error==='forbidden_extension_context') {accessLost=true;badge.revoke();host.remove();return;}
    if(typeof state?.enabled!=='boolean' || typeof state.configuration_stamp!=='string')throw new Error('unverified_protection_state');
    if(startupRevision!==consentRevision)return;
    protection(state.enabled); configure(state);
  }).catch(() => {
    if(configurationStamp || enabled===false)return;
    initialFailed=true;
    enabled=null; say('Protection status unavailable. Reload the extension and page before retrying.');
  });
  let polling = false;
  const configurationPoll = setInterval(async () => {
    if (pageRetired || !adapters.allowed()) { if(pending)invalidate();routeStatus();return; }
    const isMuted = !!mutedUntil && Date.parse(mutedUntil)>Date.now();
    if (muteWasActive && !isMuted && enabled && !pending) say('Protection active again: temporary mute expired. '+configurationText(configurationSource));
    muteWasActive = isMuted;
    badge.status(enabled,isMuted);
    draft.sync();
    if (polling) return;
    polling = true;
    const revision=consentRevision;
    try { const state=await chrome.runtime.sendMessage({type:'status'});
      if(revision!==consentRevision)return;
      if(state?.ok===false && state.error==='forbidden_extension_context'){accessLost=true;finish('Website access removed. Nothing was sent.');badge.revoke();host.remove();return;}
      if(typeof state?.enabled!=='boolean' || typeof state.configuration_stamp!=='string')return;
      if(accessLost && !host.isConnected && document.body)document.body.append(host);
      accessLost=false;badge.restoreAccess();if (enabled !== state.enabled) protection(state.enabled); configure(state); }
    catch { /* Retain last known consent/configuration; never silently reset it. */ }
    finally { polling = false; }
  },1000);
  window.addEventListener('pagehide', () => { pageRetired=true;draft.pause();clearInterval(configurationPoll); finish(null, false); });
  window.addEventListener('pageshow', event => {
    if(event.persisted) {enabled=null;say('This page was restored after navigation. Reload the fixture before sending so protection can refresh.');}
  });
  integration?.ready(()=>{
    badge.refreshDiscovery();
    if(pageRetired || accessLost || !host.isConnected || !adapters.allowed())return {discovery:'page_unavailable',placement:'host_hidden'};
    return badge.diagnostics();
  });
  } catch {
    integration?.stage('failed');
    // A fixed startup exception remains observable in Chrome's Errors without
    // echoing any page text, URL, credential or arbitrary original exception.
    throw new Error('privacy_guardian_content_start_failed');
  }
})();
