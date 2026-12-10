// GPBS Storage — isolated PL mobile module; no changes to French /api.
// The PIN is never persisted in browser storage; warehouse and role are always
// revalidated by the API. Office access has a separate login and URL.
(() => {
  'use strict';

  const byId = id => document.getElementById(id);

  // Kept in the main PL script so logout and visit actions never depend on
  // a separately deployed confirmation script. Older cached HTML uses the
  // shared GPBS dialog, never a native browser confirmation.
  window.GPBSPlConfirm = (() => {
    const dialog = byId('plActionConfirmDialog');
    const cancel = byId('plActionConfirmCancel');
    const approve = byId('plActionConfirmApprove');
    const heading = byId('plActionConfirmTitle');
    const messageNode = byId('plActionConfirmMessage');
    let pending = null;

    function settle(accepted) {
      if (!pending) return;
      const resolve = pending;
      pending = null;
      if (dialog?.open) dialog.close();
      resolve(accepted);
    }
    cancel?.addEventListener('click', () => settle(false));
    approve?.addEventListener('click', () => settle(true));
    dialog?.addEventListener('cancel', event => {
      event.preventDefault();
      settle(false);
    });
    dialog?.addEventListener('close', () => {if(!dialog.open)settle(false);});

    function ask({title = 'Czy na pewno?', message = '',
                  approveLabel = 'Potwierdź'} = {}) {
      if (pending) return Promise.resolve(false);
      const fallback = () => window.GPBSDialogs?.confirm(String(message),String(title)) ?? Promise.resolve(false);
      if (!dialog || !cancel || !approve || !heading || !messageNode ||
          typeof dialog.showModal !== 'function') {
        return fallback();
      }
      heading.textContent = String(title);
      messageNode.textContent = String(message);
      approve.textContent = String(approveLabel);
      return new Promise(resolve => {
        pending = resolve;
        try {
          dialog.showModal();
          cancel.focus({preventScroll: true});
        } catch {
          pending = null;
          resolve(fallback());
        }
      });
    }
    return {ask};
  })();
  const pinInput = byId('workerPin');
  const subscreens = ['warehouseSelection','warehouseHome','stockScreen','operationScreen','inventoryScreen','routeReturnScreen','crewHome','crewRouteScreen','officeHome'];
  const warehouseRoles = new Set(['ADMIN','KIEROWNIK','KOORDYNATOR','MAGAZYNIER']);
  const roleLabels = {
    ADMIN:'Administrator', KIEROWNIK:'Kierownik', KOORDYNATOR:'Koordynator',
    MAGAZYNIER:'Magazynier', EKIPA:'Ekipa'
  };
  const state = {
    user:null, warehouse:null, subview:'', busy:false, stockBusy:false,
    stockPage:0, stockQuery:'', hasMore:false, stockSequence:0,
    inventoryNoticeSequence:0,
    inventory:{draft:null,maxLines:5000,publishingEnabled:false,summary:null,selectedPart:null,
      searchPage:0,searchQuery:'',searchMore:false,searchBusy:false,searchSequence:0,
      loadSequence:0,mutationBusy:false}
  };

  function view(which) {
    byId('loadingScreen').hidden = which !== 'loading';
    byId('loginScreen').hidden = which !== 'login';
    byId('sessionScreen').hidden = which !== 'session';
  }

  // Remember only the screen and warehouse, never a PIN or inventory data.
  // The server validates the signed session and live warehouse grants again
  // after every reload before any remembered screen is restored.
  const SCREEN_STORAGE_KEY='gpbs_pl_last_screen_v1';
  const REMEMBERED_SCREENS=new Set(['warehouseHome','operationScreen','inventoryScreen']);

  function rememberScreen(which) {
    try {
      if(!state.user || !state.warehouse ||
         !warehouseRoles.has(state.user.role) || !REMEMBERED_SCREENS.has(which))return;
      sessionStorage.setItem(SCREEN_STORAGE_KEY,JSON.stringify({
        userId:state.user.id,warehouseId:state.warehouse.id,screen:which
      }));
    }catch(error) {
      // Storage can be disabled by browser privacy settings. Navigation still works.
    }
  }

  function rememberedScreen(user,warehouses) {
    try {
      const raw=sessionStorage.getItem(SCREEN_STORAGE_KEY);
      if(!raw)return null;
      const saved=JSON.parse(raw);
      if(saved?.userId!==user.id || !REMEMBERED_SCREENS.has(saved.screen) ||
         !warehouses.some(w=>w.id===saved.warehouseId)) {
        sessionStorage.removeItem(SCREEN_STORAGE_KEY);
        return null;
      }
      return saved;
    }catch(error) {
      try{sessionStorage.removeItem(SCREEN_STORAGE_KEY);}catch{}
      return null;
    }
  }

  function forgetScreen() {
    try{sessionStorage.removeItem(SCREEN_STORAGE_KEY);}catch{}
  }

  function subview(which) {
    state.subview = which;
    for (const name of subscreens) byId(name).hidden = name !== which;
    rememberScreen(which);
  }

  function errorText(target, content) {
    target.textContent = content || '';
    target.hidden = !content;
  }

  function setWorking(working, button) {
    state.busy = working;
    button.disabled = working;
    if (working) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }

  async function request(method, path, body) {
    const response = await fetch(path, {
      method,
      credentials:'same-origin',
      cache:'no-store',
      headers:method === 'POST' ? {'Content-Type':'application/json'} : {},
      ...(body ? {body:JSON.stringify(body)} : {})
    });
    let data = null;
    try {data = await response.json();} catch {}
    if (!response.ok || !data?.ok) {
      const failure = new Error(data?.error || (response.status===429
        ? 'Zbyt wiele prób logowania. Spróbuj później.'
        : 'Nie udało się połączyć z serwerem.'));
      failure.status = response.status;
      throw failure;
    }
    return data;
  }

  function stopStockRequest() {
    state.stockSequence++;
    state.stockBusy=false;
    byId('stockSearchButton').disabled=false;
  }

  function stopInventorySearch() {
    state.inventory.searchSequence++;
    state.inventory.searchBusy=false;
    byId('inventorySearchButton').disabled=false;
  }

  // After a successful count, never leave the previous manual search results
  // on screen. Invalidate in-flight catalogue requests so they cannot reappear.
  function clearInventorySearchResults() {
    stopInventorySearch();
    state.inventory.searchQuery='';
    state.inventory.searchPage=0;
    state.inventory.searchMore=false;
    byId('inventoryQuery').value='';
    byId('inventoryResults').replaceChildren();
    byId('inventorySearchStatus').textContent='';
    byId('inventoryMoreButton').hidden=true;
  }

  function closeInventoryManualSearch() {
    clearInventorySearchResults();
    byId('inventoryManual').hidden=true;
  }

  function setInventoryNotice(knownItems, catalogItems) {
    const known=Number(knownItems);
    const total=Number(catalogItems);
    let title='';
    let description='';

    if(Number.isFinite(total) && total>0 && Number.isFinite(known)) {
      if(known===0) {
        title='Wymagana inwentaryzacja';
        description='Magazyn nie ma jeszcze ustalonych stanów części. '+
          'Przed rozpoczęciem normalnej pracy należy przeprowadzić pierwszą inwentaryzację.';
      } else if(known<total) {
        title='Nie wszystkie stany są ustalone';
        description='Zapisano stany dla '+known+' z '+total+
          ' części katalogowych. Pozostałe mają status „Nieustalony”.';
      }
    }

    for (const prefix of ['home','stock']) {
      byId(prefix+'InventoryNotice').hidden=!title;
      byId(prefix+'InventoryTitle').textContent=title;
      byId(prefix+'InventoryDetail').textContent=description;
    }
  }

  async function loadInventoryNotice() {
    if(!state.warehouse || !warehouseRoles.has(state.user?.role))return;
    const warehouseId=state.warehouse.id;
    const sequence=++state.inventoryNoticeSequence;
    try {
      const data=await request('GET','/api/pl/warehouse?warehouse='+
        encodeURIComponent(warehouseId)+'&view=summary');
      if(sequence!==state.inventoryNoticeSequence ||
        state.warehouse?.id!==warehouseId)return;
      setInventoryNotice(data.stock?.knownItems,data.stock?.catalogItems);
    } catch(error) {
      if(sequence!==state.inventoryNoticeSequence ||
        state.warehouse?.id!==warehouseId)return;
      if(error.status===401) {
        clearSession();
        if(window.GPBS_POLISH_EMBEDDED) {
          window.dispatchEvent(new Event('gpbs:polish-logout'));
          return;
        }
        view('login');
        errorText(byId('loginError'),'Sesja wygasła. Zaloguj się ponownie.');
      } else {
        // A transient metadata error must not be shown as missing stock.
        setInventoryNotice(null,null);
      }
    }
  }

  function clearSession() {
    resetRouteReturn();
    window.GPBSPlCrewRoutes?.clear();
    forgetScreen();
    window.GPBSPlInventory?.close();
    window.GPBSPlOperations?.close();
    state.user=null;
    state.warehouse=null;
    state.subview='';
    state.inventoryNoticeSequence++;
    state.inventory.loadSequence++;
    stopInventorySearch();
    state.inventory.draft=null;
    state.inventory.selectedPart=null;
    state.inventory.mutationBusy=false;
    byId('inventoryQuantityForm').hidden=true;
    byId('inventoryDraftLines').replaceChildren();
    setInventoryNotice(null,null);
    stopStockRequest();
    state.hasMore=false;
    byId('sessionTitle').textContent='—';
    byId('workerBadge').textContent='—';
    byId('workerRole').textContent='';
    byId('plCrewTitle').textContent='Ekipa';
    byId('plCrewPlannedAdmin').hidden=true;
    byId('warehouseName').closest('.session-compact-warehouse').hidden=false;
    byId('stockList').replaceChildren();
    pinInput.value='';
  }

  function renderWarehouseHeading() {
    if (!state.warehouse) return;
    byId('openRouteReturnButton').hidden=state.warehouse.id!=='PL-TYCHY'||state.user?.features?.pz===false;
    byId('warehouseName').textContent=state.warehouse.name;
    byId('warehouseCode').textContent=state.warehouse.id;
    byId('stockWarehouseCaption').textContent=state.warehouse.name+' · '+state.warehouse.id;
    byId('switchWarehouseButton').hidden=state.user.warehouses.length<2;
  }

  function selectWarehouse(warehouse) {
    window.GPBSPlInventory?.close();
    window.GPBSPlOperations?.close();
    if (!state.user || !warehouseRoles.has(state.user.role) ||
        !state.user.warehouses.some(w=>w.id===warehouse.id)) return;
    state.warehouse=state.user.warehouses.find(w=>w.id===warehouse.id);
    state.inventoryNoticeSequence++;
    state.inventory.loadSequence++;
    stopInventorySearch();
    state.inventory.draft=null;
    state.inventory.selectedPart=null;
    byId('inventoryQuantityForm').hidden=true;
    setInventoryNotice(null,null);
    stopStockRequest();
    state.stockQuery='';
    state.stockPage=0;
    byId('stockQuery').value='';
    renderWarehouseHeading();
    subview('warehouseHome');
    errorText(byId('sessionError'),'');
    loadInventoryNotice();
  }

  function showWarehousePicker() {
    window.GPBSPlInventory?.close();
    window.GPBSPlOperations?.close();
    state.warehouse=null;
    state.inventory.loadSequence++;
    stopInventorySearch();
    state.inventory.draft=null;
    state.inventory.selectedPart=null;
    byId('inventoryQuantityForm').hidden=true;
    state.inventoryNoticeSequence++;
    setInventoryNotice(null,null);
    stopStockRequest();
    const list=byId('warehousePicker');
    list.replaceChildren();
    byId('warehouseSelectionTitle').textContent=state.user.warehouses.length?'Wybierz magazyn':'Brak przypisanych magazynów';
    byId('warehouseSelectionInfo').textContent=state.user.warehouses.length
      ?'Wybierz magazyn, w którym pracujesz.'
      :'Zalogowano prawidłowo. Operacje magazynowe będą dostępne po nadaniu dostępu do magazynu.';
    for (const warehouse of state.user.warehouses) {
      const button=document.createElement('button');
      button.className='warehouse-item warehouse-option';
      button.type='button';
      const icon=document.createElement('span');
      icon.className='warehouse-symbol';
      icon.setAttribute('aria-hidden','true');
      icon.textContent='▣';
      const details=document.createElement('span');
      details.className='warehouse-details';
      const label=document.createElement('strong');
      label.textContent=warehouse.name;
      const subtitle=document.createElement('small');
      subtitle.textContent=warehouse.id;
      details.append(label,subtitle);
      const arrow=document.createElement('span');
      arrow.className='warehouse-arrow';
      arrow.setAttribute('aria-hidden','true');
      arrow.textContent='→';
      button.append(icon,details,arrow);
      button.addEventListener('click',()=>selectWarehouse(warehouse));
      list.append(button);
    }
    subview('warehouseSelection');
  }

  function renderSession(user) {
    const nickname=typeof user?.nickname==='string'?user.nickname.trim():'';
    const warehouses=Array.isArray(user?.warehouses)?user.warehouses.filter(w=>
      typeof w?.id==='string' && typeof w?.name==='string'
    ):[];
    const role=String(user?.role||'').toUpperCase();
    if(!nickname||!user?.id||!roleLabels[role]||!user.apps?.mobile||!user.markets?.PL)
      throw new Error('Brak dostępu do aplikacji mobilnej na rynku PL.');

    const firstLoad=!state.user;
    const saved=firstLoad && warehouseRoles.has(role)
      ?rememberedScreen(user,warehouses):null;
    const previous=state.user?.id===user.id&&state.user.role===role ?
      state.warehouse?.id:null;
    const previousSubview=state.subview;
    const keepWorkScreen=Boolean(previous &&
      (previousSubview==='inventoryScreen'||previousSubview==='operationScreen'||previousSubview==='routeReturnScreen') &&
      warehouses.some(w=>w.id===previous) && warehouseRoles.has(role));
    if(!keepWorkScreen) {
      stopStockRequest();
      state.inventory.loadSequence++;
      state.inventory.searchSequence++;
      state.inventory.draft=null;
    }
    state.user={...user,role,warehouses};
    byId('plCrewChangePin').hidden=role!=='EKIPA'||Boolean(user.markets?.FR);
    byId('sessionTitle').textContent=nickname;
    byId('workerRole').textContent=roleLabels[role];
    byId('plCrewPlannedAdmin').hidden=role!=='ADMIN';
    byId('warehouseName').closest('.session-compact-warehouse').hidden=role==='EKIPA'||!warehouses.length;
    byId('plCrewTitle').textContent='Ekipa '+
      String(user.displayCode||nickname).trim().toLocaleUpperCase('pl-PL');
    byId('workerBadge').textContent=nickname
      .replace(/[^A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż]/g,'')
      .slice(0,3).toLocaleUpperCase('pl')||'PL';

    if(role==='EKIPA') {
      state.warehouse=null;
      subview(previousSubview==='crewRouteScreen'?'crewRouteScreen':'crewHome');
      window.GPBSPlCrewRoutes?.refresh(state.user);
    } else if(warehouseRoles.has(role)) {
      const selected=warehouses.find(w=>w.id===previous) ||
        (saved?warehouses.find(w=>w.id===saved.warehouseId):null) ||
        (warehouses.length===1?warehouses[0]:null);
      if(selected) {
        state.warehouse=selected;
        renderWarehouseHeading();
        const destination=keepWorkScreen?previousSubview:
          (saved?.warehouseId===selected.id?saved.screen:'warehouseHome');
        subview(destination);
        loadInventoryNotice();
        // Reload the draft from D1; never reactivate the camera after refresh.
        if(firstLoad && destination==='inventoryScreen') {
          window.GPBSPlInventory?.open(selected);
          loadInventory();
        } else if(firstLoad && destination==='operationScreen') {
          window.GPBSPlOperations?.open(selected,user.id);
        }
      } else {
        showWarehousePicker();
      }
    }
    errorText(byId('sessionError'),'');
    view('session');
  }

  function renderPart(item) {
    const row=document.createElement('div');
    row.className='stock-row';
    const description=document.createElement('div');
    description.className='stock-description';
    const name=document.createElement('strong');
    name.textContent=String(item.stock_display_name||item.name||item.number||'Część');
    const number=document.createElement('span');
    number.textContent=String(item.number||'Brak numeru')+
      (item.sap?' · SAP '+item.sap:'');
    description.append(name,number);
    const qty=document.createElement('div');
    const known=item.quantity!==null && Number.isFinite(item.quantity);
    qty.className='stock-quantity '+(known?'':'stock-unknown');
    qty.textContent=known?String(item.quantity)+' szt.':'Nieustalony';
    row.append(description,qty);
    return row;
  }

  async function fetchStock({append=false}={}) {
    if (state.stockBusy || !state.warehouse || !warehouseRoles.has(state.user?.role)) return;
    state.stockBusy=true;
    const sequence=++state.stockSequence;
    const warehouseId=state.warehouse.id;
    const page=append?state.stockPage+1:0;
    const q=state.stockQuery;
    if(!append)byId('stockList').replaceChildren();
    byId('stockMoreButton').hidden=true;
    byId('stockSearchButton').disabled=true;
    byId('stockStatus').textContent='Pobieranie stanów…';
    try {
      const url='/api/pl/warehouse?warehouse='+encodeURIComponent(warehouseId)+
        '&stockDisplay=1&page='+page+'&q='+encodeURIComponent(q);
      const result=await request('GET',url);
      if (sequence!==state.stockSequence || state.warehouse?.id!==warehouseId) return;
      state.stockPage=page;
      state.hasMore=Boolean(result.stock?.hasMore);
      for (const item of result.stock?.items||[])
        byId('stockList').append(renderPart(item));
      const shown=byId('stockList').children.length;
      const totalKnown=Number(result.stock?.knownItems||0);
      const totalCatalog=Number(result.stock?.catalogItems||0);
      setInventoryNotice(totalKnown,totalCatalog);
      byId('stockStatus').textContent=shown
        ?'Wyświetlono: '+shown+' · Zapisany stan: '+totalKnown+' z '+totalCatalog+' części katalogowych'
        :'Brak pasujących części. Stan magazynu może być jeszcze nieustalony.';
      byId('stockMoreButton').hidden=!state.hasMore;
    }catch(error) {
      if(sequence!==state.stockSequence) return;
      if(error.status===401) {
        clearSession();
        if(window.GPBS_POLISH_EMBEDDED) {
          window.dispatchEvent(new Event('gpbs:polish-logout'));
          return;
        }
        view('login');
        errorText(byId('loginError'),'Sesja wygasła. Zaloguj się ponownie.');
      } else {
        byId('stockStatus').textContent=error.message;
        byId('stockMoreButton').hidden=!append;
      }
    }finally {
      if(sequence===state.stockSequence) {
        state.stockBusy=false;
        byId('stockSearchButton').disabled=false;
      }
    }
  }

  function openStock() {
    if (!state.warehouse || !warehouseRoles.has(state.user?.role)) return;
    state.stockPage=0;
    state.stockQuery='';
    byId('stockQuery').value='';
    subview('stockScreen');
    fetchStock();
  }


  function inventoryFeedback(text) {
    const el=byId('inventoryFeedback');
    el.textContent=text||'';
    el.hidden=!text;
  }

  function inventoryError(text) {
    errorText(byId('inventoryError'),text);
  }

  function inventoryPartLabel(line) {
    return String(line.name||line.number||line.partId||'Część');
  }

  function inventoryDraftLineButton(label,handler,{className='',ariaLabel=''}={}) {
    const button=document.createElement('button');
    button.type='button';
    button.className='inventory-inline-button'+(className?' '+className:'');
    button.textContent=label;
    if(ariaLabel)button.setAttribute('aria-label',ariaLabel);
    button.addEventListener('click',handler);
    return button;
  }

  function renderInventoryDraft(draft) {
    const inv=state.inventory;
    inv.draft=draft||{id:null,revision:0,lines:[],count:0};
    const lines=Array.isArray(inv.draft.lines)?inv.draft.lines:[];
    const list=byId('inventoryDraftLines');
    list.replaceChildren();
    byId('inventoryCounter').textContent='Zeskanowanych: '+lines.length;
    byId('inventoryDraftInfo').textContent=lines.length
      ?'Arkusz zapisany w D1. Zakończ po sprawdzeniu wszystkich policzonych pozycji.'
      :'Arkusz jest pusty. Wybierz część i wpisz policzoną ilość.';

    for(const line of lines) {
      const row=document.createElement('div');
      row.className='inventory-draft-row';
      // Single compact row: name and index on the left, quantity and controls
      // on the right. The index stays visible to distinguish similar parts.
      const desc=document.createElement('div');
      desc.className='inventory-draft-desc';
      const name=document.createElement('strong');
      name.className='inventory-draft-name';
      name.textContent=inventoryPartLabel(line);
      name.title=name.textContent;
      const nr=document.createElement('small');
      nr.className='inventory-draft-index';
      nr.textContent=String(line.number||line.partId);
      nr.title=nr.textContent;
      desc.append(name,nr);

      const controls=document.createElement('div');
      controls.className='inventory-draft-controls';
      const quantity=document.createElement('strong');
      quantity.className='inventory-draft-qty';
      quantity.textContent=String(line.quantity)+' szt.';
      const edit=inventoryDraftLineButton('Edytuj',()=>window.GPBSPlInventory?.showCount({
        id:line.partId,name:line.name,number:line.number,sap:line.sap
      },'set'));
      const remove=inventoryDraftLineButton('×',()=>confirmRemoveInventoryLine(line),{
        className:'inventory-delete-button',
        ariaLabel:'Usuń całkowicie z listy: '+inventoryPartLabel(line)
      });
      remove.title='Usuń pozycję';
      controls.append(quantity,edit,remove);
      row.append(desc,controls);
      list.append(row);
    }
    window.GPBSPlInventory?.setDraft(inv.draft);
    byId('inventoryCommitButton').disabled=
      !inv.publishingEnabled||inv.mutationBusy||lines.length===0;
  }

  function chooseInventoryPart(item) {
    if(state.inventory.mutationBusy)return;
    window.GPBSPlInventory?.showCount(item,'add');
  }

  function renderInventorySearchPart(part) {
    const button=document.createElement('button');
    button.type='button';
    button.className='inventory-search-item';
    const text=document.createElement('span');
    text.className='inventory-search-label';
    const name=document.createElement('strong');
    name.textContent=inventoryPartLabel(part);
    const sub=document.createElement('small');
    sub.textContent=String(part.number||part.id)+(part.sap?' · SAP '+part.sap:'');
    text.append(name,sub);
    const badge=document.createElement('span');
    badge.className='inventory-search-badge';
    badge.textContent='Dodaj →';
    button.append(text,badge);
    button.addEventListener('click',()=>chooseInventoryPart(part));
    return button;
  }

  async function fetchInventoryParts({append=false}={}) {
    const inv=state.inventory;
    if(inv.searchBusy||!state.warehouse)return;
    inv.searchBusy=true;
    const sequence=++inv.searchSequence;
    const warehouseId=state.warehouse.id;
    const page=append?inv.searchPage+1:0;
    if(!append)byId('inventoryResults').replaceChildren();
    byId('inventorySearchButton').disabled=true;
    byId('inventorySearchStatus').textContent='Wyszukiwanie części…';
    byId('inventoryMoreButton').hidden=true;
    try {
      const url='/api/pl/warehouse?warehouse='+encodeURIComponent(warehouseId)+
        '&q='+encodeURIComponent(inv.searchQuery)+'&page='+page;
      const result=await request('GET',url);
      if(sequence!==inv.searchSequence||state.warehouse?.id!==warehouseId)return;
      inv.searchPage=page;
      inv.searchMore=Boolean(result.stock?.hasMore);
      for(const part of result.stock?.items||[])
        byId('inventoryResults').append(renderInventorySearchPart(part));
      byId('inventorySearchStatus').textContent=byId('inventoryResults').children.length
        ?'Wybierz część z listy, aby wpisać ilość.'
        :'Nie znaleziono części w katalogu.';
      byId('inventoryMoreButton').hidden=!inv.searchMore;
    }catch(error) {
      if(sequence===inv.searchSequence) {
        byId('inventorySearchStatus').textContent=error.message;
        byId('inventoryMoreButton').hidden=true;
      }
    }finally{
      if(sequence===inv.searchSequence){
        inv.searchBusy=false;
        byId('inventorySearchButton').disabled=false;
      }
    }
  }

  async function loadInventory() {
    const inv=state.inventory;
    if(!state.warehouse)return;
    const warehouseId=state.warehouse.id;
    const sequence=++inv.loadSequence;
    stopInventorySearch();
    inventoryError('');
    inventoryFeedback('');
    inv.selectedPart=null;
    byId('inventoryQuantityForm').hidden=true;
    byId('inventoryWarehouseCaption').textContent=state.warehouse.name+
      ' · '+warehouseId;
    byId('inventoryDraftInfo').textContent='Pobieranie arkusza…';
    byId('inventoryCommitButton').disabled=true;
    try {
      const response=await request('GET','/api/pl/inventory?warehouse='+
        encodeURIComponent(warehouseId));
      if(sequence!==inv.loadSequence||state.warehouse?.id!==warehouseId)return;
      inv.maxLines=response.maxLines||5000;
      inv.summary=response.summary||null;
      inv.publishingEnabled=Boolean(response.publishingEnabled);
      renderInventoryDraft(response.draft);
      if(byId('inventoryManual').hidden)clearInventorySearchResults();
    }catch(error) {
      if(sequence!==inv.loadSequence)return;
      inv.draft=null;
      inv.summary=null;
      inv.publishingEnabled=false;
      byId('inventoryDraftInfo').textContent='Nie można wczytać arkusza.';
      byId('inventoryCounter').textContent='Zeskanowanych: —';
      byId('inventoryCommitButton').disabled=true;
      byId('inventoryResults').replaceChildren();
      inventoryError(error.message);
    }
  }

  function openInventory() {
    if(!state.warehouse||!warehouseRoles.has(state.user?.role))return;
    subview('inventoryScreen');
    window.GPBSPlInventory?.open(state.warehouse);
    loadInventory();
  }

  async function inventoryMutation(action,partId,quantity) {
    const inv=state.inventory;
    if(inv.mutationBusy||!state.warehouse||!inv.draft)return;
    inv.mutationBusy=true;
    const warehouseId=state.warehouse.id;
    byId('inventorySavePart').disabled=true;
    byId('inventoryCommitButton').disabled=true;
    inventoryError('');
    inventoryFeedback('');
    try {
      const data=await request('POST','/api/pl/inventory',{
        action,warehouseId,partId,...(action==='save'?{quantity}:{})
      });
      if(state.warehouse?.id!==warehouseId)return;
      renderInventoryDraft(data.draft);
      inv.selectedPart=null;
      byId('inventoryQuantityForm').hidden=true;
      // Return to the counted-parts screen after a successful manual save.
      closeInventoryManualSearch();
    }catch(error){
      inventoryError(error.message);
    }finally{
      inv.mutationBusy=false;
      byId('inventorySavePart').disabled=false;
      if(inv.draft)renderInventoryDraft(inv.draft);
    }
  }

  function saveInventoryPart(event) {
    event.preventDefault();
    const inv=state.inventory;
    if(inv.mutationBusy||!inv.selectedPart)return;
    const value=byId('inventoryQuantity').value.trim();
    if(!/^\d{1,6}$/.test(value)||Number(value)>100000){
      inventoryError('Wpisz policzoną liczbę sztuk od 0 do 100000.');
      return;
    }
    inventoryMutation('save',inv.selectedPart.id,Number(value));
  }

  async function confirmRemoveInventoryLine(line) {
    const inv=state.inventory;
    if(inv.mutationBusy||state.subview!=='inventoryScreen'||!state.warehouse)return;
    const warehouseId=state.warehouse.id;
    const draftId=inv.draft?.id;
    const accepted=await window.GPBSPlConfirm.ask({
      title:'Usunąć część z listy?',
      message:'Czy na pewno chcesz całkowicie usunąć „'+
        inventoryPartLabel(line)+'” z bieżącej inwentaryzacji?',
      approveLabel:'Tak, usuń'
    });
    if(!accepted||inv.mutationBusy||state.subview!=='inventoryScreen'||
       state.warehouse?.id!==warehouseId||inv.draft?.id!==draftId||
       !inv.draft?.lines?.some(item=>item.partId===line.partId))return;
    removeInventoryLine(line.partId);
  }

  function removeInventoryLine(partId) {
    if(state.inventory.mutationBusy)return;
    inventoryMutation('remove',partId);
  }

  function confirmInventoryCommit(count) {
    const dialog=byId('inventoryConfirmDialog');
    byId('inventoryConfirmText').textContent=
      'Magazyn: '+String(state.warehouse?.name||'')+'. '+
      'Policzone pozycje: '+count+'. '+
      'Po potwierdzeniu stany magazynowe zostaną trwale zapisane '+
      'w bazie danych, a wynik inwentaryzacji w historii inwentaryzacji.';
    return new Promise(resolve=>{
      if(dialog.open)dialog.close();
      const yes=byId('inventoryConfirmApprove');
      const no=byId('inventoryConfirmCancel');
      const finish=answer=>{
        yes.removeEventListener('click',onYes);
        no.removeEventListener('click',onNo);
        dialog.removeEventListener('cancel',onEscape);
        dialog.removeEventListener('close',onClose);
        if(dialog.open)dialog.close();
        resolve(answer);
      };
      const onYes=()=>finish(true);
      const onNo=()=>finish(false);
      const onEscape=e=>{e.preventDefault();finish(false);};
      const onClose=()=>finish(false);
      yes.addEventListener('click',onYes);
      no.addEventListener('click',onNo);
      dialog.addEventListener('cancel',onEscape);
      dialog.addEventListener('close',onClose);
      dialog.showModal();
    });
  }

  async function commitInventory() {
    const inv=state.inventory;
    const draft=inv.draft;
    if(inv.mutationBusy||!inv.publishingEnabled||!draft?.id||!draft.count||
       !state.warehouse)return;
    const warehouseId=state.warehouse.id;
    let latest;
    try {
      latest=await request('GET','/api/pl/inventory?warehouse='+encodeURIComponent(warehouseId));
    }catch(error){
      inventoryError('Nie można sprawdzić inwentaryzacji przed zatwierdzeniem: '+error.message);
      return;
    }
    if(state.warehouse?.id!==warehouseId)return;
    if(latest.draft?.id!==draft.id ||
       Number(latest.draft?.revision)!==Number(draft.revision)){
      renderInventoryDraft(latest.draft);
      inventoryError('Arkusz zmienił się w międzyczasie. Sprawdź aktualne ilości i spróbuj ponownie.');
      return;
    }
    if(!await confirmInventoryCommit(draft.count))return;
    if(state.warehouse?.id!==warehouseId)return;
    inv.mutationBusy=true;
    byId('inventoryCommitButton').disabled=true;
    inventoryError('');
    inventoryFeedback('');
    try {
      const result=await request('POST','/api/pl/inventory',{
        action:'commit',warehouseId,
        inventoryId:draft.id,revision:draft.revision,confirm:true
      });
      if(state.warehouse?.id!==warehouseId)return;
      const count=result.committedLines||draft.count;
      // Re-read server state, never invent updated quantities client-side.
      await loadInventory();
      loadInventoryNotice();
      inventoryFeedback('Inwentaryzacja zakończona. Zapisano '+count+
        ' policzonych pozycji do stanów magazynowych. Historia zmian jest zachowana.');
    }catch(error){
      inventoryError(error.message);
      // A conflict requires fresh data before trying again.
      if(error.status===409)loadInventory();
    }finally{
      inv.mutationBusy=false;
      if(inv.draft)renderInventoryDraft(inv.draft);
    }
  }

  async function refreshSession() {
    try {
      const result=await request('GET','/api/pl/auth');
      renderSession(result.user);
    }catch(error) {
      if(error.status===401 || !state.user) {
        clearSession();
        if(window.GPBS_POLISH_EMBEDDED && error.status===401) {
          window.dispatchEvent(new Event('gpbs:polish-logout'));
          return;
        }
        view('login');
        errorText(byId('loginError'),error.status===401?'':(
          error.status?error.message:'Brak połączenia. Logowanie wymaga internetu.'));
      }else{
        errorText(byId('sessionError'),'Nie można sprawdzić sesji: '+error.message);
      }
    }
  }

  async function login(event) {
    event.preventDefault();
    if(state.busy)return;
    errorText(byId('loginError'),'');
    const pin=pinInput.value.trim();
    if(!/^\d{4}$/.test(pin)) {
      errorText(byId('loginError'),'Wpisz czterocyfrowy PIN.');
      return;
    }

    setWorking(true,byId('loginButton'));
    const buttonLabel=byId('loginButton').firstChild;
    buttonLabel.textContent='Logowanie… ';
    pinInput.value='';
    try {
      const result=await request('POST','/api/pl/auth',{action:'login',pin});
      renderSession(result.user);
    }catch(error) {
      errorText(byId('loginError'),error.message);
    }finally{
      setWorking(false,byId('loginButton'));
      buttonLabel.textContent='Zaloguj ';
    }
  }

  async function logout() {
    if(state.busy)return;
    const approved=await window.GPBSPlConfirm.ask({
      title:'Czy na pewno chcesz się wylogować?',
      message:'Po potwierdzeniu wrócisz do ekranu logowania.',
      approveLabel:'Tak, wyloguj'
    });
    if(!approved||state.busy||!state.user)return;
    setWorking(true,byId('logoutButton'));
    errorText(byId('sessionError'),'');
    try {
      await request('POST','/api/pl/auth',{action:'logout'});
      clearSession();
      errorText(byId('loginError'),'');
      if(window.GPBS_POLISH_EMBEDDED) {
        window.dispatchEvent(new Event('gpbs:polish-logout'));
      } else {
        view('login');
      }
    }catch(error) {
      errorText(byId('sessionError'),'Nie udało się wylogować: '+error.message);
    }finally{
      setWorking(false,byId('logoutButton'));
    }
  }

  const pinDialog=byId('plCrewPinDialog'),pinForm=byId('plCrewPinForm');
  byId('plCrewChangePin').addEventListener('click',()=>{
    if(state.user?.role!=='EKIPA'||!state.user.markets?.PL||state.user.markets?.FR)return;
    pinForm.reset();errorText(byId('plCrewPinError'),'');pinDialog.showModal();
  });
  byId('plCrewPinCancel').addEventListener('click',()=>pinDialog.close());
  pinDialog.addEventListener('close',()=>pinForm.reset());
  pinForm.addEventListener('submit',async event=>{
    event.preventDefault();if(state.busy)return;
    const button=pinForm.querySelector('button[type="submit"]');
    setWorking(true,button);errorText(byId('plCrewPinError'),'');
    try{
      await request('POST','/api/pl/crew-pin',Object.fromEntries(new FormData(pinForm)));
      pinDialog.close();clearSession();
      if(window.GPBS_POLISH_EMBEDDED)window.dispatchEvent(new Event('gpbs:polish-logout'));
      else view('login');
      window.alert('PIN zmieniony. Zaloguj się nowym PIN-em.');
    }catch(error){errorText(byId('plCrewPinError'),error.message);}
    finally{setWorking(false,button);}
  });
  byId('loginForm').addEventListener('submit',login);
  byId('logoutButton').addEventListener('click',logout);
  byId('switchWarehouseButton').addEventListener('click',showWarehousePicker);
  byId('plCrewRoutesButton').addEventListener('click',()=>{
    if(state.user?.role!=='EKIPA')return;
    window.GPBSPlCrewRoutes?.openHistory(state.user,
      ()=>subview('crewRouteScreen'),()=>subview('crewHome'));
  });
  byId('plCrewActiveRoutes').addEventListener('click',event=>{
    const button=event.target.closest('button[data-active-route-id]');
    if(state.user?.role!=='EKIPA'||!button)return;
    window.GPBSPlCrewRoutes?.openAction(state.user,
      ()=>subview('crewRouteScreen'),()=>subview('crewHome'),button.dataset.activeRouteId);
  });
  byId('openInventoryButton').addEventListener('click',openInventory);
  let routeReturnDetail=null,routeReturnPending=null,routeReturnBusy=false,routeReturnSequence=0,routeReturnRoutes=[];
  function routeReturnMessage(message='',failure=false){
    const node=byId('routeReturnStatus');node.textContent=message;node.hidden=!message;
    node.classList.toggle('is-error',failure);
  }
  function resetRouteReturn(){
    routeReturnSequence++;
    routeReturnDetail=null;routeReturnPending=null;routeReturnBusy=false;routeReturnRoutes=[];
    byId('routeReturnForm').hidden=true;byId('routeReturnLines').replaceChildren();
    byId('routeReturnScreen').classList.remove('has-return-detail');
    byId('routeReturnTitle').textContent='Zwrot z trasy – Tychy';
    byId('routeReturnChoices').replaceChildren();byId('routeReturnNumber').value='';
    byId('routeReturnComment').value='';routeReturnMessage();
    byId('routeReturnSave').disabled=false;
    for(const el of byId('routeReturnSearch').querySelectorAll('input,button'))el.disabled=false;
  }
  function routeReturnElement(tag,cls='',value=''){
    const node=document.createElement(tag);if(cls)node.className=cls;if(value!=='')node.textContent=String(value);return node;
  }
  function routeReturnStepper(field,value,label){
    const group=routeReturnElement('div','tychy-return-stepper');
    const input=routeReturnElement('input');input.type='hidden';input.dataset.field=field;input.value=String(value);
    const minus=routeReturnElement('button','tychy-return-step','−'),plus=routeReturnElement('button','tychy-return-step','+');
    minus.type=plus.type='button';minus.setAttribute('aria-label','Zmniejsz '+label);plus.setAttribute('aria-label','Zwiększ '+label);
    const display=routeReturnElement('span','tychy-return-value',value);display.setAttribute('aria-live','polite');
    group.append(minus,display,plus,input);
    return {group,input,minus,plus,display};
  }
  function routeReturnDateMeta(value){
    const d=new Date(String(value)+'T00:00:00Z');
    if(!Number.isFinite(d.getTime()))return {week:'—',date:String(value||'—')};
    const th=new Date(d);th.setUTCDate(th.getUTCDate()+4-(th.getUTCDay()||7));
    const week=Math.ceil(((th-new Date(Date.UTC(th.getUTCFullYear(),0,1)))/86400000+1)/7);
    return {week:String(week).padStart(2,'0'),date:String(d.getUTCDate()).padStart(2,'0')+'.'+String(d.getUTCMonth()+1).padStart(2,'0')+'.'+d.getUTCFullYear()};
  }
  function showRouteReturnDetail(data){
    routeReturnDetail=data;routeReturnPending=null;
    const container=byId('routeReturnLines');container.replaceChildren();
    byId('routeReturnScreen').classList.add('has-return-detail');
    byId('routeReturnTitle').textContent='Zwrot z '+data.route.routeNumber+' · Ekipa '+(data.route.crewSymbol||'—');
    const meta=routeReturnDateMeta(data.route.routeDate);
    byId('routeReturnWeek').textContent='Tydzień: '+meta.week;
    byId('routeReturnDate').textContent='Data: '+meta.date;
    byId('routeReturnComment').value='';
    let available=0;
    for(const line of data.lines){
      const row=routeReturnElement('section','tychy-return-line');
      row.dataset.position=String(line.position);
      const head=routeReturnElement('div','tychy-return-line-head');
      head.append(routeReturnElement('strong','',line.partName||line.partCode||'Część'),routeReturnElement('span','tychy-return-expected',line.remaining+' szt.'));
      row.append(head);
      if(line.remaining<=0){
        row.append(routeReturnElement('span','tychy-return-done','Przyjęto: '+(line.receivedOk+line.receivedNok)+' szt.'));
        container.append(row);continue;
      }
      available++;
      const total=routeReturnStepper('total',line.remaining,'ilość przyjętą');
      const nok=routeReturnStepper('nok',0,'ilość NOK');
      const options=routeReturnElement('div','tychy-return-options');
      const makeRadio=(label,cls)=>{
        const wrap=routeReturnElement('label','tychy-return-radio '+cls);
        const input=routeReturnElement('input');input.type='radio';input.name='return-condition-'+line.position;input.value=label;
        wrap.append(input,routeReturnElement('span','',label));options.append(wrap);return input;
      };
      const okRadio=makeRadio('OK','is-ok'),nokRadio=makeRadio('NOK','is-nok');okRadio.checked=true;
      const controls=routeReturnElement('div','tychy-return-main-controls');controls.append(total.group,options);
      const split=routeReturnElement('div','tychy-return-split');split.hidden=true;
      const okLabel=routeReturnElement('span','tychy-return-ok','OK: '+line.remaining);
      const nokSide=routeReturnElement('div','tychy-return-nok-side');nokSide.append(routeReturnElement('span','','NOK:'),nok.group);split.append(okLabel,nokSide);
      function calc(){
        const t=Number(total.input.value);
        let n=Math.max(0,Math.min(t,Number(nok.input.value)));
        if(!nokRadio.checked)n=0;
        if(!t){okRadio.checked=true;n=0;}
        nok.input.value=String(n);
        total.display.textContent=String(t);nok.display.textContent=String(n);
        split.hidden=!nokRadio.checked;okLabel.textContent='OK: '+(t-n);
        row.classList.toggle('has-difference',t!==line.remaining);
      }
      function changeTotal(delta){
        total.input.value=String(Math.max(0,Math.min(100000,Number(total.input.value)+delta)));calc();
      }
      function changeNok(delta){
        nok.input.value=String(Math.max(0,Math.min(Number(total.input.value),Number(nok.input.value)+delta)));calc();
      }
      total.minus.addEventListener('click',()=>changeTotal(-1));total.plus.addEventListener('click',()=>changeTotal(1));
      nok.minus.addEventListener('click',()=>changeNok(-1));nok.plus.addEventListener('click',()=>changeNok(1));
      okRadio.addEventListener('change',calc);
      nokRadio.addEventListener('change',()=>{if(nokRadio.checked)nok.input.value=String(Math.min(1,Number(total.input.value)));calc();});
      row.append(controls,split);container.append(row);calc();
    }
    byId('routeReturnForm').hidden=false;byId('routeReturnSave').disabled=!available;
    byId('routeReturnComment').hidden=!available;
    if(!available)routeReturnMessage('Nie ma kolejnych zgłoszonych części do przyjęcia.');
  }
  async function loadRouteReturn(id){
    if(routeReturnBusy||routeReturnPending||state.warehouse?.id!=='PL-TYCHY')return;
    const seq=++routeReturnSequence;
    routeReturnMessage('Pobieranie trasy…');
    byId('routeReturnForm').hidden=true;
    routeReturnDetail=null;routeReturnPending=null;
    try{
      const data=await request('GET','/api/pl/session?warehouse=PL-TYCHY&view=route-return&routeId='+encodeURIComponent(id));
      if(seq!==routeReturnSequence||state.subview!=='routeReturnScreen')return;
      routeReturnMessage();showRouteReturnDetail(data);
    }catch(e){if(seq===routeReturnSequence)routeReturnMessage(e.message,true);}
  }
  byId('openRouteReturnButton').addEventListener('click',()=>{
    if(state.warehouse?.id!=='PL-TYCHY'||state.user?.features?.pz===false)return;
    resetRouteReturn();subview('routeReturnScreen');loadPendingRouteReturns();
  });
  byId('backFromRouteReturnButton').addEventListener('click',()=>{
    if(routeReturnBusy)return;
    if(routeReturnPending){routeReturnMessage('Najpierw ponów zapis tego przyjęcia.',true);return;}
    resetRouteReturn();subview('warehouseHome');
  });
  function renderPendingRouteReturns(){
    const number=byId('routeReturnNumber').value.trim().toUpperCase();
    const choices=byId('routeReturnChoices');choices.replaceChildren();
    const routes=routeReturnRoutes.filter(r=>String(r.routeNumber||'').toUpperCase().includes(number));
    for(const r of routes){
      const b=routeReturnElement('button','btn btn-outline tychy-return-choice');b.type='button';
      b.append(routeReturnElement('strong','',r.routeNumber),routeReturnElement('small','','Ekipa '+r.crewSymbol+' · '+r.routeDate));
      b.addEventListener('click',()=>loadRouteReturn(r.id));choices.append(b);
    }
    if(!routes.length)choices.append(routeReturnElement('p','tychy-return-empty',number?'Brak pasujących tras.':'Brak tras oczekujących na zwrot do Tychów.'));
  }
  async function loadPendingRouteReturns(successMessage=''){
    const seq=++routeReturnSequence;
    const search=byId('routeReturnSearch');
    for(const el of search.querySelectorAll('input,button'))el.disabled=true;
    routeReturnMessage('Pobieranie tras do zwrotu…');
    try{
      const data=await request('GET','/api/pl/session?warehouse=PL-TYCHY&view=route-return');
      if(seq!==routeReturnSequence||state.subview!=='routeReturnScreen')return;
      routeReturnRoutes=data.routes;
      renderPendingRouteReturns();routeReturnMessage(successMessage);
    }catch(e){if(seq===routeReturnSequence){routeReturnMessage((successMessage?successMessage+' ':'')+e.message,true);}}
    finally{if(seq===routeReturnSequence)for(const el of search.querySelectorAll('input,button'))el.disabled=false;}
  }
  byId('routeReturnNumber').addEventListener('input',event=>{
    const input=event.currentTarget;
    const value=input.value.toUpperCase();
    if(value!==input.value){
      const start=input.selectionStart,end=input.selectionEnd;
      input.value=value;
      if(start!==null&&end!==null)input.setSelectionRange(start,end);
    }
    if(!routeReturnBusy&&!routeReturnPending){
      ++routeReturnSequence;
      byId('routeReturnForm').hidden=true;routeReturnDetail=null;
      routeReturnMessage();renderPendingRouteReturns();
    }
  });
  byId('routeReturnSearch').addEventListener('submit',event=>{
    event.preventDefault();
    if(routeReturnBusy||routeReturnPending||state.warehouse?.id!=='PL-TYCHY')return;
    ++routeReturnSequence;
    byId('routeReturnNumber').value=byId('routeReturnNumber').value.trim().toUpperCase();
    byId('routeReturnForm').hidden=true;routeReturnDetail=null;
    routeReturnMessage();renderPendingRouteReturns();
  });
  function lockRouteReturn(locked){
    for(const el of byId('routeReturnForm').querySelectorAll('input,select,textarea,button:not([type=submit])'))el.disabled=locked||Boolean(el.dataset.field==='partId'&&routeReturnDetail?.lines.find(l=>String(l.position)===el.closest('[data-position]')?.dataset.position)?.partId);
    for(const el of byId('routeReturnSearch').querySelectorAll('input,button'))el.disabled=locked;
    for(const el of byId('routeReturnChoices').querySelectorAll('button'))el.disabled=locked;
  }
  byId('routeReturnForm').addEventListener('submit',async event=>{
    event.preventDefault();
    if(routeReturnBusy||!routeReturnDetail||state.warehouse?.id!=='PL-TYCHY')return;
    if(!routeReturnPending){
      const lines=[];
      for(const row of byId('routeReturnLines').querySelectorAll('[data-position]')){
        const total=row.querySelector('[data-field=total]'),nok=row.querySelector('[data-field=nok]');
        if(!total)continue;
        const t=Number(total.value),n=Number(nok.value);
        if(!Number.isSafeInteger(t)||!Number.isSafeInteger(n)||t<0||n<0||n>t||t>100000){routeReturnMessage('Sprawdź ilość i stan NOK.',true);return;}
        if(t)lines.push({position:Number(row.dataset.position),ok:t-n,nok:n});
      }
      if(!lines.length){routeReturnMessage('Nie przyjęto żadnych części.',true);return;}
      const comment=byId('routeReturnComment').value.trim();
      const different=routeReturnDetail.lines.some(l=>l.remaining>0&&(lines.find(x=>x.position===Number(l.position))?.ok||0)+(lines.find(x=>x.position===Number(l.position))?.nok||0)!==l.remaining);
      if((different||lines.some(x=>x.nok>0))&&!comment){routeReturnMessage('Dodaj komentarz do NOK lub różnicy ilości.',true);return;}
      const detail=routeReturnDetail,sequence=routeReturnSequence;
      routeReturnBusy=true;lockRouteReturn(true);byId('routeReturnSave').disabled=true;
      let approved=false;
      try{
        approved=await window.GPBSPlConfirm.ask({
          title:'Zatwierdzić przyjęcie?',
          message:'Trasa: '+detail.route.routeNumber+'\nOK: '+lines.reduce((n,x)=>n+x.ok,0)+' szt. · NOK: '+lines.reduce((n,x)=>n+x.nok,0)+' szt.',
          approveLabel:'Zatwierdź'
        });
      }finally{
        routeReturnBusy=false;lockRouteReturn(false);byId('routeReturnSave').disabled=false;
      }
      if(!approved||routeReturnDetail!==detail||routeReturnSequence!==sequence||state.subview!=='routeReturnScreen'||state.warehouse?.id!=='PL-TYCHY')return;
      routeReturnPending={action:'routeReturn',warehouseId:'PL-TYCHY',id:'PL-SES-'+crypto.randomUUID(),routeId:routeReturnDetail.route.id,revision:Number(routeReturnDetail.route.revision),lines,comment};
    }
    routeReturnBusy=true;lockRouteReturn(true);byId('routeReturnSave').disabled=true;routeReturnMessage('Zapisywanie PZ…');
    try{
      const data=await request('POST','/api/pl/session',routeReturnPending);
      const number=routeReturnDetail.route.routeNumber;
      resetRouteReturn();
      await loadPendingRouteReturns('Zapisano PZ – trasa '+number+'. '+data.pzItems+' pozycji. Stany OK / NOK zaktualizowane.');
      document.dispatchEvent(new Event('gpbs-pl-operation-committed'));
    }catch(e){
      if([400,403,404,409].includes(e.status)){routeReturnPending=null;lockRouteReturn(false);}
      routeReturnMessage(e.message+(routeReturnPending?' Ponów ten sam zapis – bez podwójnego naliczenia.':''),true);
    }finally{
      routeReturnBusy=false;byId('routeReturnSave').disabled=false;
      if(!routeReturnPending)lockRouteReturn(false);
    }
  });
  function openOperation() {
    if(!state.warehouse||!state.user||!warehouseRoles.has(state.user.role))return;
    window.GPBSPlInventory?.close();
    subview('operationScreen');
    window.GPBSPlOperations?.open(state.warehouse,state.user.id);
  }
  byId('openReceiptButton').addEventListener('click',openOperation);
  byId('backFromOperationButton').addEventListener('click',()=>{
    if(window.GPBSPlOperations?.backToMenu())return;
    window.GPBSPlOperations?.close();
    subview('warehouseHome');
    loadInventoryNotice();
  });
  document.addEventListener('gpbs-pl-operation-committed',loadInventoryNotice);
  byId('backFromInventoryButton').addEventListener('click',()=>{
    window.GPBSPlInventory?.close();
    state.inventory.loadSequence++;
    closeInventoryManualSearch();
    state.inventory.selectedPart=null;
    byId('inventoryQuantityForm').hidden=true;
    subview('warehouseHome');
  });
  document.addEventListener('gpbs-pl-inventory-manual-open',()=>{
    if(state.subview!=='inventoryScreen'||!state.warehouse||
       byId('inventoryManual').hidden)return;
    clearInventorySearchResults();
    fetchInventoryParts(); // empty search = full active parts catalogue, page 1
  });
  byId('inventorySearchBack').addEventListener('click',()=>{
    closeInventoryManualSearch();
  });
  byId('inventorySearchForm').addEventListener('submit',event=>{
    event.preventDefault();
    if(state.inventory.searchBusy)return;
    state.inventory.searchQuery=byId('inventoryQuery').value.trim().slice(0,80);
    state.inventory.selectedPart=null;
    byId('inventoryQuantityForm').hidden=true;
    fetchInventoryParts();
  });
  byId('inventoryMoreButton').addEventListener('click',()=>{
    fetchInventoryParts({append:true});
  });
  byId('inventoryQuantityForm').addEventListener('submit',saveInventoryPart);
  byId('inventoryCancelPart').addEventListener('click',()=>{
    state.inventory.selectedPart=null;
    byId('inventoryQuantityForm').hidden=true;
  });
  byId('inventoryCommitButton').addEventListener('click',commitInventory);
  document.addEventListener('gpbs-pl-inventory-updated',event=>{
    const draft=event.detail?.draft;
    if(!draft||state.subview!=='inventoryScreen')return;
    renderInventoryDraft(draft);
    // Newly scanned/added parts are first: reveal that row even after
    // scrolling through hundreds of existing positions.
    if(event.detail?.mode==='add')byId('inventoryDraftLines').scrollTop=0;
    // No extra "Dodano X szt." summary: the counted row is the confirmation.
    // Both scanned and manually selected parts return to the main count list.
    inventoryFeedback('');
    inventoryError('');
    closeInventoryManualSearch();
  });

  byId('backFromStockButton').addEventListener('click',()=>{
    stopStockRequest();
    subview('warehouseHome');
  });
  byId('stockSearchForm').addEventListener('submit',event=>{
    event.preventDefault();
    if(state.stockBusy)return;
    state.stockQuery=byId('stockQuery').value.trim().slice(0,80);
    fetchStock();
  });
  byId('stockMoreButton').addEventListener('click',()=>fetchStock({append:true}));
  pinInput.addEventListener('input',()=>{
    const clean=pinInput.value.replace(/\D/g,'').slice(0,4);
    if(clean!==pinInput.value)pinInput.value=clean;
    if(!byId('loginError').hidden)errorText(byId('loginError'),'');
  });
  window.addEventListener('pageshow',event=>{
    if(event.persisted)refreshSession();
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'&&state.user&&!state.busy)
      refreshSession();
  });

  refreshSession();
})();
