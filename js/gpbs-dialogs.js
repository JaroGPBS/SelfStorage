/* Shared first-party dialogs; native print and installation prompts are deliberately untouched. */
(()=>{
 'use strict';
 let dialog,heading,message,input,yes,no,brand,pending=null;
 function initialize(){
  if(dialog)return;
  const style=document.createElement('style');
  style.textContent=`
#gpbsSharedDialog{position:fixed;inset:0;margin:auto;width:min(420px,calc(100vw - 28px));max-height:85dvh;overflow:auto;box-sizing:border-box;padding:20px;border:1px solid #dfe3e8;border-radius:12px;background:#fff;color:#293644;box-shadow:0 20px 70px #15203450;font:14px/1.5 system-ui,sans-serif}
#gpbsSharedDialog::backdrop{background:#15203480}
#gpbsSharedDialog .gpbs-dialog-brand{font-size:11px;color:#77828f;font-weight:700;letter-spacing:.04em;margin:0 0 5px}
#gpbsSharedDialog h2{color:inherit;font-size:18px;line-height:1.3;margin:0 0 12px}
#gpbsSharedDialog p{margin:0 0 12px;color:inherit;white-space:pre-wrap;overflow-wrap:anywhere}
#gpbsSharedDialog input{display:block;width:100%;min-height:44px;box-sizing:border-box;border:1px solid #ccd4dc;border-radius:6px;padding:8px 10px;font:inherit;color:#293644;background:#fff}
#gpbsSharedDialog .gpbs-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
#gpbsSharedDialog button{font:600 14px/1.2 system-ui,sans-serif;min-height:40px;min-width:80px;padding:9px 16px;border:1px solid #cdd5de;border-radius:6px;background:#fff;color:#293644;cursor:pointer}
#gpbsSharedDialog button[data-gpbs-yes]{background:#303943;border-color:#303943;color:#fff}
#gpbsSharedDialog [hidden]{display:none!important}
body:has(.app-shell) #gpbsSharedDialog{background:#23282f;color:#f1f3f5;border-color:#4b5560}
body:has(.app-shell) #gpbsSharedDialog button{background:#343c46;color:#fff;border-color:#586371}
body:has(.app-shell) #gpbsSharedDialog button[data-gpbs-yes]{background:#b72f36;border-color:#b72f36}
`;
  document.head.append(style);
  dialog=document.createElement('dialog');dialog.id='gpbsSharedDialog';dialog.setAttribute('aria-labelledby','gpbsSharedTitle');dialog.setAttribute('aria-describedby','gpbsSharedMessage');
  dialog.innerHTML='<form method="dialog"><div class="gpbs-dialog-brand">GPBS Storage</div><h2 id="gpbsSharedTitle"></h2><p id="gpbsSharedMessage"></p><input id="gpbsSharedInput" hidden aria-label="Wprowadź potwierdzenie" autocomplete="off"><div class="gpbs-dialog-actions"><button type="button" data-gpbs-no>Nie</button><button type="submit" data-gpbs-yes>Tak</button></div></form>';
  document.body.append(dialog);
  heading=dialog.querySelector('h2');message=dialog.querySelector('p');input=dialog.querySelector('input');yes=dialog.querySelector('[data-gpbs-yes]');no=dialog.querySelector('[data-gpbs-no]');brand=dialog.querySelector('.gpbs-dialog-brand');
  dialog.querySelector('form').addEventListener('submit',event=>{
   event.preventDefault();if(!pending)return;
   finish(pending.kind==='prompt'?input.value:true);
  });
  no.addEventListener('click',()=>finish(pending?.kind==='prompt'?null:false));
  dialog.addEventListener('cancel',event=>{event.preventDefault();finish(pending?.kind==='prompt'?null:false);});
  dialog.addEventListener('close',()=>{if(pending&&!dialog.open)finish(pending.kind==='prompt'?null:false);});
  window.addEventListener('pagehide',()=>{if(pending)finish(pending.kind==='prompt'?null:false);});
 }
 function finish(value){
  const task=pending;if(!task)return;pending=null;
  input.value='';if(dialog.open)dialog.close();task.resolve(value);
 }
 function open(kind,text,title,options={}){
  initialize();
  if(pending||dialog.open)return Promise.resolve(kind==='prompt'?null:false);
  heading.textContent=title||'Komunikat';message.textContent=String(text??'');brand.hidden=false;
  input.hidden=kind!=='prompt';input.disabled=kind!=='prompt';input.value='';
  input.type=options.pin?'password':'text';input.inputMode=options.pin?'numeric':'text';input.maxLength=options.pin?4:200;
  input.autocomplete=options.pin?'off':'off';input.setAttribute('aria-label',options.pin?'PIN administratora':'Treść potwierdzenia');
  no.hidden=kind==='alert';no.textContent=kind==='prompt'?'Anuluj':'Nie';yes.textContent=kind==='confirm'?'Tak':kind==='prompt'?'Zatwierdź':'OK';
  return new Promise(resolve=>{
   pending={kind,resolve};
   try{dialog.showModal();(kind==='prompt'?input:kind==='alert'?yes:no).focus();}
   catch{finish(kind==='prompt'?null:false);}
  });
 }
 window.GPBSDialogs=Object.freeze({
  confirm:(text,title='Potwierdzenie')=>open('confirm',text,title),
  alert:(text,title='Komunikat')=>open('alert',text,title),
  prompt:(text,options={})=>open('prompt',text,options.title||'Potwierdzenie',options)
 });
})();
