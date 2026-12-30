// GPBS Storage PL — one simple in-memory/tab-session PZ+WZ draft.
// Uses logged-in worker session; no PIN ever sent or stored here.
(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const camera=()=>window.GPBSInventoryCamera;
  const state={warehouse:null,userId:'',direction:'PZ',stage:'details',pz:new Map(),wz:new Map(),
    comments:{PZ:'',WZ:''},
    ready:false,part:null,editing:null,pending:null,busy:false,searchSeq:0,scanSeq:0,
    scanning:false,stopPromise:null,searchPage:0,hasMore:false,photoPreviewUrl:null};
  const MAX_QUANTITY=100000;
  const LIVE_SEARCH_DELAY=350;
  let searchTimer=null;
  const upperName=value=>String(value||'').trim().replace(/\s+/g,' ').toLocaleUpperCase('pl-PL');
  const upperPlate=value=>String(value||'').trim().replace(/\s+/g,' ').toUpperCase();
  const validPlate=value=>/^[A-Z0-9][A-Z0-9 -]{1,19}$/.test(value) && /[A-Z0-9]$/.test(value);


  const recipient=el('operationRecipient'),crew=el('operationCrew'),party=el('operationCounterparty');
  function showRecipient(){
    const tychy=state.warehouse?.id==='PL-TYCHY';
    const kind=tychy?recipient.value:'';
    recipient.hidden=!tychy;
    recipient.required=tychy;
    crew.hidden=kind!=='CREW';
    crew.required=!crew.hidden;
    party.hidden=tychy&&!['PENDING','SUPPLIER'].includes(kind);
    party.required=!party.hidden;
    el('operationPartyLabel').hidden=party.hidden;
    el('operationPartyLabel').textContent=kind==='PENDING'?'Symbol ekipy':kind==='SUPPLIER'?'Dostawca':'Ekipa lub dostawca';
    party.placeholder=kind==='PENDING'?'Wpisz symbol ekipy':kind==='SUPPLIER'?'Wpisz nazwę dostawcy':'Wpisz symbol ekipy lub nazwę dostawcy';
    if(kind==='INPOST')party.value='INPOST';
    if(kind==='CREW')crew.value=party.value;
  }
  recipient.addEventListener('change',()=>{
    party.value='';crew.value='';showRecipient();saveDraft();
  });
  crew.addEventListener('change',()=>{party.value=crew.value;saveDraft();});

  function key(){
    return 'gpbs_pl_session_draft_v1_'+state.userId+'_'+state.warehouse?.id;
  }
  function lines(which){
    return [...(which==='PZ'?state.pz:state.wz).values()];
  }
  const lineKey=(id,nok)=>id+'|'+(nok?'NOK':'OK');
  function saveDraft(){
    if(!state.warehouse||!state.userId)return;
    try{
      sessionStorage.setItem(key(),JSON.stringify({
        recipient:recipient.value,counterparty:upperName(el('operationCounterparty').value),
        registrationPlate:upperPlate(el('operationPlate').value),
        stage:state.stage,
        pz:lines('PZ'),wz:lines('WZ'),comments:state.comments,pending:state.pending
      }));
    }catch{}
  }
  function restoreDraft(){
    state.pz.clear();state.wz.clear();state.pending=null;state.stage='details';
    state.comments={PZ:'',WZ:''};
    party.value='';recipient.value='';showRecipient();
    el('operationPlate').value='';
    try{
      const data=JSON.parse(sessionStorage.getItem(key())||'null');
      if(!data)return;
      recipient.value=data.recipient||'';
      el('operationCounterparty').value=upperName(data.counterparty).slice(0,90);
      el('operationPlate').value=upperPlate(data.registrationPlate).slice(0,20);
      for(const side of ['PZ','WZ']){
        if(typeof data.comments?.[side]==='string')
          state.comments[side]=data.comments[side].slice(0,500);
      }
      if(['menu','PZ','WZ'].includes(data.stage)&&
        el('operationCounterparty').value.length>=2&&validPlate(el('operationPlate').value))
        state.stage=data.stage;
      for(const side of ['pz','wz']){
        const target=side==='pz'?state.pz:state.wz;
        if(!Array.isArray(data[side]))continue;
        for(const row of data[side].slice(0,80)){
          if(typeof row?.id==='string'&&row.id.length<=100&&
             Number.isSafeInteger(row.quantity)&&row.quantity>0&&row.quantity<=MAX_QUANTITY){
            const nok=row.nok===true;
            target.set(lineKey(row.id,nok),{
              id:row.id,name:String(row.name||row.id).slice(0,120),
              number:String(row.number||row.id).slice(0,100),
              quantity:row.quantity,nok
            });
          }
        }
      }
      if(data.pending&&/^PL-SES-[a-f0-9-]{36}$/.test(data.pending.id||'')&&
        data.pending.warehouseId===state.warehouse.id&&
        Array.isArray(data.pending.pz)&&Array.isArray(data.pending.wz))
        state.pending=data.pending;
      if(state.pending)state.stage='menu';
      else if(state.warehouse.id==='PL-TYCHY'&&!recipient.value)state.stage='details';
    }catch{}
  }
  async function api(path,options={}){
    const response=await fetch(path,{cache:'no-store',credentials:'same-origin',...options});
    let data=null;
    try{data=await response.json();}catch{}
    if(!response.ok||!data?.ok){
      const error=new Error(data?.error||'Błąd połączenia z serwerem.');
      error.status=response.status;
      throw error;
    }
    return data;
  }
  function status(text='',error=false){
    for(const id of ['operationStatus','operationTaskStatus']){
      const node=el(id);
      node.textContent=text;
      node.hidden=!text;
      node.classList.toggle('error',error);
    }
  }
  function quantityError(message=''){
    const node=el('operationQuantityError');
    node.textContent=message;
    node.hidden=!message;
  }
  function toggleSuggestions(show){
    const visible=Boolean(show);
    el('operationSearchSuggestions').hidden=!visible;
    el('operationSearchQuery').setAttribute('aria-expanded',String(visible));
  }
  function clearSuggestions({clearQuery=false,blur=false}={}){
    if(searchTimer!==null){clearTimeout(searchTimer);searchTimer=null;}
    state.searchSeq++;
    state.searchPage=0;
    state.hasMore=false;
    el('operationSearchResults').replaceChildren();
    el('operationMore').hidden=true;
    toggleSuggestions(false);
    if(clearQuery)el('operationSearchQuery').value='';
    if(blur)el('operationSearchQuery').blur();
  }
  function positionSearchForKeyboard(){
    const panel=el('operationDirectionPanel');
    const view=window.visualViewport;
    const editing=document.activeElement===el('operationSearchQuery');
    if(!editing||!view||panel.hidden){
      // During option tapping, keep the popup stationary until selection closes it.
      if(!editing&&!el('operationSearchSuggestions').hidden)return;
      panel.style.removeProperty('top');
      panel.style.removeProperty('bottom');
      panel.style.removeProperty('height');
      panel.style.removeProperty('max-height');
      panel.style.removeProperty('--operation-search-max-height');
      return;
    }
    panel.style.top=Math.round(view.offsetTop)+'px';
    panel.style.bottom='auto';
    panel.style.height=Math.floor(view.height)+'px';
    panel.style.maxHeight=Math.floor(view.height)+'px';
    // Fit the suggestion list between the fixed heading and the search field.
    panel.style.setProperty('--operation-search-max-height',
      Math.max(90,Math.min(320,Math.floor(view.height-215)))+'px');
  }

  function closeQuantity(){
    if(el('operationQuantityDialog').open)el('operationQuantityDialog').close();
    state.part=null;state.editing=null;
    el('operationQuantity').value='';
    el('operationNok').checked=false;
    el('operationAddButton').textContent='Dodaj';
    quantityError();
    el('operationQuantityForm').hidden=true;
  }
  function disableDuringPending(){
    const lock=!!state.pending||state.busy;
    for(const id of ['operationRecipient','operationCrew','operationCounterparty','operationPlate','operationVisitContinue',
      'operationEditVisit','operationBackToMenu','operationSearchQuery','operationSearchButton',
      'operationStartScan','operationNewPartOpen','operationAddButton','operationQuantity',
      'operationTabPZ','operationTabWZ','operationClearSearch','operationNok',
      'operationCommentToggle','operationCommentText']){
      el(id).disabled=lock;
    }
    if(recipient.value==='SUPPLIER')el('operationTabWZ').disabled=true;
    // Pending commits cannot be discarded, but the user should be told why.
    el('operationCancelSession').disabled=state.busy;
    // A click must always produce clear feedback, even when no parts were added.
    el('operationSave').disabled=state.busy||!state.ready;
    el('operationSave').textContent=state.pending?'Ponów zapis tej samej wizyty':'Zakończ wizytę';
    // An unknown network result must remain retryable without leaving the task.
    el('operationFinishStage').disabled=state.busy||!state.ready;
    el('operationFinishStage').textContent=state.pending?'Ponów zapis':'Zakończ';
  }

  function makeLine(row,side){
    const item=document.createElement('div');
    item.className='operation-line';
    const description=document.createElement('div');
    description.className='operation-line-description';
    const title=document.createElement('strong');
    title.textContent=row.name;
    if(row.nok) {
      title.classList.add('operation-nok-name');
      const badge=document.createElement('span');
      badge.className='operation-nok-badge';
      badge.textContent='NOK';
      title.append(' ',badge);
    }
    const subtitle=document.createElement('small');
    subtitle.textContent=row.number+' · '+row.quantity+' szt.';
    description.append(title,subtitle);
    const actions=document.createElement('div');
    actions.className='operation-line-actions';
    const edit=document.createElement('button');
    edit.type='button';edit.className='operation-edit';edit.textContent='Edytuj';
    edit.disabled=!!state.pending||state.busy;
    edit.addEventListener('click',()=>{
      if(state.pending||state.busy)return;
      state.direction=side;
      selectPart({id:row.id,name:row.name,number:row.number},{
        key:lineKey(row.id,!!row.nok),quantity:row.quantity,nok:!!row.nok,side
      });
    });
    const remove=document.createElement('button');
    remove.type='button';remove.className='operation-remove';
    remove.textContent='×';remove.title='Usuń pozycję';remove.setAttribute('aria-label','Usuń pozycję '+row.name);
    remove.disabled=!!state.pending||state.busy;
    remove.addEventListener('click',async()=>{
      if(state.pending||state.busy)return;
      const approved=await window.GPBSPlConfirm.ask({
        title:'Usunąć pozycję?',
        message:'Czy na pewno chcesz usunąć '+row.name+(row.nok?' (NOK)':'')+
          ' · '+row.quantity+' szt. z '+side+'?',
        approveLabel:'Tak, usuń'
      });
      if(!approved||state.pending||state.busy)return;
      (side==='PZ'?state.pz:state.wz).delete(lineKey(row.id,!!row.nok));
      saveDraft();status('');render();
    });
    actions.append(edit,remove);
    item.append(description,actions);
    return item;
  }

  function render(){
    for(const side of ['PZ','WZ']){
      const list=el('operation'+side+'List');
      list.replaceChildren();
      const entries=lines(side);
      const count=entries.length;
      el('operation'+side+'Count').textContent=count+' '+
        (count===1?'pozycja':(count%10>=2&&count%10<=4&&!(count%100>=12&&count%100<=14)
          ?'pozycje':'pozycji'));
      list.hidden=state.stage!==side;
      if(!entries.length){
        const empty=document.createElement('p');
        empty.className='operation-empty';
        empty.textContent=side==='PZ'?'Brak przyjętych części.':'Brak wydanych części.';
        list.append(empty);
      }else{
        for(const line of entries)list.append(makeLine(line,side));
      }
    }
    for(const side of ['PZ','WZ']){
      const tab=el('operationTab'+side);
      const active=state.stage===side;
      tab.setAttribute('aria-pressed',String(active));
      tab.classList.toggle('selected',active);
    }
    el('operationSearchCaption').textContent=state.direction==='PZ'
      ?'Dodaj część przyjmowaną do magazynu.'
      :'Dodaj część wydawaną z magazynu.';
    el('operationQuantityForm').hidden=!state.part;
    const details=state.stage==='details'&&!state.pending;
    const taskOpen=state.ready&&['PZ','WZ'].includes(state.stage);
    el('operationVisitForm').hidden=!details;
    el('operationWorkspace').hidden=details;
    el('operationDirectionPanel').hidden=!taskOpen;
    el('operationTaskTitle').textContent=state.stage==='WZ'?'WYDANIE (WZ)':'PRZYJĘCIE (PZ)';
    const comment=state.comments[state.direction]||'';
    el('operationCommentToggle').textContent='✎ Komentarz'+(comment.trim()?' ✓':'');
    el('operationCommentToggle').setAttribute('aria-expanded',String(el('operationCommentPanel').open));
    el('operationDirectionPanel').classList.toggle('task-wz',state.stage==='WZ');
    document.body.classList.toggle('operation-task-open',taskOpen);
    el('operationVisitCounterparty').textContent=upperName(el('operationCounterparty').value)||'—';
    el('operationVisitPlate').textContent=upperPlate(el('operationPlate').value)||'—';
    el('operationVisitorLine').hidden=details||!state.ready;
    el('operationEditVisit').hidden=!!state.pending;
    el('backFromOperationButton').textContent='← Cofnij';
    disableDuringPending();
  }

  function beginVisit(event){
    event.preventDefault();
    if(!state.ready||state.busy||state.pending)return;
    const counterparty=upperName(crew.required?crew.value:party.value);
    if(recipient.value==='SUPPLIER'&&state.wz.size){
      status('Wizyta zawiera WZ. Wybierz odbiorcę wydania.',true);return;
    }
    if(recipient.value==='PENDING'){
      if(!/^[A-Z0-9]{2,12}$/.test(counterparty)||counterparty==='INPOST'){
        status('Podaj symbol ekipy (2–12 liter A–Z lub cyfr).',true);return;
      }
      if([...crew.options].some(o=>o.value===counterparty)){
        party.value=counterparty;recipient.value='CREW';showRecipient();
      }
    }
    const registrationPlate=upperPlate(el('operationPlate').value);
    if(counterparty.length<2||counterparty.length>90){
      status('Wpisz nazwę ekipy lub dostawcy (2–90 znaków).',true);
      el('operationCounterparty').focus();
      return;
    }
    if(!validPlate(registrationPlate)){
      status('Wpisz numer rejestracyjny (2–20 znaków: litery, cyfry, spacje lub myślnik).',true);
      el('operationPlate').focus();
      return;
    }
    el('operationCounterparty').value=counterparty;
    el('operationPlate').value=registrationPlate;
    state.stage='menu';
    status('');
    saveDraft();
    render();
  }

  function editVisit(){
    if(state.pending||state.busy)return;
    state.stage='details';
    closeQuantity();
    stopScanner();
    saveDraft();render();
  }

  function backToMenu(){
    if(!['PZ','WZ'].includes(state.stage))return false;
    state.stage='menu';
    clearSuggestions({clearQuery:true,blur:true});
    closeQuantity();
    stopScanner();
    status('');
    saveDraft();render();
    return true;
  }

  function changeDirection(side){
    if(state.pending||state.busy)return;
    if(!['PZ','WZ'].includes(side))return;
    state.direction=side;
    state.stage=side;
    clearSuggestions({clearQuery:true,blur:true});
    closeQuantity();
    stopScanner();
    status('');
    saveDraft();render();
  }

  function newPartError(message='') {
    const node=el('operationNewPartError');
    node.textContent=message;
    node.hidden=!message;
  }
  function releaseNewPartPreview() {
    if(state.photoPreviewUrl)URL.revokeObjectURL(state.photoPreviewUrl);
    state.photoPreviewUrl=null;
    el('operationNewPartPreview').removeAttribute('src');
    el('operationNewPartPreview').hidden=true;
  }
  function openNewPart() {
    if(state.pending||state.busy||!state.warehouse||
       !['PZ','WZ'].includes(state.stage))return;
    el('operationNewPartForm').reset();
    releaseNewPartPreview();
    newPartError('');
    el('operationNewPartDialog').showModal();
  }
  function closeNewPart() {
    if(state.busy)return;
    if(el('operationNewPartDialog').open)el('operationNewPartDialog').close();
    releaseNewPartPreview();
    newPartError('');
  }
  // A browser file picker is only a hint: inspect actual bytes before any upload.
  // Camera images and files from disk follow the same rules.
  async function validatePartPhotoFile(file){
    if(!file)return;
    if(file.size<16||file.size>20*1024*1024)
      throw Error('Zdjęcie musi mieć od 16 B do 20 MB.');
    const filename=String(file.name||'');
  const ext=filename.includes('.')?filename.split('.').pop().toLowerCase():'';
    const extensions={jpg:'jpeg',jpeg:'jpeg',jpe:'jpeg',png:'png',bmp:'bmp',
      webp:'webp',heic:'heic',heif:'heic',avif:'avif'};
    const mimeTypes={'image/jpeg':'jpeg','image/pjpeg':'jpeg','image/png':'png',
      'image/bmp':'bmp','image/x-ms-bmp':'bmp','image/webp':'webp',
      'image/heic':'heic','image/heif':'heic','image/avif':'avif'};
    const expected=extensions[ext]||'';
    const declared=mimeTypes[String(file.type||'').toLowerCase()]||'';
    if(!expected&&ext)throw Error('Dozwolone są tylko zdjęcia: JPG, PNG, BMP, WEBP, HEIC lub AVIF.');
    if(file.type&&!declared)throw Error('To nie jest obsługiwany format zdjęcia. Wybierz JPG, PNG, BMP lub WEBP.');
    const bytes=new Uint8Array(await file.slice(0,40).arrayBuffer());
    const is=(offset,arr)=>arr.every((v,i)=>bytes[offset+i]===v);
    const word=(start,end)=>String.fromCharCode(...bytes.slice(start,end));
    let actual='';
    if(is(0,[255,216,255]))actual='jpeg';
    else if(is(0,[137,80,78,71,13,10,26,10]))actual='png';
    else if(word(0,4)==='RIFF'&&word(8,12)==='WEBP')actual='webp';
    else if(word(0,2)==='BM')actual='bmp';
    else if(word(4,8)==='ftyp'){
      const brand=word(8,12);
      if(['heic','heix','hevc','hevx','heif','heis','hevm','mif1'].includes(brand))
        actual='heic';
      else if(['avif','avis'].includes(brand))actual='avif';
    }
    if(!actual||expected&&expected!==actual||declared&&declared!==actual)
      throw Error('Plik nie jest poprawnym zdjęciem. Filmy, ZIP i inne dokumenty są zablokowane.');
  }
  
  async function saveNewPart(event) {
    event.preventDefault();
    if(state.busy||state.pending||!state.warehouse||
       !['PZ','WZ'].includes(state.stage))return;
    const name=el('operationNewPartName').value.trim().replace(/\s+/g,' ');
    const sap=el('operationNewPartSap').value.trim().toUpperCase();
    if(name.length<2){newPartError('Wpisz nazwę nowej części.');return;}
    const warehouseId=state.warehouse.id;
    state.busy=true;
    el('operationNewPartSave').disabled=true;
    disableDuringPending();
    newPartError('');
    try{
      const file=el('operationNewPartCamera').files?.[0]||
        el('operationNewPartPhoto').files?.[0]||null;
      if(file)await validatePartPhotoFile(file);
      if(state.warehouse?.id!==warehouseId)return;
      const form=new FormData();
      form.set('warehouseId',warehouseId);
      form.set('name',name);
      form.set('sap',sap);
      if(file)form.set('photo',file,file.name);
      // R2 receives the original file. Never resize or compress it here.
      const response=await api('/api/pl/new-part',{
        method:'POST',
        body:form
      });
      if(state.warehouse?.id!==warehouseId)return;
      el('operationNewPartDialog').close();
      releaseNewPartPreview();
      el('operationNewPartForm').reset();
      state.busy=false;
      disableDuringPending();
      // Reuse the existing PZ/WZ keypad to count the new catalogue part.
      selectPart({id:response.part.id,name:response.part.name,number:response.part.number});
    }catch(error){
      newPartError(error.message||'Nie udało się dodać części.');
    }finally{
      state.busy=false;
      el('operationNewPartSave').disabled=false;
      disableDuringPending();
    }
  }

  function selectPart(part,editing=null){
    if(state.pending||state.busy||!['PZ','WZ'].includes(state.stage))return;
    clearSuggestions({clearQuery:true,blur:true});
    state.part=part;
    state.editing=editing;
    el('operationPartName').textContent=part.name+' · '+part.number;
    el('operationQuantity').value=editing?String(editing.quantity):'';
    el('operationNok').checked=!!editing?.nok;
    el('operationAddButton').textContent=editing?'Zapisz':'Dodaj';
    quantityError();
    el('operationQuantityForm').hidden=false;
    const dlg=el('operationQuantityDialog');
    if(!dlg.open)dlg.showModal();
    el('operationQuantity').focus({preventScroll:true});
  }

  function addPart(event){
    event.preventDefault();
    if(!state.part||state.pending||state.busy)return;
    const raw=el('operationQuantity').value;
    const quantity=Number(raw);
    if(!/^[1-9]\d{0,5}$/.test(raw)||!Number.isSafeInteger(quantity)||
      quantity<1||quantity>MAX_QUANTITY){
      quantityError('Wpisz ilość od 1 do 100000 sztuk.');return;
    }
    const target=state.direction==='PZ'?state.pz:state.wz;
    const nok=el('operationNok').checked;
    const key=lineKey(state.part.id,nok);
    const old=target.get(key);
    const editing=state.editing;
    const total=quantity+((old&&(!editing||editing.key!==key))?old.quantity:0);
    if(total>MAX_QUANTITY){
      quantityError('Na jednej pozycji można zapisać maksymalnie 100000 sztuk.');return;
    }
    if(editing)target.delete(editing.key);
    target.set(key,{
      id:state.part.id,name:state.part.name,number:state.part.number,
      quantity:total,nok
    });
    closeQuantity();
    saveDraft();
    // No green "Dodano X szt." tile; the list itself confirms the change.
    status('');
    render();
  }

  async function search(append=false,automatic=false){
    if(!state.warehouse||state.pending||state.busy)return;
    const seq=++state.searchSeq;
    const warehouseId=state.warehouse.id;
    const direction=state.stage;
    const page=append?state.searchPage+1:0;
    const query=el('operationSearchQuery').value.trim();
    if(!query||(automatic&&query.length<3)){
      if(!automatic)status('Wpisz nazwę lub indeks części.',true);
      else clearSuggestions();
      return;
    }
    if(!append)el('operationSearchResults').replaceChildren();
    el('operationMore').hidden=true;
    toggleSuggestions(true);
    status('');
    try{
      // An explicit search still resolves an exact code immediately.
      // Live suggestions use one paged query, avoiding extra D1 reads per keystroke.
      if(!append&&!automatic){
        try{
          const exact=await api('/api/pl/warehouse?view=resolve&warehouse='+
            encodeURIComponent(warehouseId)+'&code='+encodeURIComponent(query));
          if(seq!==state.searchSeq||state.warehouse?.id!==warehouseId||
             state.stage!==direction)return;
          selectPart({id:exact.part.id,name:exact.part.name,number:exact.part.number});
          return;
        }catch(error){
          if(error.status!==404&&error.status!==400)throw error;
        }
      }
      const data=await api('/api/pl/warehouse?warehouse='+
        encodeURIComponent(warehouseId)+'&q='+encodeURIComponent(query)+
        '&page='+page);
      if(seq!==state.searchSeq||state.warehouse?.id!==warehouseId||
         state.stage!==direction||el('operationSearchQuery').value.trim()!==query)return;
      state.searchPage=page;
      state.hasMore=Boolean(data.stock?.hasMore);
      const results=el('operationSearchResults');
      for(const part of (data.stock?.items||[])){
        const button=document.createElement('button');
        button.type='button';
        button.className='operation-result';
        button.setAttribute('role','option');
        const description=document.createElement('span');
        description.textContent=part.name+' · '+part.number;
        const stock=document.createElement('small');
        stock.textContent=part.quantity===null?'Nieustalony':'Stan: '+part.quantity+' szt.';
        if(part.needsVerification)stock.textContent+=' · do weryfikacji';
        button.append(description,stock);
        button.addEventListener('click',()=>selectPart({
          id:part.id,name:part.name,number:part.number
        }));
        results.append(button);
      }
      if(!results.children.length){
        const empty=document.createElement('p');
        empty.className='operation-search-empty';
        empty.textContent='Brak pasujących części.';
        results.append(empty);
      }
      el('operationMore').hidden=!state.hasMore;
    }catch(error){
      if(seq!==state.searchSeq)return;
      const results=el('operationSearchResults');
      results.replaceChildren();
      const failure=document.createElement('p');
      failure.className='operation-search-empty';
      failure.textContent='Nie udało się wyszukać: '+error.message;
      results.append(failure);
      el('operationMore').hidden=true;
    }
  }

  async function stopScanner(){
    state.scanSeq++;
    state.scanning=false;
    el('operationScanPanel').hidden=true;
    el('operationStartScan').hidden=false;
    if(el('operationScanDialog').open)el('operationScanDialog').close();
    const stop=Promise.resolve(camera()?.stop()).catch(()=>{});
    state.stopPromise=stop;
    await stop;
    if(state.stopPromise===stop)state.stopPromise=null;
  }
  async function startScanner(){
    if(state.scanning||state.pending||state.busy||!state.warehouse||
       !['PZ','WZ'].includes(state.stage))return;
    clearSuggestions({clearQuery:true,blur:true});
    const warehouseId=state.warehouse.id;
    const direction=state.direction;
    const seq=++state.scanSeq;
    if(state.stopPromise)await state.stopPromise;
    if(seq!==state.scanSeq)return;
    el('operationScanPanel').hidden=false;
    el('operationStartScan').hidden=true;
    if(!el('operationScanDialog').open)el('operationScanDialog').showModal();
    el('operationScannerStatus').textContent='Uruchamianie aparatu…';
    state.scanning=true;
    try{
      await camera().start(async code=>{
        if(seq!==state.scanSeq||state.warehouse?.id!==warehouseId)return;
        // One scan at a time. Camera is stopped before selecting a quantity.
        await stopScanner();
        try{
          const data=await api('/api/pl/warehouse?view=resolve&warehouse='+
            encodeURIComponent(warehouseId)+'&code='+encodeURIComponent(code));
          if(state.warehouse?.id!==warehouseId||state.stage!==direction)return;
          selectPart({id:data.part.id,name:data.part.name,number:data.part.number});
          status('Kod odczytany. Wpisz ilość.');
        }catch(error){
          status(error.status===404
            ?'Nieznany kod. Najpierw dodaj część podczas inwentaryzacji.'
            :error.message,true);
        }
      },'operationReader');
    }catch(error){
      if(seq===state.scanSeq){
        await stopScanner();
        status('Nie udało się uruchomić aparatu: '+error.message,true);
      }
    }
  }

  async function checkReady(){
    if(!state.warehouse)return;
    const warehouseId=state.warehouse.id;
    try{
      const data=await api('/api/pl/session?warehouse='+encodeURIComponent(warehouseId));
      if(state.warehouse?.id!==warehouseId)return;
      state.ready=Boolean(data.ready);
      crew.replaceChildren(new Option('Wybierz ekipę',''));
      for(const symbol of data.crews||[])crew.add(new Option(symbol,symbol));
      showRecipient();
      if(crew.required&&!crew.value&&!state.pending)state.stage='details';
      el('operationReadyNotice').hidden=state.ready;
      el('operationReadyNotice').textContent=state.ready?''
        :'Moduł PZ/WZ wymaga migracji db/13-pl-confirmed-overissues.sql w D1.';
      el('operationForm').hidden=!state.ready;
      render();
    }catch(error){
      if(state.warehouse?.id!==warehouseId)return;
      state.ready=false;
      el('operationReadyNotice').hidden=false;
      el('operationReadyNotice').textContent=error.message;
      el('operationForm').hidden=true;
    }
  }

  function payloadForCommit(){
    const counterparty=upperName(el('operationCounterparty').value);
    const registrationPlate=upperPlate(el('operationPlate').value);
    if(counterparty.length<2||counterparty.length>90){
      status('Wpisz ekipę lub dostawcę (2–90 znaków).',true);
      el('operationCounterparty').focus();
      return null;
    }
    if(!validPlate(registrationPlate)){
      status('Wpisz poprawny numer rejestracyjny.',true);
      el('operationPlate').focus();
      return null;
    }
    el('operationCounterparty').value=counterparty;
    el('operationPlate').value=registrationPlate;
    const pz=lines('PZ').map(row=>({partId:row.id,quantity:row.quantity,nok:!!row.nok}));
    const wz=lines('WZ').map(row=>({partId:row.id,quantity:row.quantity,nok:!!row.nok}));
    if(!pz.length&&!wz.length){status('Dodaj co najmniej jedną część.',true);return null;}
    return {id:'PL-SES-'+crypto.randomUUID(),warehouseId:state.warehouse.id,
      recipient:recipient.value,counterparty,registrationPlate,pz,wz,
      pzComment:pz.length?state.comments.PZ.trim():'',
      wzComment:wz.length?state.comments.WZ.trim():''};
  }

  async function review({directCommit=false}={}){
    if(!state.ready||state.busy||!state.warehouse)return;
    if(state.pending){
      const approved=await window.GPBSPlConfirm.ask({
        title:'Czy na pewno chcesz zakończyć wizytę?',
        message:'Ponowić zapis tej samej wizyty? Jej numer nie zostanie zmieniony, więc części nie zostaną naliczone drugi raz.',
        approveLabel:'Tak, ponów zapis'
      });
      if(approved)submit();
      return;
    }
    if(!lines('PZ').length&&!lines('WZ').length){
      await window.GPBSPlConfirm.ask({
        title:'Brak pozycji do zapisania',
        message:'Nie dodano jeszcze żadnej części. Dodaj pozycję w Przyjęciu lub Wydaniu albo wybierz Anuluj wizytę.',
        approveLabel:'Rozumiem'
      });
      return;
    }
    const input=payloadForCommit();
    if(!input)return;
    state.reviewPayload=null;
    let autoSubmit=false;
    state.busy=true;
    disableDuringPending();
    status('Sprawdzanie aktualnych stanów magazynowych…');
    try{
      const preview=await api('/api/pl/session',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...input,action:'preview'})
      });
      if(!state.warehouse||state.warehouse.id!==input.warehouseId)return;
      state.reviewPayload={...input,action:'commit',
        stockSnapshot:preview.stockSnapshot,
        confirmedOverissue:preview.requiresConfirmation};
      const amount=side=>input[side].reduce((n,l)=>n+l.quantity,0);
      el('operationConfirmText').textContent=
        'Ekipa / dostawca / odbiorca: '+input.counterparty+
        '\nNumer rejestracyjny: '+input.registrationPlate+
        '\nPrzyjęcie PZ: '+input.pz.length+' pozycji · '+amount('pz')+' szt.'+
        '\nWydanie WZ: '+input.wz.length+' pozycji · '+amount('wz')+' szt.'+
        (input.pzComment?'\nKomentarz do PZ: dodany':'')+
        (input.wzComment?'\nKomentarz do WZ: dodany':'')+
        '\nZapisze oba dokumenty razem i zaktualizuje stany magazynu.';
      const warnings=preview.warnings||[];
      const warning=el('operationConfirmWarning');
      warning.hidden=!warnings.length;
      warning.textContent=warnings.length?
        'UWAGA! Wydajesz więcej niż jest na stanie. Czy na pewno ilość się zgadza?\n'+
        warnings.map(row=>row.unknown
          ?row.name+': stan nieustalony, wydajesz '+row.issued+
            ' szt. (w tej sesji przyjęto '+row.received+' szt.).'
          :row.name+': na stanie po przyjęciu '+row.available+
            ' szt., wydajesz '+row.issued+
            ' szt. — różnica '+row.shortfall+' szt.').join('\n')
        :'';
      const choices=preview.returnChoices||[],excess=preview.pzExcess||[];
      const source=el('operationReturnSource');
      el('operationReturnLabel').hidden=!choices.length;
      source.replaceChildren(new Option('Wybierz źródło przyjęcia',''));
      for(const row of choices.filter(c=>c.fits)){
        source.add(new Option('Trasa '+row.routeNumber+' · '+row.routeDate,row.id));
      }
      source.add(new Option('Tylko z auta, poza trasą','vehicle'));
      const noVehicle=excess.length&&excess.every(r=>!r.available)&&
        excess.length===new Set(input.pz.map(r=>r.partId)).size;
      source.value=!choices.length?'vehicle':
        choices.length===1&&choices[0].fits&&noVehicle?choices[0].id:'';
      const stockWarning=warning.textContent;
      el('operationExcessComment').value=input.pzComment;
      el('operationExcessComment').setCustomValidity('');
      source.onchange=()=>{
        source.setCustomValidity('');
        const selected=choices.find(c=>c.id===source.value&&c.fits);
        state.reviewPayload.returnSource=selected?{id:selected.id,revision:selected.revision}:
          choices.length&&source.value==='vehicle'?{kind:'vehicle'}:undefined;
        const vehicle=source.value==='vehicle';
        const separate=choices.filter(c=>!c.fits).map(c=>c.routeNumber);
        el('operationReturnHint').textContent=selected?'PZ rozliczy zwrot z trasy '+selected.routeNumber+'.':
          (separate.length?'Trasy '+separate.join(', ')+' nie pasują do całego PZ. Rozdziel zwroty lub użyj opcji „Zwrot z trasy”. ':
          'Wybierz trasę, z której pochodzą części. ')+(vehicle?'To PZ nie rozliczy trasy.':'');
        el('operationExcessLabel').hidden=!(vehicle&&excess.length||selected?.needsComment);
        el('operationExcessTitle').textContent=selected?'Komentarz do zwrotu częściowego lub NOK (wymagany)':'Wyjaśnienie nadwyżki PZ (wymagane)';
        warning.textContent=stockWarning;
        if(vehicle&&excess.length)warning.textContent+=(warnings.length?'\n\n':'')+'Nadwyżka PZ do wyjaśnienia\n'+
          excess.map(r=>r.name+' · na aucie '+r.available+' · zwrot '+r.quantity+' · nadwyżka +'+r.excess).join('\n');
        warning.hidden=!warning.textContent;
      };
      source.onchange();
      el('operationConfirmTitle').textContent='Czy na pewno chcesz zakończyć wizytę?';
      el('operationConfirmApprove').textContent=warnings.length
        ?'Potwierdź wydanie i zakończ':'Tak, zakończ i zapisz';
      status('');
      if(directCommit&&!choices.length&&!warnings.length&&!excess.length){
        // The stage-choice dialog already provided the final confirmation.
        // Keep a separate warning confirmation only for stock discrepancies.
        autoSubmit=true;
      }else{
        el('operationConfirmDialog').showModal();
      }
    }catch(error){
      status('Nie można sprawdzić stanów: '+error.message,true);
    }finally{
      state.busy=false;
      render();
    }
    if(autoSubmit&&state.reviewPayload&&state.warehouse?.id===input.warehouseId)
      await submit();
  }

  async function submit(){
    if(!state.warehouse||!state.ready||state.busy)return;
    if(!state.pending){
      if(!state.reviewPayload)return;
      state.pending=state.reviewPayload;
      state.reviewPayload=null;
      saveDraft();
    }
    const payload=state.pending;
    state.busy=true;disableDuringPending();
    status('Zapisywanie sesji…');
    try{
      const data=await api('/api/pl/session',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload)
      });
      if(state.warehouse?.id!==payload.warehouseId)return;
      // The same ID is never sent again once server acknowledges the commit.
      state.pending=null;state.pz.clear();state.wz.clear();
      state.comments={PZ:'',WZ:''};
      closeQuantity();
      state.stage='details';
      party.value='';recipient.value='';showRecipient();
      el('operationPlate').value='';
      clearSuggestions({clearQuery:true,blur:true});
      el('operationQuantityForm').hidden=true;
      saveDraft();
      let committedAt='';
      if(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(data.committedAt||'')){
        const date=new Date(data.committedAt.replace(' ','T')+'Z');
        committedAt=' Data i godzina (Polska): '+new Intl.DateTimeFormat('pl-PL',{
          timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'
        }).format(date)+'.';
      }
      status((data.alreadySaved?'Sesja już była zapisana. ':'Zapisano sesję. ')+
        'PZ: '+data.pzItems+' pozycji, WZ: '+data.wzItems+
        ' pozycji. Numer: '+data.id+'.'+committedAt);
      document.dispatchEvent(new Event('gpbs-pl-operation-committed'));
    }catch(error){
      if(error.status===400||error.status===403||error.status===409){
        // Definitive rejection: allow correcting the draft and a new ID.
        state.pending=null;saveDraft();
      }
      status(error.message+(state.pending
        ?' Ponów zapis bez zmieniania sesji — dane nie zostaną naliczone drugi raz.'
        :' Popraw dane i zatwierdź ponownie.'),true);
    }finally{
      state.busy=false;render();
    }
  }

  async function discard(){
    if(state.busy)return;
    if(state.pending){
      await window.GPBSPlConfirm.ask({
        title:'Nie można anulować wizyty',
        message:'Zapis tej wizyty mógł już dotrzeć do D1. Wybierz „Ponów zapis tej samej wizyty”, aby bezpiecznie sprawdzić wynik bez podwójnego naliczania części.',
        approveLabel:'Rozumiem'
      });
      return;
    }
    const approved=await window.GPBSPlConfirm.ask({
      title:'Czy na pewno chcesz anulować wizytę?',
      message:'Wszystkie niezapisane przyjęcia i wydania z tej wizyty zostaną usunięte.',
      approveLabel:'Tak, anuluj wizytę'
    });
    if(!approved||state.pending||state.busy||!state.warehouse)return;
    state.pz.clear();state.wz.clear();closeQuantity();state.stage='details';
    state.comments={PZ:'',WZ:''};
    party.value='';recipient.value='';showRecipient();
    el('operationPlate').value='';
    clearSuggestions({clearQuery:true,blur:true});
    status('Anulowano niezapisaną wizytę.');
    saveDraft();render();
  }

  function open(warehouse,userId){
    if(!warehouse?.id||!userId)return;
    const same=state.warehouse?.id===warehouse.id&&state.userId===userId;
    if(!same){
      state.warehouse=warehouse;
      state.userId=userId;
      state.ready=false;
      restoreDraft();
    }
    state.direction=['PZ','WZ'].includes(state.stage)?state.stage:'PZ';
    state.part=null;
    el('operationWarehouseCaption').textContent=warehouse.name+' · '+warehouse.id;
    clearSuggestions({clearQuery:true,blur:true});
    el('operationQuantityForm').hidden=true;
    el('operationScanPanel').hidden=true;
    el('operationStartScan').hidden=false;
    status('');
    render();
    checkReady();
  }
  function close(){
    stopScanner();
    if(el('operationNewPartDialog').open&&!state.busy)closeNewPart();
    closeCommentDialog();
    closeQuantity();
    el('operationDirectionPanel').hidden=true;
    document.body.classList.remove('operation-task-open');
    clearSuggestions({clearQuery:true,blur:true});
    positionSearchForKeyboard();
    state.warehouse=null;state.userId='';
    state.part=null;state.ready=false;
  }
  function clearSaved(warehouseId,userId){
    try{sessionStorage.removeItem('gpbs_pl_session_draft_v1_'+userId+'_'+warehouseId);}catch{}
  }

  function uppercaseInput(id,formatter){
    const input=el(id);
    input.addEventListener('input',()=>{
      const next=formatter(input.value);
      if(next!==input.value){
        const start=input.selectionStart,end=input.selectionEnd;
        input.value=next;
        try{input.setSelectionRange(start,end);}catch{}
      }
      saveDraft();
    });
  }
  uppercaseInput('operationCounterparty',v=>v.toLocaleUpperCase('pl-PL'));
  uppercaseInput('operationPlate',v=>v.toUpperCase());
  el('operationNewPartOpen').addEventListener('click',openNewPart);
  el('operationNewPartForm').addEventListener('submit',saveNewPart);
  el('operationNewPartCancel').addEventListener('click',closeNewPart);
  el('operationNewPartDialog').addEventListener('cancel',event=>{
    if(state.busy){event.preventDefault();return;}
    releaseNewPartPreview();
  });
  el('operationNewPartDialog').addEventListener('close',releaseNewPartPreview);
  el('operationNewPartGalleryButton').addEventListener('click',()=>el('operationNewPartPhoto').click());
  el('operationNewPartCameraButton').addEventListener('click',()=>el('operationNewPartCamera').click());
  async function selectedNewPartPhoto(input,other){
    releaseNewPartPreview();
    const file=input.files?.[0];
    if(!file)return;
    other.value='';
    try{
      await validatePartPhotoFile(file);
      if(input.files?.[0]!==file)return;
      state.photoPreviewUrl=URL.createObjectURL(file);
      el('operationNewPartPreview').src=state.photoPreviewUrl;
      el('operationNewPartPreview').hidden=false;
      newPartError('');
    }catch(error){
      if(input.files?.[0]!==file)return;
      input.value='';
      newPartError(error.message||'Nieprawidłowy plik zdjęcia.');
    }
  }
  el('operationNewPartPhoto').addEventListener('change',()=>selectedNewPartPhoto(
    el('operationNewPartPhoto'),el('operationNewPartCamera')));
  el('operationNewPartCamera').addEventListener('change',()=>selectedNewPartPhoto(
    el('operationNewPartCamera'),el('operationNewPartPhoto')));
  function finishStage(){
    if(!state.ready||state.busy||!['PZ','WZ'].includes(state.stage))return;
    if(state.pending){review({directCommit:true});return;}
    clearSuggestions({clearQuery:true,blur:true});
    const side=state.stage;
    const other=side==='PZ'?'WZ':'PZ';
    const otherName=other==='PZ'?'przyjęcie':'wydanie';
    const currentName=side==='PZ'?'przyjęcia':'wydania';
    const hasSecondStage=lines(other).length>0||recipient.value==='SUPPLIER';
    const dialog=el('operationStageFinishDialog');
    const next=el('operationStageFinishNext');
    el('operationStageFinishTitle').textContent=hasSecondStage
      ?'Zakończenie wizyty'
      :'Zakończenie '+currentName+' ('+side+')';
    el('operationStageFinishMessage').textContent=hasSecondStage
      ?'Przygotowano części do rozliczenia. Czy chcesz zakończyć wizytę i wysłać je do systemu?'
      :'Czy chcesz jeszcze wykonać '+otherName+' części?';
    el('operationStageFinishSummary').textContent=
      'Przyjęcie: '+lines('PZ').length+' pozycji · Wydanie: '+lines('WZ').length+' pozycji';
    next.hidden=hasSecondStage;
    if(!hasSecondStage){
      el('operationStageFinishNextLabel').textContent='TAK – Przejdź do '+(other==='PZ'?'przyjęcia':'wydania');
      el('operationStageFinishNextHint').textContent=
        'Zachowaj dotychczasowe części w bieżącej wizycie. Nic nie zostanie jeszcze wysłane.';
    }
    el('operationStageFinishSendLabel').textContent=hasSecondStage
      ?'Zakończ i wyślij wizytę':'NIE – Zakończ i wyślij wizytę';
    el('operationStageFinishSendHint').textContent=hasSecondStage
      ?'Zapisz dotychczasowe przyjęcia i wydania w systemie GPBS Storage.'
      :'Zapisz tylko '+(side==='PZ'?'przyjęcie':'wydanie')+' w systemie GPBS Storage.';
    dialog.dataset.nextDirection=other;
    dialog.showModal();
  }
  el('operationFinishStage').addEventListener('click',finishStage);
  el('operationStageFinishNext').addEventListener('click',()=>{
    const dialog=el('operationStageFinishDialog');
    if(!dialog.open||state.busy||state.pending)return;
    const next=dialog.dataset.nextDirection;
    dialog.close();
    changeDirection(next);
  });
  el('operationStageFinishSend').addEventListener('click',()=>{
    const dialog=el('operationStageFinishDialog');
    if(!dialog.open||state.busy)return;
    dialog.close();
    review({directCommit:true});
  });
  el('operationStageFinishCancel').addEventListener('click',()=>{
    el('operationStageFinishDialog').close();
  });
  el('operationVisitForm').addEventListener('submit',beginVisit);
  el('operationEditVisit').addEventListener('click',editVisit);
  el('operationBackToMenu').addEventListener('click',backToMenu);
  el('operationTabPZ').addEventListener('click',()=>changeDirection('PZ'));
  el('operationTabWZ').addEventListener('click',()=>changeDirection('WZ'));
  // The editor follows the VISUAL viewport when Android's keyboard opens.
  // Closing it does not lose the saved comment: reopen to continue editing.
  function positionCommentDialog(){
    const dlg=el('operationCommentPanel');
    if(!dlg.open)return;
    const viewport=window.visualViewport;
    const height=viewport?.height||window.innerHeight;
    const offsetTop=viewport?.offsetTop||0;
    dlg.style.top=Math.round(offsetTop+height-12)+'px';
    dlg.style.maxHeight=Math.max(100,Math.floor(height-20))+'px';
  }
  function closeCommentDialog(){
    const dlg=el('operationCommentPanel');
    if(dlg.open){
      el('operationCommentText').blur();
      dlg.close();
    }
  }
  function openCommentDialog(){
    if(state.busy||state.pending||!['PZ','WZ'].includes(state.stage))return;
    const dlg=el('operationCommentPanel');
    if(dlg.open)return;
    const comment=state.comments[state.direction]||'';
    el('operationCommentTitle').textContent=state.direction==='PZ'
      ?'Komentarz do przyjęcia (PZ)':'Komentarz do wydania (WZ)';
    el('operationCommentText').value=comment;
    el('operationCommentCount').textContent=comment.length+' / 500 znaków';
    dlg.showModal();
    el('operationCommentToggle').setAttribute('aria-expanded','true');
    positionCommentDialog();
    el('operationCommentText').focus({preventScroll:true});
    requestAnimationFrame(positionCommentDialog);
  }
  function saveComment(event){
    event.preventDefault();
    if(state.busy||state.pending||!['PZ','WZ'].includes(state.stage))return;
    state.comments[state.direction]=el('operationCommentText').value.slice(0,500).trim();
    saveDraft();
    closeCommentDialog();
    render();
  }
  el('operationCommentToggle').addEventListener('click',openCommentDialog);
  el('operationCommentForm').addEventListener('submit',saveComment);
  el('operationCommentCancel').addEventListener('click',closeCommentDialog);
  el('operationCommentText').addEventListener('input',()=>{
    const length=el('operationCommentText').value.length;
    el('operationCommentCount').textContent=length+' / 500 znaków';
  });
  el('operationCommentPanel').addEventListener('close',()=>{
    el('operationCommentToggle').setAttribute('aria-expanded','false');
  });
  window.visualViewport?.addEventListener('resize',positionCommentDialog);
  window.visualViewport?.addEventListener('scroll',positionCommentDialog);
  window.addEventListener('resize',positionCommentDialog);
  const searchQuery=el('operationSearchQuery');
  searchQuery.addEventListener('input',()=>{
    clearSuggestions();
    status('');
    if(searchQuery.value.trim().length<3||!['PZ','WZ'].includes(state.stage)||
       !state.ready||state.pending||state.busy)return;
    searchTimer=setTimeout(()=>{
      searchTimer=null;
      search(false,true);
    },LIVE_SEARCH_DELAY);
  });
  searchQuery.addEventListener('focus',()=>{
    positionSearchForKeyboard();
    requestAnimationFrame(positionSearchForKeyboard);
  });
  searchQuery.addEventListener('blur',()=>requestAnimationFrame(positionSearchForKeyboard));
  window.visualViewport?.addEventListener('resize',positionSearchForKeyboard);
  window.visualViewport?.addEventListener('scroll',positionSearchForKeyboard);
  el('operationSearchForm').addEventListener('submit',event=>{
    event.preventDefault();
    if(searchTimer!==null){clearTimeout(searchTimer);searchTimer=null;}
    search(false,false);
  });
  el('operationMore').addEventListener('click',()=>search(true));
  el('operationQuantityForm').addEventListener('submit',addPart);
  el('operationCancelPart').addEventListener('click',()=>{
    closeQuantity();render();
  });
  el('operationQuantityDialog').addEventListener('cancel',event=>{
    event.preventDefault();
    closeQuantity();render();
  });
  el('operationKeypad').addEventListener('click',event=>{
    const button=event.target.closest('button[data-digit]');
    if(!button||!state.part||state.pending||state.busy)return;
    const input=el('operationQuantity');
    const digit=button.dataset.digit;
    if(digit==='clear')input.value='';
    else if(digit==='backspace')input.value=input.value.slice(0,-1);
    else if(/^[0-9]$/.test(digit)&&input.value.length<6)input.value+=digit;
    quantityError();
  });
  el('operationScanDialog').addEventListener('cancel',event=>{
    event.preventDefault();
    stopScanner();
  });
  el('operationCancelSession').addEventListener('click',discard);
  el('operationStartScan').addEventListener('click',startScanner);
  el('operationStopScan').addEventListener('click',stopScanner);
  el('operationClearSearch').addEventListener('click',()=>{
    clearSuggestions({clearQuery:true});
    status('');
    el('operationSearchQuery').focus();
  });
  el('operationSave').addEventListener('click',()=>review());
  el('operationConfirmCancel').addEventListener('click',()=>{
    state.reviewPayload=null;el('operationConfirmDialog').close();
  });
  el('operationConfirmApprove').addEventListener('click',()=>{
    const source=el('operationReturnSource');
    if(!el('operationReturnLabel').hidden&&!source.value){
      source.setCustomValidity('Wybierz źródło przyjęcia PZ.');source.reportValidity();return;
    }
    if(!el('operationExcessLabel').hidden){
      const field=el('operationExcessComment');
      const note=field.value.trim();
      field.setCustomValidity(note?'':'Dodaj wymagany komentarz do przyjęcia.');
      if(!field.reportValidity())return;
      state.comments.PZ=note;
      state.reviewPayload.pzComment=note;
      saveDraft();
    }
    el('operationConfirmDialog').close();submit();
  });
  el('operationConfirmDialog').addEventListener('cancel',()=>{
    state.reviewPayload=null;
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&state.scanning)stopScanner();
  });

  window.GPBSPlOperations={open,close,clearSaved,backToMenu};
})();
