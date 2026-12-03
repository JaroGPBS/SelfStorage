/* Private sticky notes: one cached read for both authorized markets, explicit writes. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const trigger=$('officeStickyButton'),dialog=$('officeStickyDialog'),form=$('officeStickyForm'),input=$('officeStickyText'),list=$('officeStickyList'),status=$('officeStickyStatus'),save=$('officeStickySave'),add=$('officeStickyAdd');
let account='',market='',notes=[],loaded=false,loading=null,busy=false,error='',epoch=0,edit=null,remove=null,addId=null,composing=false;
const hiddenNotes=new Set(),positions=new Map();
const isOpen=()=>!dialog.hidden;
const angles=[-3,2.5,-1.5,3,-2,1.5];
function layoutBoard(){
 if(!isOpen())return;
 const sidebar=document.querySelector('.sidebar'),rect=sidebar?.getBoundingClientRect();
 const left=rect&&rect.width>0&&rect.left>=0&&rect.right<window.innerWidth*.45?Math.ceil(rect.right)+16:12;
 dialog.style.left=left+'px';
 dialog.style.top=Math.max(12,Math.ceil(trigger.getBoundingClientRect().bottom)+12)+'px';
}
function closeBoard(){dialog.hidden=true;trigger.setAttribute('aria-expanded','false');resetEditor();hiddenNotes.clear();positions.clear();list.replaceChildren();}
function openBoard(){dialog.hidden=false;trigger.setAttribute('aria-expanded','true');hiddenNotes.clear();positions.clear();layoutBoard();}
function placeCard(card,note,index){
 card.style.setProperty('--sticky-angle',angles[index%angles.length]+'deg');
 const pos=positions.get(note.id)||{x:0,y:0};
 card.style.setProperty('--sticky-x',pos.x+'px');card.style.setProperty('--sticky-y',pos.y+'px');
}
function enableDrag(card,handle,note){
 handle.addEventListener('pointerdown',e=>{
  if(e.button!==0||e.target.closest('button'))return;
  e.preventDefault();const start=positions.get(note.id)||{x:0,y:0},rect=card.getBoundingClientRect(),bounds=list.getBoundingClientRect(),sx=e.clientX,sy=e.clientY;
  handle.setPointerCapture(e.pointerId);card.classList.add('is-dragging');
  const move=ev=>{
   if(ev.pointerId!==e.pointerId)return;
   const dx=Math.max(bounds.left-rect.left,Math.min(bounds.right-rect.right,ev.clientX-sx));
   const dy=Math.max(bounds.top-rect.top,Math.min(bounds.bottom-rect.bottom,ev.clientY-sy));
   const pos={x:start.x+dx,y:start.y+dy};positions.set(note.id,pos);
   card.style.setProperty('--sticky-x',pos.x+'px');card.style.setProperty('--sticky-y',pos.y+'px');
  };
  const end=ev=>{if(ev.pointerId!==e.pointerId)return;handle.removeEventListener('pointermove',move);handle.removeEventListener('lostpointercapture',end);card.classList.remove('is-dragging');};
  handle.addEventListener('pointermove',move);handle.addEventListener('lostpointercapture',end);
 });
}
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
const iconPaths={
 check:['M20 6 9 17l-5-5'],
 pencil:['M12 19h9','M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z'],
 trash:['M3 6h18','M8 6V3h8v3','M5 6l1 15h12l1-15','M10 10v7','M14 10v7']
};
function iconAction(label,icon,fn,cls){
 const b=action('',fn,cls);b.title=label;b.setAttribute('aria-label',label);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'17',height:'17',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
 for(const d of iconPaths[icon]){const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',d);svg.append(p);}
 b.append(svg);return b;
}
function formatDate(raw){const d=new Date(raw);return isNaN(d.getTime())?'':new Intl.DateTimeFormat('pl-PL',{dateStyle:'short',timeStyle:'short'}).format(d);}
function render(){
 count();if(!isOpen())return;
 layoutBoard();
 const active=items().filter(n=>!n.done_at&&!hiddenNotes.has(n.id));
 add.disabled=busy||Boolean(loading)||!loaded;
 add.setAttribute('aria-expanded',String(composing));
 form.hidden=!composing;
 input.disabled=busy||Boolean(loading)||!loaded;
 save.disabled=busy||Boolean(loading)||!loaded||!input.value.trim();
 save.textContent=edit?'Zapisz zmianę':'Przyklej';
 $('officeStickyCancelEdit').disabled=busy;
 status.textContent=error||(loading?'Wczytywanie…':'');
 status.hidden=!status.textContent;
 list.replaceChildren();
 for(const [index,note] of active.entries()){
  const card=element('article',undefined,'office-sticky-card');
  const head=element('div',undefined,'office-sticky-card-head');
  const date=element('small',formatDate(note.created_at));date.title='Przeciągnij, aby przesunąć karteczkę';
  const close=action('×',()=>{if(edit?.id===note.id)resetEditor();hiddenNotes.add(note.id);positions.clear();render();},'office-sticky-card-close');close.title='Ukryj karteczkę';close.setAttribute('aria-label','Ukryj karteczkę (bez usuwania)');
  head.append(date,close);card.append(head,element('p',note.note));placeCard(card,note,index);enableDrag(card,head,note);
  const controls=element('div',undefined,'office-sticky-card-actions');
  if(remove===note.id){
   controls.classList.add('is-confirming');
   controls.append(element('span','Usunąć karteczkę?'),iconAction('Potwierdź usunięcie','trash',()=>void mutate('delete',note),'sticky-delete'),action('Anuluj',()=>{remove=null;render();}));
  }else{
   controls.append(iconAction('Wykonano','check',()=>void mutate('done',note),'sticky-done'),iconAction('Edytuj','pencil',()=>{edit=note;composing=true;addId=null;input.value=note.note;remove=null;message('');render();input.focus();},'sticky-edit'),iconAction('Usuń','trash',()=>{remove=note.id;render();},'sticky-delete'));
  }
  card.append(controls);list.append(card);
 }
 list.classList.toggle('has-overflow',list.scrollHeight>list.clientHeight+1);
}
function resetEditor(){edit=null;remove=null;addId=null;composing=false;input.value='';form.hidden=true;}
function reset(){
 ++epoch;account='';market='';notes=[];loaded=false;loading=null;busy=false;error='';resetEditor();list.replaceChildren();status.textContent='';
 closeBoard();trigger.classList.add('hidden');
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
  closeBoard();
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
   if(kind!=='edit')positions.clear();
   if(kind==='add'||kind==='edit'||edit?.id===id)resetEditor();
   remove=null;
  }
 }catch(ex){if(belongs(e,a))message(ex.message);}
 finally{if(belongs(e,a)){busy=false;render();}}
}
trigger.addEventListener('click',()=>{
 onViewChange();if(!account||!market)return;
 if(isOpen()){if(!busy)closeBoard();return;}
 openBoard();render();
 if(!loaded)void load(true);else add.focus();
});
$('officeStickyClose').addEventListener('click',()=>{if(!busy)closeBoard();});
window.addEventListener('resize',()=>{if(isOpen()){positions.clear();render();}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&isOpen()&&!busy&&!document.querySelector('dialog[open]')){closeBoard();trigger.focus();}});
$('officeStickyCancelEdit').addEventListener('click',()=>{resetEditor();message('');render();});
add.addEventListener('click',()=>{if(busy||loading||!loaded)return;if(composing){if(input.value.trim()) {input.focus();return;}resetEditor();render();return;}resetEditor();composing=true;message('');render();input.focus();});
input.addEventListener('input',()=>{save.disabled=busy||Boolean(loading)||!loaded||!input.value.trim();});
form.addEventListener('submit',e=>{
 e.preventDefault();const text=input.value.trim();if(!composing||!text||text.length>2000)return;
 void mutate(edit?'edit':'add',edit,text);
});
window.GPBSOfficeStickyNotes={onViewChange,reset,refresh:()=>load(true)};
onViewChange();
})();