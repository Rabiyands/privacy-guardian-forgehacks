/* One active-editor badge. Draft scheduling belongs to the content controller. */
(() => {
  'use strict';
  function create({root,host,adapters,open}) {
    let field=null, completed=null, phase='ready', consent='loading', scheduled=false, observer=null, revoked=false, placement='no_editor';
    let reviewedEditor=null;
    let savedPosition=null, drag=null, suppressClick=false, pendingWrites=0, writes=Promise.resolve();
    let bitmap=null, changedLocally=false;
    const style=document.createElement('style');style.textContent=`
      #pg-editor-badge{position:fixed;inset:auto;z-index:2147483645;box-sizing:border-box;margin:0;width:32px;height:32px;min-height:0;padding:0;appearance:none;border:0;border-radius:6px;box-shadow:none;background:transparent;overflow:visible;cursor:grab;touch-action:none;user-select:none}
      #pg-editor-badge:popover-open:not([hidden]){display:grid;place-items:center}
      #pg-editor-badge:hover .pg-symbol{filter:brightness(1.12)}
      #pg-editor-badge:focus-visible{outline:3px solid var(--pg-focus);outline-offset:2px}
      #pg-editor-badge[data-dragging]{cursor:grabbing}
      .pg-badge-indicator{position:absolute;top:-5px;right:-5px;box-sizing:border-box;min-width:16px;height:16px;padding:0 3px;display:grid;place-items:center;border:0;border-radius:999px;background:var(--pg-primary);color:var(--pg-on-primary);font:750 11px/1 system-ui;font-variant-numeric:tabular-nums}
      .pg-badge-indicator[hidden]{display:none}
      .pg-badge-indicator[data-tone=warning]{background:var(--pg-warning-bg);color:var(--pg-warning-ink)}
      .pg-badge-indicator[data-tone=high]{background:#bd283c;color:white}
      .pg-badge-indicator[data-tone=medium]{background:#ffda52;color:#302200}
      .pg-badge-indicator[data-tone=normal]{background:#167343;color:white}
      .pg-badge-indicator[data-tone=muted]{background:var(--pg-surface-soft);color:var(--pg-muted)}
      .pg-symbol,.pg-review-mark{display:inline-grid;place-items:center;flex-shrink:0;color:var(--pg-mint);background:var(--pg-green);border-radius:10px;font-size:11px;font-weight:800}
      .pg-symbol{width:100%;height:100%;border-radius:6px}
      .pg-review-mark{width:36px;height:36px}
      [data-pg-logo]:has(canvas){background:transparent}
      [data-pg-logo] canvas{display:block;width:100%;height:100%}
      :host([data-review-open]) #pg-editor-badge{visibility:hidden}
      @media(pointer:coarse){#pg-editor-badge{width:44px;height:44px}.pg-badge-indicator{top:0;right:0}}
      .review-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;position:sticky;top:-12px;background:var(--pg-surface);border-bottom:1px solid var(--pg-line);z-index:2;padding:8px 12px;margin:-12px -12px 12px;flex-wrap:wrap}
      .review-heading h2{display:flex;align-items:center;gap:8px;margin:0;font-size:17px}
      .review-heading .pg-review-mark{width:26px;height:26px;border-radius:7px}
      .review-heading button{flex-shrink:0;min-height:32px;padding:4px 8px;border-radius:8px;font-size:13px}
      @media(pointer:coarse){.review-heading button{min-height:44px}}
      :host([data-web]) #status{display:none}
      @media(forced-colors:active){#pg-editor-badge{forced-color-adjust:none}.pg-badge-indicator,#pg-editor-badge .pg-symbol:not(:has(canvas)),.pg-review-mark{forced-color-adjust:auto;background:Canvas;color:CanvasText}#pg-editor-badge:focus-visible{outline-color:Highlight}}
    `;
    const badge=document.createElement('button');badge.id='pg-editor-badge';badge.type='button';badge.popover='manual';badge.hidden=true;
    badge.setAttribute('aria-haspopup','dialog');badge.setAttribute('aria-expanded','false');
    badge.setAttribute('aria-keyshortcuts','Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+Home');
    const symbol=logo('pg-symbol');
    const indicator=document.createElement('span');
    indicator.className='pg-badge-indicator';
    indicator.setAttribute('aria-hidden','true');
    indicator.hidden=true;
    badge.append(symbol,indicator);root.append(style,badge);
    function logo(className) {
      const mark=document.createElement('span');
      mark.className=className;
      mark.dataset.pgLogo='';
      mark.setAttribute('aria-hidden','true');
      mark.textContent='PG';
      drawLogo(mark);
      return mark;
    }
    function drawLogo(mark) {
      if (!bitmap) return;
      const canvas=document.createElement('canvas');
      canvas.width=bitmap.width;canvas.height=bitmap.height;
      const context=canvas.getContext('2d');
      if (!context) return;
      context.drawImage(bitmap,0,0);
      mark.replaceChildren(canvas);
    }
    const validPosition = value => value && [value.x,value.y].every(axis => Number.isInteger(axis) && axis>=0 && axis<=10000);
    function syncPosition(position) {
      if (pendingWrites || drag || position !== null && !validPosition(position)) return;
      savedPosition=position;
      schedule();
    }
    function savePosition(position) {
      changedLocally=true;
      savedPosition=position;
      schedule();
      pendingWrites++;
      writes=writes.then(()=>chrome.runtime.sendMessage({type:'saveBadgePosition',position}))
        .catch(()=>{}).finally(()=>pendingWrites--);
    }
    chrome.runtime.sendMessage({type:'badgeAppearance'}).then(async appearance => {
      if (!appearance) return;
      if (!host.hasAttribute('data-pg-mode-set')) host.toggleAttribute('data-pg-dark',appearance.dark===true);
      if (!changedLocally) syncPosition(appearance.position);
      if (typeof appearance.logo !== 'string' || appearance.logo.length > 16000) return;
      // Decode packaged bytes without exposing a resource URL or depending on the site's img-src policy.
      const bytes=Uint8Array.from(atob(appearance.logo),char=>char.charCodeAt(0));
      bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      for (const mark of root.querySelectorAll('[data-pg-logo]')) drawLogo(mark);
    }).catch(()=>{});
    const consentText=()=>consent==='off'?'Off':consent==='muted'?'Muted':consent==='loading'?'Loading':null;
    const fingerprint=()=>adapters.fingerprint(adapters.capture(field,null).serial);
    function current() {
      if(revoked || !field?.isConnected){field=null;completed=null;observer?.disconnect();return false;}
      if(completed) {
        try {if(fingerprint()!==completed.fingerprint){completed=null;phase='outdated';}}catch{completed=null;phase='unsupported';}
      }
      return true;
    }
    function paintIndicator(cap, off) {
      const degraded=completed && (completed.mode!=='hybrid' || completed.restricted);
      const count=completed?.count ?? 0;
      const countLabel=count>99?'99+':String(count);
      let glyph='', tone='neutral';
      if (off) {
        glyph=off==='Loading'?'…':'Ⅱ';
        tone='muted';
      } else if (cap?.manual && completed && completed.rating.tone!=='limited') {
        tone=completed.rating.tone;
        glyph=count ? countLabel : tone==='normal'?'✓':'!';
      } else if (!cap?.manual || phase==='failed' || degraded) {
        glyph=degraded && count>0 ? countLabel : '!';
        tone='warning';
      } else if (count>0) glyph=countLabel;
      else if (phase==='checking') glyph='…';
      else if (phase==='copied') glyph='✓';
      indicator.textContent=glyph;
      indicator.dataset.tone=tone;
      indicator.hidden=glyph==='';
    }
    function paint() {
      if(!current()){badge.hidden=true;placement=revoked?'access_removed':'no_editor';return;}
      const cap=adapters.capability(field), off=consentText();
      let text=off || (!cap?.manual?'Unsupported · full capture unavailable':phase==='checking'?'Checking…':phase==='outdated'?'Check again':phase==='failed'?'Check failed':phase==='copied'?'Copied · Paste draft':
        completed?(completed.count?`${completed.count} ${completed.count===1?'item':'items'}`:'No matches in enabled checks'):cap?.manual?cap.automatic?'Check text':'Manual check':'Unsupported');
      if(!off && cap?.manual && completed){
        text=completed.rating.label+' · '+text;
        text+=' · '+({hybrid:'Hybrid',structured_only:'Limited · Structured-only',javascript_fallback:'Limited · Fallback'}[completed.mode] || 'Unknown mode');
        if(completed.skipped)text+=' · '+'Off in settings: '+completed.skipped;
      }
      paintIndicator(cap,off);
      badge.setAttribute('aria-label',`Privacy Guardian: ${text}. Check text for an explicit immediate local check. ${cap?.automatic?cap.reason:cap?.reason || 'Unsupported editor.'}`);
      badge.title=`Privacy Guardian · ${text}\nClick to review. Drag to move.`;
      badge.dataset.state=off || phase;badge.hidden=false;
      if(!badge.matches(':popover-open'))badge.showPopover();
      position();
    }
    function free(x,y,w,h) {
      if(x<6 || y<6 || x+w>innerWidth-6 || y+h>innerHeight-6)return false;
      return [[x+2,y+2],[x+w-2,y+2],[x+2,y+h-2],[x+w-2,y+h-2],[x+w/2,y+h/2]].every(([px,py])=>
        document.elementsFromPoint(px,py).every(el=>el===host || el===document.body || el===document.documentElement ||
          !el.matches('input,textarea,button,a,select,label,[contenteditable],iframe,[role="button"]') && !el.closest('button,a,[role="button"],[contenteditable]')));
    }
    function position(editor) {
      if (editor) reviewedEditor=editor;
      positionPanel();
      if(!field?.isConnected || badge.hidden)return;
      const pinned=drag?.point ?? savedPosition;
      const frame=pinned ? viewport() : null;
      badge.style.maxWidth=frame && frame.width<innerWidth ? Math.max(0,frame.width-12)+'px' : '';
      const r=field.getBoundingClientRect(),{width:w,height:h}=badge.getBoundingClientRect();
      if(r.bottom<0 || r.top>innerHeight || r.right<0 || r.left>innerWidth){placement='offscreen';badge.style.visibility='hidden';return;}
      badge.style.visibility='';
      badge.toggleAttribute('data-pinned',!!savedPosition);
      if (pinned) {
        const x=Math.max(6,Math.min(pinned.x*frame.width/10000,frame.width-w-6));
        const y=Math.max(6,Math.min(pinned.y*frame.height/10000,frame.height-h-6));
        place(frame.left+x,frame.top+y);
        return;
      }
      const points=[[r.right+8,Math.max(6,Math.min(r.bottom-h,innerHeight-h-6))],[r.right-w,r.bottom+8],[r.left,r.top-h-8],
        [r.left-w-8,Math.max(6,Math.min(r.bottom-h,innerHeight-h-6))],[innerWidth-w-12,innerHeight-h-12],[12,innerHeight-h-12]];
      const choice=points.find(([x,y])=>free(x,y,w,h));
      // If the page has no free slot, do not cover its controls. Toolbar still
      // explains capability; scrolling/resizing retries placement.
      if(!choice){placement='no_space';badge.style.visibility='hidden';return;}
      place(...choice);
    }
    function place(x,y) {
      placement=host.hasAttribute('data-review-open')?'review_open':'positioned';
      badge.style.left=Math.round(x)+'px';badge.style.top=Math.round(y)+'px';
      const panel=root.getElementById('review');
      badge.setAttribute('aria-expanded',String(!!panel?.open));
    }
    function viewport() {
      const v=window.visualViewport;
      return {left:v?.offsetLeft ?? 0,top:v?.offsetTop ?? 0,width:v?.width || innerWidth,height:v?.height || innerHeight};
    }
    function pointAt(left,top) {
      const frame=viewport(),box=badge.getBoundingClientRect();
      const x=Math.max(6,Math.min(left-frame.left,frame.width-box.width-6));
      const y=Math.max(6,Math.min(top-frame.top,frame.height-box.height-6));
      return {x:Math.min(10000,Math.round(10000*x/frame.width)),y:Math.min(10000,Math.round(10000*y/frame.height))};
    }
    function positionPanel() {
      const panel=root.getElementById('review');
      if (!panel?.open) { reviewedEditor=null; return; }
      const {left,top,width,height}=viewport(),gap=8;
      const right=left+width,bottom=top+height;
      const anchor=savedPosition && field===reviewedEditor && !badge.hidden ? badge.getBoundingClientRect() :
        reviewedEditor?.isConnected ? reviewedEditor.getBoundingClientRect() : null;
      const anchorVisible=anchor?.width && anchor?.height && anchor.right>left && anchor.left<right && anchor.bottom>top && anchor.top<bottom;
      const preferred=Math.min(404,width-2*gap);
      const rightSpace=anchorVisible?right-anchor.right-2*gap:0;
      const leftSpace=anchorVisible?anchor.left-left-2*gap:0;
      const side=rightSpace>=preferred ? 'right' : leftSpace>=preferred ? 'left' :
        Math.max(rightSpace,leftSpace)>=280 ? (rightSpace>=leftSpace?'right':'left') : null;
      const sideWidth=side==='right'?rightSpace:side==='left'?leftSpace:preferred;
      panel.style.width=Math.max(1,Math.min(preferred,sideWidth))+'px';
      panel.style.maxHeight=Math.max(1,Math.min(832,height*.88,height-2*gap))+'px';
      const p=panel.getBoundingClientRect();
      let x=right-p.width-gap,y=bottom-p.height-gap;
      if (anchorVisible) {
        if (side==='right') { x=anchor.right+gap; y=anchor.top; }
        else if (side==='left') { x=anchor.left-p.width-gap; y=anchor.top; }
        else {
          x=anchor.right-p.width;
          if (anchor.bottom+p.height+2*gap<=bottom) y=anchor.bottom+gap;
          else if (anchor.top-p.height-2*gap>=top) y=anchor.top-p.height-gap;
        }
      }
      panel.style.left=Math.max(left+gap,Math.min(x,right-p.width-gap))+'px';
      panel.style.top=Math.max(top+gap,Math.min(y,bottom-p.height-gap))+'px';
    }
    function unsupportedSurface(){const active=document.activeElement;return active?.tagName==='IFRAME'?'frame_unsupported':active!==host && active?.shadowRoot?.activeElement?'shadow_editor_unsupported':null;}
    function discover(){
      if(unsupportedSurface()){field=null;completed=null;observer?.disconnect();return;}
      if(!revoked)focus(document.activeElement);
    }
    function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;discover();paint();});}
    function focus(node) {
      if(revoked)return;
      const next=adapters.editor(node);
      if(!next && node?.matches?.('input,textarea,[contenteditable]')) {
        field=null;completed=null;phase='unsupported';observer?.disconnect();badge.hidden=true;return;
      }
      if(!next || next===field)return;
      field=next;completed=null;phase='ready';observer?.disconnect();observer=new ResizeObserver(schedule);observer.observe(field);paint();
    }
    document.addEventListener('focusin',event=>{if(event.target!==host)focus(event.target);},true);
    document.addEventListener('input',event=>{focus(event.target);if(event.target===field){const hadResult=!!completed || ['checking','complete','outdated'].includes(phase);completed=null;phase=hadResult?'outdated':'ready';schedule();}},true);
    window.addEventListener('scroll',schedule,true);window.addEventListener('resize',schedule);
    window.visualViewport?.addEventListener('resize',schedule);window.visualViewport?.addEventListener('scroll',schedule);
    new MutationObserver(records=>{if(records.some(r=>r.target!==host && !host.contains(r.target)))schedule();}).observe(document,{childList:true,subtree:true,attributes:true,characterData:true});
    badge.addEventListener('pointerdown',event=>{
      if (!event.isTrusted || !event.isPrimary || event.button!==0 || !current()) return;
      suppressClick=false;
      const box=badge.getBoundingClientRect();
      drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:box.left,top:box.top,point:null};
      badge.setPointerCapture(event.pointerId);
    });
    badge.addEventListener('pointermove',event=>{
      if (!event.isTrusted || event.pointerId!==drag?.id) return;
      const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
      if (!drag.point && Math.hypot(dx,dy)<6) return;
      drag.point=pointAt(drag.left+dx,drag.top+dy);
      badge.setAttribute('data-dragging','');
      position();
    });
    function endDrag(event,commit) {
      if (!event.isTrusted || event.pointerId!==drag?.id) return;
      const {point}=drag;
      drag=null;
      badge.removeAttribute('data-dragging');
      if (!point) return;
      suppressClick=true;
      if (commit) {
        savePosition(point);
        if (root.activeElement===badge) field?.focus({preventScroll:true});
      } else schedule();
    }
    badge.addEventListener('pointerup',event=>endDrag(event,true));
    badge.addEventListener('pointercancel',event=>endDrag(event,false));
    badge.addEventListener('lostpointercapture',event=>endDrag(event,false));
    badge.addEventListener('keydown',event=>{
      if (!event.isTrusted || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key==='Home') {
        event.preventDefault();
        if (savedPosition) savePosition(null);
        return;
      }
      const nudge={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[event.key];
      if (!nudge) return;
      event.preventDefault();
      const box=badge.getBoundingClientRect();
      savePosition(pointAt(box.left+nudge[0],box.top+nudge[1]));
    });
    badge.addEventListener('click',event=>{
      if(!event.isTrusted || suppressClick && event.detail!==0 || !current())return;
      suppressClick=false;
      open(field);
    });
    discover();
    return Object.freeze({
      status(enabled,muted){consent=enabled===null?'loading':enabled?'on':'off';if(enabled&&muted)consent='muted';if(!field)focus(document.activeElement);schedule();},
      revoke(){revoked=true;field=null;completed=null;drag=null;observer?.disconnect();badge.hidden=true;},
      restoreAccess(){revoked=false;if(!field)focus(document.activeElement);},
      checking(node){focus(node);completed=null;phase='checking';paint();},
      result(node,result,expectedFingerprint=null,kept=0){
        if(field!==node)return;
        try {
          const currentFingerprint=fingerprint();
          if(expectedFingerprint!==null && currentFingerprint!==expectedFingerprint)throw new Error();
          completed={rating:globalThis.PrivacyGuardianUI.reviewRating(result,kept),fingerprint:currentFingerprint,count:result.findings.length,mode:result.mode,
            skipped:result.skipped.map(k=>globalThis.PrivacyGuardianUI.names[k]).join(', '),restricted:result.skipped.some(k=>k!=='identity' && k!=='passport')};
          phase='complete';
        } catch {completed=null;phase='outdated';}
        paint();
      },
      failed(node){focus(node);completed=null;phase='failed';paint();},
      copied(node){focus(node);completed=null;phase='copied';paint();},
      stale(){const hadResult=!!completed || ['checking','complete','outdated'].includes(phase);completed=null;phase=hadResult?'outdated':'ready';schedule();},
      refreshDiscovery(){discover();paint();},
      diagnostics(){
        const cap=field?.isConnected?adapters.capability(field):null;
        const box=badge.getBoundingClientRect(),css=getComputedStyle(badge),hostCSS=getComputedStyle(host);
        const visible=badge.isConnected && host.isConnected && !badge.hidden && box.width>0 && box.height>0 && css.visibility==='visible' && css.display!=='none' && hostCSS.display!=='none' && hostCSS.visibility==='visible';
        return {editor_discovered:!!field?.isConnected,manual:cap?.manual===true,automatic:consent==='on' && cap?.automatic===true,
          recognition:cap?.recognition,protection:consent,
          discovery:unsupportedSurface() || (cap?consent==='on' && cap.automatic===true?'automatic_available':cap.manual?'manual_available':'editor_unsupported':'no_active_editor'),
          badge_mounted:badge.isConnected && host.isConnected,badge_visible:visible,
          placement:!host.isConnected || hostCSS.display==='none' || hostCSS.visibility!=='visible'?'host_hidden':placement};
      },
      logo, syncPosition, isPlaced:()=>savedPosition!==null, resetPosition:()=>savePosition(null),
      position,capabilities(){if(!unsupportedSurface() && field?.isConnected){const cap=adapters.capability(field);return {...cap,automatic:consent==='on' && cap?.automatic===true};}return {manual:false,automatic:false,writable:false,label:'No editor selected',reason:'Focus a supported top-page text field to check its coverage.'};}
    });
  }
  globalThis.PrivacyGuardianBadge=Object.freeze({create});
})();
