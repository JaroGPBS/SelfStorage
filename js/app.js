import { api } from './api.js?v=5';
import { loadState, saveState, clearState } from './storage.js';
import { startScanner, stopScanner } from './scanner.js?v=2';
import { getDeviceId } from './device.js';
import { tryPolishLogin, resumePolishSession, handlePolishSystemBack } from './pl-integration.js?v=49';

const APP_VERSION = '1.50';
// TEMPORARY: preview FR crew screens without completing first vehicle inventory.
// D1 still verifies first inventory before stock-changing writes.
// Set to false when restoring the mandatory first-inventory flow.
const TEMP_FR_CREW_PREVIEW_MODE = true;
const START_DATA_CACHE_KEY = 'selfstorage_start_data_cache_v2_box78';
const BOX_CATALOG_VERSION = 'FR-BOX-78-20261111';
const VEHICLE_STOCK_CACHE_KEY = 'selfstorage_vehicle_stock_cache_v1';
const DEVICE_ID = getDeviceId();
const state = {
  team: null,
  startData: null,
  visit: null,
  pendingStart: null,
  operationDraft: null,
  vehicleVisitDelta: {},
  vehicleStockCache: null
};

let toastTimer = null;
let scannerMode = null;
let quantityTarget = null;
let vehicleStockRequest = null;
let boxStockRequestId = 0;
let boxStockWarehouseId = null;
let boxStockParts = [];
let boxSupplyPin=null,boxSupplySelection=null,boxSupplyBusy=false,boxSupplyPending=null;
let vehicleManualDraft = {};
let pendingManualSave = null;
let pendingWeeklySave = null;
let vehicleManualPart = null;
let vehicleInventoryParts = [];
// null = inventory status not checked since restoring a session.
let firstInventoryRequired = null;

function $(id) {
  return document.getElementById(id);
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(screen => {
    screen.classList.toggle('active', screen.id === id);
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function persist() {
  saveState(state);
}

const ANDROID_BACK_ROOT = 'selfstorage-back-root';
const ANDROID_BACK_GUARD = 'selfstorage-back-guard';
let allowBrowserExit = false;
let handlingSystemBack = false;

function getActiveScreenId() {
  return document.querySelector('.screen.active')?.id || 'screenLogin';
}

async function closeTopOverlayForSystemBack() {
  if ($('loading')?.classList.contains('show')) {
    return true;
  }

  if ($('scannerModal')?.classList.contains('show')) {
    await closeScanner();
    return true;
  }
  // Missing first-login plate is required; Back must not bypass it.
  if ($('frVehiclePlateModal')?.classList.contains('show')) return true;

  if ($('vehicleChangeModal')?.classList.contains('show')) {
    closeVehicleChangeModal();
    return true;
  }

  if ($('quantityModal')?.classList.contains('show')) {
    closeQuantityModal();
    return true;
  }

  if ($('reviewModal')?.classList.contains('show')) {
    closeReview();
    return true;
  }

  if ($('finishModal')?.classList.contains('show')) {
    $('finishNoBtn')?.click();
    return true;
  }

  if ($('instructionModal')?.classList.contains('show')) {
    $('instructionCloseBtn')?.click();
    return true;
  }

  const authModal = $('authMessageModal');
  if (authModal?.classList.contains('show')) {
    authModal.classList.remove('show');
    authModal.setAttribute('aria-hidden', 'true');
    window.setTimeout(() => authModal.remove(), 250);
    return true;
  }

  return false;
}

async function handleSystemBack() {
  const polishBack = handlePolishSystemBack();
  if (polishBack !== null) return polishBack;

  if (await closeTopOverlayForSystemBack()) {
    return false;
  }

  const activeScreen = getActiveScreenId();

  if (activeScreen === 'screenOperation') {
    backToVisit();
    return false;
  }

  if (activeScreen === 'screenVehicleInventory') {
    closeWeeklyReport();
    return false;
  }

  if (activeScreen === 'screenVehicle') {
    if (!state.visit?.idWizyty && hasVehicleManualChanges()) {
      showToast('Masz niezapisane zmiany. Kliknij „Zapisz”.', true);
      return false;
    }

    if (state.visit?.idWizyty) {
      renderVisit();
    } else {
      renderWarehouse();
    }
    return false;
  }

  if (activeScreen === 'screenBoxStock') {
    closeBoxStock();
    return false;
  }

  if (activeScreen === 'screenBelleville') {
    if (!window.gpbsBellevilleBack?.()) renderWarehouse();
    return false;
  }

  if (activeScreen === 'screenVisit') {
    $('finishVisitBtn')?.click();
    return false;
  }

  if (activeScreen === 'screenWarehouse') {
    logout();
    return false;
  }

  if (activeScreen === 'screenDone') {
    showScreen('screenLogin');
    return false;
  }

  return activeScreen === 'screenLogin';
}

function ensureSystemBackGuard() {
  if (!window.history?.pushState) return;

  const marker = history.state?.selfStorageBack;
  if (marker === ANDROID_BACK_GUARD) return;

  history.pushState(
    { selfStorageBack: ANDROID_BACK_GUARD },
    document.title,
    location.href
  );
}

function armSystemBackGuard() {
  if (!window.history?.pushState) return;

  const currentState = history.state && typeof history.state === 'object'
    ? history.state
    : {};

  history.replaceState(
    { ...currentState, selfStorageBack: ANDROID_BACK_ROOT },
    document.title,
    location.href
  );

  history.pushState(
    { selfStorageBack: ANDROID_BACK_GUARD },
    document.title,
    location.href
  );

  window.addEventListener('popstate', async () => {
    if (allowBrowserExit || handlingSystemBack) return;

    handlingSystemBack = true;

    try {
      const shouldExit = await handleSystemBack();

      if (shouldExit) {
        allowBrowserExit = true;
        history.back();
        return;
      }

      history.pushState(
        { selfStorageBack: ANDROID_BACK_GUARD },
        document.title,
        location.href
      );
    } finally {
      handlingSystemBack = false;
    }
  });
}

function readStartDataCache() {
  try {
    const raw = localStorage.getItem(START_DATA_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    console.warn('Nie udało się odczytać lokalnej pamięci danych startowych.', error);
    return {};
  }
}

function loadCachedStartData(teamId) {
  if (!teamId) return null;
  const entry = readStartDataCache()[teamId];
  return entry?.data || null;
}

function saveCachedStartData(teamId, data) {
  if (!teamId || !data) return;

  try {
    const cache = readStartDataCache();
    cache[teamId] = {
      savedAt: new Date().toISOString(),
      data
    };
    localStorage.setItem(START_DATA_CACHE_KEY, JSON.stringify(cache));
  } catch (error) {
    console.warn('Nie udało się zapisać lokalnej pamięci danych startowych.', error);
  }
}

async function refreshStartDataInBackground(teamId) {
  if (!teamId || !navigator.onLine) return;

  try {
    // Dla ekipy logowanie ma być lekkie, ale dane w tle mają być naprawdę świeże.
    // fresh=true omija wielodniowy cache Service Workera i pobiera aktualne dane z serwera.
    const freshData = await api.getStartData(teamId, true);
    saveCachedStartData(teamId, freshData);

    if (state.team?.id === teamId) {
      state.startData = freshData;
      persist();
    }
  } catch (error) {
    console.warn('Odświeżenie danych startowych w tle nie powiodło się.', error);
  }
}

function restore() {
  const saved = loadState();
  if (!saved) return;

  // Discard historical demo sessions so they can never reappear as real visits.
  if(saved.demo || saved.team?.id==='DEMO' || saved.visit?.magazyn?.id==='DEMO' ||
     (saved.team?.id && !/^GPBS-U-[a-f0-9-]{36}$/.test(saved.team.id))) {
    clearState();
    return;
  }
  state.team = saved.team || null;
  state.startData = saved.startData || null;
  state.visit = saved.visit || null;
  state.pendingStart = saved.pendingStart || null;
  state.operationDraft = saved.operationDraft || null;
  state.vehicleVisitDelta =
    saved.vehicleVisitDelta && typeof saved.vehicleVisitDelta === 'object'
      ? saved.vehicleVisitDelta
      : {};
  state.vehicleStockCache =
    saved.vehicleStockCache && typeof saved.vehicleStockCache === 'object'
      ? saved.vehicleStockCache
      : null;
}

function resetState() {
  resetBoxSupply();
  state.team = null;
  state.startData = null;
  state.visit = null;
  state.pendingStart = null;
  state.operationDraft = null;
  state.vehicleVisitDelta = {};
  state.vehicleStockCache = null;
  vehicleStockRequest = null;
  ++boxStockRequestId;
  boxStockWarehouseId = null;
  boxStockParts = [];
  vehicleManualDraft = {};
  pendingManualSave = null;
  pendingWeeklySave = null;
  vehicleManualPart = null;
  vehicleInventoryParts = [];
  firstInventoryRequired = null;
  closeMissingVehiclePlate();
  clearState();
}

function setLoading(show, text = 'Proszę czekać…') {
  $('loadingText').textContent = text;
  $('loading').classList.toggle('show', Boolean(show));
  $('loading').setAttribute('aria-hidden', show ? 'false' : 'true');
}

function showToast(message, isError = false) {
  clearTimeout(toastTimer);

  const toast = $('toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('show');

  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3400);
}

function messageFromError(error) {
  if (!error) return 'Wystąpił nieznany błąd.';
  if (typeof error === 'string') return error;
  return error.message || String(error);
}

function updateNetworkUi() {
  const online = navigator.onLine;
  $('networkBadge').classList.toggle('offline', !online);
  $('networkText').textContent = online ? 'Online' : 'Offline';
}

function randomToken(length = 12) {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID().replaceAll('-', '').slice(0, length).toUpperCase();
  }
  return Math.random().toString(36).slice(2, 2 + length).toUpperCase();
}

function makeVisitId() {
  return `WIZ-APP-${Date.now()}-${randomToken(12)}`;
}

function makeSessionId() {
  return `SES-APP-${Date.now()}-${randomToken(12)}`;
}

function normalizeText(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isWarehouseStaff(team = state.team) {
  return Boolean(team?.id)&&String(team.rola||'').toUpperCase()!=='EKIPA';
}
function isAdminTeam(team = state.team) {
  return String(team?.rola || '').trim().toUpperCase() === 'ADMIN';
}
function isOwnerAdmin(team = state.team){
  return isAdminTeam(team)&&String(team?.nazwa||'').trim().toUpperCase()==='JJ';
}

async function refreshAdminStartData() {
  if (!state.team?.id || !isWarehouseStaff()) return null;

  const freshData = await api.getStartData(state.team.id, true);
  state.startData = freshData;
  if(freshData.ekipa?.id===state.team.id)state.team={...state.team,...freshData.ekipa};
  saveCachedStartData(state.team.id, freshData);
  persist();
  return freshData;
}

window.gpbsRefreshModulePrefixes=async()=>{
 const teamId=state.team?.id;
 if(!teamId||!isWarehouseStaff()||!navigator.onLine)return;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetch('/api/fr',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'POBIERZ_PREFIKSY_MODULOW',payload:{fresh:true}}),signal:controller.signal,cache:'no-store'});
  const data=await response.json();
  if(!response.ok||!data.ok||!Array.isArray(data.modulePrefixes))throw Error(data.error||'Nie udało się pobrać prefiksów.');
  if(state.team?.id!==teamId)return;
  state.startData={...(state.startData||{}),modulePrefixes:data.modulePrefixes,modulePrefixCandidates:Array.isArray(data.modulePrefixCandidates)?data.modulePrefixCandidates:data.modulePrefixes,moduleCatalogTypes:Array.isArray(data.moduleCatalogTypes)?data.moduleCatalogTypes:[]};
  saveCachedStartData(teamId,state.startData);persist();
 }finally{clearTimeout(timer);}
};
function cleanScannerValue(value) {
  return String(value || '')
    .replace(/\u0000/g, '')
    .replace(/^\][A-Z0-9]{2}/, '')
    .trim();
}

function getParts() {
  // Old local sessions contain the unrestricted global catalogue. Never use it
  // for a BOX operation even when the app is resumed from a saved session.
  if (state.startData?.wersjaKataloguBox !== BOX_CATALOG_VERSION) return [];
  return Array.isArray(state.startData?.czesci) ? state.startData.czesci : [];
}
function partCodes(part) {
  return Array.isArray(part?.kody) && part.kody.length ? part.kody : [part.kod];
}
function currentBoxName() {
  return state.visit?.magazyn?.id === 'FR-TOULOUSE' ? 'Box Toulouse' : 'Box Paryż';
}

function getDraftList(type) {
  if (!state.operationDraft) return [];
  return type === 'ZWROT'
    ? state.operationDraft.zwrot
    : state.operationDraft.pobranie;
}

function currentOperationType() {
  return state.operationDraft?.activeType === 'ZWROT' ? 'ZWROT' : 'POBRANIE';
}

function draftItemCount() {
  if (!state.operationDraft) return 0;
  return state.operationDraft.pobranie.length + state.operationDraft.zwrot.length;
}

function hasDraftData() {
  if (!state.operationDraft) return false;
  return draftItemCount() > 0 || Boolean(String(state.operationDraft.komentarz || '').trim());
}

function isDraftLocked() {
  return Boolean(state.operationDraft?.operationTime);
}

function cleanEmptyDraft() {
  if (state.operationDraft && !hasDraftData()) {
    state.operationDraft = null;
    persist();
  }
}

function updateCrewPlateBadges(){
  const plate=isOwnerAdmin()?'':String(state.team?.samochod||'').trim().toUpperCase();
  const slots=[
    ['crewVehiclePlateBadge',document.querySelector('#screenWarehouse .warehouse-login-line'),null,'crew-vehicle-plate'],
    ['visitVehiclePlateBadge',$('visitWarehouseShort')?.parentElement,$('visitWarehouseShort'),'crew-vehicle-plate visit-vehicle-plate']
  ];
  for(const [id,parent,before,className] of slots){
    let badge=$(id);
    if(!plate){badge?.remove();continue;}
    if(!parent)continue;
    if(!badge){
      badge=document.createElement('div');badge.id=id;badge.className=className;
      badge.setAttribute('aria-label','Numer rejestracyjny samochodu');
      parent.insertBefore(badge,before);
    }
    badge.textContent=plate;
  }
}
function closeMissingVehiclePlate(){
  const modal=$('frVehiclePlateModal');
  modal?.classList.remove('show');
  modal?.setAttribute('aria-hidden','true');
  const error=$('frVehiclePlateError');
  if(error){error.textContent='';error.classList.add('hidden');}
}
function showMissingVehiclePlate(force=false){
  // Read-only UI review must work for a newly created crew without a car.
  // Explicit attempt to start a real visit still requires the registration.
  if(TEMP_FR_CREW_PREVIEW_MODE&&!force){
    closeMissingVehiclePlate();
    return;
  }
  if(!state.team||(!force&&String(state.team.rola||'').toUpperCase()!=='EKIPA')||
     String(state.team.samochod||'').trim()){
    closeMissingVehiclePlate();
    return;
  }
  const modal=$('frVehiclePlateModal'),input=$('frVehiclePlate');
  if(!modal||!input)return;
  input.value='';
  modal.classList.add('show');
  modal.setAttribute('aria-hidden','false');
  // Focus after the login loading overlay has disappeared.
  setTimeout(()=>{if(modal.classList.contains('show'))input.focus();},0);
}
function updateInitialInventoryAccess(){
  const crew=String(state.team?.rola||'').toUpperCase()==='EKIPA';
  const plate=String(state.team?.samochod||'').trim();
  // Until the server confirms the first inventory, scanning is locked.
  const locked=!TEMP_FR_CREW_PREVIEW_MODE&&crew&&Boolean(plate)&&firstInventoryRequired!==false;
  $('firstVehicleInventoryNotice')?.classList.toggle('hidden',!locked);
  const scanner=$('openWarehouseScannerBtn');
  if(scanner){scanner.disabled=locked;scanner.classList.toggle('hidden',locked);}
  const title=document.querySelector('#screenWarehouse .warehouse-scan-title');
  title?.classList.toggle('hidden',locked);
  const manual=document.querySelector('#screenWarehouse .warehouse-manual-details');
  if(manual){
    if(locked)manual.open=false;
    manual.classList.toggle('hidden',locked);
  }
  const input=$('warehouseCodeInput'),confirm=$('manualWarehouseBtn');
  if(input)input.disabled=locked;
  if(confirm)confirm.disabled=locked;
  const boxStockButton=$('boxStockEntryBtn');
  if(boxStockButton){
    const hasBox=state.startData?.magazyny?.some(w=>['FR-PARIS','FR-TOULOUSE'].includes(w.id));
    boxStockButton.classList.toggle('hidden',!state.team?.id||state.team.features?.stocks===false||
      (!crew||(!TEMP_FR_CREW_PREVIEW_MODE&&(locked||!plate||firstInventoryRequired!==false))));
  }
  const carButton=$('vehicleStatePreBtn');
  if(carButton){
    carButton.classList.toggle('hidden',!plate);
    carButton.classList.toggle('is-first-inventory',locked);
    carButton.textContent=locked?'Inwentaryzacja':'Stan auta';
  }
}
async function checkRestoredVehicleInventory(){
  if(!state.team?.id||isWarehouseStaff()||!state.team.samochod)return;
  const teamId=state.team.id,plate=state.team.samochod;
  try{
    const data=await api.getVehicleSyncMeta(teamId,state.team.nazwa||'',DEVICE_ID);
    if(state.team?.id!==teamId||state.team?.samochod!==plate)return;
    if(typeof data.inwentaryzacjaWykonana!=='boolean')
      throw Error('Nie udało się sprawdzić pierwszej inwentaryzacji.');
    firstInventoryRequired=!data.inwentaryzacjaWykonana;
    updateInitialInventoryAccess();
  }catch(error){
    if(state.team?.id===teamId){
      console.warn('Sprawdzenie pierwszej inwentaryzacji nie powiodło się.',error);
      showToast('Nie udało się sprawdzić inwentaryzacji. Otwórz Stan auta.',true);
    }
  }
}
// Read-only preview. Every selection and refresh reads fresh D1 balances.
function boxStockName(id){
  return id==='FR-PARIS'?'Box Paryż':id==='FR-TOULOUSE'?'Box Tuluza':'BOX';
}
function resetBoxStockSearch(){
  const input=$('boxStockSearch');
  input.value='';
  input.classList.add('hidden');
  input.blur();
  $('boxStockSearchBtn').setAttribute('aria-expanded','false');
}
function toggleBoxStockSearch(){
  if(!boxStockWarehouseId)return;
  const input=$('boxStockSearch'),button=$('boxStockSearchBtn');
  const opening=input.classList.contains('hidden');
  input.classList.toggle('hidden',!opening);
  button.setAttribute('aria-expanded',String(opening));
  if(opening){
    // Synchronous focus from the user's tap opens the mobile keyboard.
    input.focus();
  }else{
    input.value='';
    input.blur();
    renderBoxStockRows();
  }
}
function openBoxStock(selected){
  if(!state.team||state.team.features?.stocks===false)return;
  if(isWarehouseStaff()&&!state.startData?.magazyny?.some(w=>['FR-PARIS','FR-TOULOUSE'].includes(w.id)))return;
  ++boxStockRequestId;
  boxStockWarehouseId=null;
  boxStockParts=[];
  resetBoxStockSearch();
  $('boxStockContent').classList.add('hidden');
  $('boxStockError').classList.add('hidden');
  $('boxStockError').textContent='';
  document.querySelectorAll('[data-box-stock-warehouse]').forEach(btn=>
    {btn.classList.remove('active');btn.hidden=isWarehouseStaff()&&!state.startData?.magazyny?.some(w=>w.id===btn.dataset.boxStockWarehouse);});
  const direct=isWarehouseStaff();
  document.querySelector('.box-stock-chooser').style.display=direct?'none':'';
  $('boxStockHeading').textContent=direct?boxStockName(selected):'Stany magazynowe';
  resetBoxSupply();
  showScreen('screenBoxStock');
  if(direct&&typeof selected==='string')void selectBoxStock(selected);
}
window.gpbsOpenSelectedBox=id=>openBoxStock(id);
function closeBoxStock(){
  resetBoxSupply();
  ++boxStockRequestId;
  boxStockWarehouseId=null;
  boxStockParts=[];
  if(state.team)renderWarehouse();
  else showScreen('screenLogin');
}
function resetBoxSupply(){
 boxSupplyPin=null;boxSupplySelection=null;boxSupplyPending=null;
 const pin=$('boxSupplyPinValue');if(pin)pin.value='';
 for(const id of ['boxSupplyPinDialog','boxSupplyQtyDialog'])if($(id)?.open)$(id).close();
 if($('boxStockSupplyBtn'))$('boxStockSupplyBtn').textContent='Zaopatrzenie';
}
function boxPendingKey(){return 'gpbs-box-supply-pending:'+state.team?.id+':'+boxStockWarehouseId;}
async function boxSupplyApi(payload){
 const response=await fetch('/api/fr-box-supply',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.ok){const error=Error(data.error||'Nie udało się potwierdzić operacji.');error.status=response.status;throw error;}
 return data;
}
function boxSupplyStart(){
 if(!isWarehouseStaff()||!boxStockWarehouseId||boxSupplyBusy)return;
 if(boxSupplyPin){if(boxSupplyPending){showBoxSupplyQty(boxSupplyPending.part,boxSupplyPending);return;}void openCodeScanner('box-supply');return;}
 $('boxSupplyPinValue').value='';$('boxSupplyPinError').textContent='';$('boxSupplyPinDialog').showModal();$('boxSupplyPinValue').focus();
}
async function unlockBoxSupply(e){
 e.preventDefault();if(boxSupplyBusy||!isWarehouseStaff()||!boxStockWarehouseId)return;
 const user=state.team.id,warehouse=boxStockWarehouseId,pin=$('boxSupplyPinValue').value;
 if(!/^[0-9]{4}$/.test(pin))return;
 boxSupplyBusy=true;$('boxSupplyPinConfirm').disabled=true;
 try{
  await boxSupplyApi({action:'UNLOCK',warehouse,pin});
  if(state.team?.id!==user||boxStockWarehouseId!==warehouse||!$('boxSupplyPinDialog').open)return;
  boxSupplyPin=pin;$('boxSupplyPinValue').value='';$('boxSupplyPinDialog').close();$('boxStockSupplyBtn').textContent='Skanuj QR';
  try{const saved=JSON.parse(localStorage.getItem(boxPendingKey())||'null');if(saved?.requestId&&saved.part?.id)boxSupplyPending=saved;}catch{}
  if(boxSupplyPending)showBoxSupplyQty(boxSupplyPending.part,boxSupplyPending);else void openCodeScanner('box-supply');
 }catch(error){if(state.team?.id===user&&boxStockWarehouseId===warehouse)$('boxSupplyPinError').textContent=error.message;}
 finally{boxSupplyBusy=false;$('boxSupplyPinConfirm').disabled=false;}
}
function matchBoxSupply(code){
 const q=String(code||'').trim().toUpperCase();
 const found=(state.startData?.czesci||[]).filter(p=>[p.kod,...(p.kody||[])].some(v=>String(v||'').trim().toUpperCase()===q));
 if(found.length!==1)return null;
 const codes=new Set((found[0].kody||[]).map(v=>String(v).toUpperCase()));
 const matches=boxStockParts.filter(p=>codes.has(p.id.toUpperCase()));
 return matches.length===1?matches[0]:null;
}
function showBoxSupplyQty(part,pending=null){
 if(!boxSupplyPin||!part?.id)return;
 boxSupplySelection=part;
 $('boxSupplyPartName').textContent=part.nazwa;
 $('boxSupplyQty').value=pending?String(pending.qty):'';
 $('boxSupplyQty').readOnly=!!pending;
 $('boxSupplyQtyError').textContent=pending?'Poprzedni zapis nie został potwierdzony. Ponów tę samą operację.':'Zmiana rzeczywistego stanu D1.';
 for(const [id,direction,feature] of [['boxSupplyAdd','ADD','pz'],['boxSupplySub','SUB','wz']]){
  $(id).classList.toggle('hidden',state.team.features?.[feature]===false||!!pending&&pending.direction!==direction);
 }
 $('boxSupplyQtyDialog').showModal();$('boxSupplyQty').focus();
}
async function submitBoxSupply(e){
 e.preventDefault();if(boxSupplyBusy||!boxSupplyPin||!boxSupplySelection||!boxStockWarehouseId)return;
 const direction=e.submitter?.value,qty=Number($('boxSupplyQty').value);
 if(!['ADD','SUB'].includes(direction)||!Number.isSafeInteger(qty)||qty<1||qty>100000)return;
 const warehouse=boxStockWarehouseId,user=state.team.id,part=boxSupplySelection,key=boxPendingKey();
 if(!boxSupplyPending){
  if(!await window.GPBSDialogs.confirm((direction==='ADD'?'Dodać ':'Odjąć ')+qty+' szt. — '+part.nazwa+' — '+boxStockName(warehouse)+'? Zmieni się rzeczywisty stan magazynowy.','Korekta stanu magazynowego'))return;
  if(boxSupplyBusy||boxSupplyPending||!boxSupplyPin||state.team?.id!==user||boxStockWarehouseId!==warehouse||boxSupplySelection!==part||!$('boxSupplyQtyDialog').open||Number($('boxSupplyQty').value)!==qty)return;
  boxSupplyPending={requestId:crypto.randomUUID(),part,qty,direction};
  try{localStorage.setItem(key,JSON.stringify(boxSupplyPending));}catch{boxSupplyPending=null;$('boxSupplyQtyError').textContent='Nie można zabezpieczyć zapisu w telefonie.';return;}
 }
 const pending=boxSupplyPending;if(pending.qty!==qty||pending.direction!==direction||pending.part.id!==part.id)return;
 boxSupplyBusy=true;for(const id of ['boxSupplyAdd','boxSupplySub','boxSupplyQtyClose'])$(id).disabled=true;
 try{
  const result=await boxSupplyApi({action:'ADJUST',warehouse,pin:boxSupplyPin,partId:part.id,qty,direction,requestId:pending.requestId});
  try{localStorage.removeItem(key);}catch{}
  if(state.team?.id!==user||boxStockWarehouseId!==warehouse)return;
  boxSupplyPending=null;boxSupplySelection=null;$('boxSupplyQtyDialog').close();
  showToast('Zapisano. Stan: '+result.quantity+' szt.');
  await selectBoxStock(warehouse);
 }catch(error){
  if(state.team?.id!==user||boxStockWarehouseId!==warehouse)return;
  if(error.status===400||error.status===409){try{localStorage.removeItem(key);}catch{}boxSupplyPending=null;$('boxSupplyQty').readOnly=false;$('boxSupplyAdd').classList.toggle('hidden',state.team.features?.pz===false);$('boxSupplySub').classList.toggle('hidden',state.team.features?.wz===false);}
  else{$('boxSupplyQty').readOnly=true;$(direction==='ADD'?'boxSupplySub':'boxSupplyAdd').classList.add('hidden');}
  $('boxSupplyQtyError').textContent=error.message;
 }finally{boxSupplyBusy=false;for(const id of ['boxSupplyAdd','boxSupplySub','boxSupplyQtyClose'])$(id).disabled=false;}
}
function renderBoxStockRows(){
  const query=$('boxStockSearch').value.trim().toLocaleLowerCase('pl');
  const found=boxStockParts.filter(part=>
    String(part.nazwa||'').toLocaleLowerCase('pl').includes(query));
  const target=$('boxStockRows');
  target.replaceChildren();
  if(!found.length){
    const row=target.insertRow();
    const cell=row.insertCell();
    cell.colSpan=2;
    cell.className='box-stock-empty';
    cell.textContent=boxStockParts.length
      ?'Brak części pasujących do wyszukiwania.':'Brak części do wyświetlenia.';
  }else{
    for(const part of found){
      const tr=target.insertRow();
      const label=tr.insertCell();
      label.textContent=part.nazwa;
      const amount=tr.insertCell();
      amount.className='box-stock-qty';
      const known=Number.isSafeInteger(part.stan)&&part.stan>=0;
      amount.textContent=known?String(part.stan):'—';
      if(!known)amount.title='Brak potwierdzonego stanu w D1';
    }
  }
  const unknown=boxStockParts.filter(part=>
    !Number.isSafeInteger(part.stan)||part.stan<0).length;
  $('boxStockFooter').textContent='Pozycje: '+found.length+' / '+boxStockParts.length+
    (unknown?' · — oznacza brak potwierdzonego stanu':'');
}
async function selectBoxStock(warehouseId){
  if(!['FR-PARIS','FR-TOULOUSE'].includes(warehouseId)||!state.team||state.team.features?.stocks===false)return;
  if(isWarehouseStaff()&&!state.startData?.magazyny?.some(w=>w.id===warehouseId))return;
  if(boxStockWarehouseId!==warehouseId)resetBoxSupply();
  const ticket=++boxStockRequestId;
  boxStockWarehouseId=warehouseId;
  $('boxStockSupplyBtn').classList.toggle('hidden',!isWarehouseStaff()||state.team.features?.pz===false&&state.team.features?.wz===false);
  boxStockParts=[];
  const title=boxStockName(warehouseId);
  $('boxStockTitle').textContent=title;
  $('boxStockTitle').classList.toggle('hidden',isWarehouseStaff());
  $('boxStockContent').classList.remove('hidden');
  resetBoxStockSearch();
  $('boxStockRows').replaceChildren();
  $('boxStockFooter').textContent='Pobieranie stanów…';
  $('boxStockError').textContent='';
  $('boxStockError').classList.add('hidden');
  document.querySelectorAll('[data-box-stock-warehouse]').forEach(button=>
    button.classList.toggle('active',button.dataset.boxStockWarehouse===warehouseId));
  const refresh=$('boxStockRefreshBtn');
  refresh.disabled=true;
  try{
    const response=await api.getBoxStock(warehouseId);
    if(ticket!==boxStockRequestId||!state.team||
       getActiveScreenId()!=='screenBoxStock')return;
    if(response.magazynId!==warehouseId||!Array.isArray(response.czesci))
      throw Error('Nieprawidłowa odpowiedź magazynu.');
    boxStockParts=response.czesci.map(item=>({
      id:String(item.id||''),nazwa:String(item.nazwa||'Nieznana część'),
      stan:Number.isSafeInteger(item.stan)&&item.stan>=0?item.stan:null
    })).sort((a,b)=>a.nazwa.localeCompare(b.nazwa,'pl',{sensitivity:'base'}));
    renderBoxStockRows();
  }catch(error){
    if(ticket!==boxStockRequestId||getActiveScreenId()!=='screenBoxStock')return;
    $('boxStockFooter').textContent='';
    $('boxStockError').textContent=messageFromError(error);
    $('boxStockError').classList.remove('hidden');
  }finally{
    if(ticket===boxStockRequestId)refresh.disabled=false;
  }
}

function renderWarehouse() {
  const owner=isOwnerAdmin();
  $('teamName').textContent = owner?'ADMINISTRATOR':state.team?.nazwa || 'Ekipa';
  $('teamName').classList.toggle('owner-admin-name',owner);
  $('teamName').parentElement.classList.toggle('owner-admin-login',owner);
  $('teamRole').textContent = state.team?.rola || '';
  updateCrewPlateBadges();
  updateInitialInventoryAccess();
  showScreen('screenWarehouse');
  showMissingVehiclePlate();
  refreshFrenchWeeklyNotice();
}

async function refreshFrenchWeeklyNotice(){
  const banner=$('frWeeklyWarning'),button=$('frPushEnableBtn');
  if(!banner||!button)return;
  banner.classList.add('hidden');
  button.classList.add('hidden');
  const userId=state.team?.id;
  if(!userId||String(state.team?.rola||'').toUpperCase()!=='EKIPA'||
     firstInventoryRequired!==false)return;
  try{
    const response=await fetch('/api/fr-weekly',{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)return;
    const info=await response.json();
    if(state.team?.id!==userId)return;
    banner.classList.toggle('hidden',!info.enabled||!info.due);
    const canPush=info.enabled&&info.pushAvailable&&
      'serviceWorker' in navigator&&'Notification' in window&&
      Notification.permission!=='denied';
    if(!canPush)return;
    const registration=await navigator.serviceWorker.ready;
    const current=registration.pushManager?await registration.pushManager.getSubscription():null;
    if(state.team?.id!==userId)return;
    button.classList.toggle('hidden',Boolean(current));
    button.dataset.vapid=info.vapidPublicKey||'';
  }catch(error){
    console.warn('Przypomnienie o inwentaryzacji niedostępne.',error?.name||'Error');
  }
}
async function enableFrenchPush(){
  const button=$('frPushEnableBtn');
  if(!button||!('Notification' in window)||!('serviceWorker' in navigator))return;
  try{
    // Permission is requested only after a real tap, never during login.
    const permission=await Notification.requestPermission();
    if(permission!=='granted'){
      button.classList.add('hidden');
      return;
    }
    const registration=await navigator.serviceWorker.ready;
    if(!registration.pushManager)throw Error('Ten telefon nie obsługuje powiadomień.');
    const key=button.dataset.vapid||'';
    const base64=key.replace(/-/g,'+').replace(/_/g,'/');
    const raw=atob(base64.padEnd(Math.ceil(base64.length/4)*4,'='));
    const bytes=Uint8Array.from(raw,ch=>ch.charCodeAt(0));
    const subscription=await registration.pushManager.subscribe({
      userVisibleOnly:true,applicationServerKey:bytes
    });
    const response=await fetch('/api/fr-weekly',{
      method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'subscribe',subscription:subscription.toJSON()})
    });
    if(!response.ok)throw Error('Nie udało się zapisać zgody na powiadomienia.');
    button.classList.add('hidden');
    showToast('Powiadomienia włączone.');
  }catch(error){
    showToast(error.message||'Nie udało się włączyć powiadomień.',true);
  }
}

function renderVisit() {
  const warehouseName = state.visit?.magazyn?.nazwa || 'Magazyn';

  $('visitWarehouse').textContent = warehouseName;
  $('visitWarehouseShort').textContent = warehouseName;
  $('visitTeam').textContent = isOwnerAdmin()?'ADMINISTRATOR':state.team?.nazwa || '—';
  $('visitTeam').classList.toggle('owner-admin-name',isOwnerAdmin());
  $('visitId').textContent = state.visit?.idWizyty || '—';
  updateCrewPlateBadges();

  const role = String(state.team?.rola || '').trim().toUpperCase();
  const canInventory = state.team?.features?.inventory!==false&&role!=='EKIPA';
  $('inventoryBtn').classList.toggle('hidden', !canInventory);

  const showDraft = Boolean(
    state.operationDraft &&
    state.operationDraft.idWizyty === state.visit?.idWizyty &&
    hasDraftData()
  );

  $('draftNotice').classList.toggle('hidden', !showDraft);

  if (showDraft) {
    const pob = state.operationDraft.pobranie.length;
    const zwr = state.operationDraft.zwrot.length;
    $('draftNoticeText').textContent = `Pobranie: ${pob} poz. • Zwrot: ${zwr} poz.`;
  }

  showScreen('screenVisit');
}

function formatVehicleQty(value) {
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '—';
}

function addDraftToVehicleDelta(delta, draft) {
  if (!draft) return delta;

  const addList = (list, sign) => {
    if (!Array.isArray(list)) return;

    for (const item of list) {
      const code = String(item?.kod || '').trim();
      const qty = Number(item?.ilosc);

      if (!code || !Number.isFinite(qty)) continue;
      delta[code] = Number(delta[code] || 0) + (sign * qty);
    }
  };

  addList(draft.pobranie, 1);
  addList(draft.zwrot, -1);
  return delta;
}

function getEffectiveVehicleDelta() {
  const delta = {};

  for (const [code, value] of Object.entries(state.vehicleVisitDelta || {})) {
    const qty = Number(value);
    if (code && Number.isFinite(qty) && qty !== 0) {
      delta[code] = qty;
    }
  }

  if (
    state.operationDraft &&
    state.operationDraft.idWizyty === state.visit?.idWizyty
  ) {
    addDraftToVehicleDelta(delta, state.operationDraft);
  }

  return delta;
}

function commitDraftToVehicleDelta(draft) {
  if (!draft || draft.idWizyty !== state.visit?.idWizyty) return;

  const entry =
    state.vehicleStockCache ||
    readStoredVehicleStock(state.team?.id);

  if (!entry?.data || !Array.isArray(entry.data.czesci)) {
    const next = { ...(state.vehicleVisitDelta || {}) };
    addDraftToVehicleDelta(next, draft);
    state.vehicleVisitDelta = next;
    persist();
    return;
  }

  const parts = entry.data.czesci.map(part => ({ ...part }));
  const byCode = new Map(
    parts.map((part, index) => [String(part?.kod || '').trim(), { part, index }])
  );

  const applyList = (list, sign) => {
    if (!Array.isArray(list)) return;

    for (const item of list) {
      const code = String(item?.kod || '').trim();
      const qty = Number(item?.ilosc);
      if (!code || !Number.isFinite(qty) || qty <= 0) continue;

      const found = byCode.get(code);
      const current = Number(found?.part?.stanAktualny || 0);
      const nextQty = Math.max(0, current + (sign * qty));

      if (found) {
        found.part.stanAktualny = nextQty;

        const target = Number(found.part.stanDocelowy);
        const required = Number.isFinite(target) && target > 0;

        if (!required && nextQty === 0) {
          parts.splice(found.index, 1);
          byCode.clear();
          parts.forEach((part, index) => {
            byCode.set(String(part?.kod || '').trim(), { part, index });
          });
        }
        continue;
      }

      if (nextQty <= 0) continue;

      const master = getParts().find(part => String(part?.kod || '').trim() === code);
      const added = {
        kod: code,
        numerIndeksu: '',
        nazwa: master?.nazwa || code,
        stanDocelowy: null,
        stanAktualny: nextQty,
        wymagany: false
      };

      parts.push(added);
      byCode.set(code, { part: added, index: parts.length - 1 });
    }
  };

  applyList(draft.pobranie, 1);
  applyList(draft.zwrot, -1);

  const pending = new Set(
    Array.isArray(entry.pendingSessionIds)
      ? entry.pendingSessionIds.map(String)
      : []
  );
  pending.add(String(draft.idSesji || ''));

  const nextEntry = {
    ...entry,
    teamId: state.team?.id || entry.teamId,
    visitId: state.visit?.idWizyty || entry.visitId || null,
    fetchedAt: entry.fetchedAt || new Date().toISOString(),
    updatedLocallyAt: new Date().toISOString(),
    dirty: true,
    pendingSessionIds: [...pending].filter(Boolean),
    data: {
      ...entry.data,
      czesci: parts
    }
  };

  state.vehicleVisitDelta = {};
  state.vehicleStockCache = nextEntry;
  writeStoredVehicleStock(state.team?.id, nextEntry);
  persist();
}

function getCachedVehicleStock() {
  const cache = state.vehicleStockCache;
  if (!cache || !cache.data || !state.team?.id) return null;
  if (String(cache.teamId || '') !== String(state.team.id)) return null;
  if (String(cache.vehiclePlate || '') !== String(state.team.samochod || '')) return null;
  return cache.data;
}

function readStoredVehicleStock(teamId) {
  if (!teamId) return null;

  try {
    const raw = localStorage.getItem(VEHICLE_STOCK_CACHE_KEY);
    if (!raw) return null;

    const all = JSON.parse(raw);
    const key=String(teamId)+'::'+String(state.team?.samochod||'');
    const entry = all && typeof all === 'object'
      ? all[key]
      : null;

    return entry?.data ? entry : null;
  } catch (error) {
    console.warn('Nie udało się odczytać zapisanego stanu auta.', error);
    return null;
  }
}

function writeStoredVehicleStock(teamId, entry) {
  if (!teamId || !entry?.data) return;

  try {
    const raw = localStorage.getItem(VEHICLE_STOCK_CACHE_KEY);
    const all = raw ? JSON.parse(raw) : {};
    const safe = all && typeof all === 'object' ? all : {};

    safe[String(teamId)+'::'+String(state.team?.samochod||'')] = entry;
    localStorage.setItem(VEHICLE_STOCK_CACHE_KEY, JSON.stringify(safe));
  } catch (error) {
    console.warn('Nie udało się zapisać stanu auta w pamięci.', error);
  }
}

function storeVehicleStockCache(data) {
  if (!state.team?.id || !data) return;

  const previous =
    state.vehicleStockCache ||
    readStoredVehicleStock(state.team.id);

  const pendingSessionIds =
    Array.isArray(previous?.pendingSessionIds)
      ? previous.pendingSessionIds
      : [];

  const entry = {
    teamId: state.team.id,
    vehiclePlate:state.team.samochod||'',
    visitId: state.visit?.idWizyty || null,
    fetchedAt: new Date().toISOString(),
    updatedLocallyAt: previous?.updatedLocallyAt || null,
    dirty: pendingSessionIds.length > 0,
    pendingSessionIds,
    data
  };

  state.vehicleStockCache = entry;
  writeStoredVehicleStock(state.team.id, entry);
  persist();
}

async function fetchVehicleStockOnce() {
  if (!state.team?.id) return null;

  if (vehicleStockRequest) {
    return vehicleStockRequest;
  }

  vehicleStockRequest = api
    .getVehicleStock(
      state.team.id,
      state.team?.nazwa || '',
      DEVICE_ID
    )
    .then(data => {
      storeVehicleStockCache(data);
      return data;
    })
    .finally(() => {
      vehicleStockRequest = null;
    });

  return vehicleStockRequest;
}

function getVehicleCacheEntry() {
  if (
    state.vehicleStockCache?.data &&
    String(state.vehicleStockCache.teamId || '') === String(state.team?.id || '')
  ) {
    return state.vehicleStockCache;
  }

  return readStoredVehicleStock(state.team?.id);
}

function fnv1a32(value) {
  const text = String(value || '');
  let hash = 0x811c9dc5;

  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  return hash.toString(16).toUpperCase().padStart(8, '0');
}

function vehicleDataHash(data) {
  const stateMap = {};

  for (const part of Array.isArray(data?.czesci) ? data.czesci : []) {
    const code = String(part?.kod || '').trim();
    const rawQty = part?.stanAktualny;

    if (
      !code ||
      rawQty === null ||
      rawQty === undefined ||
      rawQty === ''
    ) {
      continue;
    }

    const qty = Number(rawQty);
    if (!Number.isFinite(qty)) continue;
    stateMap[code] = Math.max(0, Math.floor(qty));
  }

  const ordered = {};
  Object.keys(stateMap)
    .sort()
    .forEach(code => {
      ordered[code] = stateMap[code];
    });

  return fnv1a32(JSON.stringify(ordered));
}

function vehicleVersionsMatch(localData, meta) {
  if (!localData || !meta) return false;

  const localStateVersion = Number(localData.wersjaStanu || 0);
  const remoteStateVersion = Number(meta.wersjaStanu || 0);
  const localListVersion = String(localData.wersjaListy || '');
  const remoteListVersion = String(meta.wersjaListy || '');
  const localInventoryDone = localData.inwentaryzacjaWykonana;
  const remoteInventoryDone = meta.inwentaryzacjaWykonana;

  if (typeof localInventoryDone !== 'boolean') {
    return false;
  }

  return (
    localStateVersion === remoteStateVersion &&
    localListVersion === remoteListVersion &&
    localInventoryDone === Boolean(remoteInventoryDone)
  );
}

function warmVehicleStateInBackground() {
  if (
    !state.team?.id ||
    !navigator.onLine ||
    getVehicleCacheEntry()?.data ||
    vehicleStockRequest
  ) {
    return;
  }

  window.setTimeout(() => {
    if (
      !state.team?.id ||
      !navigator.onLine ||
      getVehicleCacheEntry()?.data ||
      vehicleStockRequest
    ) {
      return;
    }

    fetchVehicleStockOnce()
      .catch(error => {
        console.warn('Wstępne pobieranie stanu auta nie powiodło się.', error);
      });
  }, 350);
}

function syncVehicleStateInBackground() {
  if (!state.team?.id || !navigator.onLine) return;

  const entry = getVehicleCacheEntry();

  if (entry?.data) {
    refreshVehicleSyncInBackground(entry);
    return;
  }

  warmVehicleStateInBackground();
}

async function refreshTeamDataInBackground(teamId) {
  if (!teamId || isWarehouseStaff() || !navigator.onLine) return;

  // Najpierw świeża konfiguracja/lista części. Stan auta rusza dopiero później,
  // żeby dwa cięższe zapytania nie konkurowały podczas samego logowania.
  await refreshStartDataInBackground(teamId);

  if (state.team?.id !== teamId || isAdminTeam()) return;
  syncVehicleStateInBackground();
}

function refreshVehicleSyncInBackground(entry) {
  if (!navigator.onLine || !state.team?.id || !entry?.data) return;

  if (
    Array.isArray(entry.pendingSessionIds) &&
    entry.pendingSessionIds.length > 0
  ) {
    return;
  }

  if (entry.needsRefresh) {
    fetchVehicleStockOnce()
      .then(data => {
        if (getActiveScreenId() === 'screenVehicle') {
          renderVehicleStock(data);
        }
      })
      .catch(error => {
        console.warn('Pełne odświeżenie stanu auta nie powiodło się.', error);
      });
    return;
  }

  api
    .getVehicleSyncMeta(
      state.team.id,
      state.team?.nazwa || '',
      DEVICE_ID
    )
    .then(meta => {
      const latest = getVehicleCacheEntry();
      if (!latest?.data) return;

      if (vehicleVersionsMatch(latest.data, meta)) {
        return;
      }

      return fetchVehicleStockOnce()
        .then(data => {
          if (getActiveScreenId() === 'screenVehicle') {
            renderVehicleStock(data);
          }
        });
    })
    .catch(error => {
      console.warn('Sprawdzenie wersji stanu auta nie powiodło się.', error);
    });
}

function markVehicleSessionSynced(event) {
  const idSesji = String(event?.detail?.idSesji || '').trim();
  const result = event?.detail?.result || {};

  if (!idSesji || !state.team?.id) return;

  const version = Number(result.wersjaStanuAuta);
  if (!Number.isFinite(version) || version < 1) {
    return;
  }

  const entry = getVehicleCacheEntry();
  if (!entry?.data) return;

  const pending = (
    Array.isArray(entry.pendingSessionIds)
      ? entry.pendingSessionIds
      : []
  ).filter(id => String(id) !== idSesji);

  const localHash = vehicleDataHash(entry.data);
  const serverHash = String(result.hashStanuAuta || '').trim().toUpperCase();
  const hashesMatch = !serverHash || localHash === serverHash;
  const needsRefresh = pending.length === 0 && !hashesMatch;

  const data = {
    ...entry.data,
    wersjaStanu: version,
    wersjaListy:
      result.wersjaListyAuta ||
      entry.data.wersjaListy ||
      '',
    hashStanu:
      hashesMatch
        ? (serverHash || localHash)
        : (entry.data.hashStanu || '')
  };

  const nextEntry = {
    ...entry,
    fetchedAt: new Date().toISOString(),
    dirty: pending.length > 0,
    needsRefresh,
    pendingSessionIds: pending,
    data
  };

  state.vehicleStockCache = nextEntry;
  writeStoredVehicleStock(state.team.id, nextEntry);
  persist();

  if (needsRefresh && navigator.onLine) {
    refreshVehicleSyncInBackground(nextEntry);
  }
}

function makeVehicleChangeId(prefix = 'AUTO') {
  return `${prefix}-APP-${Date.now()}-${randomToken(12)}`;
}

function hasVehicleManualChanges() {
  return Object.values(vehicleManualDraft).some(value => Number(value) !== 0);
}

function getVehicleManualDelta(code) {
  return Number(vehicleManualDraft[String(code || '').trim()] || 0);
}

function getVehicleDisplayedQty(part) {
  if (
    part?.stanAktualny === null ||
    part?.stanAktualny === undefined ||
    part?.stanAktualny === ''
  ) {
    return null;
  }

  const base = Number(part.stanAktualny);
  if (!Number.isFinite(base)) return null;

  return Math.max(
    0,
    Math.floor(base + getVehicleManualDelta(part.kod))
  );
}

function updateVehicleBackButton() {
  const button = $('vehicleBackBtn');
  if (!button) return;

  const saveMode =
    !state.visit?.idWizyty &&
    hasVehicleManualChanges();

  button.textContent = saveMode ? 'Zapisz' : '← Wróć';
  button.classList.toggle('vehicle-save-mode', saveMode);
}

function bindVehiclePartTap(row, part) {
  let pointerStart = null;

  row.setAttribute('role', 'button');
  row.setAttribute('tabindex', '0');

  row.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointerStart = {
      x: event.clientX,
      y: event.clientY
    };
  });

  row.addEventListener('pointerup', event => {
    if (!pointerStart) return;

    const distance = Math.hypot(
      event.clientX - pointerStart.x,
      event.clientY - pointerStart.y
    );

    pointerStart = null;

    if (distance <= 9) {
      openVehicleChangeModal(part);
    }
  });

  row.addEventListener('pointercancel', () => {
    pointerStart = null;
  });

  row.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openVehicleChangeModal(part);
  });
}

function openVehicleChangeModal(part) {
  if (
    state.visit?.idWizyty ||
    !part ||
    part.stanAktualny === null ||
    part.stanAktualny === undefined
  ) {
    return;
  }

  const current = getVehicleDisplayedQty(part);
  if (current === null) return;

  vehicleManualPart = {
    kod: String(part.kod || '').trim(),
    nazwa: part.nazwa || part.kod || 'Część',
    current
  };

  $('vehicleChangePartName').textContent = vehicleManualPart.nazwa;
  $('vehicleChangeCurrent').textContent = `Aktualny stan: ${current} szt.`;
  $('vehicleChangeQtyInput').value = '';
  updateVehicleChangeActions();

  const modal = $('vehicleChangeModal');
  modal.classList.add('show');
  modal.setAttribute('aria-hidden', 'false');
  syncQuantityModalViewport();

  window.setTimeout(() => {
    const input = $('vehicleChangeQtyInput');
    input?.focus();
    syncQuantityModalViewport();
    input?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, 80);
}

function closeVehicleChangeModal() {
  vehicleManualPart = null;
  $('vehicleChangeQtyInput').value = '';

  const modal = $('vehicleChangeModal');
  modal?.classList.remove('show');
  modal?.setAttribute('aria-hidden', 'true');
  resetQuantityModalViewport('vehicleChangeModal');
}

function updateVehicleChangeActions() {
  const raw = String($('vehicleChangeQtyInput')?.value || '').trim();
  const qty = raw ? Number(raw) : 0;
  const valid = Number.isInteger(qty) && qty > 0;
  const current = Number(vehicleManualPart?.current || 0);

  const receive = $('vehicleReceiveBtn');
  const use = $('vehicleUseBtn');
  const receiveResult = $('vehicleReceiveResult');
  const useResult = $('vehicleUseResult');

  if (!valid) {
    receive.disabled = true;
    use.disabled = true;
    receiveResult.textContent = 'Dodaj do stanu';
    useResult.textContent = 'Odejmij ze stanu';
    return;
  }

  receive.disabled = false;
  receiveResult.textContent = `+${qty} → stan ${current + qty}`;

  if (qty > current) {
    use.disabled = true;
    useResult.textContent = `Brak ${qty - current} szt.`;
  } else {
    use.disabled = false;
    useResult.textContent = `-${qty} → stan ${current - qty}`;
  }
}

function applyVehicleManualChange(sign) {
  if (!vehicleManualPart) return;

  const qty = Number($('vehicleChangeQtyInput').value);
  if (!Number.isInteger(qty) || qty <= 0) return;

  if (sign < 0 && qty > vehicleManualPart.current) {
    showToast('Nie możesz zużyć więcej sztuk niż masz na aucie.', true);
    return;
  }

  const code = vehicleManualPart.kod;
  const next =
    getVehicleManualDelta(code) +
    (sign * qty);

  if (next === 0) {
    delete vehicleManualDraft[code];
  } else {
    vehicleManualDraft[code] = next;
  }

  closeVehicleChangeModal();

  const data = getVehicleCacheEntry()?.data;
  if (data) {
    renderVehicleStock(data);
  }
}

function buildVehicleLocalDataFromDeltas(data, deltas, result = {}) {
  if (!data) return data;

  const next = {
    ...data,
    wersjaStanu:
      result.wersjaStanu ??
      data.wersjaStanu,
    wersjaListy:
      result.wersjaListy ??
      data.wersjaListy,
    hashStanu:
      result.hashStanu ??
      data.hashStanu,
    inwentaryzacjaWykonana:
      result.inwentaryzacjaWykonana ??
      data.inwentaryzacjaWykonana,
    ostatniaInwentaryzacja:
      result.ostatniaInwentaryzacja ??
      data.ostatniaInwentaryzacja,
    czesci: (Array.isArray(data.czesci) ? data.czesci : []).map(part => {
      const delta = Number(deltas[String(part.kod || '').trim()] || 0);

      if (
        !delta ||
        part.stanAktualny === null ||
        part.stanAktualny === undefined
      ) {
        return { ...part };
      }

      return {
        ...part,
        stanAktualny: Math.max(
          0,
          Math.floor(Number(part.stanAktualny || 0) + delta)
        )
      };
    })
  };

  return next;
}

async function saveVehicleManualChanges() {
  if (!hasVehicleManualChanges()) {
    closeVehicleStock();
    return;
  }

  if (!navigator.onLine) {
    showToast('Zapis zmiany stanu auta wymaga internetu.', true);
    return;
  }

  const changes = Object.entries(vehicleManualDraft)
    .filter(([, delta]) => Number(delta) !== 0)
    .map(([kod, delta]) => ({
      kod,
      delta: Number(delta)
    }));

  const snapshot = { ...vehicleManualDraft };
  const fingerprint=JSON.stringify(changes);
  if(!pendingManualSave || pendingManualSave.fingerprint!==fingerprint){
    pendingManualSave={fingerprint,id:makeVehicleChangeId('RECZNA')};
  }
  setLoading(true, 'Zapisywanie stanu auta…');

  try {
    const result = await api.updateVehicleStock({
      idEkipy: state.team.id,
      nazwaEkipy: state.team?.nazwa || '',
      idUrzadzenia: DEVICE_ID,
      idZmiany: pendingManualSave.id,
      typZmiany: 'RĘCZNA ZMIANA',
      zmiany: changes
    });

    const currentData = getVehicleCacheEntry()?.data;
    const localData = buildVehicleLocalDataFromDeltas(
      currentData,
      snapshot,
      result
    );

    vehicleManualDraft = {};
    pendingManualSave = null;

    if (localData) {
      storeVehicleStockCache(localData);
    }

    closeVehicleStock();
    showToast('Stan auta zapisany.');

    fetchVehicleStockOnce()
      .then(data => {
        if (getActiveScreenId() === 'screenVehicle') {
          renderVehicleStock(data);
        }
      })
      .catch(error => {
        console.warn('Odświeżenie stanu auta po zapisie nie powiodło się.', error);
      });
  } catch (error) {
    showToast(messageFromError(error), true);
  } finally {
    setLoading(false);
  }
}

function openWeeklyReport() {
  if (state.visit?.idWizyty) return;

  if (hasVehicleManualChanges()) {
    showToast('Najpierw zapisz ręczne zmiany stanu auta.', true);
    return;
  }

  const data = getVehicleCacheEntry()?.data;
  const parts = (Array.isArray(data?.czesci) ? data.czesci : [])
    .slice()
    .sort((a, b) =>
      String(a?.nazwa || a?.kod || '')
        .localeCompare(
          String(b?.nazwa || b?.kod || ''),
          'pl',
          { sensitivity: 'base' }
        )
    );

  if (!parts.length) {
    showToast('Brak części do raportu.', true);
    return;
  }

  vehicleInventoryParts = parts;
  $('vehicleReportCount').textContent = `${parts.length} pozycji`;

  const list = $('vehicleReportList');
  list.replaceChildren();

  parts.forEach((part, index) => {
    const row = document.createElement('label');
    row.className = 'vehicle-report-row';
    row.dataset.code = String(part.kod || '').trim();

    const name = document.createElement('strong');
    name.textContent = part.nazwa || part.kod || 'Część';

    const input = document.createElement('input');
    input.className = 'vehicle-report-input';
    input.type = 'text';
    input.inputMode = 'numeric';
    input.pattern = '[0-9]*';
    input.autocomplete = 'off';
    input.placeholder = '—';
    input.dataset.code = row.dataset.code;
    input.setAttribute(
      'enterkeyhint',
      index === parts.length - 1 ? 'done' : 'next'
    );

    input.addEventListener('input', event => {
      event.target.value = event.target.value.replace(/\D/g, '');
      if (event.target.value !== '') {
        row.classList.remove('is-missing');
      }
    });

    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();

      const inputs = Array.from(
        list.querySelectorAll('.vehicle-report-input')
      );

      const currentIndex = inputs.indexOf(event.target);
      const next = inputs[currentIndex + 1];

      if (next) {
        next.focus();
        next.select();
      } else {
        event.target.blur();
      }
    });

    row.append(name, input);
    list.appendChild(row);
  });

  showScreen('screenVehicleInventory');
  ensureSystemBackGuard();
}

function closeWeeklyReport() {
  vehicleInventoryParts = [];
  // If the first mandatory inventory is cancelled, go straight back to the
  // crew home screen. Do not introduce the intermediate Stan auta screen.
  if(firstInventoryRequired!==false && !state.visit?.idWizyty){
    renderWarehouse();
    return;
  }
  const data = getVehicleCacheEntry()?.data;

  if (data) {
    renderVehicleStock(data);
  } else {
    renderWarehouse();
  }
}

function buildVehicleLocalDataFromInventory(data, valuesByCode, result = {}) {
  if (!data) return data;

  return {
    ...data,
    wersjaStanu:
      result.wersjaStanu ??
      data.wersjaStanu,
    wersjaListy:
      result.wersjaListy ??
      data.wersjaListy,
    hashStanu:
      result.hashStanu ??
      data.hashStanu,
    inwentaryzacjaWykonana: true,
    ostatniaInwentaryzacja:
      result.ostatniaInwentaryzacja ||
      new Date().toISOString(),
    czesci: (Array.isArray(data.czesci) ? data.czesci : []).map(part => {
      const code = String(part.kod || '').trim();

      if (!Object.prototype.hasOwnProperty.call(valuesByCode, code)) {
        return { ...part };
      }

      return {
        ...part,
        stanAktualny: valuesByCode[code]
      };
    })
  };
}

async function saveWeeklyReport() {
  const list = $('vehicleReportList');
  const inputs = Array.from(
    list.querySelectorAll('.vehicle-report-input')
  );

  const missing = inputs.filter(input => String(input.value).trim() === '');

  list.querySelectorAll('.vehicle-report-row').forEach(row => {
    row.classList.remove('is-missing');
  });

  if (missing.length) {
    missing.forEach(input => {
      input.closest('.vehicle-report-row')?.classList.add('is-missing');
    });

    const first = missing[0];
    first.closest('.vehicle-report-row')?.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    });

    window.setTimeout(() => first.focus(), 280);

    showToast(
      `Nie uzupełniono wszystkich pozycji. Brakuje: ${missing.length}.`,
      true
    );
    return;
  }

  if (!navigator.onLine) {
    showToast('Wysłanie cotygodniowego raportu wymaga internetu.', true);
    return;
  }

  const valuesByCode = {};
  const changes = inputs.map(input => {
    const code = String(input.dataset.code || '').trim();
    const stan = Number(input.value);
    valuesByCode[code] = stan;

    return {
      kod: code,
      stan
    };
  });

  const fingerprint=JSON.stringify(changes);
  if(!pendingWeeklySave || pendingWeeklySave.fingerprint!==fingerprint){
    pendingWeeklySave={fingerprint,id:makeVehicleChangeId('INW')};
  }
  setLoading(true, 'Zapisywanie cotygodniowego raportu…');

  try {
    const result = await api.updateVehicleStock({
      idEkipy: state.team.id,
      nazwaEkipy: state.team?.nazwa || '',
      idUrzadzenia: DEVICE_ID,
      idZmiany: pendingWeeklySave.id,
      typZmiany: 'INWENTARYZACJA',
      zmiany: changes
    });

    const currentData = getVehicleCacheEntry()?.data;
    const localData = buildVehicleLocalDataFromInventory(
      currentData,
      valuesByCode,
      result
    );

    vehicleInventoryParts = [];
    vehicleManualDraft = {};
    pendingWeeklySave = null;
    if(result.inwentaryzacjaWykonana===true){
      firstInventoryRequired=false;
      updateInitialInventoryAccess();
    }

    if (localData) {
      storeVehicleStockCache(localData);
      renderVehicleStock(localData);
    }

    showToast('Inwentaryzacja została zapisana.');
    refreshFrenchWeeklyNotice();

    fetchVehicleStockOnce()
      .then(data => {
        if (getActiveScreenId() === 'screenVehicle') {
          renderVehicleStock(data);
        }
      })
      .catch(error => {
        console.warn('Odświeżenie auta po raporcie nie powiodło się.', error);
      });
  } catch (error) {
    showToast(messageFromError(error), true);
  } finally {
    setLoading(false);
  }
}

function renderVehicleStock(data) {
  const inWarehouseVisit = Boolean(state.visit?.idWizyty);
  const inventoryDone = data?.inwentaryzacjaWykonana === true;
  const waitingAdmin = Boolean(data?.oczekujeNaZatwierdzenie);

  let parts = (Array.isArray(data?.czesci) ? data.czesci : [])
    .slice();

  if (inWarehouseVisit && inventoryDone) {
    const localDelta = getEffectiveVehicleDelta();

    parts = parts.map(part => {
      const base = Number(part.stanAktualny);
      const code = String(part?.kod || '').trim();

      if (
        part.stanAktualny === null ||
        part.stanAktualny === undefined ||
        !Number.isFinite(base)
      ) {
        return part;
      }

      return {
        ...part,
        stanAktualny: base + Number(localDelta[code] || 0)
      };
    });

    parts = parts.filter(part => {
      const target = Number(part.stanDocelowy);
      const actual = Number(part.stanAktualny);

      if (!Number.isFinite(target) || target <= 0) return false;
      if (part.stanAktualny === null || part.stanAktualny === undefined) return false;
      if (!Number.isFinite(actual)) return false;

      return actual !== target;
    });

    parts.sort((a, b) => {
      const diffA = Number(a.stanAktualny) - Number(a.stanDocelowy);
      const diffB = Number(b.stanAktualny) - Number(b.stanDocelowy);

      const typeA = diffA < 0 ? 0 : 1;
      const typeB = diffB < 0 ? 0 : 1;

      if (typeA !== typeB) return typeA - typeB;

      return String(a?.nazwa || a?.kod || '')
        .localeCompare(
          String(b?.nazwa || b?.kod || ''),
          'pl',
          { sensitivity: 'base' }
        );
    });
  } else {
    parts.sort((a, b) =>
      String(a?.nazwa || a?.kod || '')
        .localeCompare(
          String(b?.nazwa || b?.kod || ''),
          'pl',
          { sensitivity: 'base' }
        )
    );
  }

  const list = $('vehiclePartsList');
  const empty = $('vehiclePartsEmpty');
  const weeklyButton = $('vehicleWeeklyReportBtn');
  const vehicleInstructionButton = $('vehicleInstructionBtn');
  const controlCard = $('vehicleControlCard');
  const titleText = $('vehicleTitleText');

  $('vehiclePartCount').textContent = String(parts.length);

  if (titleText) {
    titleText.textContent = inWarehouseVisit
      ? 'STAN NA SAMOCHODZIE'
      : 'AKTUALNY STAN CZĘŚCI';
  }

  if (weeklyButton) {
    weeklyButton.classList.toggle('hidden', inWarehouseVisit);
    weeklyButton.classList.toggle('is-first-inventory',!inventoryDone&&!inWarehouseVisit);
    weeklyButton.textContent=inventoryDone?'Cotygodniowy raport':'Inwentaryzacja';
  }

  if (vehicleInstructionButton) {
    vehicleInstructionButton.classList.toggle('hidden', inWarehouseVisit);
  }

  if (controlCard) {
    controlCard.classList.toggle('visit-mode', inWarehouseVisit);
  }

  const modeNote = $('vehicleModeNote');

  if (inWarehouseVisit) {
    modeNote.textContent = inventoryDone
      ? 'Pokazane braki i nadstany'
      : 'Inwentaryzacja niewykonana';
    modeNote.classList.remove('hidden');
  } else {
    modeNote.textContent=waitingAdmin?'Rejestracja oczekuje na zatwierdzenie w Adminie.':'';
    modeNote.classList.toggle('hidden',!waitingAdmin);
  }

  updateVehicleBackButton();
  list.replaceChildren();

  for (const part of parts) {
    const row = document.createElement('div');
    row.className = 'vehicle-part-row';

    const main = document.createElement('div');
    main.className = 'vehicle-part-main';

    const name = document.createElement('strong');
    name.textContent = part.nazwa || part.kod || 'Część';

    const required = document.createElement('span');
    required.textContent =
      part.stanDocelowy === null ||
      part.stanDocelowy === undefined ||
      Number(part.stanDocelowy) <= 0
        ? 'Wymagane: —'
        : `Wymagane: ${formatVehicleQty(part.stanDocelowy)} szt.`;

    main.append(name, required);

    const qty = document.createElement('div');
    qty.className = 'vehicle-part-qty';

    const current = document.createElement('strong');
    const displayQty =
      !inWarehouseVisit && inventoryDone
        ? getVehicleDisplayedQty(part)
        : part.stanAktualny;

    current.textContent =
      !inventoryDone ||
      displayQty === null ||
      displayQty === undefined
        ? 'Stan: —'
        : `Stan: ${formatVehicleQty(displayQty)} szt.`;

    qty.append(current);

    if (!inWarehouseVisit && inventoryDone && !waitingAdmin && displayQty !== null) {
      row.classList.add('is-editable');

      const hint = document.createElement('span');
      hint.className = 'vehicle-edit-hint';
      hint.textContent = 'Kliknij, aby zmienić stan';
      qty.appendChild(hint);

      const pendingDelta = getVehicleManualDelta(part.kod);
      if (pendingDelta) {
        const pending = document.createElement('span');
        pending.className = 'vehicle-pending-change';
        pending.textContent =
          `Zmiana: ${pendingDelta > 0 ? '+' : ''}${pendingDelta} → ${displayQty} szt.`;
        qty.appendChild(pending);
      }

      bindVehiclePartTap(row, part);
    }

    if (inWarehouseVisit && inventoryDone) {
      const target = Number(part.stanDocelowy);
      const actual = Number(part.stanAktualny);

      if (
        Number.isFinite(target) &&
        target > 0 &&
        Number.isFinite(actual)
      ) {
        const difference = actual - target;
        const balance = document.createElement('span');
        balance.className = 'vehicle-balance';

        if (difference < 0) {
          balance.classList.add('shortage');
          balance.textContent = `Brakuje: ${Math.abs(difference)} szt.`;
        } else {
          balance.classList.add('surplus');
          balance.textContent = `Nadstan: ${difference} szt.`;
        }

        qty.append(balance);
      }
    }

    row.append(main, qty);
    list.appendChild(row);
  }

  empty.classList.toggle('hidden', parts.length > 0);

  if (!parts.length && !inventoryDone) {
    const strong = empty.querySelector('strong');
    const span = empty.querySelector('span');
    if (strong) strong.textContent = 'Inwentaryzacja niewykonana';
    if (span) span.textContent = 'Stan auta zostanie ustalony po pierwszej inwentaryzacji.';
  } else if (!parts.length && inWarehouseVisit) {
    const strong = empty.querySelector('strong');
    const span = empty.querySelector('span');
    if (strong) strong.textContent = 'Brak różnic';
    if (span) span.textContent = 'Stan auta jest zgodny z wymaganymi ilościami.';
  } else if (!parts.length) {
    const strong = empty.querySelector('strong');
    const span = empty.querySelector('span');
    if (strong) strong.textContent = 'Brak części do wyświetlenia';
    if (span) span.textContent = 'Sprawdź konfigurację zakładki Samochody.';
  }

  showScreen('screenVehicle');
}

async function openFirstVehicleInventory(){
  if(!state.team?.id||!state.team.samochod)return;
  if(!navigator.onLine){
    showToast('Pierwsza inwentaryzacja wymaga połączenia z internetem.',true);
    return;
  }
  setLoading(true,'Pobieranie listy części do inwentaryzacji…');
  try{
    // Load current D1 stock directly, without displaying the Stan auta page.
    // fetchVehicleStockOnce also stores the inventory catalogue locally.
    const data=await fetchVehicleStockOnce();
    if(typeof data?.inwentaryzacjaWykonana!=='boolean')
      throw Error('Nie udało się sprawdzić pierwszej inwentaryzacji.');
    firstInventoryRequired=!data.inwentaryzacjaWykonana;
    updateInitialInventoryAccess();
    if(firstInventoryRequired){
      vehicleManualDraft={};
      vehicleManualPart=null;
      vehicleInventoryParts=[];
      openWeeklyReport();
    }else{
      // The inventory may have been completed on another device.
      renderVehicleStock(data);
    }
  }catch(error){
    showToast(messageFromError(error),true);
  }finally{
    setLoading(false);
  }
}

async function openVehicleStock() {
  if (!state.team?.id) return;

  vehicleManualDraft = {};
  vehicleManualPart = null;
  vehicleInventoryParts = [];

  const entry = getVehicleCacheEntry();

  if (entry?.data && firstInventoryRequired===false &&
      entry.data.inwentaryzacjaWykonana===true) {
    state.vehicleStockCache = {
      ...entry,
      teamId: state.team.id,
      visitId: state.visit?.idWizyty || null
    };
    persist();

    renderVehicleStock(entry.data);
    refreshVehicleSyncInBackground(state.vehicleStockCache);
    return;
  }

  if (!navigator.onLine) {
    showToast('Brak zapisanego stanu auta. Połącz się z internetem.', true);
    return;
  }

  setLoading(true, 'Pierwsze pobieranie stanu auta…');

  try {
    const data = await fetchVehicleStockOnce();
    if(typeof data?.inwentaryzacjaWykonana==='boolean'){
      firstInventoryRequired=!data.inwentaryzacjaWykonana;
      updateInitialInventoryAccess();
    }
    renderVehicleStock(data);
  } catch (error) {
    const message = messageFromError(error);
    showToast(
      message.includes('Nieznana akcja')
        ? 'Stan auta wymaga aktualizacji serwera aplikacji.'
        : message,
      true
    );
  } finally {
    setLoading(false);
  }
}

function closeVehicleStock() {
  if (!state.visit?.idWizyty && hasVehicleManualChanges()) {
    showToast('Masz niezapisane zmiany. Kliknij „Zapisz”.', true);
    return;
  }

  vehicleManualDraft = {};
  vehicleManualPart = null;
  vehicleInventoryParts = [];

  if (state.visit?.idWizyty) {
    renderVisit();
    ensureSystemBackGuard();
  } else {
    renderWarehouse();
  }
}

function buildPartSuggestions() {
  const datalist = $('partSuggestions');
  datalist.replaceChildren();

  for (const part of getParts()) {
    const option = document.createElement('option');
    option.value = `${part.kod} — ${part.nazwa}`;
    datalist.appendChild(option);
  }
}

async function ensurePartData() {
  if (getParts().length > 0) return true;

  if (!navigator.onLine || !state.team) {
    showToast('Brak lokalnej listy części. Połącz się z internetem.', true);
    return false;
  }

  setLoading(true, 'Pobieranie listy części…');
  try {
    state.startData = await api.getStartData(state.team.id, true);
    saveCachedStartData(state.team.id, state.startData);
    persist();
    return getParts().length > 0;
  } catch (error) {
    showToast(messageFromError(error), true);
    return false;
  } finally {
    setLoading(false);
  }
}

async function login() {
  const pin = $('pinInput').value.replace(/\D/g, '').slice(0, 4);

  if (!/^\d{4}$/.test(pin)) {
    showToast('PIN musi mieć 4 cyfry.', true);
    return;
  }

  // All PINs authenticate real users; no demonstration account is accepted.
  if (!navigator.onLine) {
    showToast('Pierwsze logowanie wymaga połączenia z internetem.', true);
    return;
  }

  setLoading(true, 'Logowanie…');

  try {
    // One shared D1 PIN. PL loads its workspace; FR keeps this mobile UI.
    if (await tryPolishLogin(pin)) {
      $('pinInput').value = '';
      $('loginBtn').disabled = true;
      return;
    }
    const loginResult = await api.login(pin);
    const team = {...loginResult.ekipa, samochod:loginResult.samochod||''};
    const adminLogin = isWarehouseStaff(team);

    let startData = null;

    if (adminLogin) {
      setLoading(true, 'Pobieranie aktualnych danych administratora…');
      startData = await api.getStartData(team.id, true);
      saveCachedStartData(team.id, startData);
    } else {
      startData = loadCachedStartData(team.id);
      if(!startData){
        setLoading(true,'Pobieranie części i magazynów z D1…');
        startData=await api.getStartData(team.id,true);
        saveCachedStartData(team.id,startData);
      }
    }

    state.team = team;
    firstInventoryRequired=adminLogin?false:!Boolean(loginResult.inwentaryzacjaWykonana);
    state.startData = startData;
    state.visit = null;
    state.pendingStart = null;
    state.operationDraft = null;
    state.vehicleVisitDelta = {};
    state.vehicleStockCache = null;
    vehicleStockRequest = null;
    persist();

    $('pinInput').value = '';
    $('loginBtn').disabled = true;
    renderWarehouse();
    if(adminLogin)window.gpbsRestoreBellevilleVisit?.();

    if (!adminLogin) {
      refreshTeamDataInBackground(team.id);
    }
  } catch (error) {
    showToast(messageFromError(error), true);
  } finally {
    setLoading(false);
  }
}

async function assignCurrentVehicle() {
  const raw=String($('frVehiclePlate')?.value||'').toUpperCase().replace(/\s+/g,'');
  if(!/^[A-Z0-9-]{3,20}$/.test(raw))
    throw new Error('Wpisz numer rejestracyjny samochodu.');
  const result=await api.assignVehicle(raw);
  if(state.team.samochod!==result.samochod.registration_number){
    state.vehicleStockCache=null;
    state.vehicleVisitDelta={};
    vehicleStockRequest=null;
    vehicleManualDraft={};
    vehicleInventoryParts=[];
  }
  state.team.samochod=result.samochod.registration_number;
  firstInventoryRequired=!Boolean(result.inwentaryzacjaWykonana);
  updateInitialInventoryAccess();
  updateCrewPlateBadges();
  $('vehicleStatePreBtn')?.classList.remove('hidden');
  persist();
  return result;
}

async function startVisit(code) {
  const cleanCode = String(code || '').trim().toUpperCase();

  if (!cleanCode) {
    showToast('Wpisz lub zeskanuj kod magazynu.', true);
    return;
  }

  if (!state.team) {
    resetState();
    showScreen('screenLogin');
    return;
  }

  if (!navigator.onLine) {
    showToast('Rozpoczęcie nowej wizyty wymaga teraz internetu.', true);
    return;
  }
  if(!TEMP_FR_CREW_PREVIEW_MODE&&!isAdminTeam()&&firstInventoryRequired!==false){
    showToast('Najpierw wykonaj inwentaryzację samochodu.',true);
    return;
  }

  if (!state.pendingStart || state.pendingStart.code !== cleanCode) {
    state.pendingStart = {
      code: cleanCode,
      idWizyty: makeVisitId()
    };
    persist();
  }

  setLoading(true, 'Rozpoczynanie wizyty…');

  try {
    if(!isAdminTeam()&&!String(state.team.samochod||'').trim()){
      showMissingVehiclePlate(true);
      showToast('Najpierw wpisz numer rejestracyjny samochodu.',true);
      return;
    }
    const result = await api.startVisit({
      idEkipy: state.team.id,
      kodMagazynu: cleanCode,
      idWizyty: state.pendingStart.idWizyty
    });

    state.visit = {
      idWizyty: result.idWizyty,
      start: result.start || null,
      status: result.status || 'AKTYWNA',
      magazyn: result.magazyn
    };
    state.pendingStart = null;
    state.operationDraft = null;
    state.vehicleVisitDelta = {};
    persist();

    $('warehouseCodeInput').value = '';
    renderVisit();

    if (!isAdminTeam()) {
      syncVehicleStateInBackground();
    }
  } catch (error) {
    showToast(messageFromError(error), true);
  } finally {
    setLoading(false);
  }
}

let supplyScannerMatch=null, inventoryScannerMatch=null;
window.gpbsOpenModuleInventoryScanner=match=>{if(getActiveScreenId()!=='screenBelleville'||typeof match!=='function'||scannerMode)return;inventoryScannerMatch=match;void openCodeScanner('module-inventory');};
window.gpbsOpenSupplyScanner=match=>{if(getActiveScreenId()!=='screenBelleville'||typeof match!=='function')return;supplyScannerMatch=match;void openCodeScanner('supply');};
async function openCodeScanner(mode) {
  scannerMode = mode;

  const isModuleInventory=mode==='module-inventory';
  const isPart = mode === 'part' || mode === 'supply' || mode==='box-supply' || isModuleInventory;
  $('scannerTitle').textContent = isModuleInventory?'Kod QR modułu':isPart ? 'Kod części' : 'Kod QR magazynu';
  $('scannerNote').textContent = mode==='box-supply'?'Skieruj aparat na kod QR części.':isModuleInventory?'Skieruj aparat na kod QR modułu.':isPart
    ? 'Skieruj aparat na kod QR lub Code128 części.'
    : 'Skieruj aparat na kod QR magazynu.';

  $('scannerModal').classList.add('show');
  $('scannerModal').setAttribute('aria-hidden', 'false');

  try {
    await startScanner(async code => {
      const activeMode = scannerMode;

      if(activeMode==='module-inventory'){
        const callback=inventoryScannerMatch;
        await closeScanner();
        if(callback)callback(code);
        return true;
      }
      if(activeMode==='box-supply'){
        const part=matchBoxSupply(code);if(!part){showToast('Nie rozpoznano kodu QR części BOX.',true);return false;}
        await closeScanner();showBoxSupplyQty(part);return true;
      }
      if(activeMode==='supply'){
        const open=supplyScannerMatch?.(code);
        if(!open){showToast('Nie rozpoznano jednoznacznie kodu części. Zeskanuj ponownie.',true);return false;}
        await closeScanner();open();return true;
      }
      if (activeMode === 'part') {
        const result = findPart(code);

        if (!result.part) {
          const shortCode = cleanScannerValue(code).slice(0, 42);
          $('scannerNote').textContent = result.ambiguous
            ? 'Kod pasuje do kilku części. Zeskanuj dokładniejszy kod.'
            : `Ta część nie jest przypisana do magazynu ${currentBoxName()}. Zeskanuj ponownie.`;
          showToast('Nie rozpoznano części. Skaner pozostaje otwarty.', true);
          return false;
        }

        await closeScanner();
        openQuantityModal(result.part, currentOperationType(), 'add');
        return true;
      }

      await closeScanner();
      await startVisit(code);
      return true;
    }, { mode: isPart ? 'part' : 'warehouse',qrOnly:mode==='box-supply' });
  } catch (error) {
    await closeScanner();
    showToast(`Nie udało się uruchomić aparatu. ${messageFromError(error)}`, true);
  }
}

async function closeScanner() {
  try {
    await stopScanner();
  } catch (error) {
    console.warn('Błąd przy zamykaniu skanera.', error);
  }

  scannerMode = null;
  supplyScannerMatch=null;inventoryScannerMatch=null;
  $('scannerModal').classList.remove('show');
  $('scannerModal').setAttribute('aria-hidden', 'true');
}

async function beginOperation(type) {
  if (!state.team || !state.visit) return;
  if (!(await ensurePartData())) return;

  if (!state.operationDraft || state.operationDraft.idWizyty !== state.visit.idWizyty) {
    state.operationDraft = {
      idSesji: makeSessionId(),
      idWizyty: state.visit.idWizyty,
      activeType: type === 'ZWROT' ? 'ZWROT' : 'POBRANIE',
      pobranie: [],
      zwrot: [],
      komentarz: '',
      operationTime: null
    };
  } else {
    state.operationDraft.activeType = type === 'ZWROT' ? 'ZWROT' : 'POBRANIE';
  }

  persist();
  buildPartSuggestions();
  renderOperation();
}

function renderOperation() {
  if (!state.operationDraft || !state.visit) {
    renderVisit();
    return;
  }

  const type = currentOperationType();
  const isReturn = type === 'ZWROT';
  const list = getDraftList(type);
  const locked = isDraftLocked();

  $('operationWarehouse').textContent = state.visit.magazyn?.nazwa || 'Magazyn';
  $('operationTeam').textContent = isOwnerAdmin()?'ADMINISTRATOR':`Ekipa ${state.team?.nazwa || '—'}`;

  $('tabPobranie').classList.toggle('active', !isReturn);
  $('tabZwrot').classList.toggle('active', isReturn);

  $('activeOperationEyebrow').textContent = type;
  $('activeOperationBadge').textContent = isReturn ? 'Zwrot' : 'Pobranie';
  $('activeOperationBadge').classList.toggle('pick', !isReturn);
  $('activeOperationBadge').classList.toggle('return', isReturn);

  $('listEyebrow').textContent = isReturn ? 'LISTA ZWROTU' : 'LISTA POBRANIA';
  $('listTitle').textContent = isReturn ? 'Zwracane części' : 'Pobierane części';

  const pobQty = state.operationDraft.pobranie.reduce((sum, item) => sum + item.ilosc, 0);
  const zwrQty = state.operationDraft.zwrot.reduce((sum, item) => sum + item.ilosc, 0);
  $('pobranieCount').textContent = `${state.operationDraft.pobranie.length} poz. / ${pobQty} szt.`;
  $('zwrotCount').textContent = `${state.operationDraft.zwrot.length} poz. / ${zwrQty} szt.`;
  $('activeListCount').textContent = String(list.length);

  $('operationComment').value = state.operationDraft.komentarz || '';
  $('operationComment').disabled = locked;
  $('openPartScannerBtn').disabled = locked;
  $('manualPartBtn').disabled = locked;
  $('partSearchInput').disabled = locked;
  $('reviewSessionBtn').textContent = locked ? 'Wyślij ponownie' : 'Wróć';

  renderPartList(list, type, locked);
  showScreen('screenOperation');
}

function renderPartList(list, type, locked) {
  const container = $('operationList');
  container.replaceChildren();
  $('operationEmpty').classList.toggle('hidden', list.length > 0);

  list.forEach(item => {
    const row = document.createElement('div');
    row.className = 'part-row';

    const main = document.createElement('div');
    main.className = 'part-main';

    const name = document.createElement('strong');
    name.textContent = item.nazwa;

    const code = document.createElement('span');
    code.textContent = item.kod;

    main.append(name, code);

    const side = document.createElement('div');
    side.className = 'part-side';

    const qty = document.createElement('div');
    qty.className = 'qty-badge';
    qty.textContent = item.ilosc;
    side.appendChild(qty);

    if (!locked) {
      const actions = document.createElement('div');
      actions.className = 'row-actions';

      const edit = document.createElement('button');
      edit.className = 'row-btn';
      edit.type = 'button';
      edit.textContent = '✎';
      edit.setAttribute('aria-label', `Edytuj ${item.nazwa}`);
      edit.addEventListener('click', () => openQuantityModal(item, type, 'replace'));

      const del = document.createElement('button');
      del.className = 'row-btn delete';
      del.type = 'button';
      del.textContent = '×';
      del.setAttribute('aria-label', `Usuń ${item.nazwa}`);
      del.addEventListener('click', () => deletePart(item.kod, type));

      actions.append(edit, del);
      side.appendChild(actions);
    }

    row.append(main, side);
    container.appendChild(row);
  });
}

function switchOperationType(type) {
  if (!state.operationDraft) return;
  state.operationDraft.activeType = type === 'ZWROT' ? 'ZWROT' : 'POBRANIE';
  persist();
  renderOperation();
}

function findPart(value) {
  const raw = cleanScannerValue(value);
  if (!raw) return { part: null, ambiguous: false };

  const parts = getParts();
  const normalizedRaw = normalizeText(raw);
  const chunks = [raw];

  if (raw.includes('—')) chunks.push(raw.split('—')[0].trim());
  chunks.push(...raw.split(/[\r\n\t |;,]+/g).filter(Boolean));

  const normalizedCandidates = new Set(chunks.map(normalizeText).filter(Boolean));

  const exactCodeMatches = parts.filter(part =>
    partCodes(part).some(code => normalizedCandidates.has(normalizeText(code)))
  );

  if (exactCodeMatches.length === 1) {
    return { part: exactCodeMatches[0], ambiguous: false };
  }
  if (exactCodeMatches.length > 1) {
    return { part: null, ambiguous: true };
  }

  const containedCodeMatches = parts.filter(part =>
    partCodes(part).some(code => {
      const normalized = normalizeText(code);
      return normalized.length >= 6 && normalizedRaw.includes(normalized);
    })
  );

  if (containedCodeMatches.length === 1) {
    return { part: containedCodeMatches[0], ambiguous: false };
  }
  if (containedCodeMatches.length > 1) {
    return { part: null, ambiguous: true };
  }

  const exactName = parts.find(part => normalizeText(part.nazwa) === normalizedRaw);
  if (exactName) return { part: exactName, ambiguous: false };

  const matches = parts.filter(part =>
    partCodes(part).some(code => normalizeText(code).includes(normalizedRaw)) ||
    normalizeText(part.nazwa).includes(normalizedRaw)
  );

  if (matches.length === 1) return { part: matches[0], ambiguous: false };
  return { part: null, ambiguous: matches.length > 1 };
}

function processPartInput(value) {
  if (!state.operationDraft) return false;

  if (isDraftLocked()) {
    showToast('Ta sesja była już wysyłana. Możesz tylko ponowić wysyłkę.', true);
    return false;
  }

  const result = findPart(value);

  if (!result.part) {
    showToast(
      result.ambiguous
        ? 'Znaleziono kilka pasujących części. Wpisz dokładniejszy kod lub nazwę.'
        : `Ta część nie jest przypisana do magazynu ${currentBoxName()}.`,
      true
    );
    return false;
  }

  $('partSearchInput').value = '';
  openQuantityModal(result.part, currentOperationType(), 'add');
  return true;
}

// Native dialogs and legacy modal cards must stay above the Android soft keyboard.
const mobileTextField='input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="range"]):not([type="color"]),textarea,[contenteditable="true"]';
let mobileViewportFrame=0;
function syncMobileDialogViewport(){
 const viewport=window.visualViewport;
 const height=Math.round(viewport?.height||window.innerHeight),width=Math.round(viewport?.width||window.innerWidth);
 const top=Math.round(viewport?.offsetTop||0),left=Math.round(viewport?.offsetLeft||0);
 const keyboard=Boolean(viewport&&Math.abs((viewport.scale||1)-1)<0.05&&window.innerHeight-height>70);
 const root=document.documentElement;
 const values={'--gpbs-visible-top':top,'--gpbs-visible-left':left,'--gpbs-visible-height':height,'--gpbs-visible-width':width,'--gpbs-visible-center-x':left+width/2,'--gpbs-visible-center-y':top+height/2,'--gpbs-visible-dialog-height':Math.max(1,height-16),'--gpbs-visible-dialog-width':Math.max(1,width-16)};
 for(const [key,value] of Object.entries(values))root.style.setProperty(key,value+'px');
 for(const el of document.querySelectorAll('dialog[open],.modal.show,[data-gpbs-keyboard-fit]')){
  const opened=el.tagName==='DIALOG'?el.open:el.classList.contains('show');
  const fit=keyboard&&opened&&Boolean(el.querySelector(mobileTextField));
  el.toggleAttribute('data-gpbs-keyboard-fit',fit);
  const field=document.activeElement;
  if(fit&&field?.matches(mobileTextField)&&el.contains(field)){
   const scroller=el.tagName==='DIALOG'?el:el.querySelector('.modal-card');
   if(scroller){
    const bounds=scroller.getBoundingClientRect(),r=field.getBoundingClientRect();
    if(r.bottom>bounds.bottom-8)scroller.scrollTop+=r.bottom-bounds.bottom+8;
    else if(r.top<bounds.top+8)scroller.scrollTop-=bounds.top+8-r.top;
   }
  }
 }
}
function scheduleMobileDialogViewport(){
 if(mobileViewportFrame)return;
 mobileViewportFrame=requestAnimationFrame(()=>{mobileViewportFrame=0;syncMobileDialogViewport();});
}
function bindMobileDialogViewport(){
 window.visualViewport?.addEventListener('resize',scheduleMobileDialogViewport);
 window.visualViewport?.addEventListener('scroll',scheduleMobileDialogViewport);
 window.addEventListener('resize',scheduleMobileDialogViewport);
 document.addEventListener('focusin',scheduleMobileDialogViewport);
 document.addEventListener('focusout',scheduleMobileDialogViewport);
 const observer=new MutationObserver(scheduleMobileDialogViewport);
 for(const el of document.querySelectorAll('dialog,.modal'))observer.observe(el,{attributes:true,attributeFilter:el.tagName==='DIALOG'?['open']:['class']});
 scheduleMobileDialogViewport();
}
function syncQuantityModalViewport() {
  const modal =
    $('vehicleChangeModal')?.classList.contains('show')
      ? $('vehicleChangeModal')
      : $('quantityModal');

  if (!modal || !modal.classList.contains('show')) return;

  const viewport = window.visualViewport;
  const visibleHeight = Math.max(240, Math.round(viewport?.height || window.innerHeight));
  const offsetTop = Math.max(0, Math.round(viewport?.offsetTop || 0));

  modal.style.top = `${offsetTop}px`;
  modal.style.bottom = 'auto';
  modal.style.height = `${visibleHeight}px`;

  const card = modal.querySelector('.modal-card');
  if (card) {
    card.style.maxHeight = `${Math.max(220, visibleHeight - 24)}px`;
    card.style.overflowY = 'auto';
  }
}

function resetQuantityModalViewport(targetId = null) {
  const ids = targetId
    ? [targetId]
    : ['quantityModal', 'vehicleChangeModal'];

  ids.forEach(id => {
    const modal = $(id);
    if (!modal) return;

    modal.style.removeProperty('top');
    modal.style.removeProperty('bottom');
    modal.style.removeProperty('height');

    const card = modal.querySelector('.modal-card');
    card?.style.removeProperty('max-height');
    card?.style.removeProperty('overflow-y');
  });
}

function openQuantityModal(part, type, mode) {
  if (!state.operationDraft || isDraftLocked()) return;

  const list = getDraftList(type);
  const existing = list.find(item => item.kod === part.kod);

  quantityTarget = {
    part,
    type,
    mode,
    existingQty: existing?.ilosc || 0
  };

  $('quantityTypeLabel').textContent = type;
  $('quantityPartName').textContent = part.nazwa;
  $('quantityPartCode').textContent = part.kod;

  const isReplace = mode === 'replace';
  $('existingQuantityInfo').classList.toggle('hidden', !existing);

  if (existing) {
    $('existingQuantityInfo').textContent = isReplace
      ? `Aktualna ilość: ${existing.ilosc} szt.`
      : `Ta część jest już na liście: ${existing.ilosc} szt. Wpisz ilość dodatkową.`;
  }

  $('quantityInput').value = isReplace && existing ? String(existing.ilosc) : '';
  $('quantityAddBtn').textContent = isReplace ? 'Zapisz' : 'Dodaj';

  $('quantityModal').classList.add('show');
  $('quantityModal').setAttribute('aria-hidden', 'false');
  syncQuantityModalViewport();

  setTimeout(() => {
    const input = $('quantityInput');
    input?.focus();
    syncQuantityModalViewport();
    input?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, 80);
}

function closeQuantityModal() {
  quantityTarget = null;
  $('quantityInput').value = '';
  $('quantityModal').classList.remove('show');
  $('quantityModal').setAttribute('aria-hidden', 'true');
  resetQuantityModalViewport('quantityModal');
}

function confirmQuantity() {
  if (!quantityTarget || !state.operationDraft) return;

  const qty = Number($('quantityInput').value);
  if (!Number.isInteger(qty) || qty < 1) {
    showToast('Ilość musi być liczbą całkowitą większą od zera.', true);
    return;
  }

  const list = getDraftList(quantityTarget.type);
  const existing = list.find(item => item.kod === quantityTarget.part.kod);

  if (existing) {
    existing.ilosc = quantityTarget.mode === 'replace'
      ? qty
      : existing.ilosc + qty;
  } else {
    list.push({
      kod: quantityTarget.part.kod,
      nazwa: quantityTarget.part.nazwa,
      ilosc: qty
    });
  }

  persist();
  closeQuantityModal();
  renderOperation();
}

function deletePart(code, type) {
  if (!state.operationDraft || isDraftLocked()) return;

  const list = getDraftList(type);
  const index = list.findIndex(item => item.kod === code);
  if (index >= 0) list.splice(index, 1);

  persist();
  renderOperation();
}

function saveCommentFromUi() {
  if (!state.operationDraft || isDraftLocked()) return;
  state.operationDraft.komentarz = $('operationComment').value;
  persist();
}

function backToVisit() {
  saveCommentFromUi();
  cleanEmptyDraft();
  renderVisit();
}

function appendReviewSection(parent, title, type, items) {
  if (!items.length) return;

  const section = document.createElement('div');
  section.className = 'review-section';

  const head = document.createElement('div');
  head.className = `review-section-head ${type}`;
  head.textContent = title;
  section.appendChild(head);

  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'review-row';

    const name = document.createElement('strong');
    name.textContent = `${item.nazwa} (${item.kod})`;

    const qty = document.createElement('span');
    qty.textContent = `${item.ilosc} szt.`;

    row.append(name, qty);
    section.appendChild(row);
  });

  parent.appendChild(section);
}

function openReview() {
  if (!state.operationDraft) return;
  saveCommentFromUi();

  if (draftItemCount() === 0) {
    showToast('Dodaj przynajmniej jedną część.', true);
    return;
  }

  const content = $('reviewContent');
  content.replaceChildren();

  appendReviewSection(content, 'Pobranie', 'pick', state.operationDraft.pobranie);
  appendReviewSection(content, 'Zwrot', 'return', state.operationDraft.zwrot);

  const comment = String(state.operationDraft.komentarz || '').trim();
  if (comment) {
    const box = document.createElement('div');
    box.className = 'review-comment';

    const label = document.createElement('span');
    label.textContent = 'Komentarz';

    const value = document.createElement('strong');
    value.textContent = comment;

    box.append(label, value);
    content.appendChild(box);
  }

  $('reviewSendBtn').textContent = isDraftLocked() ? 'Wyślij ponownie' : 'Wyślij';
  $('reviewModal').classList.add('show');
  $('reviewModal').setAttribute('aria-hidden', 'false');
}

function closeReview() {
  $('reviewModal').classList.remove('show');
  $('reviewModal').setAttribute('aria-hidden', 'true');
}

function handleDraftQueued() {
  if (!state.operationDraft) return;

  commitDraftToVehicleDelta(state.operationDraft);
  state.operationDraft = null;
  persist();
  closeReview();
  renderVisit();
}

async function sendSession() {
  if (!state.operationDraft || !state.team || !state.visit) return;

  if (!navigator.onLine) {
    showToast('Wysyłanie offline dodamy w kolejnym etapie. Teraz potrzebny jest internet.', true);
    return;
  }

  if (draftItemCount() === 0) {
    showToast('Brak części do wysłania.', true);
    return;
  }

  if (!state.operationDraft.operationTime) {
    state.operationDraft.operationTime = new Date().toISOString();
    persist();
  }

  const draft = state.operationDraft;
  closeReview();
  setLoading(true, 'Zapisywanie operacji…');

  try {
    const saveResult = await api.saveSession({
      idSesji: draft.idSesji,
      idWizyty: state.visit.idWizyty,
      dataCzasOperacji: draft.operationTime,
      idEkipy: state.team.id,
      idUrzadzenia: DEVICE_ID,
      idMagazynu: state.visit.magazyn.id,
      komentarz: String(draft.komentarz || '').trim(),
      pobranie: draft.pobranie.map(item => ({ kod: item.kod, ilosc: item.ilosc })),
      zwrot: draft.zwrot.map(item => ({ kod: item.kod, ilosc: item.ilosc }))
    });

    commitDraftToVehicleDelta(draft);
    markVehicleSessionSynced({
      detail: {
        idSesji: draft.idSesji,
        result: saveResult
      }
    });
    state.operationDraft = null;
    persist();
    renderVisit();
  } catch (error) {
    persist();
    renderOperation();
    showToast(`${messageFromError(error)} Spróbuj wysłać ponownie bez zmiany zawartości.`, true);
  } finally {
    setLoading(false);
  }
}

async function finishVisit() {
  if (!state.team || !state.visit) return;

  cleanEmptyDraft();

  if (hasDraftData()) {
    showToast('Masz niedokończoną operację. Najpierw ją wyślij.', true);
    return;
  }

  if (!navigator.onLine) {
    showToast('Zakończenie wizyty wymaga teraz internetu.', true);
    return;
  }

  $('finishModal').classList.remove('show');
  $('finishModal').setAttribute('aria-hidden', 'true');
  setLoading(true, 'Zamykanie wizyty…');

  try {
    await api.endVisit({
      idEkipy: state.team.id,
      idWizyty: state.visit.idWizyty
    });

    await clearWorkerCookie();
    resetState();
    showScreen('screenDone');

    setTimeout(() => {
      showScreen('screenLogin');
    }, 2200);
  } catch (error) {
    showToast(messageFromError(error), true);
  } finally {
    setLoading(false);
  }
}

async function clearWorkerCookie() {
  try{
    await fetch('/api/pl/auth',{
      method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'logout'})
    });
  }catch(error){
    console.warn('Nie udało się zakończyć sesji D1 na serwerze.',error);
  }
}

async function logout() {
  if (state.visit) {
    showToast('Najpierw zakończ aktywną wizytę.', true);
    return;
  }

  await clearWorkerCookie();
  window.gpbsForgetBellevilleView?.();
  resetState();
  $('warehouseCodeInput').value = '';
  showScreen('screenLogin');
}

function bindEvents() {
  $('pinInput').addEventListener('input', event => {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 4);
    $('loginBtn').disabled = event.target.value.length !== 4;
  });

  $('pinInput').addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.value.length === 4) login();
  });

  $('loginBtn').addEventListener('click', login);
  $('frPushEnableBtn')?.addEventListener('click',enableFrenchPush);
  $('logoutBtn').addEventListener('click', logout);
  $('boxStockEntryBtn')?.addEventListener('click',openBoxStock);
  $('boxStockBackBtn')?.addEventListener('click',closeBoxStock);
  $('boxStockSupplyBtn').addEventListener('click',boxSupplyStart);
  $('boxSupplyPinForm').addEventListener('submit',unlockBoxSupply);
  $('boxSupplyQtyForm').addEventListener('submit',submitBoxSupply);
  $('boxSupplyPinClose').addEventListener('click',()=>$('boxSupplyPinDialog').close());
  $('boxSupplyQtyClose').addEventListener('click',()=>$('boxSupplyQtyDialog').close());
  $('boxSupplyQtyDialog').addEventListener('cancel',e=>{if(boxSupplyBusy)e.preventDefault();});
  $('boxStockSearchBtn')?.addEventListener('click',toggleBoxStockSearch);
  $('boxStockRefreshBtn')?.addEventListener('click',()=>{
    if(boxStockWarehouseId)selectBoxStock(boxStockWarehouseId);
  });
  $('boxStockSearch')?.addEventListener('input',renderBoxStockRows);
  document.querySelectorAll('[data-box-stock-warehouse]').forEach(button=>{
    button.addEventListener('click',()=>selectBoxStock(button.dataset.boxStockWarehouse));
  });
  $('openWarehouseScannerBtn').addEventListener('click', () => openCodeScanner('warehouse'));
  $('closeScannerBtn').addEventListener('click', closeScanner);
  $('manualWarehouseBtn').addEventListener('click', () => startVisit($('warehouseCodeInput').value));
  $('warehouseCodeInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') startVisit(event.target.value);
  });

  $('frVehicleAssignBtn')?.addEventListener('click',async()=>{
    const button=$('frVehicleAssignBtn'),error=$('frVehiclePlateError');
    button.disabled=true;
    try{
      setLoading(true,'Zapisywanie numeru samochodu…');
      const assigned=await assignCurrentVehicle();
      if(assigned.samochod?.wymagaZatwierdzenia)
        throw Error('Nie udało się zatwierdzić numeru samochodu.');
      closeMissingVehiclePlate();
      updateCrewPlateBadges();
    }catch(ex){
      error.textContent=messageFromError(ex);
      error.classList.remove('hidden');
    }finally{
      setLoading(false);button.disabled=false;
    }
  });
  $('frVehiclePlate')?.addEventListener('input',event=>{
    event.target.value=event.target.value.toUpperCase();
    $('frVehiclePlateError')?.classList.add('hidden');
  });
  $('frVehiclePlate')?.addEventListener('keydown',event=>{
    if(event.key==='Enter'){event.preventDefault();$('frVehicleAssignBtn')?.click();}
  });
  $('vehicleStatePreBtn')?.addEventListener('click',()=>{
    if(!TEMP_FR_CREW_PREVIEW_MODE&&firstInventoryRequired!==false)openFirstVehicleInventory();
    else openVehicleStock();
  });
  $('vehiclePartsBtn')?.addEventListener('click', openVehicleStock);

  $('vehicleBackBtn')?.addEventListener('click', () => {
    if (!state.visit?.idWizyty && hasVehicleManualChanges()) {
      saveVehicleManualChanges();
      return;
    }

    closeVehicleStock();
  });

  $('vehicleWeeklyReportBtn')?.addEventListener('click', openWeeklyReport);
  $('vehicleReportBackBtn')?.addEventListener('click', closeWeeklyReport);
  $('vehicleReportSaveBtn')?.addEventListener('click', saveWeeklyReport);

  $('vehicleChangeQtyInput')?.addEventListener('input', event => {
    event.target.value = event.target.value.replace(/\D/g, '');
    updateVehicleChangeActions();
  });

  $('vehicleReceiveBtn')?.addEventListener('click', () => {
    applyVehicleManualChange(1);
  });

  $('vehicleUseBtn')?.addEventListener('click', () => {
    applyVehicleManualChange(-1);
  });

  $('vehicleChangeCancelBtn')?.addEventListener('click', closeVehicleChangeModal);

  $('vehicleChangeModal')?.addEventListener('click', event => {
    if (event.target === $('vehicleChangeModal')) {
      closeVehicleChangeModal();
    }
  });

  $('pobranieBtn').addEventListener('click', () => beginOperation('POBRANIE'));
  $('zwrotBtn').addEventListener('click', () => beginOperation('ZWROT'));
  $('resumeDraftBtn').addEventListener('click', () => beginOperation(state.operationDraft?.activeType || 'POBRANIE'));

  $('tabPobranie').addEventListener('click', () => switchOperationType('POBRANIE'));
  $('tabZwrot').addEventListener('click', () => switchOperationType('ZWROT'));
  $('openPartScannerBtn').addEventListener('click', () => openCodeScanner('part'));
  $('manualPartBtn').addEventListener('click', () => processPartInput($('partSearchInput').value));
  $('partSearchInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') processPartInput(event.target.value);
  });

  $('quantityCancelBtn').addEventListener('click', closeQuantityModal);

  // Android: nie przenoś fokusu z pola ilości na przycisk przed zdarzeniem click.
  // Dzięki temu klawiatura nie chowa się i modal nie zmienia położenia w trakcie pierwszego tapnięcia.
  $('quantityAddBtn').addEventListener('mousedown', event => {
    event.preventDefault();
  });
  $('quantityAddBtn').addEventListener('click', confirmQuantity);

  $('quantityInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') confirmQuantity();
  });


  bindMobileDialogViewport();
  window.visualViewport?.addEventListener('resize', syncQuantityModalViewport);
  window.visualViewport?.addEventListener('scroll', syncQuantityModalViewport);

  $('operationComment').addEventListener('input', saveCommentFromUi);
  $('operationBackBtn').addEventListener('click', backToVisit);
  $('operationBackBottomBtn').addEventListener('click', backToVisit);
  $('reviewSessionBtn').addEventListener('click', openReview);
  $('reviewCancelBtn').addEventListener('click', closeReview);
  $('reviewSendBtn').addEventListener('click', sendSession);

  $('finishVisitBtn').addEventListener('click', () => {
    cleanEmptyDraft();
    if (hasDraftData()) {
      showToast('Masz niedokończoną operację. Najpierw ją wyślij.', true);
      return;
    }
    $('finishModal').classList.add('show');
    $('finishModal').setAttribute('aria-hidden', 'false');
  });

  $('finishNoBtn').addEventListener('click', () => {
    $('finishModal').classList.remove('show');
    $('finishModal').setAttribute('aria-hidden', 'true');
  });

  $('finishYesBtn').addEventListener('click', finishVisit);

  $('inventoryBtn').addEventListener('click', () => {
    showToast('Inwentaryzację dołączymy po zakończeniu Pobranie / Zwrot.');
  });

  document.addEventListener('selfstorage:visit-finished', () => {
    resetState();
    $('finishModal')?.classList.remove('show');
    $('finishModal')?.setAttribute('aria-hidden', 'true');
    showScreen('screenDone');

    window.setTimeout(() => {
      showScreen('screenLogin');
    }, 2200);
  });

  document.addEventListener('selfstorage:draft-queued', handleDraftQueued);
  document.addEventListener('selfstorage:vehicle-session-synced', markVehicleSessionSynced);
  window.addEventListener('online', updateNetworkUi);
  window.addEventListener('offline', updateNetworkUi);
}

let manualAppRefresh = false;
async function refreshAppManually() {
  if (manualAppRefresh) return;
  if (!navigator.onLine) { showToast('Brak internetu. Połącz się z siecią, aby odświeżyć aplikację.', true); return; }
  const screen=getActiveScreenId();
  const safe=screen==='screenLogin'||screen==='screenWarehouse'||
    (screen==='screenBelleville'&&['bellevilleMenuView','bellevilleVisitView'].some(id=>!$(id)?.classList.contains('hidden')));
  if(!safe||state.visit?.idWizyty||state.pendingStart||hasVehicleManualChanges()||
     document.querySelector('dialog[open], .modal.show')||$('loading')?.classList.contains('show')){
    showToast('Najpierw zakończ otwartą operację.',true);return;
  }
  manualAppRefresh=true;
  const btn=$('appRefreshBtn'); if(btn)btn.disabled=true;
  showToast('Sprawdzanie aktualizacji…');
  try {
    if('serviceWorker' in navigator){
      const registration=await navigator.serviceWorker.getRegistration();
      if(registration){
        await registration.update();
        const worker=registration.installing||registration.waiting;
        if(worker&&worker.state!=='activated'){
          await new Promise(resolve=>{
            let timer;
            const done=()=>{clearTimeout(timer);worker.removeEventListener('statechange',check);resolve();};
            const check=()=>{if(['activated','redundant'].includes(worker.state))done();};
            timer=setTimeout(done,8000);worker.addEventListener('statechange',check);check();
          });
        }
      }
    }
  } catch(error){console.warn('Nie udało się sprawdzić aktualizacji.',error);}
  // Do not clear local/session storage, pending queues or login cookies.
  sessionStorage.setItem('selfstorage_reload_for_update','1');
  window.location.reload();
}
async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  try {
    const hadController = Boolean(navigator.serviceWorker.controller);
    const registration = await navigator.serviceWorker.register('./service-worker.js', { updateViaCache: 'none' });

    registration.update().catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || manualAppRefresh) return;
      if (sessionStorage.getItem('selfstorage_reload_for_update') === '1') return;

      const activeScreen = getActiveScreenId();
      const unsafeToReload =
        Boolean(state.visit?.idWizyty) ||
        activeScreen === 'screenOperation' ||
        activeScreen === 'screenBelleville' ||
        activeScreen === 'screenVehicleInventory' ||
        (activeScreen === 'screenVehicle' && hasVehicleManualChanges());

      if (unsafeToReload) {
        showToast('Nowa wersja aplikacji jest gotowa. Zostanie użyta przy następnym uruchomieniu.');
        return;
      }

      sessionStorage.setItem('selfstorage_reload_for_update', '1');
      window.location.reload();
    });
  } catch (error) {
    console.warn('Nie udało się zarejestrować Service Workera.', error);
  }
}

function updateAppVersionBadge() {
  let versionEl = $('appVersion');

  if (!versionEl) {
    versionEl = Array
      .from(document.querySelectorAll('body div'))
      .find(el => /^v\d+\.\d+$/i.test(String(el.textContent || '').trim()));
  }

  if (!versionEl) {
    versionEl = document.createElement('div');
    versionEl.style.position = 'fixed';
    versionEl.style.right = '10px';
    versionEl.style.bottom = 'max(6px, env(safe-area-inset-bottom))';
    versionEl.style.zIndex = '20';
    versionEl.style.fontSize = '13px';
    versionEl.style.lineHeight = '1';
    versionEl.style.color = '#b7c0ca';
    versionEl.style.opacity = '.95';
    versionEl.style.pointerEvents = 'none';
    versionEl.style.userSelect = 'none';
    document.body.appendChild(versionEl);
  }

  versionEl.id = 'appVersion';
  versionEl.textContent = `v${APP_VERSION}`;
}

async function init() {
  updateAppVersionBadge();

  sessionStorage.removeItem('selfstorage_reload_for_update');
  restore();
  bindEvents();
  $('appRefreshBtn')?.addEventListener('click',refreshAppManually);
  updateNetworkUi();
  registerServiceWorker();

  // Only devices which previously used PL query D1 during startup.
  // Existing French devices enter their original flow without a new dependency.
  try {
    if (await resumePolishSession()) {
      armSystemBackGuard();
      return;
    }
  } catch (error) {
    console.warn('Nie udało się przywrócić polskiej sesji.', error);
    showToast('Nie można przywrócić polskiego magazynu. Zaloguj się ponownie.', true);
  }

  if (state.team && state.visit?.idWizyty) {
    renderVisit();
    if (!isAdminTeam()) {
      refreshTeamDataInBackground(state.team.id);
    }
  } else if (state.team) {
    if (isWarehouseStaff()) {
      if (navigator.onLine) {
        setLoading(true, 'Pobieranie aktualnych danych administratora…');
        try {
          await refreshAdminStartData();
        } catch (error) {
          if([401,403].includes(error.status)){
            // Explicit rejection only: keep the per-user visit draft and screen pointer
            // so that a successful subsequent PIN login can resume it.
            resetState();showScreen('screenLogin');showToast('Sesja wygasła lub brak dostępu. Zaloguj się ponownie.',true);return;
          }
          showToast('Nie udało się odświeżyć danych. Zachowano ostatnio zapisane dane i wizytę.',true);
        } finally {
          setLoading(false);
        }
      } else {
        showToast('Brak internetu. Korzystasz z ostatnio zapisanych danych.',true);
      }

      renderWarehouse();
      window.gpbsRestoreBellevilleVisit?.();
    } else {
      renderWarehouse();
      checkRestoredVehicleInventory();
      refreshTeamDataInBackground(state.team.id);
    }
  } else {
    showScreen('screenLogin');
  }

  armSystemBackGuard();
}

document.addEventListener('DOMContentLoaded', init);
