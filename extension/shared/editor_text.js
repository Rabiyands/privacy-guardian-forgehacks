/* Exact selected plain-editor grammar, shared by fixture and isolated adapter.
   This is not an HTML-to-text converter for arbitrary rich editors. */
(() => {
  'use strict';
  function map(field) {
    if(field.getAttribute('contenteditable')!=='plaintext-only')throw new Error('unsupported_editor');
    const positions=new Map();let text='',remaining=20001;
    const visit=()=>{if(--remaining<0)throw new Error('unsupported_editor');};
    const leaf=(node)=>{
      if(node.nodeType!==Node.TEXT_NODE)throw new Error('unsupported_editor');
      positions.set(node,{start:text.length,length:node.length});text+=node.data;
    };
    const children=Array.from(field.childNodes), blocks=children.some(n=>n.nodeName==='DIV');
    if(children.length>20001)throw new Error('unsupported_editor');
    const bounds=[0];let seenBlock=false;
    for(let index=0;index<children.length;index++) {
      const node=children[index];
      visit();
      if(blocks && node.nodeName==='DIV' && !node.attributes.length) {
        if(index>0)text+='\n';
        seenBlock=true;
        if(node.childNodes.length>20001)throw new Error('unsupported_editor');
        const inner=[text.length];
        for(const [at,child] of Array.from(node.childNodes).entries()) {
          visit();
          // Chrome represents a blank block line as a sole BR placeholder.
          if(child.nodeName==='BR' && !child.attributes.length && node.childNodes.length===1) { /* empty line */ }
          // A native block whose text already ends in LF can have a final caret BR.
          else if(child.nodeName==='BR' && !child.attributes.length && at===node.childNodes.length-1 && text.endsWith('\n') && at>0) { /* caret placeholder */ }
          else leaf(child);
          inner.push(text.length);
        }
        positions.set(node,{bounds:inner});
      } else if(blocks) {
        if(seenBlock)throw new Error('unsupported_editor');
        // Native leading empty line: <br><div>second line</div>.
        if(index===0 && node.nodeName==='BR' && !node.attributes.length && children[1]?.nodeName==='DIV') { /* empty prefix line */ }
        else leaf(node);
      } else if(node.nodeName==='BR' && !node.attributes.length)text+='\n';
      else leaf(node);
      bounds.push(text.length);
    }
    positions.set(field,{bounds});
    return {text,offset(node,at) {
      const p=positions.get(node);
      if(!p || !Number.isInteger(at) || at<0)return null;
      return p.bounds?p.bounds[at]??null:at<=p.length?p.start+at:null;
    }};
  }
  globalThis.PrivacyGuardianEditorText=Object.freeze({map,read:field=>map(field).text});
})();
