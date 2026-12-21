import { loadState } from './storage.js';
import './install.js?v=1';
import {startModuleCapture,stopModuleCapture,createPlateOcrSession} from './belleville-module-scan.js?v=10';
import {checkBellevilleSerial,belleSerialMissingMessage,cleanBellevilleModuleQr,mergeBellevillePrefixes,matchBellevillePrefixes} from './belleville-serial-match.js?v=2';

function normalizeRoleLabel(value) {
  const role = String(value || '').trim().toUpperCase();
  if (role === 'KIEROWNIK') return 'KOORDYNATOR';
  return role;
}

function ensureVehiclePartsButton() {
  const grid = document.querySelector('#screenVisit .action-grid');
  if (!grid) return null;

  let button = document.getElementById('vehiclePartsBtn');
  if (button) return button;

  button = document.createElement('button');
  button.id = 'vehiclePartsBtn';
  button.className = 'btn btn-secondary vehicle-visit-btn hidden';
  button.type = 'button';

  const kicker = document.createElement('span');
  kicker.className = 'hidden';
  kicker.textContent = 'AUTO';

  const title = document.createElement('span');
  title.textContent = 'Stan auta';

  button.append(kicker, title);

  grid.insertAdjacentElement('afterend', button);

  return button;
}

function normalizeWarehouse(item) {
  if (!item || typeof item !== 'object') return null;

  const nazwa = String(item.nazwa ?? item.Nazwa ?? item.name ?? '').trim();
  const kod = String(
    item.kod ??
    item.kodQr ??
    item.KOD ??
    item.kodMagazynu ??
    item.code ??
    ''
  ).trim().toUpperCase();
  const id = String(item.id ?? item.ID ?? item.idMagazynu ?? '').trim();
  const rawActive = item.aktywny ?? item.Aktywny ?? item.active ?? true;
  const activeText = String(rawActive).trim().toUpperCase();
  const aktywny = rawActive === true || ['TAK', 'TRUE', '1', 'AKTYWNY'].includes(activeText);

  if (!nazwa || !id || !aktywny) return null;
  return { id, nazwa, kod, aktywny: true };
}

function getAdminWarehouses(saved) {
  const liveWarehouses = Array.isArray(saved?.startData?.magazyny)
    ? saved.startData.magazyny.map(normalizeWarehouse).filter(Boolean)
    : [];

  const unique = new Map();

  for (const warehouse of liveWarehouses) {
    unique.set(warehouse.id || warehouse.kod || warehouse.nazwa, warehouse);
  }

  return Array.from(unique.values()).sort((a, b) => a.nazwa.localeCompare(b.nazwa, 'pl'));
}

function ensureAdminWarehousePicker() {
  const scanArea = document.querySelector('#screenWarehouse .warehouse-scan-area');
  if (!scanArea) return null;

  let picker = document.getElementById('adminWarehousePicker');
  if (picker) return picker;

  picker = document.createElement('div');
  picker.id = 'adminWarehousePicker';
  picker.className = 'admin-warehouse-picker hidden';
  picker.style.width = '100%';
  picker.style.maxWidth = '520px';
  picker.style.margin = '0 auto';

  const title = document.createElement('h2');
  title.className = 'admin-warehouse-title';
  title.textContent = 'Wybierz magazyn';
  title.style.margin = '0 0 20px';
  title.style.fontSize = '26px';
  title.style.lineHeight = '1.15';

  const list = document.createElement('div');
  list.id = 'adminWarehouseList';
  list.className = 'admin-warehouse-list';
  list.style.display = 'grid';
  list.style.gap = '9px';
  list.style.maxHeight = 'min(42dvh, 340px)';
  list.style.overflowY = 'auto';
  list.style.padding = '1px 2px';
  list.style.overscrollBehavior = 'contain';

  picker.append(title, list);
  scanArea.prepend(picker);

  return picker;
}

function startWarehouseFromPicker(code) {
  const input = document.getElementById('warehouseCodeInput');
  const confirmButton = document.getElementById('manualWarehouseBtn');
  if (!input || !confirmButton || !code) return;

  input.value = code;
  confirmButton.click();
}

function canBelleville(saved=loadState()){
 const team=saved?.team;
 return !!team?.id&&normalizeRoleLabel(team.rola)!=='EKIPA'&&
  (normalizeRoleLabel(team.rola)==='ADMIN'&&String(team.nazwa||'').toUpperCase()==='JJ'||
   saved.startData?.magazyny?.some(w=>String(w.nazwa||w.name||'').toLowerCase().includes('belleville')));
}
function canBellevilleOperation(operation,saved=loadState()){
 if(!canBelleville(saved))return false;
 const features=saved.team.features||{};
 return operation==='INVENTORY'?features.inventory!==false:operation==='PZ'?features.pz!==false:operation==='WZ'?features.wz!==false:
  ['VISIT','EKIPY'].includes(operation)?(features.pz!==false||features.wz!==false):false;
}
// One persistent local draft per authenticated warehouse employee.
const BELLEVILLE_LEGACY_SESSION_KEY='gpbs-belleville-live-transport-session-v1';
const BELLEVILLE_DRAFT_PREFIX='gpbs-belleville-live-transport-draft-v1:';
const bel=id=>document.getElementById(id);
let bellevilleView='menu',belDirection='PZ',belTab='modules',belPlan=null,belPlanOptions=[],belPlanState='',belPlanToken=0,belPlanLoading=false;
// Authorization for the currently open inventory area, never persisted with the draft.
let inventoryPinGrant=null,inventoryPinRequest=0;
function inventoryUnlocked(){
 return !!inventoryPinGrant&&inventoryPinGrant===String(loadState()?.team?.id||'')&&canBellevilleOperation('INVENTORY');
}
function isInventoryOwner(saved=loadState()){
 return normalizeRoleLabel(saved?.team?.rola)==='ADMIN'&&String(saved?.team?.nazwa||'').trim().toUpperCase()==='JJ';
}
async function openOwnerInventory(){
 const button=bel('belInventoryStart'),owner=String(loadState()?.team?.id||'');
 if(button.disabled||!isInventoryOwner()||!canBellevilleOperation('INVENTORY'))return;
 const token=++inventoryPinRequest;
 const active=()=>token===inventoryPinRequest&&bellevilleView==='menu'&&bel('screenBelleville').classList.contains('active')&&owner===String(loadState()?.team?.id||'')&&isInventoryOwner()&&canBellevilleOperation('INVENTORY');
 button.disabled=true;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  if(!navigator.onLine)throw Error('Do odblokowania inwentaryzacji potrzebne jest połączenie z internetem.');
  const response=await fetch('/api/fr',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'ODBLOKUJ_INWENTARYZACJE_BELLEVILLE',payload:{}}),signal:controller.signal});
  const data=await response.json();
  if(!active())return;
  if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się odblokować inwentaryzacji.');
  inventoryPinGrant=owner;showBellevilleView('inventory');
 }catch(error){if(active())belAlert(error.name==='AbortError'?'Brak odpowiedzi serwera. Spróbuj ponownie.':error.message||'Nie udało się odblokować inwentaryzacji.');}
 finally{clearTimeout(timer);button.disabled=false;}
}
function openInventoryPin(){
 if(!canBellevilleOperation('INVENTORY'))return;
 inventoryPinGrant=null;inventoryPinRequest++;
 if(isInventoryOwner()){void openOwnerInventory();return;}
 const dialog=bel('belInventoryPinDialog');
 bel('belInventoryPin').value='';bel('belInventoryPinStatus').textContent='';
 bel('belInventoryPinSubmit').disabled=false;
 dialog.showModal();bel('belInventoryPin').focus();
}
async function submitInventoryPin(event){
 event.preventDefault();
 const dialog=bel('belInventoryPinDialog'),button=bel('belInventoryPinSubmit'),field=bel('belInventoryPin'),status=bel('belInventoryPinStatus');
 if(button.disabled||!dialog.open||!canBellevilleOperation('INVENTORY'))return;
 const pin=field.value,owner=String(loadState()?.team?.id||'');
 if(!/^[0-9]{4}$/.test(pin))return;
 if(!navigator.onLine){status.textContent='Do odblokowania inwentaryzacji potrzebne jest połączenie z internetem.';return;}
 const token=++inventoryPinRequest;button.disabled=true;field.disabled=true;status.textContent='Sprawdzanie PIN-u…';
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{
  const response=await fetch('/api/fr',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'ODBLOKUJ_INWENTARYZACJE_BELLEVILLE',payload:{pin}}),signal:controller.signal});
  const data=await response.json();
  if(token!==inventoryPinRequest||!dialog.open||owner!==String(loadState()?.team?.id||'')||!canBellevilleOperation('INVENTORY'))return;
  if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się sprawdzić PIN-u.');
  inventoryPinGrant=owner;field.value='';dialog.close();showBellevilleView('inventory');
 }catch(error){
  if(token===inventoryPinRequest&&dialog.open){status.textContent=error.name==='AbortError'?'Brak odpowiedzi serwera. Spróbuj ponownie.':error.message||'Nie udało się sprawdzić PIN-u.';field.value='';}
 }finally{
  clearTimeout(timer);
  if(token===inventoryPinRequest){button.disabled=false;field.disabled=false;if(dialog.open)field.focus();}
 }
}
function belDraftKey(teamId){return BELLEVILLE_DRAFT_PREFIX+encodeURIComponent(String(teamId));}

let belMessageResolve=null;
function belMessage(text,confirmation=false,labels=null){
 const dialog=bel('belMessageDialog');
 if(dialog.open)return Promise.resolve(false);
 bel('belMessageTitle').textContent=labels?.title||'GPBS Storage';
 bel('belMessageText').textContent=text;
 bel('belMessageNo').classList.toggle('hidden',!confirmation);
 bel('belMessageYes').textContent=labels?.yes||(confirmation?'Tak':'OK');
 bel('belMessageNo').textContent=labels?.no||'Nie';
 dialog.returnValue='no';
 return new Promise(resolve=>{
  belMessageResolve=resolve;
  dialog.showModal();
  (confirmation?bel('belMessageNo'):bel('belMessageYes')).focus();
 });
}
function belAlert(text){void belMessage(text);}
function belConfirm(text){return belMessage(text,true);}

function getBellevilleSession(){
 const team=loadState()?.team;
 if(!canBelleville()||!team?.id)return null;
 const teamId=String(team.id);
 try{
  const key=belDraftKey(teamId);
  let saved=JSON.parse(localStorage.getItem(key)||'null');
  // Migrate an existing open draft if its old browser session still exists.
  if(!saved){
   const legacy=JSON.parse(sessionStorage.getItem(BELLEVILLE_LEGACY_SESSION_KEY)||'null');
   if(legacy?.teamId===teamId&&legacy.route&&legacy.plate){
    saved=legacy;
    try{
     localStorage.setItem(key,JSON.stringify(saved));
     sessionStorage.removeItem(BELLEVILLE_LEGACY_SESSION_KEY);
    }catch(error){console.warn('Nie udało się przenieść dotychczasowej wizyty do trwałej pamięci.',error);}
   }
  }
  if(saved?.teamId!==teamId||!saved.route||!saved.plate)return null;
  saved.operations??={PZ:{modules:[],parts:[],done:false},WZ:{modules:[],parts:[],done:false}};
  return saved;
 }catch(error){console.warn('Nie udało się odczytać wizyty Belleville.',error);return null;}
}
function saveBellevilleSession(session){
 const teamId=String(loadState()?.team?.id||'');
 if(!teamId||session.teamId!==teamId||!canBelleville())return false;
 try{
  localStorage.setItem(belDraftKey(teamId),JSON.stringify(session));
  return true;
 }catch(error){console.warn('Błąd zapisu wizyty Belleville.',error);belAlert('Nie udało się zapisać wizyty w trwałej pamięci telefonu. Pozycja nie została zapisana.');return false;}
}
function clearBellevilleSession(){
 const teamId=String(loadState()?.team?.id||'');
 if(!teamId||!canBelleville())return false;
 try{
  // Remove only this employee's draft; do not touch other local data.
  const legacy=JSON.parse(sessionStorage.getItem(BELLEVILLE_LEGACY_SESSION_KEY)||'null');
  if(legacy?.teamId===teamId)sessionStorage.removeItem(BELLEVILLE_LEGACY_SESSION_KEY);
  localStorage.removeItem(belDraftKey(teamId));
 }catch(error){console.warn('Błąd zamknięcia wizyty Belleville.',error);belAlert('Nie udało się zakończyć wizyty w pamięci telefonu. Spróbuj ponownie.');return false;}
 belWzSnapshot=null;
 belPlanToken++;belPlan=null;belPlanOptions=[];belPlanState='';belPlanLoading=false;return true;
}
// Persist only the screen pointer. The existing per-user visit draft remains authoritative.
const BEL_VISIT_VIEW_PREFIX='gpbs-belleville-visit-view-v1:';
function rememberBellevilleVisitView(view=bellevilleView){
 const teamId=String(loadState()?.team?.id||'');if(!teamId)return;
 try{
  const key=BEL_VISIT_VIEW_PREFIX+encodeURIComponent(teamId),s=getBellevilleSession();
  if(s&&['visit','operation'].includes(view))localStorage.setItem(key,JSON.stringify({startedAt:s.startedAt,view,direction:belDirection,tab:belTab}));
  else localStorage.removeItem(key);
 }catch{}
}
window.gpbsForgetBellevilleView=()=>rememberBellevilleVisitView('menu');
window.gpbsRestoreBellevilleVisit=()=>{
 const s=getBellevilleSession();if(!s)return false;
 let pointer;try{pointer=JSON.parse(localStorage.getItem(BEL_VISIT_VIEW_PREFIX+encodeURIComponent(s.teamId))||'null');}catch{return false;}
 if(pointer?.startedAt!==s.startedAt||!['visit','operation'].includes(pointer.view))return false;
 if(pointer.view==='operation'&&(!['PZ','WZ'].includes(pointer.direction)||!canBellevilleOperation(pointer.direction)))return false;
 document.querySelectorAll('#screenBelleville .belleville-option').forEach(button=>button.classList.toggle('hidden',!canBellevilleOperation(button.dataset.bellevilleOperation)));
 document.querySelectorAll('.screen').forEach(screen=>screen.classList.toggle('active',screen.id==='screenBelleville'));
 bel('bellevilleInfo').classList.add('hidden');
 if(pointer.view==='operation'){
  enterBellevilleOperation(pointer.direction);
  belTab=pointer.tab==='parts'?'parts':'modules';renderBellevilleRows();rememberBellevilleVisitView();
 }else showBellevilleView('visit');
 return true;
};
function showBellevilleView(view){
 if(['inventory','moduleInventory','partInventory'].includes(view)&&!inventoryUnlocked())view='menu';
 if(!['inventory','moduleInventory','partInventory'].includes(view)){inventoryPinGrant=null;inventoryPinRequest++;}
 bellevilleView=view;rememberBellevilleVisitView(view);
 bel('belMainTitle').textContent=view==='inventory'?'Inwentaryzacja':'Belleville';
 const sections={menu:'bellevilleMenuView',form:'bellevilleTransportForm',visit:'bellevilleVisitView',operation:'bellevilleOperationView',supplyForm:'belSupplyForm',supply:'belSupplyWork',inventory:'belInventoryMenu',moduleInventory:'belModuleInventoryWork',partInventory:'belPartInventoryWork'};
 for(const [name,id] of Object.entries(sections))bel(id).classList.toggle('hidden',name!==view);
 if(view==='menu'){
  bel('belStartVisit').textContent=getBellevilleSession()?'Wznów wizytę':'Rozpocznij wizytę';
  bel('belSupplyStart').textContent=getSupplyDraft()?'Wznów zaopatrzenie ekip':'Zaopatrzenie ekip';
 }else if(view==='visit'){
  const s=getBellevilleSession();if(!s){showBellevilleView('menu');return;}
  bel('belMainTitle').textContent='Belleville · '+s.route;
  for(const button of document.querySelectorAll('[data-bel-enter]')){
   const dir=button.dataset.belEnter;button.classList.toggle('hidden',!canBellevilleOperation(dir));
   button.textContent=(dir==='PZ'?'Przyjęcie':'Wydanie')+(s.operations[dir].done?' ✓':'');
  }
 }else if(view==='supply'){renderSupply();}
 else if(view==='inventory'){bel('belInventoryModules').textContent=getModuleInventory()?.rows.length?'Moduły – wznów':'Moduły';bel('belInventoryParts').textContent=getPartInventory()?.rows.length?'Części – wznów':'Części';}
 else if(view==='moduleInventory'){renderModuleInventory();}
 else if(view==='partInventory'){renderPartInventory();}
}
function backBellevilleView(){
 const message=bel('belMessageDialog');if(message?.open){message.close('no');return true;}
 const open=document.querySelector('#screenBelleville dialog[open]');if(open){open.close();return true;}
 if(bellevilleView==='menu')return false;
 showBellevilleView(bellevilleView==='operation'?'visit':['moduleInventory','partInventory'].includes(bellevilleView)?'inventory':'menu');return true;
}
function chooseBellevilleOperation(operation){
 if(!canBellevilleOperation(operation))return;
 bel('bellevilleInfo').classList.add('hidden');
 if(operation==='INVENTORY'){openInventoryPin();return;}
 if(operation==='EKIPY'){
  if(getSupplyDraft()){openSupplyWork();return;}
  bel('belSupplyForm').reset();showBellevilleView('supplyForm');return;
 }
 if(operation!=='VISIT')return;
 if(getBellevilleSession()){showBellevilleView('visit');return;}
 bel('bellevilleTransportForm').reset();showBellevilleView('form');
}
let belPlateOcr=null;
function closePlateOcr(){
 const current=belPlateOcr;belPlateOcr=null;current?.session.stop();
}
function plateOcrAlive(current){
 return belPlateOcr===current&&bel('belPlateOcrDialog').open&&bellevilleView==='form'&&bel('screenBelleville').classList.contains('active')&&String(loadState()?.team?.id||'')===current.owner;
}
function showPlateOcrReview(current,value,message=''){
 if(!plateOcrAlive(current))return;
 current.session.stop();
 bel('belPlateOcrCamera').classList.add('hidden');
 bel('belPlateOcrCapture').classList.add('hidden');
 bel('belPlateOcrStatus').textContent=message;
 bel('belPlateOcrValue').value=value;
 bel('belPlateOcrReview').classList.remove('hidden');
}
async function openPlateOcr(target){
 if(!['bellevillePlateInput','bellevilleTrailerInput'].includes(target?.id)||bellevilleView!=='form')return;
 const dialog=bel('belPlateOcrDialog');if(dialog.open)return;
 closePlateOcr();
 const current={target,owner:String(loadState()?.team?.id||''),session:createPlateOcrSession(bel('belPlateOcrVideo'),bel('belPlateOcrGuide')),capturing:false};
 belPlateOcr=current;
 bel('belPlateOcrTitle').textContent=target.id==='bellevilleTrailerInput'?'Tablica naczepy':'Tablica samochodu';
 bel('belPlateOcrCamera').classList.remove('hidden');
 bel('belPlateOcrCapture').classList.remove('hidden');bel('belPlateOcrCapture').disabled=true;
 bel('belPlateOcrReview').classList.add('hidden');bel('belPlateOcrValue').value='';
 bel('belPlateOcrStatus').textContent='Uruchamianie aparatu…';
 dialog.showModal();document.activeElement?.blur();
 try{
  const ready=await current.session.start();if(!plateOcrAlive(current)||!ready)return;
  bel('belPlateOcrStatus').textContent='';bel('belPlateOcrCapture').disabled=false;
 }catch(error){showPlateOcrReview(current,target.value,'Nie udało się uruchomić aparatu. Wpisz numer ręcznie.');}
}
async function readPlateOcr(){
 const current=belPlateOcr;if(!current||!plateOcrAlive(current)||current.capturing)return;
 current.capturing=true;bel('belPlateOcrCapture').disabled=true;
 try{
  const result=await current.session.capture(message=>{if(plateOcrAlive(current)){bel('belPlateOcrStatus').textContent=message;bel('belPlateOcrCamera').classList.add('hidden');bel('belPlateOcrCapture').classList.add('hidden');}});
  if(!plateOcrAlive(current))return;
  showPlateOcrReview(current,result?.value||'',result?.value?'Sprawdź numer przed zapisaniem.':'Nie rozpoznano numeru. Wpisz go ręcznie.');
 }catch(error){showPlateOcrReview(current,'','Odczyt nieudany. Wpisz numer ręcznie.');}
}
function savePlateOcr(event){
 event.preventDefault();
 const current=belPlateOcr;if(!current||!plateOcrAlive(current))return;
 const value=bel('belPlateOcrValue').value.trim().toUpperCase();
 if(!value||value.length>25)return;
 current.target.value=value;current.target.dispatchEvent(new Event('input',{bubbles:true}));
 closePlateOcr();bel('belPlateOcrDialog').close();
}
function startBellevilleSession(event){
 event.preventDefault();if(!canBellevilleOperation('VISIT')||getBellevilleSession())return;
 const value=id=>bel(id).value.trim(),route=value('bellevilleRouteInput').toUpperCase(),plate=value('bellevillePlateInput').toUpperCase();
 if(!route||!plate){belAlert('Wpisz numer trasy i tablicę samochodu.');return;}
 const s={teamId:String(loadState().team.id),route,plate,carrier:value('bellevilleCarrierInput'),driver:value('bellevilleDriverInput'),trailer:value('bellevilleTrailerInput').toUpperCase(),startedAt:new Date().toISOString(),
 operations:{PZ:{modules:[],parts:[],done:false},WZ:{modules:[],parts:[],done:false}}};
 if(saveBellevilleSession(s)){belWzSnapshot=null;belPlanToken++;belPlan=null;belPlanOptions=[];belPlanState='';belPlanLoading=false;showBellevilleView('visit');}
}
function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
// One non-persisted stock snapshot per WZ entry, never one D1 request per scan.
let belWzSnapshot=null;
function loadBellevilleWzSerials(session){
 const context=currentWzSnapshot(session)||{teamId:session.teamId,startedAt:session.startedAt,serials:null,types:new Map(),unavailableConfirmed:false,promise:null,lastAttempt:0};
 belWzSnapshot=context;
 if(Array.isArray(context.serials)||context.promise||!navigator.onLine)return context;
 context.lastAttempt=Date.now();
 context.promise=(async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const res=await fetch('/api/fr-belleville-operations?mobile=1&wzSerials=1',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
   const data=await res.json();
   if(!res.ok||!data.ok||!Array.isArray(data.serials)||!data.serials.every(x=>typeof x==='string'))throw Error(data.error||'HTTP '+res.status);
   context.serials=data.serials;context.unavailableConfirmed=false;
   context.types=new Map((Array.isArray(data.modules)?data.modules:[]).map(m=>[moduleInvSerial(m.serial),m]));
   if(belWzSnapshot===context&&bel('belModuleScanDialog').open&&transportModuleStep==='review'&&!transportModuleEdit?.checkingStock)refreshTransportModuleTypes();
  }catch(error){console.warn('Nie udało się pobrać numerów WZ.',error);}
  finally{clearTimeout(timer);}
 })().finally(()=>{context.promise=null;});
 return context;
}
function currentWzSnapshot(session){
 return belWzSnapshot?.teamId===session.teamId&&belWzSnapshot?.startedAt===session.startedAt?belWzSnapshot:null;
}
async function confirmTransportWzSerial(session,edit,serial){
 let context=currentWzSnapshot(session);
 // Recover a failed/offline initial read on a real user action, with cooldown.
 // Successful snapshots are reused; no polling and no D1 request per scan.
 if(!context||(!context.serials&&!context.promise&&navigator.onLine&&Date.now()-context.lastAttempt>=30000))context=loadBellevilleWzSerials(session);
 if(context?.promise)await context.promise;
 if(transportModuleEdit!==edit||!bel('belModuleScanDialog').open||bellevilleView!=='operation'||belDirection!=='WZ')return false;
 const live=getBellevilleSession();
 if(!live||live.teamId!==session.teamId||live.startedAt!==session.startedAt||moduleInvSerial(bel('belModuleSerial').value)!==serial)return false;
 if(live.operations.PZ.modules.some(x=>moduleInvSerial(x.serial)===serial))return true;
 if(!Array.isArray(context?.serials)){
  if(context?.unavailableConfirmed)return true;
  const ok=await belMessage('Nie można teraz sprawdzić numerów na stanie magazynowym. Możesz kontynuować; system zweryfikuje je ponownie podczas zapisywania wizyty.',true,{title:'Nie zweryfikowano numeru',yes:'Dodaj mimo to',no:'Wróć'});
  if(ok&&context)context.unavailableConfirmed=true;
  return ok;
 }
 const available=[...context.serials,...live.operations.PZ.modules.map(x=>x.serial)];
 const otherIssued=live.operations.WZ.modules.filter(x=>x.serial!==edit.originalSerial).map(x=>x.serial);
 const match=checkBellevilleSerial(serial,available,otherIssued);
 if(match.found)return true;
 return belMessage(belleSerialMissingMessage(serial,match.candidates)+'\n\nSprawdź numer na module przed zatwierdzeniem. Numer nie zostanie zmieniony automatycznie.',true,{title:'Uwaga – brak numeru na stanie',yes:'Dodaj mimo to',no:'Wróć i sprawdź'});
}
function enterBellevilleOperation(direction){
 if(!canBellevilleOperation(direction)||!getBellevilleSession())return;
 belDirection=direction;belTab='modules';
 showBellevilleView('operation');renderBellevilleRows();
 if(direction==='WZ'){void loadBellevillePlan();loadBellevilleWzSerials(getBellevilleSession());}
 if(navigator.onLine&&typeof window.gpbsRefreshModulePrefixes==='function')void window.gpbsRefreshModulePrefixes().then(()=>{if(bel('belModuleScanDialog').open&&transportModuleStep==='review')refreshTransportModuleTypes();}).catch(error=>console.warn('Nie udało się odświeżyć katalogu modułów.',error));
}
let belCommentContext=null;
function canBellevilleComment(){return isInventoryOwner()&&canBellevilleOperation(belDirection);}
function openBellevilleComment(){
 const s=getBellevilleSession();if(!s||bellevilleView!=='operation'||!canBellevilleComment()||belTestSaving)return;
 belCommentContext={teamId:s.teamId,startedAt:s.startedAt,direction:belDirection};
 bel('belVisitCommentTitle').textContent=belDirection==='PZ'?'Komentarz do przyjęcia':'Komentarz do wydania';
 bel('belVisitCommentText').value=s.operations[belDirection].comment||'';
 bel('belVisitCommentDialog').showModal();
}
function saveBellevilleComment(event){
 event.preventDefault();const s=getBellevilleSession(),ctx=belCommentContext;
 if(!s||!ctx||s.teamId!==ctx.teamId||s.startedAt!==ctx.startedAt||belDirection!==ctx.direction||bellevilleView!=='operation'||!canBellevilleComment()||belTestSaving)return;
 s.operations[ctx.direction].comment=bel('belVisitCommentText').value.trim();
 if(saveBellevilleSession(s)){bel('belVisitCommentDialog').close();renderBellevilleRows();}
}
const receiptToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function renderReceiptDate(s){
 const field=bel('belReceiptField'),input=bel('belReceiptDate');
 const show=belDirection==='PZ'&&normalizeRoleLabel(loadState()?.team?.rola)==='ADMIN'&&canBellevilleOperation('PZ');
 field.classList.toggle('hidden',!show);input.disabled=!show;
 if(show){input.max=receiptToday();input.value=s.operations.PZ.receiptDate||input.max;}
}
function changeReceiptDate(){
 const s=getBellevilleSession(),input=bel('belReceiptDate');
 if(!s||belDirection!=='PZ'||normalizeRoleLabel(loadState()?.team?.rola)!=='ADMIN'||belTestSaving)return;
 input.max=receiptToday();
 if(!input.checkValidity()){renderReceiptDate(s);belAlert('Wybierz prawidłową datę przyjęcia, najpóźniej dzisiaj.');return;}
 s.operations.PZ.receiptDate=input.value;
 if(!saveBellevilleSession(s))renderReceiptDate(getBellevilleSession());
}
function receiptSummary(s){
 const p=s.operations.PZ;
 return p.receiptDate&&(p.modules.length||p.parts.length)?'Data przyjęcia: '+p.receiptDate.split('-').reverse().join('.'):'';
}
function renderBellevilleRows(){
 const s=getBellevilleSession();if(!s)return;
 const op=s.operations[belDirection],receipt=belDirection==='PZ';
 renderReceiptDate(s);
 const commentButton=bel('belVisitCommentOpen');commentButton.classList.toggle('hidden',!canBellevilleComment());
 commentButton.textContent=String(op.comment||'').trim()?'✎ Edytuj komentarz':'+ Dodaj komentarz';
 bel('belFinishLabel').textContent=receipt?'Zakończ przyjęcie':'Zakończ wydanie';
 bel('bellevilleOperationRoute').textContent=s.route;
 bel('belPlanOpen').classList.toggle('hidden',receipt);
 for(const button of document.querySelectorAll('[data-bel-tab]')){
  const type=button.dataset.belTab;button.textContent=(type==='modules'?'Moduły':'Części')+' ('+op[type].length+')';
  button.classList.toggle('active',type===belTab);button.setAttribute('aria-pressed',String(type===belTab));
 }
 const modules=belTab==='modules';
 bel('belScan').querySelector('span').textContent=modules?'Skanuj moduł':'Skanuj część';
 const header=bel('belListHead');header.classList.toggle('bel-modules-grid',modules);header.classList.toggle('bel-wz-modules',modules&&!receipt);header.replaceChildren(...(modules?(receipt?['Typ','Numer seryjny','Stan','']:['Typ','Numer seryjny','']):['Nazwa / indeks części','Ilość','']).map(v=>node('span',v)));
 const rows=bel('belRows');rows.classList.toggle('bel-modules-grid',modules);rows.classList.toggle('bel-wz-modules',modules&&!receipt);rows.replaceChildren();
 if(!op[belTab].length)rows.append(node('p',modules?'Brak modułów. Dodaj pozycje.':'Brak części. Dodaj pozycje.','bel-empty'));
 for(const [i,row] of op[belTab].entries()){
  const line=node('div',null,'bel-row');
  if(modules){
   const edit=node('button',null,'bel-transport-serial');edit.type='button';edit.setAttribute('aria-label','Edytuj moduł '+row.serial);
   fillTransportSerial(edit,row.serial);edit.onclick=()=>openTransportModule(false,row.serial);
   const catalogue=loadState()?.startData?.moduleCatalogTypes;
   line.append(node('span',moduleDisplayName(row.type,catalogue)),edit);if(receipt)line.append(node('span',row.status||'—',String(row.status||'').toLowerCase()));
  }
  else {
   const quantity=node('button',String(row.qty),'bel-part-quantity');quantity.type='button';
   quantity.setAttribute('aria-label','Dodaj ilość: '+row.name+', obecnie '+row.qty+' szt. Dotknij dwukrotnie.');
   quantity.title='Kliknij dwukrotnie, aby dodać ilość';
   let previousTap=null;
   const source={teamId:s.teamId,startedAt:s.startedAt,direction:belDirection,index:i,partId:row.partId||'',name:row.name};
   quantity.addEventListener('click',event=>{
    const now=performance.now();
    // Keyboard activation is intentional; touch and mouse require two taps.
    if(event.detail===0||(previousTap!==null&&now-previousTap<=500)){
     previousTap=null;openBellevillePartIncrement(source);
    }else previousTap=now;
   });
   line.append(node('span',row.name),quantity);
  }
  const remove=node('button','×');remove.type='button';remove.setAttribute('aria-label','Usuń pozycję');remove.onclick=async()=>{
   if(!await belConfirm('Czy usunąć pozycję?'))return;
   const current=getBellevilleSession();if(!current)return;
   current.operations[belDirection][belTab].splice(i,1);current.operations[belDirection].done=false;
   if(saveBellevilleSession(current))renderBellevilleRows();
  };line.append(remove);rows.append(line);
 }
 renderBellevillePlan();
}
let transportModuleEdit=null,transportModuleStep='modes';
function setTransportModuleStep(step,retryOcr=false){
 transportModuleStep=step;
 bel('belModuleRetry').classList.toggle('hidden',step!=='review'||!retryOcr);
 for(const [id,visible] of [['belModuleScanModes',step==='modes'],['belModuleReview',step==='review'],['belModuleStatusStep',step==='state']])bel(id).classList.toggle('hidden',!visible);
 bel('belModuleSerial').disabled=step!=='review';bel('belModuleType').disabled=step!=='review';
 bel('belModuleScanTitle').textContent=step==='state'?'Wybierz stan modułu':step==='review'?'Numer seryjny':step==='camera'?'Skanowanie modułu':'Wybierz sposób skanowania';
 bel('belModuleScanStatus').textContent='';bel('belModuleScanDialog').scrollTop=0;
}
function transportSerialDisplay(value){
 const serial=moduleInvSerial(value),match=serial.match(/^(.*?)(\d{6,})([A-Z]*)$/);
 if(!match)return {leading:serial,emphasis:'',suffix:''};
 const [,prefix,digits,suffix]=match,head=digits.slice(0,-6),tail=digits.slice(-6);
 return {leading:[prefix,head.replace(/\B(?=(\d{3})+(?!\d))/g,' ')].filter(Boolean).join(' ')+(prefix||head?' ':''),emphasis:tail.slice(0,3)+' '+tail.slice(3),suffix:suffix?' '+suffix:''};
}
function fillTransportSerial(root,value){
 const d=transportSerialDisplay(value);root.replaceChildren(document.createTextNode(d.leading));
 if(d.emphasis)root.append(node('strong',d.emphasis));
 if(d.suffix)root.append(document.createTextNode(d.suffix));
}
// The unique scanner key is an internal form value, including in offline
// drafts. Show the Admin name everywhere, including when WZ adds a stock option.
function moduleDisplayName(key,catalogue,fallback){
 return catalogue?.find(t=>t.scannerLabel===key)?.name||fallback||key;
}
function transportModuleOptions(serial,existing=''){
 const matches=moduleInvMatches(serial),catalogue=loadState()?.startData?.moduleCatalogTypes||[];
 const all=[...catalogue.map(t=>({moduleType:t.scannerLabel,typeName:t.name,groupName:t.groupName})),...moduleInvPrefixes()];
 const rows=matches.length?matches:all;
 const result=[...new Map(rows.filter(p=>p.moduleType).map(p=>[p.moduleType,p])).values()];
 if(existing&&!result.some(p=>p.moduleType===existing))result.push({moduleType:existing});
 return {matches,result};
}
function formatManualTransportSerial(value){
 const serial=moduleInvSerial(value);
 return /^\d{2}(?!\/)/.test(serial)?serial.slice(0,2)+'/'+serial.slice(2):serial;
}
function validManualTransportSerial(serial){
 return /^\d{2}\/[A-Z0-9][A-Z0-9._-]*$/.test(serial)&&/\d/.test(serial.slice(3));
}
function refreshTransportModuleTypes(preserve=true){
 const input=bel('belModuleSerial'),select=bel('belModuleType'),serial=moduleInvSerial(input.value),previous=preserve?select.value:'';
 fillTransportSerial(bel('belModuleSerialPreview'),serial);
 if(!serial)bel('belModuleSerialPreview').textContent='—';
 let {matches,result}=transportModuleOptions(serial,previous&&transportModuleEdit?.originalSerial===serial?previous:'');
 const s=getBellevilleSession(),snapshot=s?currentWzSnapshot(s):null;
 const stored=transportModuleEdit?.direction==='WZ'?(s?.operations.PZ.modules.find(m=>moduleInvSerial(m.serial)===serial)||snapshot?.types.get(serial)):null;
 const catalogue=loadState()?.startData?.moduleCatalogTypes||[];
 const stockType=stored?(catalogue.find(t=>t.id===stored.typeId)?.scannerLabel||catalogue.find(t=>t.scannerLabel===stored.type)?.scannerLabel||result.find(t=>t.moduleType===stored.type)?.moduleType||''):'';
 if(stockType&&!result.some(p=>p.moduleType===stockType))result=[{moduleType:stockType},...result];
 select.replaceChildren(new Option('Typ',''));
 for(const p of result)select.append(new Option(moduleDisplayName(p.moduleType,catalogue,p.typeName),p.moduleType));
 const explicitlySelected=transportModuleEdit?.manualType===previous;
 const unchangedExisting=transportModuleEdit?.originalSerial===serial&&previous;
 select.value=previous&&result.some(p=>p.moduleType===previous)&&(explicitlySelected||unchangedExisting)?previous:stockType||(matches.length&&result.length===1?result[0].moduleType:'');
 if(transportModuleEdit?.manualType&&select.value!==transportModuleEdit.manualType)transportModuleEdit.manualType=null;
 bel('belModuleTypeHint').textContent=stockType?'Typ z ewidencji magazynowej.':matches.length>1?'Prefiks pasuje do kilku typów. Wybierz właściwy.':serial&&matches.length===0?'Nie rozpoznano prefiksu. Wybierz typ ręcznie.':'';
}
function openTransportModule(scan=true,existingSerial=null){
 const s=getBellevilleSession();if(!s||bellevilleView!=='operation'||belTab!=='modules'||!canBellevilleOperation(belDirection))return;
 const existing=existingSerial?s.operations[belDirection].modules.find(x=>x.serial===existingSerial):null;
 if(existingSerial&&!existing)return;
 transportModuleEdit={teamId:s.teamId,startedAt:s.startedAt,direction:belDirection,originalSerial:existing?.serial||null,manualSerial:!scan&&!existing,manualType:null};
 bel('belModuleScanTitle').textContent=existing?'Edytuj moduł':scan?'Skanowanie modułu':'Dodaj moduł ręcznie';
 setTransportModuleStep(scan?'modes':'review');
 clearTransportOcrChoices();
 bel('belModuleSerial').value=existing?.serial||'';
 bel('belModuleType').replaceChildren(new Option('Wybierz typ modułu',''));
 if(existing)bel('belModuleType').append(new Option(moduleDisplayName(existing.type,loadState()?.startData?.moduleCatalogTypes),existing.type));
 bel('belModuleType').value=existing?.type||'';
 bel('belModuleScanStatus').textContent='';
 bel('belModuleCapture').disabled=false;
 for(const b of document.querySelectorAll('[data-bel-module-mode]'))b.setAttribute('aria-pressed','false');
 refreshTransportModuleTypes();
 bel('belModuleScanDialog').showModal();
 if(!scan)bel('belModuleSerial').focus();else chooseTransportScanMode('QR');
}
function clearTransportOcrChoices(){
 bel('belModuleOcrChoices').classList.add('hidden');
 bel('belModuleOcrCandidates').replaceChildren();
}
function acceptTransportSerial(value){
 const serial=cleanBellevilleModuleQr(value);
 if(!moduleInvValidSerial(serial)||!/\d/.test(serial)){setTransportModuleStep('review');bel('belModuleScanStatus').textContent='Nieprawidłowy numer. Wpisz go ręcznie.';return;}
 if(supplyCatalog().some(p=>(p.kody||[]).some(k=>[serial,moduleInvSerial(value)].includes(moduleInvSerial(k))))){setTransportModuleStep('review');bel('belModuleScanStatus').textContent='To kod części, nie modułu.';return;}
 clearTransportOcrChoices();
 setTransportModuleStep('review');if(transportModuleEdit){transportModuleEdit.manualSerial=false;transportModuleEdit.manualType=null;}bel('belModuleSerial').value=serial;refreshTransportModuleTypes(false);
}
function chooseTransportScanMode(mode){
 if(!transportModuleEdit||!bel('belModuleScanDialog').open)return;
 if(mode!=='QR')return;
 setTransportModuleStep('camera');clearTransportOcrChoices();
 for(const b of document.querySelectorAll('[data-bel-module-mode]'))b.setAttribute('aria-pressed',String(b.dataset.belModuleMode===mode));
 bel('belModuleCapture').disabled=false;
 void startModuleCapture(mode,value=>{
  if(!bel('belModuleScanDialog').open)return;
  for(const b of document.querySelectorAll('[data-bel-module-mode]'))b.setAttribute('aria-pressed','false');
  acceptTransportSerial(value);
 },status=>{if(bel('belModuleScanDialog').open&&transportModuleStep==='camera'){if(!bel('belModuleScanDialog').classList.contains('ocr-active')&&!bel('belModuleScanDialog').classList.contains('qr-active')&&/Nie rozpoznano|OCR niedostępny|Nie udało się|niedostępny|odmów|permission|denied/i.test(status))setTransportModuleStep('review',true);bel('belModuleScanStatus').textContent=status;}},{
  prefixes:moduleInvPrefixes().map(p=>p.prefix),
  excluded:supplyCatalog().flatMap(p=>p.kody||[])
 });
}
async function submitTransportModule(event){
 event.preventDefault();if(transportModuleStep!=='review')return;
 const serial=moduleInvSerial(bel('belModuleSerial').value),type=bel('belModuleType').value;
 if(transportModuleEdit?.manualSerial&&!validManualTransportSerial(serial)){bel('belModuleScanStatus').textContent='Wpisz dwie cyfry roku, ukośnik i numer seryjny.';return;}
 if(!moduleInvValidSerial(serial)||!/\d/.test(serial)||!type){bel('belModuleScanStatus').textContent='Sprawdź numer seryjny i typ.';return;}
 if(supplyCatalog().some(p=>(p.kody||[]).some(k=>moduleInvSerial(k)===serial))){bel('belModuleScanStatus').textContent='To kod części, nie modułu.';return;}
 const s=getBellevilleSession(),edit=transportModuleEdit;if(!s||!edit||bellevilleView!=='operation'||belDirection!==edit.direction||s.teamId!==edit.teamId||s.startedAt!==edit.startedAt||!canBellevilleOperation(edit.direction))return;
 if(s.operations[edit.direction].modules.some(x=>x.serial!==edit.originalSerial&&moduleInvSerial(x.serial)===serial)){bel('belModuleScanStatus').textContent='Ten moduł jest już na liście.';return;}
 clearTransportOcrChoices();
 if(edit.direction==='WZ'){
  if(edit.checkingStock)return;
  edit.checkingStock=true;
  const button=bel('belModuleScanForm').querySelector('button[type="submit"]');
  button.disabled=true;
  try{
   if(!await confirmTransportWzSerial(s,edit,serial))return;
   if(transportModuleEdit!==edit||!bel('belModuleScanDialog').open||moduleInvSerial(bel('belModuleSerial').value)!==serial||bel('belModuleType').value!==type)return;
   saveTransportModuleStatus(null);
  }finally{edit.checkingStock=false;button.disabled=false;}
  return;
 }
 setTransportModuleStep('state');
}
function saveTransportModuleStatus(status){
 const s=getBellevilleSession(),edit=transportModuleEdit;
 if(!edit||transportModuleStep!==(edit.direction==='WZ'?'review':'state'))return;
 if(!edit||!s||bellevilleView!=='operation'||belDirection!==edit.direction||s.teamId!==edit.teamId||s.startedAt!==edit.startedAt||!canBellevilleOperation(edit.direction))return;
 const serial=moduleInvSerial(bel('belModuleSerial').value),type=bel('belModuleType').value;
 if(!moduleInvValidSerial(serial)||!/\d/.test(serial)||!type||(edit.direction==='PZ'&&!['OK','NOK'].includes(status))){bel('belModuleScanStatus').textContent=edit.direction==='PZ'?'Sprawdź numer seryjny, typ i stan.':'Sprawdź numer seryjny i typ.';return;}
 if(supplyCatalog().some(p=>(p.kody||[]).some(k=>moduleInvSerial(k)===serial))){bel('belModuleScanStatus').textContent='To kod części, nie modułu.';return;}
 const op=s.operations[edit.direction],index=edit.originalSerial?op.modules.findIndex(x=>x.serial===edit.originalSerial):-1;
 if(edit.originalSerial&&index<0)return;
 if(op.modules.some((x,i)=>i!==index&&moduleInvSerial(x.serial)===serial)){bel('belModuleScanStatus').textContent='Ten moduł jest już na liście.';return;}
 const row=edit.direction==='WZ'?{serial,type}:{serial,type,status};if(index>=0)op.modules[index]=row;else op.modules.push(row);
 op.done=false;
 if(saveBellevilleSession(s)){void stopModuleCapture();bel('belModuleScanDialog').close();transportModuleEdit=null;renderBellevilleRows();}
}
let transportPartSelection=null;
function validTransportPartContext(context){
 const s=getBellevilleSession();
 return !!s&&!!context&&bellevilleView==='operation'&&belTab==='parts'&&belDirection===context.direction&&s.teamId===context.teamId&&s.startedAt===context.startedAt&&canBellevilleOperation(context.direction);
}
let transportPartContext=null;
function findBellevillePartIncrement(parts,target){
 const row=parts[target.index];
 return row&&String(row.partId||'')===String(target.partId||'')&&row.name===target.name?row:null;
}
function bellePartIncrementTotal(current,added){
 const total=current+added;
 return Number.isSafeInteger(current)&&current>=1&&Number.isSafeInteger(added)&&added>=1&&Number.isSafeInteger(total)&&total<=100000?total:null;
}
function openBellevillePartIncrement(target){
 if(bel('belEntryDialog').open||!validTransportPartContext(target))return;
 const s=getBellevilleSession(),row=findBellevillePartIncrement(s.operations[target.direction].parts,target);
 if(!row)return;
 transportPartContext={...target,increment:true};
 // No catalogue lookup: use the already selected draft row.
 transportPartSelection={id:row.partId||'',nazwa:row.name};
 bel('belEntryTitle').textContent=row.name;
 bel('belEntrySelectedIndex').textContent='Obecnie: '+row.qty+' szt.';
 bel('belEntrySearchStep').classList.add('hidden');
 bel('belEntryQuantityStep').classList.remove('hidden');
 bel('belEntryQtyLabel').textContent='Wpisz dodawaną ilość';
 const qty=bel('belEntryQty');qty.disabled=false;qty.value='';
 bel('belEntryDialog').showModal();qty.focus();
}
function showBellevillePartSearch(){
 transportPartSelection=null;
 bel('belEntryTitle').textContent='Dodaj część ręcznie';
 bel('belEntryQtyLabel').textContent='Ilość (szt.)';
 bel('belEntrySearchStep').classList.remove('hidden');
 bel('belEntryQuantityStep').classList.add('hidden');
 bel('belEntryQty').disabled=true;
 bel('belEntryQty').value='';
 renderBellevillePartMatches();
 if(!bel('belEntryDialog').open)bel('belEntryDialog').showModal();
 bel('belEntryPart').focus();
}
function renderBellevillePartMatches(){
 const query=bel('belEntryPart').value.trim(),root=bel('belEntryMatches'),catalog=supplyCatalog();
 root.replaceChildren();
 const message=bel('belEntrySearchStatus');
 message.textContent=!catalog.length?'Brak katalogu części. Odśwież aplikację przy połączeniu z internetem.':'';
 root.classList.add('hidden');
 if(!query||!catalog.length)return;
 const matches=supplyMatches(query).filter(p=>p.id);
 if(!matches.length){message.textContent='Brak pasujących części.';return;}
 root.classList.remove('hidden');
 for(const p of matches){
  const button=node('button',null,'bel-supply-match');button.type='button';
  button.append(node('span',p.nazwa),node('small',[p.indeks,p.sap&&p.sap!==p.indeks?'SAP '+p.sap:''].filter(Boolean).join(' · ')));
  button.addEventListener('click',()=>selectBellevilleEntryPart(p));root.append(button);
 }
}
function selectBellevilleEntryPart(part){
 if(!validTransportPartContext(transportPartContext)||!part?.id)return;
 transportPartSelection=part;
 bel('belEntryQtyLabel').textContent='Ilość (szt.)';
 bel('belEntryTitle').textContent=part.nazwa;
 bel('belEntrySelectedIndex').textContent=[part.indeks,part.sap&&part.sap!==part.indeks?'SAP '+part.sap:''].filter(Boolean).join(' · ');
 bel('belEntrySearchStep').classList.add('hidden');
 bel('belEntryQuantityStep').classList.remove('hidden');
 const qty=bel('belEntryQty');qty.disabled=false;qty.value='';
 if(!bel('belEntryDialog').open)bel('belEntryDialog').showModal();
 qty.focus();
}
function openBellevilleEntry(scannedPart=null){
 const s=getBellevilleSession();
 if(!canBellevilleOperation(belDirection)||!s)return;
 if(belTab==='modules'){openTransportModule(false);return;}
 transportPartContext={direction:belDirection,teamId:s.teamId,startedAt:s.startedAt};
 bel('belEntryPart').value='';
 if(scannedPart?.id)selectBellevilleEntryPart(scannedPart);else showBellevillePartSearch();
}
function saveBellevilleEntry(event){
 event.preventDefault();
 if(!validTransportPartContext(transportPartContext)||!transportPartSelection)return;
 const s=getBellevilleSession(),op=s.operations[belDirection],selected=transportPartSelection,qty=Number(bel('belEntryQty').value);
 if(!Number.isSafeInteger(qty)||qty<1||qty>100000)return;
 if(transportPartContext.increment){
  const found=findBellevillePartIncrement(op.parts,transportPartContext);
  if(!found){bel('belEntryDialog').close();renderBellevilleRows();belAlert('Pozycja została zmieniona. Spróbuj ponownie.');return;}
  const total=bellePartIncrementTotal(found.qty,qty);
  if(total===null){belAlert('Łączna ilość części przekracza dozwolony zakres.');return;}
  found.qty=total;op.done=false;
  if(saveBellevilleSession(s)){
   transportPartSelection=null;transportPartContext=null;
   bel('belEntryDialog').close();renderBellevilleRows();
  }
  return;
 }
 const partId=selected.id,display=selected.nazwa;
 const found=op.parts.find(x=>x.partId===partId||!x.partId&&x.name.toUpperCase()===display.toUpperCase());
 if(found){if(found.qty+qty>100000){belAlert('Łączna ilość części przekracza dozwolony zakres.');return;}found.qty+=qty;found.partId=partId;found.name=display;}
 else op.parts.push({name:display,partId,qty});
 op.done=false;
 if(saveBellevilleSession(s)){bel('belEntryDialog').close();renderBellevilleRows();}
}
let belTestSaving=false;
async function saveBellevilleTest(kind,draft){
 if(belTestSaving)return false;
 belTestSaving=true;
 const buttons=['belFinalConfirm','belSupplyConfirm','belInvFinish','belPartInvFinish'].map(bel).filter(Boolean);
 buttons.forEach(b=>b.disabled=true);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
  if(!navigator.onLine)throw Error('Brak internetu.');
  const response=await fetch('/api/fr-belleville-operations',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,draft}),signal:controller.signal});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok){
   throw Error(data.error||'Nie udało się zapisać danych.');
  }
  return data;
 }catch(error){belAlert((error.name==='AbortError'?'Brak odpowiedzi serwera. Ponów zapis.':error.message||'Nie zapisano danych.')+' Dane robocze pozostają w telefonie.');return false;}
 finally{clearTimeout(timer);belTestSaving=false;buttons.forEach(b=>b.disabled=false);}
}
function finishBellevilleOperation(){
 const s=getBellevilleSession();if(!s||!canBellevilleOperation(belDirection))return;
 const receipt=belDirection==='PZ',op=s.operations[belDirection],other=receipt?'WZ':'PZ';
 bel('belFinishTitle').textContent=receipt?'Zakończenie przyjęcia':'Zakończenie wydania';
 bel('belFinishSummary').textContent=receiptSummary(s);
 bel('belFinishSummary').classList.toggle('hidden',!receiptSummary(s));
 const offer=canBellevilleOperation(other)&&!s.operations[other].done;
 bel('belFinishQuestion').textContent=offer?(receipt?'Czy będziesz jeszcze wydawał moduły lub części na tę trasę?':'Czy będziesz jeszcze przyjmować moduły lub części z tej trasy?'):'Zakończyć wizytę?';
 bel('belOther').classList.toggle('hidden',!offer);bel('belOther').textContent=receipt?'Przejdź do wydania':'Przejdź do przyjęcia';
 if(offer)bel('belFinishExplain').innerHTML='Jeżeli nie, <strong>zakończ wizytę.</strong>';
 else bel('belFinishExplain').textContent='Dane trafią do Office i zaktualizują stany magazynowe.';
 bel('belFinishDialog').dataset.from='operation';bel('belFinishDialog').showModal();
}
let belCancelCountdownPending=false;
function belCancelCountdown(){
 const dialog=bel('belCancelCountdownDialog'),number=bel('belCancelCountdownNumber'),stop=bel('belCancelCountdownStop');
 if(belCancelCountdownPending||dialog.open||document.hidden)return Promise.resolve(false);
 belCancelCountdownPending=true;number.textContent='3';dialog.returnValue='no';
 return new Promise(resolve=>{
  let timer=null;
  const abort=()=>{if(dialog.open)dialog.close('no');};
  const onVisibility=()=>{if(document.hidden)abort();};
  const onCancel=event=>{event.preventDefault();abort();};
  const cleanup=()=>{
   clearInterval(timer);stop.removeEventListener('click',abort);dialog.removeEventListener('cancel',onCancel);dialog.removeEventListener('close',onClose);
   document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',abort);belCancelCountdownPending=false;
  };
  const onClose=()=>{const confirmed=dialog.returnValue==='yes'&&!document.hidden;cleanup();resolve(confirmed);};
  stop.addEventListener('click',abort);dialog.addEventListener('cancel',onCancel);dialog.addEventListener('close',onClose);
  document.addEventListener('visibilitychange',onVisibility);window.addEventListener('pagehide',abort);
  try{dialog.showModal();stop.focus();}catch{cleanup();resolve(false);return;}
  const deadline=performance.now()+3000;
  timer=setInterval(()=>{
   if(!dialog.open)return;
   if(document.hidden||!bel('screenBelleville').classList.contains('active')){abort();return;}
   const remaining=Math.ceil((deadline-performance.now())/1000);
   if(remaining<=0){dialog.close('yes');return;}
   if(number.textContent!==String(remaining))number.textContent=String(remaining);
  },50);
 });
}
const CANCEL_VISIT_MESSAGE='Czy na pewno chcesz anulować wizytę? Wszystkie niezapisane dane tej wizyty zostaną usunięte z urządzenia.';
async function cancelBellevilleForm(formId){
 const form=bel(formId),view=bellevilleView,owner=String(loadState()?.team?.id||'');
 if([...form.querySelectorAll('input')].some(input=>input.value.trim())&&!await belMessage(CANCEL_VISIT_MESSAGE,true,{title:'Anulowanie wizyty'}))return;
 if(bellevilleView!==view||String(loadState()?.team?.id||'')!==owner)return;
 form.reset();showBellevilleView('menu');
}
async function cancelBellevilleVisit(){
 const draft=getBellevilleSession();if(!draft||belTestSaving)return;
 if(!await belMessage(CANCEL_VISIT_MESSAGE+' Dotyczy to zarówno przyjęcia, jak i wydania w ramach tej wizyty.',true,{title:'Anulowanie wizyty'}))return;
 if(belTestSaving||bellevilleView!=='visit'||JSON.stringify(getBellevilleSession())!==JSON.stringify(draft)||!await belCancelCountdown())return;
 const current=getBellevilleSession();if(belTestSaving||bellevilleView!=='visit'||!bel('screenBelleville').classList.contains('active')||document.hidden||current?.teamId!==draft.teamId||current?.startedAt!==draft.startedAt||JSON.stringify(current)!==JSON.stringify(draft))return;
 if(!clearBellevilleSession())return;
 bel('bellevilleTransportForm').reset();bel('belRows').replaceChildren();bel('bellevilleOperationRoute').textContent='';
 transportModuleEdit=null;transportPartContext=null;transportPartSelection=null;
 bel('bellevilleInfo').classList.add('hidden');showBellevilleView('menu');
}
function finishBellevilleSession(){
 const s=getBellevilleSession();if(!s)return;
 bel('belFinishTitle').textContent='Zakończenie wizyty';
 bel('belFinishSummary').classList.remove('hidden');
 bel('belFinishSummary').textContent=(receiptSummary(s)?receiptSummary(s)+' • ':'')+'Przyjęcie: '+s.operations.PZ.modules.length+' mod. / '+s.operations.PZ.parts.length+' poz. • Wydanie: '+s.operations.WZ.modules.length+' mod. / '+s.operations.WZ.parts.length+' poz.';
 bel('belFinishQuestion').textContent='Czy zakończyć tę wizytę?';
 bel('belOther').classList.add('hidden');bel('belFinishExplain').textContent='Dane zostaną zapisane w Office, a stany magazynowe zaktualizowane.';
 bel('belFinishDialog').dataset.from='visit';bel('belFinishDialog').showModal();
}
function continueBellevilleOther(){
 const s=getBellevilleSession(),other=belDirection==='PZ'?'WZ':'PZ';if(!s||!canBellevilleOperation(other))return;
 s.operations[belDirection].done=true;if(!saveBellevilleSession(s))return;
 bel('belFinishDialog').close();enterBellevilleOperation(other);
}
async function confirmBellevilleFinish(){
 const draft=getBellevilleSession();if(!draft||belTestSaving)return;
 for(const dir of ['PZ','WZ']){
  const op=draft.operations[dir];
  if(String(op.comment||'').trim()&&!op.modules.length&&!op.parts.length){bel('belFinishDialog').close();enterBellevilleOperation(dir);belAlert('Komentarz '+dir+' nie ma pozycji. Dodaj moduł lub część albo usuń komentarz.');return;}
 }
 if(draft.loadingPlanId&&draft.loadingPlanId===belPlan?.id){
  const remaining=planProgress().filter(x=>x.remaining>0);
  if(remaining.length&&!await belMessage('Pozostało do wydania:\n'+remaining.map(x=>x.displayName+' – '+x.remaining+' szt.').join('\n'),true,{yes:'Potwierdzam – zakończ wydanie',no:'Wróć do wydawania'})){bel('belFinishDialog').close();enterBellevilleOperation('WZ');return;}
 }
 const live=getBellevilleSession();if(live?.startedAt!==draft.startedAt||live?.teamId!==draft.teamId||JSON.stringify(live)!==JSON.stringify(draft))return;
 const result=await saveBellevilleTest('VISIT',draft);if(!result)return;
 const current=getBellevilleSession();if(current?.startedAt!==draft.startedAt||current?.teamId!==draft.teamId)return;
 if(!clearBellevilleSession())return;
 bel('belFinishDialog').close();showBellevilleView('menu');
 bel('bellevilleInfo').textContent='Wizyta została zakończona i zapisana.';
 bel('bellevilleInfo').classList.remove('hidden');
 if(result.warnings?.length){
  const moduleWarnings=result.warnings.filter(w=>w.serial).map(w=>w.message||w.reason).filter(Boolean);
  const details=moduleWarnings.slice(0,5).join('\n');
  belAlert('Wizyta została zakończona i zapisana.\n\nPowstały rozbieżności w stanach magazynowych, które przekazano do systemu.'+(details?'\n\n'+details+(moduleWarnings.length>5?'\nPozostałe rozbieżności w Office.':''):'')+'\n\nWymagają one wyjaśnienia w panelu Office.');
 }
}
function weekOf(date){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date(date));
 const n=type=>Number(parts.find(p=>p.type===type)?.value);
 const d=new Date(Date.UTC(n('year'),n('month')-1,n('day')));d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
 return {year:d.getUTCFullYear(),week:Math.ceil(((d-new Date(Date.UTC(d.getUTCFullYear(),0,1)))/86400000+1)/7)};
}
function chooseBellevillePlan(id){
 const s=getBellevilleSession();if(!s||!canBellevilleOperation('WZ'))return;
 const plan=belPlanOptions.find(p=>p.id===id);
 if(!plan)return;
 if(s.loadingPlanId!==plan.id){
  s.loadingPlanId=plan.id;if(!saveBellevilleSession(s)){renderBellevillePlan();return;}
 }
 belPlan=plan;belPlanState='Tydzień '+plan.week+'/'+plan.year+' · '+s.route;renderBellevillePlan();
}
async function loadBellevillePlan(){
 const s=getBellevilleSession();if(!s||!canBellevilleOperation('WZ'))return;
 const token=++belPlanToken;belPlan=null;belPlanOptions=[];belPlanLoading=true;belPlanState='Pobieranie listy…';renderBellevillePlan();
 try{
  const {year,week}=weekOf(s.startedAt);
  const params=new URLSearchParams({mobile:'1',route:s.route,year:String(year),week:String(week),includeNext:'1'});
  const res=await fetch('/api/fr-belleville-loading-plans?'+params,{credentials:'same-origin',cache:'no-store'});
  const data=await res.json();if(token!==belPlanToken)return;
  if(!res.ok||!data.ok)throw Error(data.error||'Nie udało się pobrać listy.');
  const current=getBellevilleSession();if(!current||current.teamId!==s.teamId||current.startedAt!==s.startedAt)return;
  belPlanOptions=Array.isArray(data.plans)?data.plans:[];
  belPlan=belPlanOptions.find(p=>p.id===current.loadingPlanId)||null;
  if(!belPlan&&belPlanOptions.length===1&&!current.loadingPlanId){chooseBellevillePlan(belPlanOptions[0].id);}
  if(belPlan)belPlanState='Tydzień '+belPlan.week+'/'+belPlan.year+' · '+s.route;
  else if(belPlanOptions.length)belPlanState='Wybierz tydzień listy załadunkowej.';
  else belPlanState='Brak listy załadunkowej dla tej trasy w tygodniu wizyty i kolejnym tygodniu.';
 }catch(e){if(token!==belPlanToken)return;belPlanState=e.message||'Nie udało się pobrać listy.';}
 finally{if(token===belPlanToken){belPlanLoading=false;renderBellevillePlan();}}
}
function planModuleKey(value,excelName=''){
 const clean=v=>String(v||'').trim().toUpperCase(),compact=v=>clean(v).replace(/[\s._-]/g,'');
 const catalogue=loadState()?.startData?.moduleCatalogTypes||[],raw=clean(value);
 const groupOf=g=>{const key=compact(g);return ['BQ','BLOQIT'].includes(key)?'BQ':['NG','NEWGEN'].includes(key)?'NEWGEN':'INPOST';};
 if(excelName){
  const family=String(excelName).split('/')[0];
  return groupOf(family)+':'+compact(raw.replace(/^(?:INDOOR|OUTDOOR|BQ|BLOQ\.?IT|NEW GEN)\s+/,''));
 }
 const found=catalogue.find(t=>clean(t.scannerLabel)===raw);
 if(found)return groupOf(found.groupName)+':'+compact(found.name);
 const prefix=raw.match(/^(INDOOR|OUTDOOR|BQ|BLOQ\.?IT|NEW GEN)\s+(.+)$/);
 return prefix?groupOf(prefix[1])+':'+compact(prefix[2]):'INPOST:'+compact(raw);
}
function planProgress(){
 const s=getBellevilleSession(),op=s?.operations.WZ;if(!op||!belPlan)return [];
 const key=v=>String(v||'').trim().replace(/\s+/g,' ').toUpperCase();
 const totals=new Map();
 for(const x of op.modules){const k='MODULE:'+planModuleKey(x.type);totals.set(k,(totals.get(k)||0)+1);}
 for(const x of op.parts){const k='PART:'+key(x.name);totals.set(k,(totals.get(k)||0)+x.qty);}
 const lineKey=x=>x.kind+':'+(x.kind==='MODULE'?planModuleKey(x.displayName,x.excelName):key(x.displayName));
 // Allocate repeated plan lines in order. Any excess belongs to the last
 // matching line so the displayed issued count reflects actual quantities.
 const last=new Map(belPlan.lines.map((x,i)=>[lineKey(x),i]));
 return belPlan.lines.map((x,i)=>{const k=lineKey(x),available=totals.get(k)||0,done=last.get(k)===i?available:Math.min(x.quantity,available);totals.set(k,available-done);return {...x,done,remaining:Math.max(0,x.quantity-done)};});
}
function renderBellevillePlan(){
 if(!bel('belPlanOpen'))return;
 const lines=planProgress(),remaining=lines.reduce((sum,x)=>sum+x.remaining,0);
 bel('belPlanCount').textContent=belPlan?String(remaining):'';
 bel('belPlanCount').classList.toggle('hidden',!belPlan);
 bel('belPlanStatus').textContent=belPlanState;
 const picker=bel('belPlanPicker'),select=bel('belPlanSelect');
 picker.classList.toggle('hidden',belPlanOptions.length<2&&!(belPlanOptions.length===1&&!belPlan));
 select.replaceChildren(new Option('Wybierz listę',''));
 for(const p of belPlanOptions)select.append(new Option('Tydzień '+p.week+'/'+p.year+' · '+p.routeCode,p.id));
 select.value=belPlan?.id||'';
 bel('belPlanReload').disabled=belPlanLoading;
 const root=bel('belPlanRows');root.replaceChildren();
 if(!belPlan)return;
 const header=node('div',null,'bel-plan-row bel-plan-header');for(const v of ['Pozycja','Do wydania','Wydane','Pozostało'])header.append(node('span',v));root.append(header);
 for(const x of lines){
  const row=node('div',null,'bel-plan-row');row.append(node('span',x.displayName),node('span',String(x.quantity)),node('span',String(x.done)),node('strong',String(x.remaining),'bel-plan-qty'));root.append(row);
 }
 if(!remaining)root.append(node('p','Wszystkie pozycje zostały wydane.','bel-plan-complete'));
}
async function openBellevilleScreen(){
 const saved=loadState();if(!canBelleville(saved))return;
 const userId=saved.team.id;
 if(loadState()?.team?.id!==userId||!canBelleville())return;
 document.querySelectorAll('#screenBelleville .belleville-option').forEach(button=>button.classList.toggle('hidden',!canBellevilleOperation(button.dataset.bellevilleOperation,saved)));
 document.querySelectorAll('.screen').forEach(screen=>screen.classList.toggle('active',screen.id==='screenBelleville'));
 bel('bellevilleInfo').classList.add('hidden');showBellevilleView('menu');
}
function closeBellevilleScreen(){
 if(backBellevilleView())return;
 document.querySelectorAll('.screen').forEach(screen=>screen.classList.toggle('active',screen.id==='screenWarehouse'));
 updateRoleControls();
}


const SUPPLY_PREFIX='gpbs-belleville-live-supply-draft-v1:';
let supplySelection=null;
function supplyKey(){const id=loadState()?.team?.id;return id?SUPPLY_PREFIX+encodeURIComponent(String(id)):null;}
function getSupplyDraft(){
 if(!canBellevilleOperation('EKIPY'))return null;
 try{const key=supplyKey(),d=key?JSON.parse(localStorage.getItem(key)||'null'):null;return d?.owner===String(loadState()?.team?.id)&&Array.isArray(d.lines)&&d.team?d:null;}catch{return null;}
}
function saveSupplyDraft(d){
 const key=supplyKey();if(!key||!canBellevilleOperation('EKIPY')||d.owner!==String(loadState()?.team?.id))return false;
 try{localStorage.setItem(key,JSON.stringify(d));return true;}catch{belAlert('Nie udało się zapisać danych w pamięci telefonu.');return false;}
}
function supplyCatalog(){const items=loadState()?.startData?.czesciBelleville;return Array.isArray(items)?items:[];}
function supplyNorm(x){return String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/gi,'l').toLowerCase().trim();}
function supplyMatches(query){
 const q=supplyNorm(query);if(!q)return [];
 const words=q.split(/\s+/);
 return supplyCatalog().map(p=>{const name=supplyNorm(p.nazwa),codes=[p.indeks,p.sap,...(p.kody||[])].map(supplyNorm);const hay=[name,...codes].join(' ');
 if(words.every(w=>hay.includes(w)))return {p,score:codes.includes(q)?0:name.startsWith(q)?1:2};
 // Match one omitted/substituted letter only in a name word, never in an index.
 if(words.length===1&&q.length>=3&&name.split(/[^a-z0-9]+/).some(w=>{
   const n=w.slice(0,q.length+1);for(const candidate of [n,n.slice(0,q.length),n.slice(0,q.length-1)]){
    if(!candidate||Math.abs(candidate.length-q.length)>1)continue;
    let a=0,b=0,d=0;while(a<q.length&&b<candidate.length){if(q[a]===candidate[b]){a++;b++;continue;}if(++d>1)break;if(q.length>candidate.length)a++;else if(q.length<candidate.length)b++;else{a++;b++;}}
    if(d+(q.length-a)+(candidate.length-b)<=1)return true;
   }return false;
 }))return {p,score:3};
 return null;}).filter(Boolean).sort((a,b)=>a.score-b.score||a.p.nazwa.localeCompare(b.p.nazwa,'pl')).map(x=>x.p).slice(0,30);
}
function startSupply(event){
 event.preventDefault();if(!canBellevilleOperation('EKIPY'))return;
 if(getSupplyDraft()){openSupplyWork();return;}
 const team=bel('belSupplyTeam').value.trim().toUpperCase();if(!team)return;
 const owner=String(loadState()?.team?.id||'');if(!owner)return;
 if(saveSupplyDraft({owner,team,startedAt:new Date().toISOString(),lines:[]}))openSupplyWork();
}
function openSupplyWork(){supplySelection=null;bel('belSupplyQuery').value='';showBellevilleView('supply');}
function renderSupplyMatches(){
 const box=bel('belSupplyMatches'),q=bel('belSupplyQuery').value.trim(),catalog=supplyCatalog();box.replaceChildren();box.classList.toggle('hidden',!q||!catalog.length);
 if(!q||!catalog.length)return;
 const matches=supplyMatches(q);if(!matches.length){box.append(node('p','Brak pasujących części.','bel-empty'));return;}
 for(const p of matches){
  const button=node('button',null,'bel-supply-match');button.type='button';button.append(node('span',p.nazwa),node('small',[p.indeks,p.sap&&p.sap!==p.indeks?'SAP '+p.sap:''].filter(Boolean).join(' · ')));
  button.addEventListener('click',()=>selectSupplyPart(p));box.append(button);
 }
}
function renderSupply(){
 const d=getSupplyDraft();if(!d){showBellevilleView('menu');return;}
 bel('belSupplyCode').textContent=d.team;
 const catalog=supplyCatalog(),status=bel('belSupplyStatus');status.classList.toggle('hidden',!!catalog.length);
 status.textContent=catalog.length?'':'Brak katalogu części. Wróć do menu i odśwież aplikację przy połączeniu z internetem.';
 bel('belSupplyScan').disabled=!catalog.length;
 const root=bel('belSupplyRows');root.replaceChildren();
 if(!d.lines.length)root.append(node('p','Brak zarejestrowanych pozycji','bel-empty'));
 for(const [i,l] of d.lines.entries()){
  const row=node('div',null,'bel-supply-row'),edit=node('button',l.name);edit.type='button';edit.setAttribute('aria-label','Edytuj '+l.name);edit.onclick=()=>selectSupplyPart({id:l.partId,nazwa:l.name,indeks:l.index},i);
  const qty=node('span',(l.direction==='PZ'?'+':'−')+l.qty,l.direction.toLowerCase());
  const remove=node('button','×');remove.type='button';remove.setAttribute('aria-label','Usuń '+l.name);remove.onclick=async()=>{
   if(!await belConfirm('Czy usunąć pozycję?'))return;
   const current=getSupplyDraft();if(!current)return;current.lines.splice(i,1);if(saveSupplyDraft(current))renderSupply();
  };row.append(edit,qty,remove);root.append(row);
 }
 renderSupplyMatches();
}
function selectSupplyPart(part,index=null){
 const d=getSupplyDraft();if(!d||!part?.id)return;
 supplySelection={part,index,owner:d.owner,team:d.team};
 bel('belSupplyPartName').textContent=part.nazwa;
 const qty=bel('belSupplyQty');qty.value=index===null?'':String(d.lines[index]?.qty||'');
 for(const [id,direction] of [['belSupplyPz','PZ'],['belSupplyWz','WZ']])bel(id).classList.toggle('hidden',!canBellevilleOperation(direction));
 bel('belSupplyQtyDialog').showModal();qty.focus();
}
function submitSupplyQty(event){
 event.preventDefault();const d=getSupplyDraft(),selection=supplySelection;
 const dir=event.submitter?.value;if(!d||!selection||selection.owner!==d.owner||selection.team!==d.team||!['PZ','WZ'].includes(dir)||!canBellevilleOperation(dir))return;
 const qty=Number(bel('belSupplyQty').value);
 if(!Number.isSafeInteger(qty)||qty<1||qty>100000)return;
 const p=selection.part,line={partId:p.id,name:p.nazwa,index:p.indeks||'',direction:dir,qty};
 if(selection.index===null)d.lines.push(line);else if(d.lines[selection.index])d.lines[selection.index]=line;else return;
 if(!saveSupplyDraft(d))return;
 bel('belSupplyQtyDialog').close();supplySelection=null;bel('belSupplyQuery').value='';renderSupply();
}
function scanSupply(){
 if(!getSupplyDraft()||!supplyCatalog().length)return;
 window.gpbsOpenSupplyScanner?.(code=>{
  const q=String(code||'').replace(/\u0000/g,'').trim().toUpperCase();
  const matches=supplyCatalog().filter(p=>(p.kody||[]).some(k=>String(k).toUpperCase()===q));
  if(matches.length!==1)return null;
  return ()=>selectSupplyPart(matches[0]);
 });
}
async function cancelSupply(){
 const draft=getSupplyDraft(),key=supplyKey();if(!draft||!key||belTestSaving)return;
 if(!await belMessage('Czy na pewno chcesz anulować zaopatrzenie ekipy? Wszystkie niezapisane dane tej wizyty zostaną usunięte z urządzenia.',true,{title:'Anulowanie wizyty'}))return;
 if(belTestSaving||bellevilleView!=='supply'||supplyKey()!==key||JSON.stringify(getSupplyDraft())!==JSON.stringify(draft)||!await belCancelCountdown())return;
 const current=getSupplyDraft();if(belTestSaving||bellevilleView!=='supply'||!bel('screenBelleville').classList.contains('active')||document.hidden||supplyKey()!==key||current?.startedAt!==draft.startedAt||JSON.stringify(current)!==JSON.stringify(draft))return;
 try{localStorage.removeItem(key);}catch{belAlert('Nie udało się anulować zaopatrzenia. Spróbuj ponownie.');return;}
 supplySelection=null;bel('belSupplyForm').reset();bel('belSupplyQtyForm').reset();bel('belSupplyQuery').value='';bel('belSupplyCode').textContent='';bel('belSupplyRows').replaceChildren();bel('belSupplyMatches').replaceChildren();bel('bellevilleInfo').classList.add('hidden');showBellevilleView('menu');
}
function finishSupply(){
 const d=getSupplyDraft();if(!d)return;
 bel('belSupplySummary').textContent='Ekipa '+d.team+' · Przyjęcie: '+d.lines.filter(x=>x.direction==='PZ').reduce((n,x)=>n+x.qty,0)+' szt. · Wydanie: '+d.lines.filter(x=>x.direction==='WZ').reduce((n,x)=>n+x.qty,0)+' szt.';
 bel('belSupplyFinishDialog').showModal();
}
async function confirmSupply(){
 const d=getSupplyDraft(),key=supplyKey();if(!d||!key)return;
 const result=await saveBellevilleTest('SUPPLY',d);if(!result)return;
 if(supplyKey()!==key||getSupplyDraft()?.startedAt!==d.startedAt)return;
 try{localStorage.removeItem(key);}catch{belAlert('Nie udało się zakończyć zaopatrzenia.');return;}
 bel('belSupplyFinishDialog').close();supplySelection=null;showBellevilleView('menu');bel('bellevilleInfo').textContent='Zaopatrzenie zostało zapisane.';bel('bellevilleInfo').classList.remove('hidden');
 if(result.warnings?.length)belAlert('Wizyta została zakończona i zapisana.\n\nPowstały rozbieżności w stanach magazynowych, które przekazano do systemu. Wymagają one wyjaśnienia w panelu Office.');
}


const MODULE_INV_PREFIX='gpbs-belleville-live-module-inventory-v1:';
let invEdit=null;
function moduleInvOwner(){return String(loadState()?.team?.id||'');}
function moduleInvKey(){return MODULE_INV_PREFIX+encodeURIComponent(moduleInvOwner());}
function getModuleInventory(){
 if(!inventoryUnlocked()||!moduleInvOwner())return null;
 try{const d=JSON.parse(localStorage.getItem(moduleInvKey())||'null');return d?.owner===moduleInvOwner()&&Array.isArray(d.rows)?d:null;}catch{return null;}
}
function saveModuleInventory(d){
 if(!inventoryUnlocked()||!moduleInvOwner()||d.owner!==moduleInvOwner())return false;
 try{localStorage.setItem(moduleInvKey(),JSON.stringify(d));return true;}catch{belAlert('Nie udało się zapisać inwentaryzacji w pamięci telefonu.');return false;}
}
let moduleInvRefresh=null;
async function openModuleInventory(){
 if(!inventoryUnlocked())return;
 if(!getModuleInventory()&&!saveModuleInventory({owner:moduleInvOwner(),startedAt:new Date().toISOString(),status:null,rows:[]}))return;
 showBellevilleView('moduleInventory');
 if(navigator.onLine&&typeof window.gpbsRefreshModulePrefixes==='function'){
  const pending=window.gpbsRefreshModulePrefixes();moduleInvRefresh=pending;
  bel('belInvScan').disabled=true;
  try{await pending;}catch(error){console.warn('Nie udało się odświeżyć prefiksów modułów.',error);}
  finally{if(moduleInvRefresh===pending){moduleInvRefresh=null;if(bellevilleView==='moduleInventory')renderModuleInventory();}}
 }
}
function moduleInvSerial(x){return String(x||'').replace(/[\u0000\s]/g,'').toUpperCase();}
function moduleInvDisplaySerial(value){
 const serial=moduleInvSerial(value);
 const match=serial.match(/^(.*?)(\d+)$/);
 if(!match||match[2].length<6)return {leading:serial,emphasis:''};
 const prefix=match[1],digits=match[2],head=digits.slice(0,-6),tail=digits.slice(-6);
 const grouped=head.replace(/\B(?=(\d{3})+(?!\d))/g,' ');
 return {leading:[prefix,grouped].filter(Boolean).join(' ')+(prefix||head?' ':''),emphasis:tail.slice(0,3)+' '+tail.slice(3)};
}
function moduleInvValidSerial(s){return s.length>0&&s.length<=100&&/^[A-Z0-9][A-Z0-9 ._/-]*$/.test(s)&&!s.includes('://');}
function moduleInvPrefixes(){const d=loadState()?.startData;return mergeBellevillePrefixes(d?.modulePrefixCandidates,d?.modulePrefixes);}
function moduleInvMatches(serial){return matchBellevillePrefixes(serial,moduleInvPrefixes());}
function moduleInvType(serial){const matches=moduleInvMatches(serial);return matches.length===1?matches[0].moduleType:'';}
function openModuleInvChoices(serial,status,matches){
 const dialog=bel('belInvChoiceDialog'),root=bel('belInvChoices'),d=getModuleInventory();
 if(!d)return;
 const display=moduleInvDisplaySerial(serial);bel('belInvChoiceSerial').textContent=display.leading+display.emphasis;
 root.replaceChildren();
 for(const p of matches){
  const button=node('button',null,'btn gpbs-menu-btn bel-inv-choice');button.type='button';
  button.append(node('strong',p.typeName||p.moduleType));
  button.onclick=()=>{
   const current=getModuleInventory();
   if(bellevilleView!=='moduleInventory'||current?.owner!==d.owner||current?.startedAt!==d.startedAt){dialog.close();return;}
   if(addModuleInvRow(serial,p.moduleType,status))dialog.close();
  };
  root.append(button);
 }
 dialog.showModal();
}
function renderModuleInventory(){
 const d=getModuleInventory();if(!d){showBellevilleView('inventory');return;}
 for(const b of document.querySelectorAll('[data-bel-inv-status]')){
  const status=b.dataset.belInvStatus;
  b.textContent=status+' ('+d.rows.filter(r=>r.status===status).length+')';b.setAttribute('aria-pressed',String(d.status===status));
 }
 const scan=bel('belInvScan');scan.dataset.status=d.status||'';scan.querySelector('span').textContent=d.status?'Skanuj moduł '+d.status:'Skanuj moduł';scan.disabled=!d.status||!!moduleInvRefresh;
 const root=bel('belInvRows');root.replaceChildren();
 const catalogue=loadState()?.startData?.moduleCatalogTypes;
 const visible=d.rows.filter(r=>r.status===d.status);
 if(!visible.length)root.append(node('p',d.status?'Brak zeskanowanych modułów '+d.status+'.':'Wybierz OK lub NOK.','bel-empty'));
 for(const r of [...visible].reverse()){
  const line=node('div',null,'bel-row'),edit=node('button',null,'bel-inv-edit'),display=moduleInvDisplaySerial(r.serial);
  edit.append(document.createTextNode(display.leading));if(display.emphasis)edit.append(node('strong',display.emphasis,'bel-inv-serial-emphasis'));
  edit.type='button';edit.setAttribute('aria-label','Edytuj moduł '+r.serial);edit.onclick=()=>openModuleInvEntry(r.serial,r);
  const remove=node('button','×');remove.type='button';remove.setAttribute('aria-label','Usuń moduł '+r.serial);remove.onclick=async()=>{
   if(!await belConfirm('Czy usunąć pozycję?'))return;
   const current=getModuleInventory();if(!current)return;current.rows=current.rows.filter(x=>x.serial!==r.serial);if(saveModuleInventory(current))renderModuleInventory();
  };
  line.append(node('span',moduleDisplayName(r.type,catalogue)),edit,node('span',r.status,r.status.toLowerCase()),remove);root.append(line);
 }
}
function selectModuleInvStatus(status){
 const d=getModuleInventory();if(!d||!['OK','NOK'].includes(status))return;d.status=status;if(saveModuleInventory(d))renderModuleInventory();
}
function openModuleInvEntry(serial='',existing=null){
 const d=getModuleInventory();if(!d)return;
 invEdit=existing?.serial||null;
 bel('belInvEntryTitle').textContent=existing?'Edytuj moduł':serial?'Wybierz typ modułu':'Dodaj moduł ręcznie';
 bel('belInvSerial').value=serial;
 const types=bel('belInvType');types.replaceChildren(new Option('Wybierz typ',''));
 const catalogue=loadState()?.startData?.moduleCatalogTypes;
 const options=[...new Set([...(catalogue||[]).map(t=>t.scannerLabel),...moduleInvPrefixes().map(p=>String(p.moduleType||'').trim().toUpperCase()),existing?.type].filter(Boolean))];
 for(const type of options)types.append(new Option(moduleDisplayName(type,catalogue),type));
 types.value=existing?.type||moduleInvType(serial)||'';
 bel('belInvState').value=existing?.status||d.status||'';
 bel('belInvEntryDialog').showModal();(serial?types:bel('belInvSerial')).focus();
}
function addModuleInvRow(serial,type,status,edit=null){
 const d=getModuleInventory();if(!d||!moduleInvValidSerial(serial)||!type||!['OK','NOK'].includes(status))return false;
 const duplicate=d.rows.find(r=>moduleInvSerial(r.serial)===serial&&r.serial!==edit);
 if(duplicate){belAlert('Ten moduł jest już na liście '+duplicate.status+'.');return false;}
 const row={serial,type,status};
 if(edit){const i=d.rows.findIndex(r=>r.serial===edit);if(i<0)return false;d.rows[i]=row;}else d.rows.push(row);
 d.status=status;if(!saveModuleInventory(d))return false;renderModuleInventory();return true;
}
function submitModuleInvEntry(event){
 event.preventDefault();
 const serial=moduleInvSerial(bel('belInvSerial').value),type=bel('belInvType').value,status=bel('belInvState').value;
 if(!moduleInvValidSerial(serial)){belAlert('Nieprawidłowy numer seryjny.');return;}
 if(addModuleInvRow(serial,type,status,invEdit)){bel('belInvEntryDialog').close();invEdit=null;}
}
function scanModuleInventory(){
 const d=getModuleInventory();if(!d||!d.status||moduleInvRefresh)return;
 const owner=d.owner,startedAt=d.startedAt,status=d.status;
 if(typeof window.gpbsOpenModuleInventoryScanner!=='function'){belAlert('Skaner jest niedostępny.');return;}
 window.gpbsOpenModuleInventoryScanner(code=>{
  const current=getModuleInventory();if(bellevilleView!=='moduleInventory'||current?.owner!==owner||current?.startedAt!==startedAt)return;
  const serial=cleanBellevilleModuleQr(code);
  if(!moduleInvValidSerial(serial)){belAlert('Nieprawidłowy kod QR modułu.');return;}
  if(supplyCatalog().some(p=>(p.kody||[]).some(k=>moduleInvSerial(k)===serial))){belAlert('To kod części, nie modułu.');return;}
  const existing=current.rows.find(r=>moduleInvSerial(r.serial)===serial);if(existing){belAlert('Ten moduł jest już na liście '+existing.status+'.');return;}
  const matches=moduleInvMatches(serial);
   if(matches.length===1){addModuleInvRow(serial,matches[0].moduleType,status);return;}
   if(matches.length>1){openModuleInvChoices(serial,status,matches);return;}
  openModuleInvEntry(serial);
  bel('belInvState').value=status;
 });
}
async function finishModuleInventory(){
 const d=getModuleInventory();if(!d)return;
 const ok=d.rows.filter(r=>r.status==='OK').length,nok=d.rows.length-ok;
 if(!await belConfirm('Zakończyć inwentaryzację? OK: '+ok+', NOK: '+nok+'. Stan modułów zostanie zastąpiony wynikiem inwentaryzacji.'))return;
 const current=getModuleInventory();if(!current||current.startedAt!==d.startedAt||current.owner!==d.owner)return;
 if(!await saveBellevilleTest('INVENTORY',current))return;
 if(getModuleInventory()?.startedAt!==d.startedAt)return;
 try{localStorage.removeItem(moduleInvKey());}catch{belAlert('Nie udało się zakończyć inwentaryzacji.');return;}
 showBellevilleView('menu');
}

let partInvSelection=null;
const PART_INV_PREFIX='gpbs-belleville-live-parts-inventory-v1:';
function partInvKey(){return PART_INV_PREFIX+encodeURIComponent(moduleInvOwner());}
function getPartInventory(){
 if(!inventoryUnlocked()||!moduleInvOwner())return null;
 try{const d=JSON.parse(localStorage.getItem(partInvKey())||'null');return d?.owner===moduleInvOwner()&&Array.isArray(d.rows)?d:null;}catch{return null;}
}
function savePartInventory(d){
 if(!inventoryUnlocked()||d.owner!==moduleInvOwner())return false;
 try{localStorage.setItem(partInvKey(),JSON.stringify(d));return true;}catch{belAlert('Nie udało się zapisać inwentaryzacji w telefonie.');return false;}
}
function openPartInventory(){
 if(!inventoryUnlocked())return;
 if(!getPartInventory()&&!savePartInventory({owner:moduleInvOwner(),startedAt:new Date().toISOString(),rows:[]}))return;
 bel('belPartInvQuery').value='';showBellevilleView('partInventory');
}
function renderPartInvMatches(){
 const q=bel('belPartInvQuery').value.trim(),root=bel('belPartInvMatches');root.replaceChildren();root.classList.toggle('hidden',!q);
 if(!q)return;
 const matches=supplyMatches(q);if(!matches.length){root.append(node('p','Brak pasujących części.','bel-empty'));return;}
 for(const p of matches){const button=node('button',null,'bel-supply-match');button.type='button';button.append(node('span',p.nazwa),node('small',p.indeks||p.sap||''));button.onclick=()=>selectPartInventory(p);root.append(button);}
}
function renderPartInventory(){
 const d=getPartInventory();if(!d){showBellevilleView('inventory');return;}
 const root=bel('belPartInvRows');root.replaceChildren();bel('belPartInvFinish').disabled=!d.rows.length;
 if(!d.rows.length)root.append(node('p','Brak policzonych części.','bel-empty'));
 for(const p of d.rows){const row=node('div',null,'bel-supply-row'),edit=node('button',p.name),remove=node('button','×');edit.type='button';edit.onclick=()=>selectPartInventory({id:p.partId,nazwa:p.name,indeks:p.index});remove.type='button';remove.onclick=async()=>{if(!await belConfirm('Usunąć pozycję z inwentaryzacji?'))return;const current=getPartInventory();if(current?.startedAt!==d.startedAt)return;current.rows=current.rows.filter(x=>x.partId!==p.partId);if(savePartInventory(current))renderPartInventory();};row.append(edit,node('span',String(p.qty)),remove);root.append(row);}
 renderPartInvMatches();
}
function selectPartInventory(p){
 const d=getPartInventory();if(!d||!p?.id||bellevilleView!=='partInventory')return;
 partInvSelection={p,owner:d.owner,startedAt:d.startedAt};
 bel('belPartInvName').textContent=p.nazwa;
 bel('belPartInvQty').value=d.rows.find(x=>x.partId===p.id)?.qty??'';
 bel('belPartInvDialog').showModal();bel('belPartInvQty').focus();
}
function savePartInvQuantity(event){
 event.preventDefault();const d=getPartInventory(),s=partInvSelection,field=bel('belPartInvQty'),qty=Number(field.value);
 if(!d||!s||d.owner!==s.owner||d.startedAt!==s.startedAt||field.value===''||!Number.isSafeInteger(qty)||qty<0||qty>100000)return;
 const row={partId:s.p.id,name:s.p.nazwa,index:s.p.indeks||'',qty};
 const index=d.rows.findIndex(p=>p.partId===row.partId);
 if(index<0)d.rows.push(row);else d.rows[index]=row;
 if(savePartInventory(d)){bel('belPartInvDialog').close();bel('belPartInvQuery').value='';renderPartInventory();}
}
function scanPartInventory(){
 const d=getPartInventory();if(!d)return;
 window.gpbsOpenSupplyScanner?.(code=>{const q=String(code||'').trim().toUpperCase(),matches=supplyCatalog().filter(p=>(p.kody||[]).some(k=>String(k).toUpperCase()===q));if(matches.length!==1)return null;return ()=>selectPartInventory(matches[0]);});
}
async function finishPartInventory(){
 const d=getPartInventory();if(!d?.rows.length||belTestSaving)return;
 if(!await belConfirm('Zakończyć inwentaryzację '+d.rows.length+' pozycji? Stany policzonych części zostaną zaktualizowane. Pozostałe części pozostaną bez zmian.'))return;
 const current=getPartInventory();if(current?.startedAt!==d.startedAt||current?.owner!==d.owner)return;
 if(!await saveBellevilleTest('PART_INVENTORY',current))return;
 try{localStorage.removeItem(partInvKey());}catch{belAlert('Nie udało się zamknąć inwentaryzacji.');return;}showBellevilleView('menu');
}
function renderAdminWarehousePicker(saved) {
  const picker = ensureAdminWarehousePicker();
  const list = document.getElementById('adminWarehouseList');
  if (!picker || !list) return;

  const warehouses = getAdminWarehouses(saved);
  list.replaceChildren();

  const bellevilleBtn = document.createElement('button');
  bellevilleBtn.type = 'button';
  bellevilleBtn.className = 'btn gpbs-menu-btn admin-warehouse-btn';
  bellevilleBtn.textContent = 'Belleville';
  bellevilleBtn.addEventListener('click', openBellevilleScreen);
  if(canBelleville(saved))list.appendChild(bellevilleBtn);

  for (const warehouse of warehouses) {
    if (warehouse.nazwa.toUpperCase().includes('BELLEVILLE')) continue;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn gpbs-menu-btn admin-warehouse-btn';
    const owner=String(saved?.team?.nazwa||'').toUpperCase()==='JJ'&&normalizeRoleLabel(saved?.team?.rola)==='ADMIN';
    const isBox=['FR-PARIS','FR-TOULOUSE'].includes(warehouse.id);
    const canReadBox=isBox&&saved?.team?.features?.stocks!==false;
    const hasCode = owner&&Boolean(String(warehouse.kod || '').trim());
    button.textContent = warehouse.nazwa;
    button.disabled = isBox?!canReadBox:!hasCode;

    if(canReadBox){
      button.addEventListener('click',()=>window.gpbsOpenSelectedBox?.(warehouse.id));
    } else if (hasCode) {
      button.addEventListener('click', () => startWarehouseFromPicker(warehouse.kod));
    } else {
      button.title = 'Obsługa mobilna tego magazynu nie jest jeszcze dostępna.';
    }

    list.appendChild(button);
  }

  picker.classList.remove('hidden');
}

function updateWarehouseControls(saved, role) {
  const screenWarehouse = document.getElementById('screenWarehouse');
  const scanArea = document.querySelector('#screenWarehouse .warehouse-scan-area');
  const scanTitle = document.querySelector('#screenWarehouse .warehouse-scan-title');
  const scannerButton = document.getElementById('openWarehouseScannerBtn');
  const manualDetails = document.querySelector('#screenWarehouse .warehouse-manual-details');
  const picker = ensureAdminWarehousePicker();
  if (!screenWarehouse || !scanArea || !scanTitle || !scannerButton || !manualDetails || !picker) return;

  const isAdmin = Boolean(saved?.team?.id)&&role!=='EKIPA';
  const owner=role==='ADMIN'&&String(saved?.team?.nazwa||'').toUpperCase()==='JJ';
  screenWarehouse.classList.toggle('admin-warehouse-mode', isAdmin);
  picker.classList.toggle('hidden', !isAdmin);
  scanTitle.style.display = isAdmin ? 'none' : '';
  manualDetails.style.display = isAdmin ? 'none' : '';
  scanArea.style.marginTop = isAdmin ? '34px' : '';

  scannerButton.textContent = isAdmin ? 'Skanuj kod magazynu' : 'Otwórz skaner';

  if (isAdmin) {
    scannerButton.style.minHeight = '44px';
    scannerButton.style.marginTop = '22px';
    scannerButton.style.background = '#343b44';
    scannerButton.style.border = '1px solid var(--line)';
    scannerButton.style.color = '#dce2e8';
    scannerButton.style.fontSize = '14px';
    renderAdminWarehousePicker(saved);
    scannerButton.classList.toggle('hidden',!owner);
  } else {
    scannerButton.style.minHeight = '';
    scannerButton.style.marginTop = '';
    scannerButton.style.background = '';
    scannerButton.style.border = '';
    scannerButton.style.color = '';
    scannerButton.style.fontSize = '';
  }
}

function updateRoleControls() {
  const settingsBtn = document.getElementById('settingsBtn');
  const vehiclePartsBtn = ensureVehiclePartsButton();
  const vehicleStatePreBtn = document.getElementById('vehicleStatePreBtn');
  const inventoryBtn = document.getElementById('inventoryBtn');
  const roleLabel = document.getElementById('teamRole');

  const saved = loadState();
  const rawRole = String(saved?.team?.rola || '').trim().toUpperCase();
  const role = normalizeRoleLabel(rawRole);
  const canInventory = Boolean(saved?.team?.id)&&role!=='EKIPA'&&saved?.team?.features?.inventory!==false;

  if (roleLabel && role) {
    roleLabel.textContent = role;
  }

  if (settingsBtn) {
    settingsBtn.classList.toggle('hidden', role !== 'ADMIN');
  }

  if (inventoryBtn) {
    inventoryBtn.classList.toggle('hidden', !canInventory);
    const description = inventoryBtn.querySelector('small');
    if (description) {
      description.textContent = 'Inwentaryzacja magazynu';
    }
  }

  if (vehiclePartsBtn) {
    vehiclePartsBtn.classList.toggle('hidden', role !== 'EKIPA');
  }

  if (vehicleStatePreBtn) {
    vehicleStatePreBtn.classList.toggle('hidden', role !== 'EKIPA');
  }

  updateWarehouseControls(saved, role);
}

function observeVisitScreen() {
  const screenVisit = document.getElementById('screenVisit');
  if (!screenVisit) return;

  const observer = new MutationObserver(() => {
    if (screenVisit.classList.contains('active')) {
      updateRoleControls();
    }
  });

  observer.observe(screenVisit, {
    attributes: true,
    attributeFilter: ['class']
  });
}

function observeWarehouseScreen() {
  const screenWarehouse = document.getElementById('screenWarehouse');
  if (!screenWarehouse) return;

  const observer = new MutationObserver(() => {
    if (screenWarehouse.classList.contains('active')) {
      updateRoleControls();
      setTimeout(updateRoleControls, 1200);
    }
  });

  observer.observe(screenWarehouse, {
    attributes: true,
    attributeFilter: ['class']
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('bellevilleBackBtn')?.addEventListener('click', closeBellevilleScreen);
  document.querySelectorAll('#screenBelleville .belleville-option').forEach(button => {
    button.addEventListener('click', () => chooseBellevilleOperation(button.dataset.bellevilleOperation));
  });
  const driverInput=bel('bellevilleDriverInput');
  const capitalizeDriverName=value=>value.replace(/(^|\s)(\p{L})/gu,(_,space,letter)=>space+letter.toUpperCase());
  const normalizeDriverInput=event=>{
    if(event.isComposing)return;
    const value=driverInput.value,formatted=capitalizeDriverName(value);
    if(value===formatted)return;
    const start=driverInput.selectionStart,end=driverInput.selectionEnd,direction=driverInput.selectionDirection;
    driverInput.value=formatted;
    if(start!==null&&end!==null)driverInput.setSelectionRange(capitalizeDriverName(value.slice(0,start)).length,capitalizeDriverName(value.slice(0,end)).length,direction||'none');
  };
  driverInput.addEventListener('input',normalizeDriverInput);
  driverInput.addEventListener('compositionend',normalizeDriverInput);
  document.querySelectorAll('#bellevilleTransportForm .text-input').forEach(input => {
    input.addEventListener('input', () => {
      if(input.id==='bellevilleDriverInput')return;
      const uppercase = input.value.toUpperCase();
      if (input.value === uppercase) return;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      input.value = uppercase;
      if (start !== null && end !== null) input.setSelectionRange(start, end);
    });
  });
  document.getElementById('bellevilleTransportForm')?.addEventListener('submit', startBellevilleSession);
  document.getElementById('bellevilleCancelFormBtn')?.addEventListener('click',()=>cancelBellevilleForm('bellevilleTransportForm'));
  document.getElementById('bellevilleOperationBackBtn')?.addEventListener('click', backBellevilleView);
  bel('belVisitFinish').addEventListener('click',finishBellevilleSession);
  bel('belVisitCancel').addEventListener('click',cancelBellevilleVisit);
  document.querySelectorAll('[data-bel-enter]').forEach(b=>b.addEventListener('click',()=>enterBellevilleOperation(b.dataset.belEnter)));
  document.querySelectorAll('[data-bel-tab]').forEach(b=>b.addEventListener('click',()=>{belTab=b.dataset.belTab;renderBellevilleRows();rememberBellevilleVisitView();}));
  document.querySelectorAll('[data-bel-close]').forEach(b=>b.addEventListener('click',()=>bel(b.dataset.belClose).close()));
  document.querySelectorAll('[data-bel-ocr]').forEach(b=>b.addEventListener('click',()=>void openPlateOcr(b.closest('.bel-plate-field')?.querySelector('input'))));
  bel('belPlateOcrCapture').addEventListener('click',readPlateOcr);
  bel('belPlateOcrReview').addEventListener('submit',savePlateOcr);
  bel('belPlateOcrValue').addEventListener('input',event=>{if(event.isComposing)return;const input=event.target,start=input.selectionStart,end=input.selectionEnd;input.value=input.value.toUpperCase();if(start!==null&&end!==null)input.setSelectionRange(start,end);});
  bel('belPlateOcrDialog').addEventListener('close',()=>{if(!bel('belPlateOcrDialog').open)closePlateOcr();});
  const stopHiddenPlateOcr=()=>{if(bel('belPlateOcrDialog').open){closePlateOcr();bel('belPlateOcrDialog').close();}};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopHiddenPlateOcr();});
  window.addEventListener('pagehide',stopHiddenPlateOcr);
  bel('belManual').addEventListener('click',openBellevilleEntry);
  bel('belScan').addEventListener('click',()=>{if(belTab==='modules')openTransportModule(true);else window.gpbsOpenSupplyScanner?.(code=>{
   const q=String(code||'').trim().toUpperCase(),matches=supplyCatalog().filter(x=>(x.kody||[]).some(k=>String(k).toUpperCase()===q));
   if(matches.length!==1)return null;
   return ()=>openBellevilleEntry(matches[0]);
  });});
  document.querySelectorAll('[data-bel-module-mode]').forEach(b=>b.addEventListener('click',()=>chooseTransportScanMode(b.dataset.belModuleMode)));
  bel('belModuleRetry').addEventListener('click',()=>chooseTransportScanMode('QR'));
  bel('belModuleManualMode').addEventListener('click',()=>{void stopModuleCapture();setTransportModuleStep('review',true);bel('belModuleSerial').focus();});
  bel('belModuleChooseOK').addEventListener('click',()=>saveTransportModuleStatus('OK'));
  bel('belModuleChooseNOK').addEventListener('click',()=>saveTransportModuleStatus('NOK'));
  bel('belModuleType').addEventListener('change',()=>{if(transportModuleEdit)transportModuleEdit.manualType=bel('belModuleType').value||null;});
  bel('belModuleSerial').addEventListener('input',event=>{
   if(event.isComposing)return;
   const input=bel('belModuleSerial'),raw=input.value;
   if(transportModuleEdit)transportModuleEdit.manualSerial=true;
   const deletion=String(event.inputType||'').startsWith('delete');
   const formatted=deletion&&/^\d{2}$/.test(raw)?raw:formatManualTransportSerial(raw);
   if(raw!==formatted){
    const pos=input.selectionStart;
    input.value=formatted;
    if(pos!==null){const next=Math.min(formatted.length,formatManualTransportSerial(raw.slice(0,pos)).length);input.setSelectionRange(next,next);}
   }
   clearTransportOcrChoices();refreshTransportModuleTypes();
  });
  bel('belModuleScanForm').addEventListener('submit',submitTransportModule);
  bel('belModuleScanDialog').addEventListener('close',()=>{if(!bel('belModuleScanDialog').open){void stopModuleCapture();transportModuleEdit=null;clearTransportOcrChoices();setTransportModuleStep('modes');}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&bel('belModuleScanDialog').open&&transportModuleStep==='camera'){void stopModuleCapture();setTransportModuleStep('modes');}});
  window.addEventListener('pagehide',()=>{if(bel('belModuleScanDialog').open&&transportModuleStep==='camera'){void stopModuleCapture();setTransportModuleStep('modes');}});
  bel('belEntryPart').addEventListener('input',renderBellevillePartMatches);
  bel('belEntryPart').addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});
  bel('belEntryDialog').addEventListener('close',()=>{if(!bel('belEntryDialog').open){transportPartSelection=null;transportPartContext=null;}});
  bel('belEntryForm').addEventListener('submit',saveBellevilleEntry);
  bel('belVisitCommentOpen').addEventListener('click',openBellevilleComment);
  bel('belVisitCommentForm').addEventListener('submit',saveBellevilleComment);
  bel('belVisitCommentDialog').addEventListener('close',()=>{if(!bel('belVisitCommentDialog').open)belCommentContext=null;});
  bel('belReceiptDate').addEventListener('change',changeReceiptDate);
  bel('belOperationFinish').addEventListener('click',finishBellevilleOperation);
  bel('belOther').addEventListener('click',continueBellevilleOther);
  bel('belFinalConfirm').addEventListener('click',confirmBellevilleFinish);
  bel('belPlanOpen').addEventListener('click',()=>{renderBellevillePlan();bel('belPlanDialog').showModal();if(!belPlan&&!belPlanOptions.length&&!belPlanLoading)void loadBellevillePlan();});
  bel('belPlanSelect').addEventListener('change',()=>{const id=bel('belPlanSelect').value;if(id)chooseBellevillePlan(id);else renderBellevillePlan();});
  bel('belPlanReload').addEventListener('click',()=>{if(!belPlanLoading)void loadBellevillePlan();});
  bel('belSupplyTeam').addEventListener('input',()=>{bel('belSupplyTeam').value=bel('belSupplyTeam').value.toUpperCase();});
  bel('belSupplyForm').addEventListener('submit',startSupply);
  bel('belSupplyFormCancel')?.addEventListener('click',()=>cancelBellevilleForm('belSupplyForm'));
  bel('belSupplyCancel')?.addEventListener('click',cancelSupply);
  bel('belSupplyBack').addEventListener('click',backBellevilleView);
  bel('belSupplyQuery').addEventListener('input',renderSupplyMatches);
  bel('belSupplyScan').addEventListener('click',scanSupply);
  bel('belSupplyQty').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();event.currentTarget.blur();}});
  bel('belSupplyQtyForm').addEventListener('submit',submitSupplyQty);
  bel('belSupplyFinish').addEventListener('click',finishSupply);
  bel('belSupplyConfirm').addEventListener('click',confirmSupply);
  bel('belMessageNo').addEventListener('click',()=>bel('belMessageDialog').close('no'));
  bel('belMessageYes').addEventListener('click',()=>bel('belMessageDialog').close('yes'));
  bel('belMessageDialog').addEventListener('cancel',event=>{event.preventDefault();bel('belMessageDialog').close('no');});
  bel('belMessageDialog').addEventListener('close',()=>{const dialog=bel('belMessageDialog'),resolve=belMessageResolve;belMessageResolve=null;resolve?.(dialog.returnValue==='yes');});
  bel('belInventoryPinForm').addEventListener('submit',submitInventoryPin);
  bel('belInventoryPinDialog').addEventListener('close',()=>{inventoryPinRequest++;bel('belInventoryPin').value='';bel('belInventoryPin').disabled=false;bel('belInventoryPinSubmit').disabled=false;bel('belInventoryPinStatus').textContent='';});
  bel('belInventoryModules').addEventListener('click',openModuleInventory);
  bel('belInvBack').addEventListener('click',backBellevilleView);
  document.querySelectorAll('[data-bel-inv-status]').forEach(b=>b.addEventListener('click',()=>selectModuleInvStatus(b.dataset.belInvStatus)));
  bel('belInvManual').addEventListener('click',()=>openModuleInvEntry());
  bel('belInvScan').addEventListener('click',scanModuleInventory);
  const uppercaseInventorySerial=event=>{
   if(event.isComposing)return;
   const input=event.currentTarget,start=input.selectionStart,end=input.selectionEnd;
   const upper=input.value.toUpperCase();
   if(input.value!==upper){input.value=upper;if(start!==null&&end!==null)input.setSelectionRange(start,end);}
  };
  bel('belInvSerial').addEventListener('input',uppercaseInventorySerial);
  bel('belInvSerial').addEventListener('compositionend',uppercaseInventorySerial);
  bel('belInvEntryForm').addEventListener('submit',submitModuleInvEntry);
  bel('belInvFinish').addEventListener('click',finishModuleInventory);
  bel('belInventoryParts').addEventListener('click',openPartInventory);
  bel('belPartInvBack').addEventListener('click',backBellevilleView);
  bel('belPartInvQuery').addEventListener('input',renderPartInvMatches);
  bel('belPartInvScan').addEventListener('click',scanPartInventory);
  bel('belPartInvForm').addEventListener('submit',savePartInvQuantity);
  bel('belPartInvFinish').addEventListener('click',finishPartInventory);
  bel('belPartInvDialog').addEventListener('close',()=>{partInvSelection=null;});
  window.gpbsBellevilleBack = backBellevilleView;
  updateRoleControls();
  observeVisitScreen();
  observeWarehouseScreen();
});
