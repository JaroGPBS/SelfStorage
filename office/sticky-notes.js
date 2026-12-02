/* Private sticky notes: one cached read for both authorized markets, explicit writes. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const trigger=$('officeStickyButton'),dialog=$('officeStickyDialog'),form=$('officeStickyForm'),input=$('officeStickyText'),list=$('officeStickyList'),status=$('officeStickyStatus'),save=$('officeStickySave'),history=$('officeStickyHistory');
let account='',market='',notes=[],loaded=false,loading=null,busy=false,error='',epoch=0,edit=null,remove=null,addId=null,showDone=false;
const context=()=>window.GPBSOfficeStickyContext?.()||{};
const marketName=m=>m==='PL'?'Polska':'Francja';
const belongs=(e,a)=>e===epoch&&a===account&&context().userId===a;
const items=()=>notes.filter(n=>n.market===market);
function message(text){error=text;status.textContent=text;}
function count(){
 const n=items().filter(x=>!x.done_at).length;
 trigger.textContent='Żółte karteczki ('+(loaded?n:'…')+')';
 trigger.setAttribute('aria-label','Prywatne żółte karteczki – '+marketName(market)+(loaded?', aktywne: '+n:''));
 trigger.classList.toggle('hidden',!account||!market);
}
function element(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function action(label,fn,cls){const b=element('button',label,cls||'');b.type='button';b.disabled=busy||Boolean(loading)||!loaded;b.addEventListener('click',fn);return b;}
function formatDate(raw){const d=new Date(raw);return isNaN(d.getTime())?'':new Intl.DateTimeFormat('pl-PL',{dateStyle:'short',timeStyle:'short'}).format(d);}
function render(){
 count();if(!dialog.open)return;
 $('officeStickyTitle').textContent='Żółte karteczki – '+marketName(market);
 const current=items(),active=current.filter(n=>!n.done_at),done=current.filter(n=>n.done_at).sort((a,b)=>String(b.done_at).localeCompare(String(a.done_at)));
 history.textContent=(showDone?'Ukryj wykonane':'Wykonane')+' ('+done.length+')';
 history.setAttribute('aria-expanded',String(showDone));
 history.disabled=!loaded||busy||Boolean(loading);
 input.disabled=busy||Boolean(loading)||!loaded;
 save.disabled=busy||Boolean(loading)||!loaded||!input.value.trim();
 save.textContent=edit?'Zapisz zmianę':'Przyklej';
 $('officeStickyCancelEdit').hidden=!edit;
 $('officeStickyCancelEdit').disabled=busy;
 status.textContent=error||(loading?'Wczytywanie…':'');
 list.replaceChildren();
 const rows=showDone?active.concat(done):active;
 if(!rows.length)list.append(element('p',loaded?'Brak aktywnych karteczek.':'Karteczki nie zostały jeszcze wczytane.','office-sticky-empty'));
 for(const note of rows){
  const card=element('article',undefined,'office-sticky-card'+(note.done_at?' is-done':''));
  card.append(element('small',formatDate(note.created_at)+(note.done_at?' · Wykonano: '+formatDate(note.done_at):'')),element('p',note.note));
  const controls=element('div',undefined,'office-sticky-card-actions');
  if(remove===note.id){
   controls.append(element('span','Usunąć karteczkę?'),action('Usuń',()=>void mutate('delete',note),'sticky-delete'),action('Anuluj',()=>{remove=null;render();}));
  }else{
   if(!note.done_at){
    controls.append(action('✓ Wykonano',()=>void mutate('done',note),'sticky-done'),action('Edytuj',()=>{edit=note;input.value=note.note;remove=null;message('');render();input.focus();}));
   }
   controls.append(action('Usuń',()=>{remove=note.id;render();},'sticky-delete'));
  }
  card.append(controls);list.append(card);
 }
}
function resetEditor(){edit=null;remove=null;addId=null;input.value='';}
function reset(){
 ++epoch;account='';market='';notes=[];loaded=false;loading=null;busy=false;error='';showDone=false;resetEditor();list.replaceChildren();status.textContent='';
 if(dialog.open)dialog.close();trigger.classList.add('hidden');
}
async function request(method,body){
 const res=await fetch('/api/office-sticky-notes',{method,credentials:'same-origin',cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok||!data.ok)throw Error(data.error||'Nie udało się połączyć z karteczkami.');
 return data;
}
async function load(force=false){
 if(!account||!market||busy)return;
 if(loading)return loading;
 if(loaded&&!force)return;
 const e=epoch,a=account;
 error='';
 const task=(async()=>{
  try{
   const data=await request('GET');
   if(!belongs(e,a))return;
   if(data.ownerId!==a||!Array.isArray(data.notes))throw Error('Zmieniono konto. Odśwież Office.');
   notes=data.notes;loaded=true;
  }catch(ex){if(belongs(e,a))message(ex.message);}
 })();
 loading=task;render();
 try{await task;}finally{if(belongs(e,a)&&loading===task){loading=null;render();}}
}
function onViewChange(){
 const ctx=context(),next=String(ctx.userId||''),nextMarket=['PL','FR'].includes(ctx.market)?ctx.market:'';
 if(next!==account){reset();account=next;}
 if(market!==nextMarket){
  market=nextMarket;
  if(dialog.open)dialog.close();
  resetEditor();showDone=false;
 }
 count();
 // Read once on entering a market, not on every navigation. Failed reads may
 // be retried by opening the dialog or manual synchronization.
 if(account&&market&&!loaded&&!loading&&!error)void load();
}
async function mutate(kind,note,text){
 if(busy||loading||!loaded||!market||!account)return;
 const e=epoch,a=account,m=market;
 const id=note?.id||(addId??=crypto.randomUUID());
 busy=true;message('');render();
 try{
  const data=await request('POST',{action:kind,market:m,id,note:text,revision:note?.revision,expectedOwner:a});
  if(!belongs(e,a))return;
  if(data.ownerId!==a||data.note?.id!==id||data.note?.market!==m)throw Error('Nieprawidłowa odpowiedź zapisu.');
  notes=notes.filter(x=>!(x.id===id&&x.market===m));
  if(!data.deleted)notes.unshift(data.note);
  if(m===market){
   if(kind==='add'||kind==='edit'||edit?.id===id)resetEditor();
   remove=null;
  }
 }catch(ex){if(belongs(e,a))message(ex.message);}
 finally{if(belongs(e,a)){busy=false;render();}}
}
trigger.addEventListener('click',()=>{
 onViewChange();if(!account||!market||dialog.open)return;
 dialog.showModal();render();
 if(!loaded)void load(true);else input.focus();
});
$('officeStickyClose').addEventListener('click',()=>{if(!busy)dialog.close();});
dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
dialog.addEventListener('close',()=>{resetEditor();showDone=false;list.replaceChildren();});
$('officeStickyCancelEdit').addEventListener('click',()=>{resetEditor();message('');render();});
history.addEventListener('click',()=>{showDone=!showDone;remove=null;render();});
input.addEventListener('input',()=>{save.disabled=busy||Boolean(loading)||!loaded||!input.value.trim();});
form.addEventListener('submit',e=>{
 e.preventDefault();const text=input.value.trim();if(!text||text.length>2000)return;
 void mutate(edit?'edit':'add',edit,text);
});
window.GPBSOfficeStickyNotes={onViewChange,reset,refresh:()=>load(true)};
onViewChange();
})();