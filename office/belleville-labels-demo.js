/* Belleville: fictional NOK deliveries and real read-only parts catalogue. No print history or stock writes. */
(()=>{
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const demoDeliveries=[
{id:'m1',date:'26.11.2026',route:'DEMO-01',type:'FM',serial:'DEMO/26-FM-001',status:'NOK'},
{id:'m2',date:'26.11.2026',route:'DEMO-01',type:'LQ',serial:'DEMO/26-LQ-002',status:'NOK'},
{id:'m3',date:'26.11.2026',route:'DEMO-01',type:'RQ',serial:'DEMO/26-RQ-003',status:'NOK'},
{id:'m4',date:'25.11.2026',route:'DEMO-02',type:'XS',serial:'DEMO/26-XS-004',status:'NOK'},
{id:'m5',date:'25.11.2026',route:'DEMO-02',type:'DUO',serial:'DEMO/26-DUO-005',status:'NOK'},
{id:'m6',date:'25.11.2026',type:'FM',serial:'DEMO/26-FM-006',status:'OK'},
{id:'m7',date:'25.11.2026',type:'LQ',serial:'DEMO/26-LQ-007',status:'OK'},
{id:'m8',date:'25.11.2026',type:'RQ',serial:'DEMO/26-RQ-008',status:'OK'},
{id:'m9',date:'25.11.2026',type:'XS',serial:'DEMO/26-XS-009',status:'OK'}
];
// Only this demo catalogue is used until the actual Belleville module ledger
// and receipt workflow exist. No fictional modules are written to D1.
// Temporary OK samples for layout review, not a change to real receipt rules.
let deliveries=demoDeliveries,testModules=false,labelBusy=false;
const demoOkIds=['m6','m7','m8','m9'];
const initialModuleQueue=()=>deliveries.filter(p=>p.status==='NOK'||demoOkIds.includes(p.id)).map(p=>p.id);
let parts=[],partScope='',tab='modules',moduleQueue=new Set(initialModuleQueue()),
 selected=new Set(['m1','m2','m3']),queue=new Map(),printing=false,moduleQuery='',moduleMessage='';
function restoreDemoQueue(scope){
 moduleQueue=new Set(initialModuleQueue());selected=new Set(['m1','m2','m3']);moduleQuery='';moduleMessage='';tab='modules';
 try{
  const key='gpbs-bel-labels-demo-v1:'+scope;
  const seedKey=key+':ok-four-samples';
  const saved=JSON.parse(localStorage.getItem(key)||'null');
  if(Array.isArray(saved)){moduleQueue=new Set(saved.filter(id=>deliveries.some(p=>p.id===id)));selected.clear();}
  // Seed the four OK rows once, even in an existing browser queue.
  // Once confirmed, they must not reappear after refreshing.
  if(!localStorage.getItem(seedKey)){
   demoOkIds.forEach(id=>moduleQueue.add(id));
   localStorage.setItem(key,JSON.stringify([...moduleQueue]));
   localStorage.setItem(seedKey,'1');
  }
 }catch{}
}
function setTestModules(rows){
 testModules=Array.isArray(rows);
 if(!testModules){deliveries=demoDeliveries;restoreDemoQueue(partScope);return;}
 deliveries=rows.map(p=>({...p,date:String(p.date||'').replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3.$2.$1')}));
 moduleQueue=new Set(deliveries.filter(p=>p.pending).map(p=>p.id));
 selected=new Set([...selected].filter(id=>moduleQueue.has(id)));
 moduleMessage='';
}
function resetTestQueue(){setTestModules([]);selected.clear();queue.clear();moduleQuery='';}
async function setLabelPending(ids,pending){
 if(!testModules)return true;
 const response=await fetch('/api/fr-belleville-test',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'LABELS',ids,pending})});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się zapisać kolejki etykiet.');
 return true;
}
function saveDemoQueue(){
 if(testModules)return;
 try{localStorage.setItem('gpbs-bel-labels-demo-v1:'+partScope,JSON.stringify([...moduleQueue]));}catch{}
}
const pendingModules=()=>deliveries.filter(p=>moduleQueue.has(p.id));
const moduleMatches=()=>moduleQuery.trim()?deliveries.filter(p=>p.serial.toLocaleLowerCase('pl').includes(moduleQuery.trim().toLocaleLowerCase('pl'))):[];
const moduleStatus=p=>'<span class="'+(p.status==='NOK'?'bel-lab-nok':'bel-lab-ok')+'">'+esc(p.status)+'</span>';
function usePartScope(scope){
 if(partScope!==scope){queue.clear();parts=[];partScope=scope;restoreDemoQueue(scope);}
}
function enqueuePart(part,scope){
 const id=String(part?.id||'');
 if(!scope||!id||!String(part?.part_number||'').trim())throw Error('Część nie ma indeksu GPBS.');
 usePartScope(scope);
 const old=queue.get(id)||0;
 const count=Math.min(20,old+1);
 queue.set(id,count);
 tab='parts';
 return {count,added:count>old};
}
function setParts(rows,warehouseId,scope){
 usePartScope(scope);
 parts=rows.map(p=>({id:String(p.id),name:String(p.name||''),code:String(p.part_number||'').trim(),sap:String(p.sap_number||''),photoUrl:'/api/office?view='+(warehouseId?'partPhoto&warehouse='+encodeURIComponent(warehouseId):'frCatalogPhoto')+'&part='+encodeURIComponent(p.id)}))
  .sort((a,b)=>a.name.localeCompare(b.name,'pl',{sensitivity:'base'}));
 const allowed=new Set(parts.filter(p=>p.code).map(p=>p.id));
 for(const id of queue.keys())if(!allowed.has(id))queue.delete(id);
}
const current=()=>tab==='modules'?pendingModules().filter(p=>selected.has(p.id)):parts.flatMap(p=>Array.from({length:queue.get(p.id)||0},()=>p));
const label=(p,mode)=>mode==='modules'?'<article class="bel-lab-card"><div class="bel-lab-card-top"><img src="./gpbs-logo-print.svg?v=1" alt="GPBS"><small>Data przyjęcia: <b>'+esc(p.date)+'</b>'+(p.status==='NOK'?'<br>Numer trasy: <b>'+esc(p.route||'—')+'</b>':'')+'</small></div><div class="bel-lab-module-body"><div class="bel-lab-qr" data-bel-lab-qr="'+esc(p.serial)+'"></div><div class="bel-lab-data"><small>TYP</small><strong>'+esc(p.type)+'</strong><small>S/N</small><b class="bel-lab-serial">'+esc(p.serial)+'</b><small>STATUS</small><strong class="'+(p.status==='NOK'?'bel-lab-nok':'bel-lab-ok')+'">'+esc(p.status)+'</strong></div></div></article>':'<article class="bel-lab-card bel-lab-part-card"><div class="bel-lab-part-header"><div class="bel-lab-part-name">'+esc(p.name)+'</div><img class="bel-lab-part-logo" src="./gpbs-logo-print.svg?v=1" alt="GPBS"></div><div class="bel-lab-part-body"><div class="bel-lab-part-left"><div class="bel-lab-data"><small>INDEKS GPBS</small><b>'+esc(p.code)+'</b></div><div class="bel-lab-qr" data-bel-lab-qr="'+esc(p.code)+'"></div></div><div class="bel-lab-part-photo">'+(p.photoUrl?'<img src="'+esc(p.photoUrl)+'" alt="'+esc(p.name)+'">':'<span>ZDJĘCIE</span>')+'</div></div></article>';
function sheets(list,mode){
 let out='';
 for(let i=0;i<list.length;i+=4){out+='<section class="bel-lab-sheet">'+Array.from({length:4},(_,j)=>list[i+j]?label(list[i+j],mode):'<div class="bel-lab-blank"></div>').join('')+'</section>';}
 return out;
}
const OK_PER_PAGE=21;
const printItems=mode=>mode==='ok'?(tab==='modules'?current().filter(p=>p.status==='OK'):[]):tab==='modules'?current().filter(p=>p.status==='NOK'):current();
function okSheets(list){
 let out='';
 for(let i=0;i<list.length;i+=OK_PER_PAGE){
  out+='<section class="bel-lab-ok-sheet"><div class="bel-lab-ok-grid">'+list.slice(i,i+OK_PER_PAGE).map(p=>'<article class="bel-lab-ok-label"><div class="bel-lab-ok-qr" data-bel-lab-qr="'+esc(p.serial)+'"></div><b>'+esc(p.serial)+'</b></article>').join('')+'</div></section>';
 }
 return out;
}
// Print each front followed by its matching tape-alignment back.
// Keep the Office preview front-only. Back rows use the same height as the labels.
function okPrintSheets(list){
 let out='';
 for(let i=0;i<list.length;i+=OK_PER_PAGE){
  const batch=list.slice(i,i+OK_PER_PAGE);
  const rows=Math.ceil(batch.length/3);
  out+=okSheets(batch)+'<section class="bel-lab-ok-sheet bel-lab-ok-back" aria-label="Linie do taśmy dwustronnej">'+
   Array.from({length:rows},()=>'<div class="bel-lab-ok-back-row"></div>').join('')+'</section>';
 }
 return out;
}
function okPreview(list){
 return '<div class="bel-lab-ok-preview"><div class="bel-lab-preview-head"><strong>QR OK · A4 pionowo</strong><button type="button" class="btn dark" data-bel-lab-print-ok>Drukuj QR OK</button></div>'+okSheets(list)+'</div>';
}
function selectionSummary(){
 const chosen=current(),ok=printItems('ok').length,main=printItems('main').length;
 return ok?chosen.length+' etykiet · NOK: '+Math.ceil(main/4)+' A4 · OK: '+Math.ceil(ok/OK_PER_PAGE)+' A4':chosen.length+' etykiet · '+Math.ceil(main/4)+' kartek A4';
}
function qr(root){
 if(typeof QRCode!=='function')return;
 root.querySelectorAll('[data-bel-lab-qr]').forEach(n=>new QRCode(n,{text:n.dataset.belLabQr,width:180,height:180,colorDark:'#000000',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M}));
}
function photoFallback(img){
 const parent=img.parentElement;
 if(parent&&parent.classList.contains('bel-lab-part-photo')){
  const placeholder=document.createElement('span');placeholder.textContent='ZDJĘCIE';img.replaceWith(placeholder);
 }
}
function bindPhotos(root){
 root.querySelectorAll('.bel-lab-part-photo img').forEach(img=>{
  img.addEventListener('error',()=>photoFallback(img),{once:true});
  if(img.complete&&!img.naturalWidth)photoFallback(img);
 });
}
function refreshSelection(root){
 const chosen=current();
 root.querySelector('[data-bel-lab-summary]').textContent=chosen.length+' etykiet · '+Math.ceil(chosen.length/4)+' kartek A4';
 root.querySelector('[data-bel-lab-print]').disabled=!chosen.length;
 const preview=root.querySelector('[data-bel-lab-preview]');
 preview.innerHTML=chosen.length?sheets(chosen,tab):'<p>Wybierz etykiety do wydruku.</p>';
 qr(preview);bindPhotos(preview);
}
function searchMarkup(){
 const results=moduleMatches();
 return '<div class="bel-lab-module-search"><form data-bel-lab-find-form><input type="search" data-bel-lab-find value="'+esc(moduleQuery)+'" placeholder="Wpisz numer seryjny OK lub NOK…" aria-label="Numer seryjny modułu"><button type="submit" class="btn subtle">Szukaj</button></form><div data-bel-lab-results>'+resultsMarkup(results)+'</div><div class="bel-lab-module-message" role="status">'+esc(moduleMessage)+'</div></div>';
}
function resultsMarkup(results){
 if(!moduleQuery.trim())return '';
 if(!results.length)return '<p>Nie znaleziono modułu o podanym S/N.</p>';
 return results.map(p=>'<article class="bel-lab-result"><div class="bel-lab-result-head"><div class="bel-lab-result-serial"><small>Numer seryjny</small><strong>'+esc(p.serial)+'</strong></div><div class="bel-lab-result-status">'+moduleStatus(p)+'</div></div><div class="bel-lab-result-bottom"><div class="bel-lab-result-field"><small>Typ modułu</small><b>'+esc(p.type||'—')+'</b></div><div class="bel-lab-result-field"><small>Data przyjęcia</small><b>'+esc(p.date||'—')+'</b></div><button type="button" class="btn '+(moduleQueue.has(p.id)?'subtle':'dark')+'" data-bel-lab-add="'+esc(p.id)+'" '+(moduleQueue.has(p.id)?'disabled':'')+'>'+(moduleQueue.has(p.id)?'Na liście':'+ Dodaj do wydruku')+'</button></div></article>').join('');
}
function render(root,search=''){
 const query=String(search).trim().toLocaleLowerCase('pl');
 const data=(tab==='modules'?pendingModules():parts).filter(p=>!query||(tab==='modules'?Object.values(p):[p.name,p.code,p.sap]).join(' ').toLocaleLowerCase('pl').includes(query));
 const chosen=current(),okChosen=printItems('ok'),mainChosen=printItems('main');
 const rows=data.map(p=>tab==='modules'?'<tr><td><input type="checkbox" data-bel-lab-select="'+esc(p.id)+'" aria-label="Wybierz '+esc(p.serial)+'" '+(selected.has(p.id)?'checked':'')+'></td><td>'+esc(p.date)+'</td><td><b>'+esc(p.type)+'</b></td><td>'+esc(p.serial)+'</td><td>'+moduleStatus(p)+'</td></tr>':'<tr><td>'+esc(p.name)+'</td><td>'+esc(p.code||'—')+'</td><td>—</td><td>'+(p.code?'<input class="bel-lab-qty" type="number" min="0" max="20" inputmode="numeric" data-bel-lab-qty="'+esc(p.id)+'" value="'+(queue.get(p.id)||'')+'" placeholder="—" aria-label="Liczba etykiet: '+esc(p.name)+'">':'Brak indeksu GPBS')+'</td></tr>').join('');
 root.innerHTML='<div class="bel-lab-demo"><div class="bel-lab-tabs"><button type="button" class="btn '+(tab==='modules'?'dark':'subtle')+'" data-bel-lab-tab="modules">Moduły</button><button type="button" class="btn '+(tab==='parts'?'dark':'subtle')+'" data-bel-lab-tab="parts">Etykiety części</button></div><div class="bel-lab-banner">'+(tab==='modules'?'Etykiety modułów OK i NOK':'KATALOG CZĘŚCI BELLEVILLE · '+parts.length+' pozycji')+'</div><div class="bel-lab-layout"><div class="bel-lab-left-group'+(okChosen.length?' bel-lab-has-ok':'')+'"><div class="bel-lab-list">'+(tab==='modules'?searchMarkup()+'<div class="bel-lab-queue-title">Oczekujące na wydruk · '+pendingModules().length+'</div>':'')+'<div class="bel-lab-actions">'+(tab==='modules'?'<button type="button" class="btn subtle" data-bel-lab-all="1">Zaznacz wszystkie</button><button type="button" class="btn subtle" data-bel-lab-clear="1">Odznacz wszystkie</button>':'')+'<strong data-bel-lab-summary>'+selectionSummary()+'</strong></div><div class="bel-lab-scroll"><table class="table bel-lab-table"><thead>'+(tab==='modules'?'<tr><th></th><th>Data przyjęcia</th><th>Typ</th><th>Numer seryjny</th><th>Status</th></tr>':'<tr><th>Nazwa części</th><th>Indeks GPBS</th><th>Ostatni wydruk</th><th>Do wydruku</th></tr>')+'</thead><tbody>'+(rows||'<tr><td colspan="'+(tab==='modules'?5:4)+'">'+(tab==='modules'&&!pendingModules().length?'Brak etykiet oczekujących na wydruk.':'Brak wyników.')+'</td></tr>')+'</tbody></table></div>'+(tab==='modules'?'<div class="bel-lab-actions"><button type="button" class="btn subtle" data-bel-lab-confirm '+(chosen.length?'':'disabled')+'>Zatwierdź wydruk</button></div>':'')+'</div>'+(okChosen.length?okPreview(okChosen):'')+'</div><div class="bel-lab-preview"><div class="bel-lab-preview-head"><strong>Podgląd · A4 poziomo · 4 etykiety</strong><button type="button" class="btn dark" data-bel-lab-print '+(mainChosen.length?'':'disabled')+'>Drukuj etykiety</button></div><div data-bel-lab-preview>'+ (mainChosen.length?sheets(mainChosen,tab):'<p>Wybierz etykiety do wydruku.</p>')+'</div></div></div></div>';
 qr(root);bindPhotos(root);
 root.querySelectorAll('[data-bel-lab-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.belLabTab;render(root,search)});
 root.querySelectorAll('[data-bel-lab-select]').forEach(b=>b.onchange=()=>{b.checked?selected.add(b.dataset.belLabSelect):selected.delete(b.dataset.belLabSelect);render(root,search)});
 const fields=Array.from(root.querySelectorAll('[data-bel-lab-qty]'));
 fields.forEach((b,index)=>{
  const commit=()=>{
   const n=Math.max(0,Math.min(20,Math.floor(Number(b.value)||0)));
   const old=queue.get(b.dataset.belLabQty)||0;
   b.value=n?String(n):'';
   if(n===old)return;
   n?queue.set(b.dataset.belLabQty,n):queue.delete(b.dataset.belLabQty);
   refreshSelection(root);
  };
  b.onchange=commit;
  b.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();commit();const next=fields[index+1];if(next){next.focus();next.select();}else root.querySelector('[data-bel-lab-print]').focus();}};
 });
 const all=root.querySelector('[data-bel-lab-all]'),clear=root.querySelector('[data-bel-lab-clear]');
 if(all)all.onclick=()=>{data.forEach(p=>selected.add(p.id));render(root,search)};
 if(clear)clear.onclick=()=>{selected.clear();render(root,search)};
 if(tab==='modules'){
  const find=root.querySelector('[data-bel-lab-find]'),form=root.querySelector('[data-bel-lab-find-form]'),results=root.querySelector('[data-bel-lab-results]');
  function updateResults(){moduleQuery=find.value;results.innerHTML=resultsMarkup(moduleMatches());}
  find.addEventListener('input',updateResults);
  form.onsubmit=e=>{e.preventDefault();updateResults();};
  results.onclick=async e=>{
   const button=e.target.closest('[data-bel-lab-add]');if(!button||button.disabled||labelBusy)return;
   const p=deliveries.find(p=>p.id===button.dataset.belLabAdd);if(!p)return;
   labelBusy=true;button.disabled=true;
   try{await setLabelPending([p.id],true);}catch(err){await window.GPBSDialogs.alert(err.message,'Błąd etykiet');return;}finally{labelBusy=false;button.disabled=false;}
   moduleQueue.add(p.id);selected.add(p.id);saveDemoQueue();
   moduleQuery='';
   moduleMessage='Dodano do wydruku: '+p.serial;
   if(root.contains(form)){
    render(root,search);
    root.querySelector('[data-bel-lab-find]')?.focus();
   }
  };
  root.querySelector('[data-bel-lab-confirm]').onclick=async()=>{
   const ids=current().map(p=>p.id);if(!ids.length||labelBusy)return;
   const ok=printItems('ok').length,nok=printItems('main').length;
   labelBusy=true;
   const approved=await window.GPBSDialogs.confirm('Potwierdzić wydruk i usunąć '+ids.length+' pozycji z kolejki?'+(ok&&nok?' (NOK: '+nok+', OK: '+ok+'. Upewnij się, że oba wydruki są gotowe.)':''),'Potwierdzenie wydruku etykiet');
   if(!approved||!root.isConnected||JSON.stringify(current().map(p=>p.id))!==JSON.stringify(ids)){labelBusy=false;return;}
   try{await setLabelPending(ids,false);}catch(err){await window.GPBSDialogs.alert(err.message,'Błąd etykiet');return;}finally{labelBusy=false;}
   ids.forEach(id=>{moduleQueue.delete(id);selected.delete(id);});
   saveDemoQueue();moduleMessage='Zatwierdzono wydruk: '+ids.length+' poz.';render(root,search);
  };
 }
 root.querySelector('[data-bel-lab-print]').onclick=()=>print('main');
 const okButton=root.querySelector('[data-bel-lab-print-ok]');if(okButton)okButton.onclick=()=>print('ok');
}
async function print(mode='main'){
 const items=printItems(mode);
 if(printing||!items.length)return;
 if(typeof QRCode!=='function'){await window.GPBSDialogs.alert('Nie wczytano generatora QR.','Błąd wydruku');return;}
 printing=true;
 const root=document.createElement('div');root.id='belLabPrintRoot';root.innerHTML=mode==='ok'?okPrintSheets(items):sheets(items,tab);document.body.append(root);qr(root);bindPhotos(root);
 const style=document.createElement('style');style.id='belLabPageStyle';style.textContent=mode==='ok'?'@page{size:A4 portrait;margin:0}':'@page{size:A4 landscape;margin:0}';document.head.append(style);
 try{await Promise.all([...root.querySelectorAll('img')].map(img=>img.decode?.().catch(()=>photoFallback(img))));document.body.classList.add('printing-bel-labels');if(mode==='ok')document.body.classList.add('printing-bel-labels-ok');window.print();}
 catch(e){cleanup();await window.GPBSDialogs.alert('Nie udało się przygotować wydruku.','Błąd wydruku');}
}
function cleanup(){if(!printing)return;document.body.classList.remove('printing-bel-labels','printing-bel-labels-ok');document.getElementById('belLabPrintRoot')?.remove();document.getElementById('belLabPageStyle')?.remove();printing=false;}
window.addEventListener('afterprint',cleanup);
window.GPBSBellevilleLabelsDemo={render,setParts,enqueuePart,setTestModules,resetTestQueue};
})();
