// GPBS Storage — office/admin web panel. Never stores PINs or passwords.
(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const state = {view:'summary', records:[], warehouses:[], currentPartsWarehouse:'PL-TYCHY', loggedIn:false, isSuperAdmin:false, expandedUserId:null, pinReady:false, generatedPinText:'', showArchives:false,showWarehouseArchives:false,warehouseEditing:null, boxPartsSource:null,vehiclePartChoice:null,partChoiceScope:'vehicleParts',modulePrefixes:[]};
  const defs = {
    summary:['Pulpit','Przegląd operacji i magazynów.'],
    warehouses:['Magazyny','Magazyny Polski i Francji. Kody QR Boxów pozostają bez zmian.'],
    parts:['Katalog części','Jeden wspólny katalog części dla wszystkich rynków.'],
    boxParts:['Katalog części Boxy','Części dostępne w BOX-ach. Wycofanie pozycji nie usuwa jej z głównego katalogu ani historii.'],
    vehicleParts:['Katalog części Samochody','Wyposażenie aut: te same części co w głównym katalogu, z osobną wymaganą ilością na samochód.'],
    routeParts:['Katalog części Trasy PL','Nazwy główne, aliasy z WZ i opcjonalne indeksy magazynowe.'],
    newParts:['Nowe części','Nowe części zgłoszone przez magazynierów — do weryfikacji.'],
    indexMigration:['Wymiana indeksów','Wymiana starych etykiet MG-FR na wspólne indeksy MG-000-000.'],
    movements:['Ruchy PZ / WZ','Historia przyjęć i wydań z zapisem ilości przed i po.'],
    crewRegistrations:['Zgłoszenia ekip PL','Samodzielna rejestracja ekip. Sprawdź symbol i dane przed zaakceptowaniem.'],
    users:['Użytkownicy','Role, przypisania magazynów i dostęp do systemu.'],
    frWeeklySettings:['Powiadomienia FR','Przypomnienia o cotygodniowej inwentaryzacji ekip francuskich.'],
    modulePrefixes:['Katalog modułów','Grupy, typy modułów i prefiksy numerów seryjnych.'],
    repairedModules:['Naprawione moduły','Belleville – zmiana statusu NOK na OK.'],
    cmrModuleWeights:['Wagi modułów','Wagi modułów wykorzystywane w dokumentach CMR.'],
    loadingListParts:['Części listy załadunkowej','Powiązania nazw z Excela z indeksami magazynowymi.'],
    documentTemplates:['Szablony dokumentów','Centralne szablony dokumentów w R2.'],
    documentEmails:['E-maile','Domyślni odbiorcy PZ, WZ i CMR w Belleville.'],
    security:['Bezpieczeństwo','Zabezpieczenie sesji administratora.'],
    settings:['Ustawienia','Wygląd i preferencje panelu administracyjnego.'],
    superAdmin:['Super Admin','Hasło i wspólny PIN głównego konta właściciela.']
  };

  let loadingListEntries=[];
  let loadingPartCatalogue=[];
  let loadingSelectedParts=new Set();
  let loadingPartChoiceItems=[];
  const FONT_SIZE_KEY='gpbs_admin_font_size';
  const FONT_SIZES=new Set(['11','13','15','17']);

  function storedFontSize() {
    try {
      const value=localStorage.getItem(FONT_SIZE_KEY);
      if(value==='12')return '11'; // Previous option, migrate existing selection.
      if(value==='14')return '15';
      return FONT_SIZES.has(value)?value:'13';
    } catch { return '13'; }
  }

  function applyFontSize(value,save=true) {
    if(!FONT_SIZES.has(value))return;
    document.documentElement.dataset.adminFontSize=value;
    document.querySelectorAll('input[name="adminFontSize"]').forEach(input=>{
      input.checked=input.value===value;
    });
    if(save) {
      try { localStorage.setItem(FONT_SIZE_KEY,value); }
      catch { /* Private browsing / blocked storage: keep selection for this page. */ }
    }
  }

  const THEME_KEY='gpbs_admin_theme';
  const THEMES=new Set(['white','gray','dark']);

  function storedTheme() {
    try {
      const value=localStorage.getItem(THEME_KEY);
      return THEMES.has(value)?value:'dark';
    } catch { return 'dark'; }
  }

  function applyTheme(value,save=true) {
    if(!THEMES.has(value))return;
    document.documentElement.dataset.adminTheme=value;
    document.querySelectorAll('input[name="adminTheme"]').forEach(input=>{
      input.checked=input.value===value;
    });
    if(save) {
      try { localStorage.setItem(THEME_KEY,value); }
      catch { /* Private mode: still apply selected theme in this tab. */ }
    }
  }

  async function api(view) {
    const url='/api/panel?view='+encodeURIComponent(view)+
      ((view==='users'&&state.showArchives||view==='warehouses'&&state.showWarehouseArchives)?'&archived=1':'');
    const res=await fetch(url,{cache:'no-store',credentials:'same-origin'});
    let json=null;
    try{json=await res.json();}catch{}
    if(res.status===401){logoutLocally();throw new Error('Sesja wygasła. Zaloguj się ponownie.');}
    if(!res.ok||!json?.ok)throw new Error(json?.error||'Serwer nie odpowiedział.');
    state.isSuperAdmin=Boolean(json.user?.superAdmin);
    $('superAdminNav').classList.toggle('hidden',!state.isSuperAdmin);
    return json.data;
  }

  async function post(body) {
    const res=await fetch('/api/panel',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      credentials:'same-origin',
      cache:'no-store',
      body:JSON.stringify(body)
    });
    let json=null;
    try{json=await res.json();}catch{}
    if(res.status===401&&body.action!=='login')logoutLocally();
    if(!res.ok||!json?.ok)throw new Error(json?.error||'Operacja nie powiodła się.');
    return json;
  }

  function logoutLocally() {
    state.loggedIn=false;
    $('inventoryPinValue').value='';$('boxSupplyPinValue').value='';
    resetDocumentEmails();
    $('repairModulesForm').reset();$('repairResult').replaceChildren();updateRepairCount();
    state.isSuperAdmin=false;
    $('superAdminNav').classList.add('hidden');
    $('superPinForm').reset();
    $('superPasswordForm').reset();
    $('app').classList.add('hidden');
    $('loginWrap').classList.remove('hidden');
    $('panelPin').value='';
    $('panelPassword').value='';
  }

  function setError(message) {
    $('loginError').textContent=message;
    $('loginError').classList.toggle('hidden',!message);
  }

  function message(text='',kind='info') {
    const target=$('message');
    target.textContent=text;
    target.className=text?'message '+kind:'message hidden';
  }

  // Replaces browser-native confirms, whose text size cannot be styled.
  // Every dialog resolves to false on Escape or cancellation.
  function confirmAction({title,description,confirmLabel='Potwierdź',danger=false}) {
    const dialog=$('confirmDialog');
    if(dialog.open)return Promise.resolve(false);
    const approve=$('approveConfirmation');
    const cancel=$('cancelConfirmation');
    $('confirmTitle').textContent=title;
    $('confirmDescription').textContent=description;
    approve.textContent=confirmLabel;
    approve.className='btn '+(danger?'archive-danger':'primary');

    return new Promise(resolve=>{
      const finish=accepted=>{
        dialog.removeEventListener('cancel',onEscape);
        dialog.removeEventListener('close',onClose);
        approve.removeEventListener('click',onApprove);
        cancel.removeEventListener('click',onDismiss);
        if(dialog.open)dialog.close();
        resolve(accepted);
      };
      const onApprove=()=>finish(true);
      const onDismiss=()=>finish(false);
      const onEscape=event=>{event.preventDefault();finish(false);};
      const onClose=()=>finish(false);
      dialog.addEventListener('cancel',onEscape);
      dialog.addEventListener('close',onClose);
      approve.addEventListener('click',onApprove);
      cancel.addEventListener('click',onDismiss);
      dialog.showModal();
      cancel.focus();
    });
  }

  function busy(button,yes) {
    if(button)button.disabled=Boolean(yes);
  }

  function td(text,kind='') {
    const cell=document.createElement('td');
    cell.textContent=String(text??'—');
    if(kind)cell.className=kind;
    return cell;
  }

  function pill(text,type='') {
    const element=document.createElement('span');
    element.className='pill '+type;
    element.textContent=text;
    return element;
  }

  function formatNum(value) {
    return Number(value||0).toLocaleString('pl-PL');
  }

  function formatTimestampPL(value) {
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value))
      return value||'—';
    const date=new Date(value.replace(' ','T')+'Z');
    if(Number.isNaN(date.valueOf()))return value;
    return new Intl.DateTimeFormat('pl-PL',{
      timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric',
      hour:'2-digit',minute:'2-digit'
    }).format(date);
  }

  function buildTable(columns,rows,highlightRows=[]) {
    const table=document.createElement('table');
    const head=table.createTHead().insertRow();
    for(const title of columns){const cell=document.createElement('th');cell.textContent=title;head.append(cell);}
    const body=table.createTBody();
    for(const [index,cols] of rows.entries()) {
      const tr=body.insertRow();
      if(highlightRows[index])tr.classList.add('movement-overissued');
      for(const col of cols) {
        if(col && col.nodeType){const cell=tr.insertCell();cell.append(col);}
        else tr.append(td(col));
      }
    }
    return table;
  }

  function overissueAmount(m) {
    if(m.operation_type!=='WZ')return 0;
    const stored=Number(m.shortage_quantity||0);
    if(stored>0)return stored;
    if(m.quantity_before===null||m.quantity_before===undefined)return 0;
    const before=Number(m.quantity_before);
    const issued=-Number(m.quantity_delta);
    return Number.isFinite(before)&&Number.isFinite(issued)
      ?Math.max(0,issued-before):0;
  }

  function movementType(m) {
    const wrap=document.createElement('div');
    wrap.className='movement-type';
    wrap.append(pill(m.operation_type==='PZ'?'PZ':'WZ',m.operation_type==='PZ'?'green':'red'));
    if(overissueAmount(m)>0)wrap.append(pill('⚠ PONAD STAN','red'));
    return wrap;
  }

  function warehouseRows(items) {
    return items.map(row=>[
      row.name,
      row.country_code||'—',
      row.id||'—',
      row.qr_code||'—',
      row.not_configured?pill('Do konfiguracji','red'):
        row.archived_at?pill('Archiwum','red'):
        row.active?pill('Aktywny','green'):pill('Nieaktywny','red')
    ]);
  }

  function setNewPartsBadge(count) {
    const n=Number(count||0);
    const badge=$('newPartsBadge');
    badge.textContent=String(n);
    badge.hidden=n===0;
  }

  function formatBytes(bytes) {
    if(bytes==null||!Number.isFinite(Number(bytes))||Number(bytes)<0)return '—';
    const n=Number(bytes);
    if(n===0)return '0 B';
    if(n<1000)return formatNum(n)+' B';
    if(n<1000000)return (n/1000).toLocaleString('pl-PL',{maximumFractionDigits:1})+' kB';
    if(n<1000000000)return (n/1000000).toLocaleString('pl-PL',{maximumFractionDigits:2})+' MB';
    return (n/1000000000).toLocaleString('pl-PL',{maximumFractionDigits:2})+' GB';
  }

  // Quotas are reference Free-tier thresholds, not a verified billing plan.
  // Always show an unavailable reading as a dash; never replace it with zero.
  function renderQuota(valueId,meterId,percentageId,used,limit,bytes=false,suffix='') {
    const valid=used!==null&&used!==undefined&&Number.isFinite(Number(used))&&Number(used)>=0;
    const display=n=>bytes?formatBytes(n):formatNum(n);
    $(valueId).textContent=(valid?display(Number(used)):'—')+' / '+display(limit)+suffix;
    const pct=valid?100*Number(used)/limit:null;
    const bar=$(meterId);
    bar.style.width=valid?(pct>0?Math.max(1,Math.min(100,pct)):0)+'%':'0%';
    bar.classList.toggle('warning',Boolean(valid&&pct>=80));
    $(percentageId).textContent=!valid?'Brak danych do obliczenia procentu':
      pct>0&&pct<0.1?'Poniżej 0,1% progu Free':
      pct.toLocaleString('pl-PL',{maximumFractionDigits:1})+'% progu Free';
  }

  function renderUsage(data) {
    const cloud=data?.cloudflare||{status:'unavailable'};
    const active=cloud.status==='ok';
    const now=active&&cloud.sampledAt?new Date(cloud.sampledAt):null;
    $('usageLastUpdated').textContent=now&&!Number.isNaN(now.getTime())
      ?'Pobrano: '+now.toLocaleString('pl-PL',{dateStyle:'short',timeStyle:'short'})
      :'Statystyki Cloudflare';
    renderQuota('usageD1Size','usageD1SizeMeter','usageD1SizePct',
      active?cloud.d1?.sizeBytes:null,500000000,true);
    // Paid monthly figures are reference included allowances, not a detected account plan.
    renderQuota('usageD1Reads','usageD1MonthReadsMeter','usageD1MonthReadsPct',
      active?cloud.d1?.rowsRead:null,25000000000);
    renderQuota('usageD1Writes','usageD1MonthWritesMeter','usageD1MonthWritesPct',
      active?cloud.d1?.rowsWritten:null,50000000);
    renderQuota('usageR2Size','usageR2SizeMeter','usageR2SizePct',
      active?cloud.r2?.sizeBytes:null,10000000000,true,'-mies.');
    renderQuota('usageD1TodayReads','usageD1ReadsMeter','usageD1ReadsPct',
      active?cloud.d1?.todayRowsRead:null,5000000);
    renderQuota('usageD1TodayWrites','usageD1WritesMeter','usageD1WritesPct',
      active?cloud.d1?.todayRowsWritten:null,100000);
    renderQuota('usageR2ClassA','usageR2AMeter','usageR2APct',
      active?cloud.r2?.classA:null,1000000);
    renderQuota('usageR2ClassB','usageR2BMeter','usageR2BPct',
      active?cloud.r2?.classB:null,10000000);
    for (const id of ['usageD1MonthReadsPct','usageD1MonthWritesPct']) {
      const field=$(id);
      field.textContent=field.textContent.replace('progu Free','miesięcznej puli Paid');
    }
    $('usageR2Objects').textContent=active&&cloud.r2?.objectCount!=null
      ?formatNum(cloud.r2.objectCount):'—';
    $('usageR2Ops').textContent=active&&cloud.r2?.operations!=null?formatNum(cloud.r2.operations):'—';
    const failMessages={
      authorization:'Cloudflare odrzucił dostęp (401/403). Sprawdź token i przypisane konto.',
      request_invalid:'Cloudflare odrzucił zapytanie (HTTP 400). Problem może być w zapytaniu GraphQL.',
      rate_limited:'Cloudflare ograniczył liczbę zapytań (429).',
      http_error:'Cloudflare zwrócił błąd HTTP '+String(cloud.httpStatus||'')+'.',
      graphql_schema:'Błąd GraphQL: niezgodne nazwy pól lub argumentów. Wymagana poprawka kodu.',
      graphql_variables:'Błąd GraphQL: nieprawidłowe typy lub wartości parametrów. Wymagana poprawka kodu.',
      graphql_limit:'Cloudflare odrzucił zapytanie z powodu limitu GraphQL.',
      graphql_error:'Cloudflare zgłosił błąd GraphQL. Wymagana dokładniejsza weryfikacja zapytania.',
      account_unavailable:'Cloudflare nie udostępnił danych wybranego konta. Sprawdź zakres dostępu tokena.',
      timeout:'Przekroczono czas oczekiwania na Cloudflare.',
      network_error:'Nie udało się uzyskać odpowiedzi od Cloudflare.',
      fetch_failed:'Nie udało się nawiązać połączenia z API Cloudflare z poziomu aplikacji. Błąd wysłania zapytania.',
      invalid_response:'API Cloudflare odpowiedziało, ale nie zwróciło poprawnego formatu JSON.',
      processing_error:'Wystąpił błąd przetwarzania odpowiedzi Cloudflare w aplikacji.'
    };
    const status=cloud.status==='not_configured'
      ?(Array.isArray(cloud.missing)&&cloud.missing.length
        ?'Brakujące zmienne Production: '+cloud.missing.join(', ')+'.'
        :'Do podłączenia: token analityczny i identyfikatory Cloudflare.')
      :cloud.status==='invalid_configuration'
        ?'Sprawdź konfigurację identyfikatorów Cloudflare.'
        :cloud.status==='unavailable'
          ?(failMessages[cloud.reason]||'Cloudflare nie zwrócił statystyk. Sprawdź token i dostęp Analytics Read.')
          :'Dane Cloudflare mogą pojawiać się z opóźnieniem.';
    const datasetNames={d1Rows:'odczyt/zapis D1 (miesiąc)',d1Today:'odczyt/zapis D1 (dziś)',
      d1Storage:'rozmiar D1',
      r2Storage:'rozmiar R2',r2Ops:'operacje R2'};
    const issueNote=group=>{
      const issues=cloud.issues?.[group];
      if(!Array.isArray(issues)||!issues.length)return status;
      return issues.map(item=>
        (datasetNames[item.dataset]||'Statystyki')+': '+
        (failMessages[item.reason]||'Błąd Cloudflare GraphQL.')
      ).join(' ');
    };
    $('usageD1Note').textContent=issueNote('d1');
    $('usageR2Note').textContent=issueNote('r2')+
      (active&&Number(cloud.r2?.unclassified)>0
        ?' Nieznane typy operacji R2: '+formatNum(cloud.r2.unclassified)+
          '. Rozbicie na klasy A/B jest niedostępne.':'');
    const photo=data?.photo;
    const bytes=Number(photo?.usedBytes);
    const max=Number(photo?.hardBytes);
    const valid=photo&&Number.isFinite(bytes)&&Number.isFinite(max)&&max>0;
    $('usageR2Guard').textContent=valid?formatBytes(bytes)+' / '+formatBytes(max):'Brak danych';
    const meter=$('usageR2Meter');
    meter.style.width=valid?Math.min(100,Math.max(0,bytes/max*100))+'%':'0%';
    meter.classList.toggle('warning',Boolean(valid&&bytes>=Number(photo.warningBytes)));
  }

  function renderSummary(summary) {
    const stats=[
      {label:'Aktywne magazyny',value:summary.warehouses,rows:[
        ['Polska',summary.warehouseCounts?.pl],['Francja',summary.warehouseCounts?.fr]
      ]},
      {label:'Główny katalog części',value:summary.parts,rows:[
        ['Zdjęcia',summary.photos]
      ]},
      {label:'Zapisane operacje',value:summary.operations,rows:[
        ['PZ',summary.operationCounts?.pz],['WZ',summary.operationCounts?.wz]
      ]},
      {label:'Aktywni użytkownicy',value:summary.users,rows:[
        ['Polska',summary.userCounts?.pl],['Francja',summary.userCounts?.fr]
      ]}
    ];
    $('statGrid').replaceChildren(...stats.map(({label,value,rows})=>{
      const card=document.createElement('article');card.className='stat-card';
      const heading=document.createElement('div');heading.className='stat-label';heading.textContent=label;
      const amount=document.createElement('div');amount.className='stat-value';amount.textContent=formatNum(value);
      card.append(heading,amount);
      if(rows.length){
        const detail=document.createElement('div');detail.className='stat-detail';
        for(const [name,count] of rows){
          const line=document.createElement('div');line.className='stat-detail-row';
          const caption=document.createElement('span');caption.textContent=name;
          const number=document.createElement('strong');
          number.textContent=count==null?'—':formatNum(count);
          line.append(caption,number);detail.append(line);
        }
        card.append(detail);
      }
      return card;
    }));
    const pending=Number(summary.pendingParts||0);
    setNewPartsBadge(pending);
    const review=$('newPartsAlert');
    review.hidden=pending===0;
    const byWarehouse=(summary.pendingWarehouses||[]).map(w=>
      w.name+': '+w.count).join(' · ');
    review.textContent=pending?
      'Nowe części do weryfikacji ('+pending+'): '+byWarehouse+'. Otwórz listę.':'';
    const alert=$('overissueAlert');
    const count=Number(summary.overissuedLines||0);
    alert.hidden=count===0;
    alert.textContent=count>0
      ?'⚠ UWAGA: '+count+' pozycji wydano ponad zapisany stan.'
      :'';
  }

  function colsFor(view,items) {
    if(view==='warehouses')return [
      ['MAGAZYN','RYNEK','ID MAGAZYNU','KOD QR','STATUS'],
      warehouseRows(items)
    ];
    if(view==='newParts')return [[],[]];
    if(view==='boxParts')return [
      ['NAZWA CZĘŚCI','INDEKS GPBS','SAP',''],
      items.map(p=>[p.name||'—',p.part_number||'—',p.sap_number||'—',''])
    ];
    if(view==='parts')return [
      ['NAZWA CZĘŚCI','INDEKS GPBS / MAG.','SAP','ILOŚĆ'],
      items.map(p=>[p.name,p.part_number||'—',p.sap_number||'—',
        p.quantity===null||p.quantity===undefined?'Nieustalony':formatNum(p.quantity)+' szt.'])
    ];
    if(view==='movements')return [
      ['DATA (PL)','SESJA / DOKUMENT','TYP','MAGAZYN','EKIPA / DOSTAWCA / ODBIORCA',
        'CZĘŚĆ','ZMIANA','PRZED','PO','PRACOWNIK','UWAGI'],
      items.map(m=>[
        formatTimestampPL(m.created_at),m.session_id||m.id,
        movementType(m),
        m.warehouse_id,m.recipient_name||'—',
        (m.part_name||m.part_number||'—')+(m.part_number?' · '+m.part_number:''),
        Number(m.quantity_delta)>0?'+'+m.quantity_delta:m.quantity_delta,
        m.quantity_before===null||m.quantity_before===undefined?'Nieustalony':m.quantity_before,
        m.quantity_after,m.operator_name||m.operator_id||'—',
        overissueAmount(m)>0
          ?pill(Number(m.before_unknown)===1
            ?'Wydanie przy nieustalonym stanie · '+overissueAmount(m)+' szt. ponad potwierdzone'
            :'Wydano ponad stan o '+overissueAmount(m)+' szt.','red')
          :'—'
      ])
    ];
    return [[],[]];
  }

  // Keep the user row compact. Click the row to reveal
  // one extra line containing ONLY optional contact details.
  function renderUsersTable(users) {
    const table=document.createElement('table');
    table.className='users-table';
    const header=table.createTHead().insertRow();
    for(const title of ['UŻYTKOWNIK','IMIĘ I NAZWISKO','ROLA','PIN','STATUS','PL','FR','MOBILNA','OFFICE','']) {
      const th=document.createElement('th');th.textContent=title;header.append(th);
    }
    const tbody=table.createTBody();

    for(const user of users) {
      const row=tbody.insertRow();row.className='user-main-row';
      const detail=tbody.insertRow();detail.className='user-details-row';
      const open=state.expandedUserId===user.id;
      detail.hidden=!open;

      const name=td('');
      const button=document.createElement('button');
      button.type='button';
      button.className='user-expand-button';
      button.setAttribute('aria-expanded',String(open));
      button.setAttribute('aria-label',(open?'Zwiń':'Rozwiń')+' dane użytkownika '+user.name);
      button.textContent=user.name;
      const arrow=document.createElement('span');arrow.className='user-expand-arrow';
      arrow.textContent=open?'▴':'▾';arrow.setAttribute('aria-hidden','true');
      button.append(arrow);name.append(button);
      if(user.is_pl_test||user.is_pl_test_staff){
        const note=document.createElement('small');
        note.style.cssText='display:block;font-size:10px;font-weight:700;color:#6b7890';
        note.textContent='TEST PL · dane demonstracyjne';
        name.append(note);
      }
      if(user.role_code==='EKIPA'){
        const car=document.createElement('small');
        car.style.cssText='display:block;font-size:11px;line-height:1.4;color:var(--mute)';
        car.textContent=user.car_pending_plate
          ?'Auto: '+user.car_pending_plate+' · wymaga weryfikacji'
          :user.car_plate?'Auto: '+user.car_plate:'';
        if(car.textContent)name.append(car);
      }
      row.append(name);
      const first=String(user.first_name||'').trim(),last=String(user.last_name||'').trim();
      const person=td(first&&last?first+' '+Array.from(last)[0].toLocaleUpperCase('pl-PL')+'.':'—');
      person.className='user-person-cell';row.append(person);

      const role=td('');role.append(pill(user.role_code,'blue'));row.append(role);
      const pin=td('');pin.className='pin-cell';
      pin.append(user.has_pin?pill('Nadany','green'):pill('Brak PIN-u','red'));
      if(user.active&&!state.showArchives&&!user.owner_protected) {
        const pinAction=document.createElement('button');
        pinAction.className='btn mini pin-action';
        pinAction.type='button';pinAction.textContent=user.has_pin?'Reset PIN':'Generuj';
        pinAction.title=state.pinReady?(user.has_pin?'Wygeneruj nowy PIN':'Nadaj nowy PIN'):'Najpierw skonfiguruj generator w Bezpieczeństwo';
        pinAction.addEventListener('click',event=>{
          event.stopPropagation();
          generateUserPin(user,Boolean(user.has_pin));
        });
        pin.append(pinAction);
      }
      row.append(pin);
      const status=td('');status.append(state.showArchives?pill('Archiwum','red'):(user.active?pill('Aktywny','green'):pill('Nieaktywny','red')));row.append(status);
      for(const country of ['PL','FR']){
        const access=td('');access.className='market-access-cell';
        const input=document.createElement('input');
        input.type='checkbox';input.className='market-access-check';
        input.checked=Boolean(user[country==='PL'?'market_pl':'market_fr']);
        input.disabled=Boolean(state.showArchives||user.owner_protected||!user.active);
        input.setAttribute('aria-label',user.name+': dostęp do rynku '+country);
        input.title=user.owner_protected?'Główny administrator ma stały dostęp do obu rynków':
          'Zmień dostęp do rynku '+country;
        input.addEventListener('click',event=>event.stopPropagation());
        input.addEventListener('change',async event=>{
          event.stopPropagation();
          const previous=!input.checked;
          const controls=[...row.querySelectorAll('.market-access-check,.app-access-check')];
          controls.forEach(control=>{control.disabled=true;});
          try{
            const markets={PL:Boolean(user.market_pl),FR:Boolean(user.market_fr)};
            markets[country]=input.checked;
            const result=await post({action:'setUserMarkets',userId:user.id,markets});
            user.market_pl=Number(result.markets.PL);
            user.market_fr=Number(result.markets.FR);
            message('Zapisano dostęp użytkownika '+user.name+' do rynków.','info');
          }catch(error){
            input.checked=previous;
            message(error.message||'Nie udało się zmienić dostępu.','error');
          }finally{
            controls.forEach(control=>{
              control.disabled=Boolean(state.showArchives||user.owner_protected||!user.active||control.dataset.roleLocked==='1');
            });
          }
        });
        access.append(input);row.append(access);
      }
      for(const app of [
        {key:'mobile',field:'app_mobile',name:'aplikacji mobilnej'},
        {key:'office',field:'app_office',name:'panelu Office'}
      ]){
        const cell=td('');cell.className='app-access-cell';
        const input=document.createElement('input');
        input.type='checkbox';input.className='app-access-check';
        const lockedOffice=app.key==='office'&&user.role_code==='EKIPA';
        input.checked=!lockedOffice&&Boolean(user[app.field]);
        input.dataset.roleLocked=lockedOffice?'1':'0';
        input.disabled=Boolean(state.showArchives||user.owner_protected||!user.active||lockedOffice);
        input.setAttribute('aria-label',user.name+': dostęp do '+app.name);
        input.title=user.owner_protected?'Główny administrator ma stały dostęp do obu aplikacji':
          lockedOffice?'Ekipa nie ma dostępu do Office.':'Zmień dostęp do '+app.name;
        input.addEventListener('click',event=>event.stopPropagation());
        input.addEventListener('change',async event=>{
          event.stopPropagation();
          const previous=!input.checked;
          const controls=[...row.querySelectorAll('.market-access-check,.app-access-check')];
          controls.forEach(control=>{control.disabled=true;});
          try{
            const apps={mobile:Boolean(user.app_mobile),office:Boolean(user.app_office)};
            apps[app.key]=input.checked;
            const result=await post({action:'setUserApps',userId:user.id,apps});
            user.app_mobile=Number(result.apps.mobile);
            user.app_office=Number(result.apps.office);
            input.checked=Boolean(result.apps[app.key]);
            message('Zapisano dostęp użytkownika '+user.name+' do aplikacji.','info');
          }catch(error){
            input.checked=previous;
            message(error.message||'Nie udało się zmienić dostępu.','error');
          }finally{
            controls.forEach(control=>{
              control.disabled=Boolean(state.showArchives||user.owner_protected||!user.active||control.dataset.roleLocked==='1');
            });
          }
        });
        cell.append(input);row.append(cell);
      }
      const actions=td('');actions.className='user-row-actions';
      const edit=document.createElement('button');edit.type='button';
      edit.className='btn mini user-edit-button';edit.textContent=state.showArchives?'Przywróć':'Edytuj';
      edit.addEventListener('click',event=>{event.stopPropagation();
        if(state.showArchives)restoreUser(user);
        else openUserDialog(user);
      });
      actions.append(edit);
      if(!state.showArchives && !user.owner_protected){
        const remove=document.createElement('button');
        remove.type='button';
        remove.className='btn mini archive-danger';
        remove.textContent='Usuń';
        remove.setAttribute('aria-label','Usuń '+user.name+' z listy (do archiwum)');
        remove.addEventListener('click',event=>{
          event.stopPropagation();
          void archiveUser(user.id,user.name,remove);
        });
        actions.append(remove);
      }
      if(!user.owner_protected && (user.is_pl_test||user.is_pl_test_staff)){
        const purge=document.createElement('button');
        purge.type='button';
        purge.className='btn mini archive-danger';
        purge.textContent='Usuń trwale';
        purge.title='Wyłącznie konto testowe';
        purge.setAttribute('aria-label','Usuń trwale konto testowe '+user.name);
        purge.addEventListener('click',event=>{
          event.stopPropagation();
          if(user.is_pl_test_staff)void deletePlTestStaff(user,purge);
          else void deleteUnusedCrew(user,purge);
        });
        actions.append(purge);
      }
      if(!state.showArchives){
        const rights=document.createElement('button');
        rights.type='button';rights.className='btn mini user-rights-button';
        rights.textContent='Uprawnienia';
        rights.addEventListener('click',event=>{event.stopPropagation();openPermissionsDialog(user);});
        actions.append(rights);
      }
      row.append(actions);

      const cell=detail.insertCell();cell.colSpan=10;
      const box=document.createElement('div');box.className='user-details-inner';
      const fields=[
        ['Imię',user.first_name||'—'],
        ['Nazwisko',user.last_name||'—'],
        ['Numer telefonu',user.phone||'—'],
        ['Przypisane magazyny',user.warehouses||'—']
      ];
      if(user.role_code==='EKIPA'&&user.car_pending_plate){
        fields.push(
          ['Zgłoszony samochód',user.car_pending_plate],
          ['Inwentaryzacja',user.car_pending_inventory?'Zapisana, czeka na decyzję':'Jeszcze niewykonana']
        );
      }
      for(const [title,value] of fields) {
        const field=document.createElement('div');field.className='user-detail-field';
        const label=document.createElement('span');label.className='user-detail-label';
        label.textContent=title;
        const data=document.createElement('span');data.className='user-detail-value';
        if(title==='Numer telefonu' && user.phone) {
          const phone=document.createElement('a');
          phone.href='tel:'+user.phone.replace(/[^0-9+]/g,'');
          phone.textContent=user.phone;
          data.append(phone);
        }else data.textContent=value;
        field.append(label,data);box.append(field);
      }
      if(!state.showArchives&&user.role_code==='EKIPA'&&user.car_pending_plate){
        const actions=document.createElement('div');
        actions.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:9px';
        const number=document.createElement('input');
        number.type='text';number.maxLength=20;number.value=user.car_pending_plate;
        number.setAttribute('aria-label','Popraw numer rejestracyjny ekipy '+user.name);
        number.style.cssText='width:140px;max-width:100%;padding:5px 7px;font-size:13px';
        actions.append(number);
        for(const [decision,title] of [
          ['APPROVE','Zatwierdź'],['REJECT','Odrzuć'],['CORRECT','Popraw numer']
        ]){
          const button=document.createElement('button');
          button.type='button';button.className='btn mini';button.textContent=title;
          button.addEventListener('click',event=>{
            event.stopPropagation();
            reviewCrewCarClaim(user,decision,number.value,button);
          });
          actions.append(button);
        }
        box.append(actions);
      }
      cell.append(box);

      function toggle() {
        state.expandedUserId=state.expandedUserId===user.id?null:user.id;
        renderList();
      }
      button.addEventListener('click',event=>{event.stopPropagation();toggle();});
      row.addEventListener('click',event=>{
        if(event.target.closest('button,input,label'))return;
        toggle();
      });
    }
    return table;
  }

  // Newly created warehouse parts stay visible in red until the admin
  // has verified the name, index and optional SAP.
  function renderPartsTable(items,newOnly=false) {
    const table=document.createElement('table');
    table.className='parts-review-table'+(newOnly?'':' part-catalogue-table');
    const header=table.createTHead().insertRow();
    const titles=newOnly
      ?['MAGAZYN','DODANO / PRACOWNIK','NAZWA CZĘŚCI','INDEKS GPBS','SAP','ZDJĘCIE','WERYFIKACJA','']
      :['INDEKS GPBS / MAG.','NAZWA CZĘŚCI','SAP','ZDJĘCIE','WERYFIKACJA',''];
    for(const label of titles) {
      const cell=document.createElement('th');
      cell.textContent=label;
      header.append(cell);
    }
    const body=table.createTBody();
    for(const part of items) {
      const row=body.insertRow();
      const pending=part.verification_status==='PENDING';
      if(pending)row.classList.add('part-pending-verification');
      if(newOnly) {
        row.append(td(part.warehouse_name||part.warehouse_id||'—'));
        row.append(td(formatTimestampPL(part.added_at)+' · '+(part.added_by||'—')));
      }
      const partName=td(part.name||'—');
      partName.className='part-name-cell';
      if(!newOnly)row.append(td(part.part_number||'—'));
      row.append(partName);
      if(newOnly)row.append(td(part.part_number||'—'));
      row.append(td(part.sap_number||'—'));
      if(newOnly)row.append(td(Number(part.has_photo)?'Jest zdjęcie':'Brak zdjęcia'));
      else {
        const count=Math.max(0,Math.floor(Number(part.photo_count??part.has_photo??0)||0));
        const summary=count?(count+' '+(count===1?'zdjęcie':count>=2&&count<=4?'zdjęcia':'zdjęć')):'—';
        const photo=td(summary);
        photo.className='part-photo-count-cell';
        photo.title=count?'Liczba zapisanych zdjęć: '+count:'Brak zdjęcia';
        row.append(photo);
      }
      const status=td('');
      status.textContent=pending?'DO WERYFIKACJI':'—';
      status.className=pending?'part-review-status':'';
      row.append(status);
      const action=td('');
      action.className='part-row-actions';
      const edit=document.createElement('button');
      edit.type='button';
      edit.className='btn mini';
      edit.textContent=pending?'Sprawdź / edytuj':'Edytuj';
      edit.addEventListener('click',()=>openPartEditor(part));
      const remove=document.createElement('button');
      remove.type='button';
      remove.className='btn mini archive-danger part-delete-btn';
      remove.textContent='Usuń';
      remove.setAttribute('aria-label','Usuń część '+part.name);
      remove.addEventListener('click',()=>removePart(part));
      action.append(edit,remove);
      row.append(action);
    }
    return table;
  }

  function renderVehiclePartsTable(items) {
    const table=document.createElement('table');
    table.className='parts-review-table vehicle-catalogue-table';
    const header=table.createTHead().insertRow();
    for(const title of [
      'NAZWA CZĘŚCI','INDEKS GPBS','SAP','WYMAGANA ILOŚĆ','STATUS',''
    ]){
      const th=document.createElement('th');th.textContent=title;header.append(th);
    }
    const tbody=table.createTBody();
    for(const part of items){
      const tr=tbody.insertRow();
      if(!part.part_found||!part.index_assigned)tr.classList.add('part-pending-verification');
      tr.append(td(part.name||'—','part-name-cell'));
      tr.append(td(part.part_number||'—'));
      tr.append(td(part.sap_number||'—'));
      const required=td('');
      required.className='vehicle-requirement-cell';
      const field=document.createElement('input');
      field.type='number';field.min='0';field.max='100000';field.step='1';
      field.inputMode='numeric';
      field.className='vehicle-requirement-input';
      field.setAttribute('aria-label','Wymagana ilość części '+part.name);
      field.value=part.required_quantity===null||part.required_quantity===undefined
        ?'':String(part.required_quantity);
      field.placeholder='—';
      const save=document.createElement('button');
      save.type='button';save.className='btn mini';
      save.textContent='Zapisz';
      save.title='Zapisz wymaganą ilość tej części na jednym samochodzie';
      save.addEventListener('click',async()=>{
        const value=field.value.trim();
        const quantity=value===''?null:Number(value);
        if(quantity!==null&&(!Number.isSafeInteger(quantity)||quantity<0||quantity>100000)){
          message('Podaj całkowitą ilość od 0 do 100000 lub pozostaw pole puste.','error');
          return;
        }
        field.disabled=true;save.disabled=true;
        try{
          const result=await post({action:'setVehicleRequirement',
            sourceRow:part.source_row,requiredQuantity:quantity});
          part.required_quantity=result.required_quantity;
          message('Zapisano ilość wymaganą na samochodzie.','success');
        }catch(error){
          message(error.message||'Nie udało się zapisać ilości.','error');
        }finally{field.disabled=false;save.disabled=false;}
      });
      required.append(field,save);tr.append(required);
      const status=td('');
      status.append(pill(!part.part_found?'DO DOPASOWANIA'
        :!part.index_assigned?'BRAK NOWEGO MG':'POŁĄCZONO',
        part.part_found&&part.index_assigned?'green':'red'));
      tr.append(status);
      const actions=td('');actions.className='part-row-actions';
      if(part.part_found&&part.index_assigned&&part.id){
        const edit=document.createElement('button');
        edit.type='button';edit.className='btn mini';edit.textContent='Edytuj';
        edit.title='Edytuj tę samą część co w katalogu głównym';
        edit.addEventListener('click',()=>openPartEditor(part));
        actions.append(edit);
      }else{
        const match=document.createElement('button');
        match.type='button';match.className='btn mini';match.textContent='Dopasuj';
        match.title='Powiąż z istniejącą częścią w katalogu głównym';
        match.addEventListener('click',()=>openVehiclePartChoice(part));
        actions.append(match);
      }
      const remove=document.createElement('button');
      remove.type='button';remove.className='btn mini archive-danger';
      remove.textContent='Usuń';
      remove.title='Usuń tylko z tej kategorii, nie z katalogu głównego';
      remove.addEventListener('click',()=>removeVehicleCategoryPart(part));
      actions.append(remove);
      tr.append(actions);
    }
    return table;
  }

  async function refreshBoxCatalogue(){
    if(state.view!=='boxParts')return;
    const response=await api('boxParts');
    state.boxPartsSource=response;
    state.records=response.parts||[];
    $('tableDescription').textContent='Aktywne pozycje katalogu BOX: '+state.records.length+
      '. Dodawanie i usuwanie nie zmienia głównego katalogu ani historii.';
    renderList();
  }
  async function refreshVehicleCatalogue(){
    if(state.view!=='vehicleParts')return;
    const response=await api('vehicleParts');
    state.records=response.parts||[];
    $('tableDescription').textContent='Części dla samochodów: '+response.parts.length+
      ' · Powiązane z katalogiem głównym: '+response.matchedParts+
      ' · Do dopasowania: '+response.unresolved+
      '. Zmiany tej listy nie usuwają części z katalogu głównego.';
    renderList();
  }
  async function openVehiclePartChoice(part=null,scope='vehicleParts'){
    const boxMode=scope==='boxParts';
    state.partChoiceScope=scope;
    const dialog=$('vehiclePartSelectDialog');
    const form=$('vehiclePartSelect');
    const err=$('vehiclePartSelectError');
    err.classList.add('hidden');err.textContent='';
    state.vehiclePartChoice=part?.source_row??null;
    $('vehiclePartSelectTitle').textContent=boxMode?'Dodaj część do BOX-ów':
      part?'Dopasuj: '+part.name:'Dodaj część do samochodów';
    dialog.querySelector('.modal-heading .eyebrow').textContent=
      boxMode?'KATALOG BOX':'KATALOG SAMOCHODÓW';
    dialog.querySelector('.modal-heading p').textContent=boxMode
      ?'Wybór dodaje istniejącą część do katalogu wszystkich BOX-ów, bez zmiany stanów.'
      :'Wybór łączy pozycję ze wspólnym katalogiem, nie tworzy drugiej części.';
    $('vehiclePartSelectSave').textContent=boxMode?'Dodaj do BOX-ów':'Zapisz powiązanie';
    form.replaceChildren();
    const first=document.createElement('option');
    first.value='';first.textContent='Wybierz część z głównego katalogu';
    form.append(first);
    try{
      const response=await api('parts');
      const linked=new Set((state.records||[]).filter(p=>p.id&&
        (boxMode||p.source_row!==part?.source_row)).map(p=>p.id));
      for(const row of response.parts||[]){
        if(linked.has(row.id))continue;
        const option=document.createElement('option');
        option.value=row.id;
        option.textContent=(row.part_number||'—')+' · '+row.name+
          (row.sap_number?' · SAP '+row.sap_number:'');
        form.append(option);
      }
      if(part?.id)form.value=part.id;
      dialog.showModal();
    }catch(error){message('Nie można pobrać głównego katalogu części. '+error.message,'error');}
  }
  async function saveVehiclePartChoice(event){
    event.preventDefault();
    const partId=$('vehiclePartSelect').value;
    if(!partId)return;
    const button=$('vehiclePartSelectSave');
    button.disabled=true;
    try{
      const sourceRow=state.vehiclePartChoice;
      if(state.partChoiceScope==='boxParts'){
        await post({action:'addBoxPart',partId});
        $('vehiclePartSelectDialog').close();
        await refreshBoxCatalogue();
        message('Dodano część do katalogu BOX. Stany i historia bez zmian.','success');
      }else{
        await post(sourceRow===null
          ?{action:'addVehiclePart',partId}
          :{action:'linkVehiclePart',partId,sourceRow});
        $('vehiclePartSelectDialog').close();
        await refreshVehicleCatalogue();
        message('Zapisano przypisanie do katalogu samochodowego.','success');
      }
    }catch(error){
      const target=$('vehiclePartSelectError');
      target.textContent=error.message;target.classList.remove('hidden');
    }finally{button.disabled=false;}
  }
  async function removeVehicleCategoryPart(part){
    const yes=await confirmAction({
      title:'Usunąć tylko z katalogu samochodowego?',
      description:'„'+part.name+'” zniknie z listy wyposażenia aut. '+
        'Pozostanie w głównym katalogu i historiach magazynowych.',
      confirmLabel:'Usuń z samochodów',danger:true
    });
    if(!yes)return;
    try{
      await post({action:'removeVehiclePart',sourceRow:part.source_row});
      await refreshVehicleCatalogue();
      message('Usunięto tylko z listy samochodów.','success');
    }catch(error){message(error.message,'error');}
  }

  async function removePart(part) {
    if(!part?.id)return;
    const accepted=await confirmAction({
      title:'Usunąć część z katalogu?',
      description:'„'+part.name+'” ('+(part.part_number||'bez indeksu')+
        ') zniknie z aktywnych list i drukowania etykiet. Zdjęcie części zostanie trwale usunięte z R2. Historia PZ/WZ pozostanie zachowana. Tej operacji nie można cofnąć z panelu.',
      confirmLabel:'Usuń część',danger:true
    });
    if(!accepted)return;
    const removeButton=$('partEditDelete');
    const currentPart=$('partEditDialog').open&&$('partEditId').value===part.id;
    if(currentPart)removeButton.disabled=true;
    message();
    try {
      const result=await post({action:'deletePart',partId:part.id});
      if(currentPart)$('partEditDialog').close();
      // Remove the confirmed deleted row immediately, even if a later refresh fails.
      if(state.view==='parts'||state.view==='newParts'){
        state.records=state.records.filter(item=>item.id!==part.id);
        renderList();
      }
      message(result.message||'Część usunięto z aktywnego katalogu.','success');
      try {
        const view=state.view;
        const requests=[api('summary')];
        if(view==='parts'||view==='newParts')requests.push(api(view));
        const [summary,response]=await Promise.all(requests);
        setNewPartsBadge(summary.pendingParts);
        if(response&&view===state.view){
          state.records=response.parts||[];
          renderList();
        }
      }catch(refreshError){
        message('Część została usunięta, ale nie udało się odświeżyć danych. Użyj odświeżenia strony.','info');
      }
    }catch(error){
      if(currentPart&&$('partEditDialog').open){
        $('partEditError').textContent=error.message;
        $('partEditError').classList.remove('hidden');
      }else message(error.message,'error');
    }finally{
      if(currentPart)removeButton.disabled=false;
    }
  }

  let partPhotoRemoving=false;
  async function removePartEditorPhoto(){
    const dialog=$('partEditDialog'),id=$('partEditId').value;
    if(!dialog.open||!id||partPhotoRemoving||$('partEditSave').disabled||$('partEditPhotoBox').hidden)return;
    const accepted=await confirmAction({title:'Usunąć zdjęcie części?',description:'Zdjęcie zostanie trwale usunięte. Część, jej stany magazynowe i pozostałe dane nie zmienią się.',confirmLabel:'Usuń zdjęcie',danger:true});
    if(!accepted||!dialog.open||$('partEditId').value!==id||partPhotoRemoving||$('partEditSave').disabled)return;
    const controls=['partEditSave','partEditCancel','partEditDelete','partEditRemovePhoto','partEditReplacementPhoto','partEditClearSelectedPhoto'].map($);
    partPhotoRemoving=true;controls.forEach(b=>b.disabled=true);
    $('partEditError').classList.add('hidden');
    try{
      const result=await post({action:'deletePartPhoto',partId:id});
      for(const p of state.records)if(p.id===id){p.has_photo=0;p.photo_count=0;}
      if(dialog.open&&$('partEditId').value===id){
        $('partEditPhotoBox').hidden=true;
        $('partEditPhoto').removeAttribute('src');
        $('partEditPhotoLink').removeAttribute('href');
        $('partEditError').textContent='';
        $('partEditError').classList.add('hidden');
      }
      if(['parts','newParts','vehicleParts'].includes(state.view))renderList();
      message(result.message||'Zdjęcie usunięto.','success');
    }catch(error){
      if(dialog.open&&$('partEditId').value===id){
        $('partEditError').textContent=error.message;
        $('partEditError').classList.remove('hidden');
      }else message(error.message,'error');
    }finally{partPhotoRemoving=false;controls.forEach(b=>b.disabled=false);}
  }

  function openPartEditor(part) {
    $('partEditReplacementPhoto').value='';
    $('partEditClearSelectedPhoto').hidden=true;
    $('partEditRemovePhoto').disabled=false;
    $('partEditPhotoOptimized').checked=true;
    $('partEditId').value=part.id;
    $('partEditName').value=part.name||'';
    $('partEditNumber').value=part.part_number||'';
    $('partEditNumber').readOnly=Boolean(part.old_index);
    $('partEditNumber').title=part.old_index
      ?'Nowy indeks jest nadany na stałe. Wymianę starego numeru prowadź w zakładce Wymiana indeksów.'
      :'';
    $('partEditSap').value=part.sap_number||'';
    $('partEditWeightGroup').hidden=state.view!=='parts';
    $('partEditWeight').value=part.weight_kg===null||part.weight_kg===undefined?'':String(part.weight_kg);
    $('partEditVerify').checked=false;
    $('partEditDelete').disabled=false;
    $('partEditStatus').textContent=part.verification_status==='PENDING'
      ?'Nowa część. Sprawdź nazwę, indeks i SAP przed oznaczeniem jako zweryfikowana.'
      :'Możesz skorygować dane tej części.';
    $('partEditVerify').parentElement.hidden=part.verification_status!=='PENDING';
    const hasPhoto=Boolean(Number(part.has_photo));
    $('partEditPhotoBox').hidden=!hasPhoto;
    if(hasPhoto) {
      const src='/api/panel?view=partPhoto&part='+encodeURIComponent(part.id);
      $('partEditPhoto').src=src;
      $('partEditPhotoLink').href=src;
    }else{
      $('partEditPhoto').removeAttribute('src');
      $('partEditPhotoLink').removeAttribute('href');
    }
    $('partEditError').classList.add('hidden');
    $('partEditError').textContent='';
    $('partEditDialog').showModal();
  }

  // A selected photo is saved by the same 'Zapisz dane' action as the part details.
  // Checking the private image endpoint prevents an upload success from hiding a read error.
  function validateEditorPhoto(file) {
    if(!file)return;
    if(file.size<100||file.size>20*1024*1024)
      throw Error('Zdjęcie musi mieć maksymalnie 20 MB.');
    const extension=String(file.name||'').split('.').pop().toLowerCase();
    if(!['jpg','jpeg','jpe','png','bmp','webp','avif'].includes(extension))
      throw Error('Wybierz zdjęcie JPG, PNG, BMP, WEBP lub AVIF. Zdjęcia HEIC zapisz najpierw jako JPG.');
  }

  // Resize only when the administrator selected optimized mode.
  // JPEG cannot preserve transparency: paint an opaque white background first.
  async function optimizeEditorPhoto(file) {
    const source=URL.createObjectURL(file);
    const picture=new Image();
    try {
      await new Promise((resolve,reject)=>{
        picture.onload=resolve;
        picture.onerror=()=>reject(Error(
          'Nie można przetworzyć tego zdjęcia w przeglądarce. Spróbuj JPG/PNG albo wybierz tryb Oryginalne.'));
        picture.src=source;
      });
    } finally {
      URL.revokeObjectURL(source);
    }
    const originalWidth=picture.naturalWidth,originalHeight=picture.naturalHeight;
    if(!originalWidth||!originalHeight)
      throw Error('Zdjęcie nie ma poprawnych wymiarów.');
    const ratio=Math.min(1,1600/Math.max(originalWidth,originalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(originalWidth*ratio));
    canvas.height=Math.max(1,Math.round(originalHeight*ratio));
    const context=canvas.getContext('2d');
    if(!context)throw Error('Przeglądarka nie obsługuje przetwarzania zdjęć.');
    context.fillStyle='#FFFFFF';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(picture,0,0,canvas.width,canvas.height);
    const jpg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
    canvas.width=0;canvas.height=0;
    if(!jpg||jpg.type!=='image/jpeg'||jpg.size<100||jpg.size>20*1024*1024)
      throw Error('Nie udało się przygotować zdjęcia JPG. Spróbuj innego pliku.');
    const base=String(file.name||'zdjecie').replace(/\.[^.]+$/,'').slice(0,110)||'zdjecie';
    return new File([jpg],base+'.jpg',{type:'image/jpeg'});
  }

  async function savePartEditorPhoto(partId,file) {
    const form=new FormData();
    form.set('partId',partId);
    form.set('photo',file,file.name);
    const response=await fetch('/api/panel',{
      method:'POST',credentials:'same-origin',cache:'no-store',body:form
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)
      throw Error(data.error||'Nie udało się zapisać zdjęcia w R2.');

    // Confirm that the saved photograph can actually be read and displayed.
    const photoUrl='/api/panel?view=partPhoto&part='+encodeURIComponent(partId)+'&v='+Date.now();
    const check=await fetch(photoUrl,{credentials:'same-origin',cache:'no-store'});
    if(!check.ok)
      throw Error('Zdjęcie przesłano, ale podgląd nie działa (HTTP '+check.status+').');
    const blob=await check.blob();
    if(!blob.type.startsWith('image/')||!blob.size)
      throw Error('Zdjęcie przesłano, ale serwer nie zwrócił poprawnego obrazu.');
    const previewUrl=URL.createObjectURL(blob);
    try {
      await new Promise((resolve,reject)=>{
        const image=new Image();
        image.onload=resolve;
        image.onerror=()=>reject(Error('Zdjęcie jest w R2, ale przeglądarka nie może go wyświetlić. Użyj JPG lub PNG.'));
        image.src=previewUrl;
      });
    } finally {URL.revokeObjectURL(previewUrl);}
  }

  function openPartCreate(){
    $('partCreateForm').reset();
    $('partCreateOptimized').checked=true;
    $('partCreateError').textContent='';
    $('partCreateError').classList.add('hidden');
    $('partCreateDialog').showModal();
    $('partCreateName').focus();
  }

  async function savePartCreate(event){
    event.preventDefault();
    const save=$('partCreateSave'),cancel=$('partCreateCancel');
    save.disabled=true;cancel.disabled=true;
    $('partCreateError').classList.add('hidden');
    let created=false;
    try{
      const photoFile=$('partCreatePhoto').files?.[0]||null;
      validateEditorPhoto(photoFile);
      const photo=photoFile&&$('partCreateOptimized').checked
        ?await optimizeEditorPhoto(photoFile):photoFile;
      const form=new FormData();
      form.set('name',$('partCreateName').value.trim());
      form.set('sap',$('partCreateSap').value.trim());
      form.set('weightKg',$('partCreateWeight').value.trim());
      if(photo)form.set('photo',photo,photo.name);
      const response=await fetch('/api/panel?action=createPart',{
        method:'POST',credentials:'same-origin',cache:'no-store',body:form
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!result.ok)
        throw Error(result.error||'Nie udało się dodać części.');
      created=true;
      $('partCreateDialog').close();
      if(state.view==='parts'){
        const refreshed=await api('parts');
        state.records=refreshed.parts||[];
        renderList();
      }
    }catch(error){
      if(created){
        message('Część została dodana, ale nie udało się odświeżyć katalogu. Odśwież stronę.','error');
      }else{
        $('partCreateError').textContent=error.message||'Nie udało się dodać części.';
        $('partCreateError').classList.remove('hidden');
      }
    }finally{
      save.disabled=false;cancel.disabled=false;
    }
  }

  async function savePartEditor(event) {
    event.preventDefault();
    if(partPhotoRemoving||$('partEditSave').disabled)return;
    const button=$('partEditSave');
    button.disabled=true;
    $('partEditCancel').disabled=true;
    $('partEditDelete').disabled=true;
    $('partEditRemovePhoto').disabled=true;
    $('partEditReplacementPhoto').disabled=true;
    $('partEditClearSelectedPhoto').disabled=true;
    $('partEditError').classList.add('hidden');
    try {
      const partId=$('partEditId').value;
      const selectedPhoto=$('partEditReplacementPhoto').files?.[0]||null;
      validateEditorPhoto(selectedPhoto);
      // Process before updating data/verification, so image decoding errors
      // cannot create a partial successful save.
      const file=selectedPhoto&&$('partEditPhotoOptimized').checked
        ?await optimizeEditorPhoto(selectedPhoto):selectedPhoto;
      const result=await post({
        action:'updatePart',
        partId,
        name:$('partEditName').value.trim(),
        number:$('partEditNumber').value.trim(),
        sap:$('partEditSap').value.trim(),
        ...(state.view==='parts'?{weightKg:$('partEditWeight').value.trim()}:{}),
        verify:$('partEditVerify').checked
      });
      if(file) {
        try {await savePartEditorPhoto(partId,file);}
        catch(error) {
          throw Error('Dane części zapisano, ale zdjęcie nie zostało potwierdzone: '+error.message+
            ' Możesz spróbować ponownie bez utraty wpisanych danych.');
        }
      }
      $('partEditReplacementPhoto').value='';
      $('partEditDialog').close();
      message(file?'Zapisano dane i zdjęcie części.':(result.message||'Zapisano dane części.'),'success');
      const current=state.view;
      if(current==='parts'||current==='newParts'||current==='vehicleParts') {
        const response=await api(current);
        state.records=response.parts||[];
        renderList();
        if(current==='newParts')setNewPartsBadge(state.records.length);
      }
      if(result.message?.includes('zatwierdzono')) {
        const summary=await api('summary');
        setNewPartsBadge(summary.pendingParts);
      }
    }catch(error) {
      $('partEditError').textContent=error.message;
      $('partEditError').classList.remove('hidden');
    }finally{button.disabled=false;$('partEditCancel').disabled=false;$('partEditDelete').disabled=false;$('partEditRemovePhoto').disabled=false;$('partEditReplacementPhoto').disabled=false;$('partEditClearSelectedPhoto').disabled=false;}
  }

  function renderIndexMigration(){
    const q=$('indexMigrationSearch').value.trim().toLocaleLowerCase('pl');
    const all=state.records||[];
    const shown=all.filter(p=>[p.name,p.old_index,p.new_index,p.sap_number]
      .some(x=>String(x||'').toLocaleLowerCase('pl').includes(q)));
    const area=$('indexMigrationResults');
    area.replaceChildren();
    if(!shown.length){
      const empty=document.createElement('p');
      empty.className='empty';
      empty.textContent=all.length?'Nie znaleziono części.':'Nie znaleziono indeksów do wymiany.';
      area.append(empty);
    }else{
      const table=document.createElement('table');
      table.className='index-migration-table';
      const header=table.createTHead().insertRow();
      for(const name of ['CZĘŚĆ','STARY INDEKS','NOWY INDEKS','TULUZA','PARYŻ','STARY KOD']){
        const th=document.createElement('th');th.textContent=name;header.append(th);
      }
      const body=table.createTBody();
      for(const item of shown){
        const row=body.insertRow();
        if(!item.old_active)row.classList.add('index-retired');
        row.insertCell().textContent=item.name||'—';
        const old=row.insertCell();old.className='mono';old.textContent=item.old_index;
        const current=row.insertCell();current.className='mono index-new-code';current.textContent=item.new_index;
        for(const [field,location] of [
          ['toulouse_done','Toulouse'],['paris_done','Paris']
        ]){
          const cell=row.insertCell();cell.className='index-status-cell';
          const label=document.createElement('label');
          label.className='index-check';
          const input=document.createElement('input');
          input.type='checkbox';
          input.checked=Boolean(Number(item[field]));
          input.disabled=!Number(item.old_active);
          input.setAttribute('aria-label','Wymiana etykiety '+item.new_index+' w '+location);
          const description=document.createElement('span');
          description.textContent=input.checked?'Wymieniona':'Stara';
          label.append(input,description);
          cell.append(label);
          input.addEventListener('change',async()=>{
            input.disabled=true;
            try{
              await post({action:'markIndexMigration',partId:item.id,warehouse:location,done:input.checked});
              item[field]=input.checked?1:0;
              renderIndexMigration();
            }catch(error){
              input.checked=!input.checked;
              input.disabled=false;
              message(error.message,'error');
            }
          });
        }
        const actions=row.insertCell();
        const complete=['toulouse_done','paris_done']
          .every(field=>Number(item[field])===1);
        if(!Number(item.old_active)){
          actions.textContent='Wyłączony';
          actions.className='index-retired-label';
        }else{
          const finish=document.createElement('button');
          finish.className='btn mini';
          finish.type='button';
          finish.textContent='Wyłącz stary';
          finish.disabled=!complete;
          finish.title=complete?'Wyłącz stary kod po wymianie ostatniej etykiety':
            'Najpierw zaznacz wszystkie trzy magazyny';
          actions.append(finish);
          finish.addEventListener('click',async()=>{
            const approve=await confirmAction({
              title:'Wyłączyć stary indeks?',
              description:'Część: '+item.name+'. Stary kod '+item.old_index+
                ' przestanie działać przy skanowaniu. Nowy '+item.new_index+
                ' zostanie jedynym aktywnym indeksem.',
              confirmLabel:'Wyłącz stary indeks',danger:true
            });
            if(!approve)return;
            finish.disabled=true;
            try{
              const result=await post({action:'retireOldIndex',partId:item.id});
              item.old_active=0;
              renderIndexMigration();
              message(result.message,'success');
            }catch(error){
              finish.disabled=false;
              message(error.message,'error');
            }
          });
        }
      }
      area.append(table);
    }
    const replaced=field=>all.filter(p=>Number(p[field])===1).length;
    const retired=all.filter(p=>!Number(p.old_active)).length;
    $('indexMigrationFooter').textContent=
      'Wyświetlono '+shown.length+' z '+all.length+' części · '+
      'Tuluza: '+replaced('toulouse_done')+'/'+all.length+' · '+
      'Paryż: '+replaced('paris_done')+'/'+all.length+' · '+
      'Wyłączone stare indeksy: '+retired;
  }

  function renderWarehousesTable(items) {
    const [columns,rows]=colsFor('warehouses',items);
    columns.push('KOD QR / DRUK','ZARZĄDZANIE');
    for(let i=0;i<items.length;i++){
      const warehouse=items[i],code=String(warehouse.qr_code||'').trim();
      if(!code||warehouse.not_configured){
        rows[i].push('—');
      }else{
        const button=document.createElement('button');
        button.type='button';button.className='btn mini warehouse-show-qr';
        button.textContent='Pokaż QR';
        button.title='Wyświetl istniejący kod QR — bez zmiany numeru';
        button.setAttribute('aria-label','Pokaż kod QR magazynu '+warehouse.name);
        button.addEventListener('click',()=>showBoxQr({
          id:warehouse.id,name:warehouse.name,code
        }));
        rows[i].push(button);
      }
      if(!state.isSuperAdmin||warehouse.not_configured){
        rows[i].push('—');
      }else{
        const action=document.createElement('button');
        action.type='button';action.className='btn mini warehouse-manage-button';
        action.textContent=warehouse.archived_at?'Przywróć':'Edytuj';
        action.addEventListener('click',()=>warehouse.archived_at
          ?restoreManagedWarehouse(warehouse):openWarehouseEditor(warehouse));
        if(warehouse.archived_at&&!warehouseDeletionProtected(warehouse)){
          const actions=document.createElement('div');
          actions.className='warehouse-row-actions';
          actions.append(action);
          const remove=document.createElement('button');
          remove.type='button';remove.className='btn mini archive-danger';
          remove.textContent='Usuń';
          remove.setAttribute('aria-label','Usuń pusty magazyn '+warehouse.name);
          remove.addEventListener('click',()=>openWarehouseDeleteDialog(warehouse));
          actions.append(remove);
          rows[i].push(actions);
        }else rows[i].push(action);
      }
    }
    const table=buildTable(columns,rows);
    table.classList.add('warehouses-unified-table');
    return table;
  }

  function renderBoxPartsTable(items){
    const [columns,rows]=colsFor('boxParts',items);
    for(let i=0;i<items.length;i++){
      const part=items[i];
      const button=document.createElement('button');
      button.type='button';
      button.className='btn mini archive-danger box-part-remove';
      button.textContent='Usuń';
      button.setAttribute('aria-label','Wycofaj '+part.name+' tylko z katalogu BOX');
      button.addEventListener('click',()=>removeBoxCataloguePart(part,button));
      rows[i][3]=button;
    }
    const table=buildTable(columns,rows);
    table.classList.add('box-catalogue-table');
    return table;
  }
  async function removeBoxCataloguePart(part,button){
    const yes=await confirmAction({
      title:'Usunąć tylko z katalogu części BOX?',
      description:'„'+part.name+'” przestanie być widoczna i dostępna do skanowania '+
        'we wszystkich BOX-ach. Pozostanie w katalogu głównym, innych magazynach '+
        'i zapisanej historii. Wycofać można tylko część, której stany w BOX-ach wynoszą zero.',
      confirmLabel:'Usuń z BOX-ów',
      danger:true
    });
    if(!yes)return;
    busy(button,true);
    try{
      await post({action:'removeBoxPart',partId:part.id});
      if(state.view==='boxParts'){
        state.records=state.records.filter(item=>item.id!==part.id);
        $('tableDescription').textContent=
          'Aktywne pozycje katalogu BOX: '+state.records.length+
          '. Usunięcie nie zmienia głównego katalogu ani historii.';
        renderList();
      }
      message('Wycofano pozycję tylko z katalogu BOX.','success');
    }catch(error){message(error.message||'Nie udało się wycofać pozycji z BOX-ów.','error');}
    finally{busy(button,false);}
  }

  let routePartReviewMode=false;
  function renderRoutePartsTable(items){
    const table=document.createElement('table');
    table.className='route-parts-catalog-table';
    const head=table.createTHead().insertRow();
    for(const name of (routePartReviewMode?['ODCZYT / NOWA NAZWA','ZGŁOSZONO','INDEKS','']:['NAZWA GŁÓWNA','ALIASY','INDEKS','NAZWA W STANACH TYCHY',''])){
      const th=document.createElement('th');
      th.textContent=name;head.append(th);
    }
    const body=table.createTBody();
    for(const part of items){
      const row=body.insertRow();
      const aliases=td(part.pending?(part.createdAt?formatTimestampPL(part.createdAt):'—'):((part.aliases||[]).join(' · ')||'—'));
      aliases.className='route-part-aliases';
      row.append(td(part.name||'—'),aliases,td(part.code||'—'));
      if(!routePartReviewMode)row.append(td(part.stockDisplayName||'—'));
      const actions=document.createElement('td');
      const button=document.createElement('button');
      button.type='button';button.className='btn mini ghost';
      button.textContent=part.pending?'Dopasuj':'Edytuj';
      button.addEventListener('click',()=>openRoutePartEditor(part));
      const remove=document.createElement('button');
      remove.type='button';remove.className='btn mini ghost route-part-delete';
      remove.textContent=part.pending?'Odrzuć':'Usuń';
      remove.addEventListener('click',()=>removeRoutePartFromList(part,remove));
      const controls=document.createElement('div');controls.className='route-part-actions';
      controls.append(button,remove);actions.append(controls);row.append(actions);
    }
    return table;
  }

  function openRoutePartEditor(part=null){
    const form=$('routePartForm');form.reset();
    $('routePartId').value=part?.id||'';
    $('routePartTitle').textContent=part?.pending?'Do sprawdzenia – '+part.name:part?'Edytuj część':'Dodaj część';
    $('routePartSave').textContent=part?.pending?'Zatwierdź nową część':'Zapisz';
    $('routePartMergeBtn').textContent=part?.pending?'Dopasuj i zapisz alias':'Scal z wybraną częścią';
    $('routePartName').value=part?.name||'';
    $('routePartCode').value=part?.code||'';
    $('routePartStockDisplayName').value=part?.stockDisplayName||'';
    $('routePartStockDisplayName').defaultValue=part?.stockDisplayName||'';
    $('routePartAliasesExisting').textContent=part?.aliases?.length?part.aliases.join(' · '):'Brak aliasów';
    $('routePartAliases').value='';
    $('routePartError').textContent='';
    $('routePartError').classList.add('hidden');
    const merge=$('routePartMergeBox');
    merge.classList.toggle('hidden',!part);
    const select=$('routePartMergeTarget');
    select.replaceChildren();
    if(part){
      const initial=document.createElement('option');
      initial.value='';initial.textContent='Wybierz docelową część…';
      select.append(initial);
      for(const other of state.records){
        if(other.id===part.id||other.pending)continue;
        const option=document.createElement('option');
        option.value=other.id;
        option.textContent=other.name+(other.code?' · '+other.code:'');
        select.append(option);
      }
      select.value='';
    }
    $('routePartDialog').showModal();
    $('routePartName').focus();
  }

  async function refreshRouteParts(){
    const response=await api('routeParts');
    if(state.view==='routeParts'){
      state.records=response.parts||[];
      renderList();
    }
  }

  async function saveRoutePart(event){
    event.preventDefault();
    const button=$('routePartSave'),error=$('routePartError');
    const id=$('routePartId').value;
    const name=$('routePartName').value.trim();
    const code=$('routePartCode').value.trim();
    if(!name)return;
    busy(button,true);
    error.classList.add('hidden');
    try{
      const aliases=$('routePartAliases').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      const displayInput=$('routePartStockDisplayName');
      const stockDisplayName=displayInput.value.trim();
      await post({action:id?'routePartUpdate':'routePartCreate',id,name,code,aliases,
        ...(stockDisplayName!==displayInput.defaultValue?{stockDisplayName}:{})});
      $('routePartDialog').close();
      await refreshRouteParts();
      message(id?'Poprawiono dane części w katalogu tras.':'Dodano część do katalogu tras.','success');
    }catch(ex){
      error.textContent=ex.message||'Nie udało się zapisać części.';
      error.classList.remove('hidden');
    }finally{busy(button,false);}
  }

  async function removeRoutePartFromList(part,button){
    if(!await confirmAction({
      title:'Usunąć część z katalogu?',
      description:'„'+part.name+'” i jej aliasy znikną z aktywnego katalogu tras. Dotychczasowe trasy, dokumenty i stany magazynowe pozostaną bez zmian.',
      confirmLabel:'Usuń',danger:true
    }))return;
    busy(button,true);
    try{
      await post({action:'routePartDelete',id:part.id});
      await refreshRouteParts();
      message('Usunięto pozycję z katalogu tras.','success');
    }catch(error){message(error.message||'Nie udało się usunąć części.','error');}
    finally{busy(button,false);}
  }
  async function assignRoutePartMG(){
    if(!await confirmAction({
      title:'Nadać indeksy magazynowe częściom PL?',
      description:'Zatwierdzone części bez indeksu zostaną powiązane z istniejącą częścią o tej samej nazwie albo otrzymają nowy indeks z zakresu MG-001-000–MG-001-999. Bez zmiany stanów magazynowych, dokumentów ani istniejących indeksów.',
      confirmLabel:'Nadaj indeksy MG'
    }))return;
    const button=$('routePartAssignMGBtn');busy(button,true);
    try{
      let assigned=0,created=0,remaining=0,skipped=[];
      for(let i=0;i<20;i++){
        const result=await post({action:'routePartAssignMG'});
        assigned+=Number(result.assigned||0);created+=Number(result.created||0);
        remaining=Number(result.remaining||0);skipped=result.skipped||[];
        if(!remaining||!Number(result.assigned))break;
      }
      await refreshRouteParts();
      message('Przypisano indeksy: '+assigned+'. Nowe części magazynowe: '+created+'.'+
        (remaining?' Pozostało: '+remaining+'.':'')+
        (skipped.length?' Pominięto do sprawdzenia: '+skipped.join('; '):''),'success');
    }catch(error){message(error.message||'Nie udało się przypisać indeksów MG.','error');}
    finally{busy(button,false);}
  }
  async function seedRouteParts(){
    if(!await confirmAction({
      title:'Uporządkować katalog do sześciu części?',
      description:'Zostaną dokładnie 6 głównych części z WZ 04HP. Równoważne zapisy zostaną połączone, pozostałe nazwy przeniesione do sprawdzenia. Ilości i dokumenty nie zmienią się.',
      confirmLabel:'Uporządkuj katalog'
    }))return;
    const button=$('routePartSeedBtn');busy(button,true);
    try{
      const result=await post({action:'routePartSeed'});
      await refreshRouteParts();
      routePartReviewMode=false;renderList();
      message('Katalog: '+result.active+' części. Przeniesiono do sprawdzenia: '+result.reviewed+'.','success');
    }catch(error){message(error.message||'Nie udało się dodać katalogu startowego.','error');}
    finally{busy(button,false);}
  }

  async function mergeRoutePart(){
    const sourceId=$('routePartId').value,targetId=$('routePartMergeTarget').value;
    if(!sourceId||!targetId||sourceId===targetId)return;
    const source=state.records.find(p=>p.id===sourceId);
    const target=state.records.find(p=>p.id===targetId);
    if(!source||!target)return;
    if(!await confirmAction({
      title:'Scalić części z katalogu tras?',
      description:'„'+source.name+'” zostanie połączona z „'+target.name+'”. Ilości i historyczne wpisy tras pozostaną bez zmian.',
      confirmLabel:'Scal części',danger:true
    }))return;
    const button=$('routePartMergeBtn');busy(button,true);
    try{
      const result=await post({action:'routePartMerge',sourceId,targetId});
      $('routePartDialog').close();
      await refreshRouteParts();
      message('Scalono części. Zaktualizowano '+Number(result.remapped||0)+' powiązań tras.','success');
    }catch(error){
      $('routePartError').textContent=error.message||'Nie udało się scalić części.';
      $('routePartError').classList.remove('hidden');
    }finally{busy(button,false);}
  }

  async function importRouteParts(){
    if(!await confirmAction({
      title:'Dodać części ze starszych tras?',
      description:'Pobierane są tylko rzeczywiste trasy PL, bez tras prezentacyjnych. Operacja nie zmienia ilości, zwrotów ani stanów magazynów.',
      confirmLabel:'Importuj części'
    }))return;
    const button=$('routePartImportBtn');busy(button,true);
    try{
      let imported=0,remaining=0;
      for(let i=0;i<20;i++){
        const result=await post({action:'routePartImport'});
        imported+=Number(result.imported||0);
        remaining=Number(result.remaining||0);
        if(!remaining||!Number(result.imported))break;
      }
      await refreshRouteParts();
      message('Powiązano '+imported+' pozycji ze starszych tras.'+
        (remaining?' Pozostało '+remaining+' pozycji – kliknij import ponownie.':''),'success');
    }catch(error){message(error.message||'Nie udało się zaimportować części.','error');}
    finally{busy(button,false);}
  }

  function renderCrewRegistrations(rows){
    const table=document.createElement('table');
    const head=table.createTHead().insertRow();
    for(const label of ['Symbol','Imię','Nazwisko / inicjał','Telefon','Decyzja']){
      const th=document.createElement('th');th.textContent=label;head.append(th);
    }
    const tbody=table.createTBody();
    for(const r of rows){
      const tr=tbody.insertRow();
      for(const value of [r.symbol,r.first_name,r.last_name,r.phone])tr.insertCell().textContent=value;
      const actions=tr.insertCell();
      for(const approve of [true,false]){
        const btn=document.createElement('button');btn.type='button';btn.className='btn '+(approve?'primary':'');
        btn.textContent=approve?'Akceptuj':'Odrzuć';actions.append(btn);
        btn.addEventListener('click',async()=>{
          if(!await confirmAction({title:(approve?'Zaakceptować':'Odrzucić')+' zgłoszenie '+r.symbol+'?',description:approve?'Powstanie konto EKIPA PL z indywidualnym PIN-em.':'Zgłoszenie zostanie odrzucone.',confirmLabel:btn.textContent,danger:!approve}))return;
          for(const b of actions.querySelectorAll('button'))b.disabled=true;
          try{await post({action:approve?'crewRegistrationApprove':'crewRegistrationReject',id:r.id});await navigate('crewRegistrations');}
          catch(e){message(e.message,'error');for(const b of actions.querySelectorAll('button'))b.disabled=false;}
        });
      }
    }
    return table;
  }
  function renderList() {
    const q=$('tableSearch').value.toLocaleLowerCase('pl').trim();
    const source=state.view==='routeParts'?state.records.filter(row=>Boolean(row.pending)===routePartReviewMode):state.records;
    if(state.view==='routeParts'){
      const count=state.records.filter(row=>row.pending).length;
      $('routePartReviewBtn').textContent=routePartReviewMode?'Wróć do katalogu':'Do sprawdzenia ('+count+')';
      $('routePartAddBtn').classList.toggle('hidden',routePartReviewMode);
      $('routePartSeedBtn').classList.toggle('hidden',routePartReviewMode);
      $('routePartAssignMGBtn').classList.toggle('hidden',routePartReviewMode);
      $('routePartImportBtn').classList.toggle('hidden',routePartReviewMode);
    }
    const matching=source.filter(row=>
      !q||Object.values(row).some(val=>String(val??'').toLocaleLowerCase('pl').includes(q))
    );
    const [columns,rows]=colsFor(state.view,matching);
    $('tableResults').replaceChildren();
    if(!matching.length) {
      const empty=document.createElement('div');empty.className='empty';
      empty.textContent=source.length?'Nie znaleziono pasujących pozycji.':state.view==='routeParts'&&routePartReviewMode?'Nie ma nazw do sprawdzenia.':'Brak danych do wyświetlenia.';
      $('tableResults').append(empty);
    }else $('tableResults').append(state.view==='routeParts'?renderRoutePartsTable(matching)
      :state.view==='crewRegistrations'?renderCrewRegistrations(matching)
      :state.view==='users'?renderUsersTable(matching)
      :state.view==='warehouses'?renderWarehousesTable(matching)
      :state.view==='boxParts'?renderBoxPartsTable(matching)
      :state.view==='parts'||state.view==='newParts'
        ?renderPartsTable(matching,state.view==='newParts')
        :state.view==='vehicleParts'?renderVehiclePartsTable(matching)
        :buildTable(columns,rows,
          state.view==='movements'?matching.map(m=>overissueAmount(m)>0):[]));
    $('tableFooter').textContent='Wyświetlono '+matching.length+' z '+source.length+' pozycji';
  }

  async function loadWarehouses() {
    state.warehouses=await api('warehouses');
    const select=$('warehouseFilter');
    select.replaceChildren();
    for(const w of state.warehouses) {
      const option=document.createElement('option');
      option.value=w.id;option.textContent=w.name+(w.active?'':' (TEST)');
      select.append(option);
    }
    if(!state.warehouses.some(w=>w.id===state.currentPartsWarehouse))
      state.currentPartsWarehouse=state.warehouses.find(w=>w.active)?.id||state.warehouses[0]?.id||'PL-TYCHY';
    select.value=state.currentPartsWarehouse;
  }

  let cmrTemplate=null,cmrTemplateReady=false,cmrTemplateBusy=false,cmrTemplateTicket=0;
  function showCmrTemplate(){
    const item=cmrTemplate,disabled=!cmrTemplateReady||cmrTemplateBusy;
    $('cmrTemplateName').textContent=item?.name||'Brak aktywnego szablonu CMR';
    $('cmrTemplateMeta').textContent=item?('Aktywny · '+Math.ceil(item.size/1024)+' KB · '+(item.updatedAt?new Date(item.updatedAt).toLocaleString('pl-PL'):'') ):'';
    $('cmrTemplateReplace').textContent=item?'Zmień szablon':'Wgraj szablon';
    $('cmrTemplateReplace').disabled=disabled;
    for(const id of ['cmrTemplatePreview','cmrTemplateDownload','cmrTemplateDelete'])$(id).disabled=disabled||!item;
  }
  async function loadCmrTemplate(){
    const ticket=++cmrTemplateTicket;
    cmrTemplateReady=false;showCmrTemplate();$('cmrTemplateMessage').textContent='Wczytywanie…';
    try{
      const data=await api('cmrTemplate');
      if(ticket!==cmrTemplateTicket||!state.loggedIn||state.view!=='documentTemplates')return;
      cmrTemplate=data;cmrTemplateReady=true;$('cmrTemplateMessage').textContent='';
    }catch(error){if(ticket===cmrTemplateTicket)$('cmrTemplateMessage').textContent=error.message;}
    finally{if(ticket===cmrTemplateTicket)showCmrTemplate();}
  }
  async function changeTemplate(operation,file=null){
    if(!state.loggedIn||state.view!=='documentTemplates'||!cmrTemplateReady||cmrTemplateBusy)return;
    const previous=cmrTemplate?.version||'';
    if(operation==='delete'){
      if(!cmrTemplate||!await confirmAction({title:'Usuń szablon CMR',description:'Czy usunąć pusty szablon CMR? Zapisane dokumenty pozostaną bez zmian.',confirmLabel:'Tak',danger:true}))return;
    }else if(cmrTemplate&&!await confirmAction({title:'Zmień szablon CMR',description:'Czy zastąpić obecny szablon plikiem '+file.name+'?',confirmLabel:'Tak'}))return;
    if(!state.loggedIn||state.view!=='documentTemplates'||cmrTemplateBusy||(cmrTemplate?.version||'')!==previous)return;
    cmrTemplateBusy=true;showCmrTemplate();$('cmrTemplateMessage').textContent='Zapisywanie…';
    try{
      const form=new FormData();form.append('operation',operation);form.append('version',previous);
      if(file)form.append('file',file);
      const response=await fetch('/api/panel?action=cmrTemplate',{method:'POST',credentials:'same-origin',body:form});
      const data=await response.json().catch(()=>({}));
      if(response.status===401){logoutLocally();return;}
      if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się zapisać szablonu.');
      if(state.loggedIn&&state.view==='documentTemplates'){cmrTemplate=data.data;cmrTemplateReady=true;$('cmrTemplateMessage').textContent=operation==='delete'?'Szablon usunięty.':'Szablon aktywny w Office.';}
    }catch(error){$('cmrTemplateMessage').textContent=error.message;}
    finally{cmrTemplateBusy=false;showCmrTemplate();}
  }
  function repairSerialList(){
    return $('repairSerials').value.trim().split(/[\s,;]+/).map(v=>v.replace(/^["']+|["']+$/g,'').trim().toUpperCase()).filter(Boolean);
  }
  let repairBusy=false;
  function updateRepairCount(){
    const list=repairSerialList(),unique=new Set(list);
    $('repairCount').textContent='Numery seryjne: '+unique.size+(list.length!==unique.size?' · powtórzenia: '+(list.length-unique.size):'');
    $('repairSubmit').disabled=repairBusy||!list.length||list.length>100;
  }
  function repairResult(result){
    const target=$('repairResult');
    target.replaceChildren();
    const groups=[
      ['Przeniesiono do OK',result.moved,'repair-success'],
      ['Już na stanie OK',result.alreadyOk,''],
      ['Nie znaleziono w Belleville',result.notFound,'repair-warning'],
      ['Inny status – bez zmian',result.otherStatus,'repair-warning']
    ];
    for(const [label,serials,kind] of groups){
      if(!Array.isArray(serials)||!serials.length)continue;
      const section=document.createElement('section');section.className='repair-result-group '+kind;
      const title=document.createElement('strong');title.textContent=label+' ('+serials.length+')';
      const list=document.createElement('ul');
      for(const serial of serials){const li=document.createElement('li');li.textContent=serial;list.append(li);}
      section.append(title,list);target.append(section);
    }
    const summary=document.createElement('p');summary.className='hint';
    summary.textContent='Zmieniono status '+result.moved.length+' modułów. Pozostałe pozostawiono bez zmian.'+(result.duplicates?' Pominięto powtórzenia: '+result.duplicates+'.':'');
    target.prepend(summary);
  }
  async function submitRepairedModules(event){
    event.preventDefault();
    if(repairBusy)return;
    const serials=repairSerialList();
    if(!serials.length||serials.length>100)return;
    if(serials.some(v=>v.length>100||!/^[A-Z0-9][A-Z0-9._/-]*$/.test(v)||!/\d/.test(v))){message('Sprawdź format numerów seryjnych. Wklej same numery.','error');return;}
    repairBusy=true;
    $('repairSerials').disabled=true;updateRepairCount();
    try{
      const approved=await confirmAction({title:'Przenieś do naprawionych',description:'Zmień status NOK na OK w magazynie Belleville dla '+new Set(serials).size+' numerów seryjnych. Moduły spoza stanu NOK pozostaną bez zmian.',confirmLabel:'Przenieś do naprawionych'});
      if(!approved)return;
      $('repairResult').replaceChildren();
      $('repairSubmit').textContent='Zapisywanie…';
      const result=await post({action:'repairBellevilleModules',serials});
      if(!state.loggedIn)return;
      repairResult(result);
      // Leave only unresolved entries for correction and safe retry.
      $('repairSerials').value=[...result.notFound,...result.otherStatus].join('\n');
    }catch(error){if(state.loggedIn)message(error.message||'Nie udało się przenieść modułów.','error');}
    finally{repairBusy=false;$('repairSerials').disabled=false;$('repairSubmit').textContent='Przenieś do naprawionych';updateRepairCount();}
  }

  function showView(view) {
    if(!defs[view]||(view==='superAdmin'&&!state.isSuperAdmin))return;
    if(state.view!==view)routePartReviewMode=false;
    state.view=view;
    // The top breadcrumb identifies the section; the duplicate large
    // heading was removed from every Admin tab.
    $('breadcrumbCurrent').textContent=defs[view][0];
    document.title='GPBS Storage - Admin';
    document.querySelectorAll('[data-view]').forEach(el=>el.classList.toggle('active',el.dataset.view===view));
    $('dashboardView').classList.toggle('hidden',view!=='summary');
    $('tableView').classList.toggle('hidden',view==='summary'||view==='security'||view==='indexMigration'||view==='settings'||view==='superAdmin'||view==='frWeeklySettings'||view==='documentEmails'||view==='modulePrefixes'||view==='cmrModuleWeights'||view==='loadingListParts'||view==='documentTemplates'||view==='repairedModules');
    $('modulePrefixesView').classList.toggle('hidden',view!=='modulePrefixes');
    $('repairedModulesView').classList.toggle('hidden',view!=='repairedModules');
    $('cmrModuleWeightsView').classList.toggle('hidden',view!=='cmrModuleWeights');
    $('documentTemplatesView').classList.toggle('hidden',view!=='documentTemplates');
    $('loadingListPartsView').classList.toggle('hidden',view!=='loadingListParts');
    $('frWeeklySettingsView').classList.toggle('hidden',view!=='frWeeklySettings');
    $('documentEmailsView').classList.toggle('hidden',view!=='documentEmails');
    $('indexMigrationView').classList.toggle('hidden',view!=='indexMigration');
    $('securityView').classList.toggle('hidden',view!=='security');
    $('settingsView').classList.toggle('hidden',view!=='settings');
    $('superAdminView').classList.toggle('hidden',view!=='superAdmin');
    document.querySelector('.admin-user-toolbar').classList.toggle('hidden',view!=='users');
    $('addUserBtn').classList.toggle('hidden',view!=='users'||state.showArchives);
    $('addPlTestCrewBtn').classList.toggle('hidden',view!=='users'||state.showArchives);
    $('addPlTestStaffBtn').classList.toggle('hidden',view!=='users'||state.showArchives);
    $('showArchivedUsers').classList.toggle('hidden',view!=='users');
    $('showArchivedUsers').textContent=state.showArchives?'Wróć do użytkowników':'Pokaż archiwum';
    $('generateMissingPins').classList.toggle('hidden',view!=='users'||state.showArchives);
    $('pinRoleFilter').classList.toggle('hidden',view!=='users'||state.showArchives);
    $('warehouseFilter').classList.add('hidden');
    $('addPartBtn').classList.toggle('hidden',view!=='parts');
    $('routePartAddBtn').classList.toggle('hidden',view!=='routeParts');
    $('routePartImportBtn').classList.toggle('hidden',view!=='routeParts');
    $('routePartSeedBtn').classList.toggle('hidden',view!=='routeParts');
    $('routePartAssignMGBtn').classList.toggle('hidden',view!=='routeParts');
    $('routePartReviewBtn').classList.toggle('hidden',view!=='routeParts');
    $('vehicleAddPartBtn').classList.toggle('hidden',view!=='vehicleParts');
    $('boxAddPartBtn').classList.toggle('hidden',view!=='boxParts');
    $('showBoxWarehouseFormBtn').classList.toggle('hidden',
      view!=='warehouses'||!state.isSuperAdmin||state.showWarehouseArchives);
    $('showArchivedWarehousesBtn').classList.toggle('hidden',
      view!=='warehouses'||!state.isSuperAdmin);
    $('showArchivedWarehousesBtn').textContent=state.showWarehouseArchives
      ?'Wróć do magazynów':'Archiwum';
    $('warehouseCreation').classList.add('hidden');
    $('showBoxWarehouseFormBtn').setAttribute('aria-expanded','false');
    $('tableSearch').value='';
    $('tableTitle').textContent=defs[view][0];
    $('tableDescription').textContent=view==='warehouses'&&state.showWarehouseArchives
      ?'Zarchiwizowane magazyny. Wszystkie zapisane dane pozostają w bazie.'
      :defs[view][1];
    message();
  }

  async function navigate(view) {
    if(view==='superAdmin'&&!state.isSuperAdmin)return;
    showView(view);
    closeSide();
    try {
      if(view==='crewRegistrations'){
        const data=await api(view);
        if(state.view!==view)return;
        state.records=data.rows||[];
        $('crewRegistrationsNav').textContent='Zgłoszenia ekip PL ('+data.count+')';
        $('tableDescription').textContent=data.enabled?'Link rejestracyjny: '+location.origin+'/rejestracja/':'Rejestracja wyłączona. Wymaga konfiguracji Cloudflare i migracji D1.';
        renderList();return;
      }
      if(view==='security'){await Promise.all([loadInventoryPinStatus(),loadBoxSupplyPinStatus()]);return;}
      if(view==='settings'||view==='repairedModules') return;
      if(view==='modulePrefixes'){
        resetModulePrefixEditor();
        await refreshModulePrefixes();
        return;
      }
      if(view==='documentTemplates'){await loadCmrTemplate();return;}
      if(view==='cmrModuleWeights'){
        await refreshCmrModuleWeights();
        return;
      }
      if(view==='loadingListParts'){
        await refreshLoadingListParts();
        return;
      }
      if(view==='documentEmails'){
        await loadDocumentEmails();
        return;
      }
      if(view==='frWeeklySettings'){
        const settings=await api('frWeeklySettings');
        $('frWeeklyEnabled').checked=Boolean(settings.enabled);
        $('frWeeklyDay').value=String(settings.weekday||5);
        $('frWeeklyTime').value=settings.time||'16:00';
        $('frWeeklyMessage').value=settings.message||'';
        $('frWeeklyPushNotice').textContent=settings.enabled
          ?'Harmonogram zapisany. Powiadomienia na zamkniętym telefonie wymagają dodatkowo konfiguracji Web Push w Cloudflare.'
          :'Harmonogram wyłączony.';
        return;
      }
      if(view==='superAdmin'){
        const details=await api('superAdmin');
        $('superAdminStatus').textContent=details.unifiedPin
          ?'Wspólny PIN D1 jest już aktywny.'
          :'Aktualnie trwa przejście z konta FR na wspólny PIN D1.';
        return;
      }
      if(view==='indexMigration'){
        const result=await api('indexMigration');
        state.records=result.parts||[];
        if(state.view===view)renderIndexMigration();
        return;
      }
      if(view==='summary') {
        const [summary,usage]=await Promise.all([
          api('summary'),api('usage').catch(()=>null)
        ]);
        if(state.view===view){
          renderSummary(summary);
          renderUsage(usage);
        }
      } else {
        if(view==='users') {
          const [users,setup]=await Promise.all([api('users'),api('pinStatus')]);
          state.records=users;
          state.pinReady=Boolean(setup.available);
          $('generateMissingPins').textContent=state.pinReady?'Generuj brakujące PIN-y':'Skonfiguruj generator PIN-ów';
        } else {
          const response=await api(view);
          state.records=(view==='parts'||view==='newParts'||view==='boxParts'||view==='vehicleParts'||view==='routeParts')
            ?response.parts:response;
          if(view==='newParts')setNewPartsBadge(state.records.length);
          if(view==='vehicleParts'&&state.view===view){
            $('tableDescription').textContent=
              'Źródło: Stock FR GPBS → Samochody · '+response.parts.length+
              ' pozycji · '+response.matchedParts+' powiązanych z katalogiem D1 · '+
              response.unresolved+' do dopasowania. Ilości wymagane dotyczą jednego auta.';
          }
          if(view==='boxParts'){
            state.boxPartsSource=response;
            if(state.view===view){
              $('tableDescription').textContent=
                'Aktywne pozycje katalogu BOX: '+response.parts.length+
                '. Usunięcie nie zmienia głównego katalogu ani historii.';
            }
          }
        }
        if(state.view===view)renderList();
      }
    } catch(error){message(error.message,'error');}
  }

  function syncWarehouseTemplate(){
    const market=$('warehouseMarket').value;
    const type=$('warehouseKind');
    for(const opt of type.options)opt.disabled=market==='PL'&&opt.value!=='GPBS';
    if(market==='PL')type.value='GPBS';
    const kind=type.value;
    const template=market==='PL'?'Tychy':kind==='BOX'?'Box Toulouse':
      kind==='BOVIS'?'Bovis Paryż':'Belleville';
    $('warehouseTemplateHint').textContent=template;
    $('boxWarehouseName').placeholder=market==='PL'?'Np. Kraków':
      kind==='BOX'?'Np. Lyon':kind==='BOVIS'?'Np. Bordeaux':'Np. Lyon';
  }
  async function createBoxQrWarehouse(event) {
    event.preventDefault();
    const button=$('boxWarehouseAdd');
    const name=$('boxWarehouseName').value.trim();
    const market=$('warehouseMarket').value,kind=$('warehouseKind').value;
    if(!name||!market||!kind)return;
    const template=$('warehouseTemplateHint').textContent;
    if(!await confirmAction({
      title:'Dodać nowy magazyn '+name+'?',
      description:'Rynek: '+(market==='PL'?'Polska':'Francja')+
        ' · Typ: '+kind+' · Układ: '+template+'. Bez kopiowania stanów i historii.',
      confirmLabel:'Dodaj magazyn'
    }))return;
    busy(button,true);
    try{
      const result=await post({action:'warehouseCreate',market,kind,name});
      state.records=await api('warehouses');
      if(state.view==='warehouses')renderList();
      $('boxWarehouseForm').reset();syncWarehouseTemplate();
      $('warehouseCreation').classList.add('hidden');
      $('showBoxWarehouseFormBtn').setAttribute('aria-expanded','false');
      message('Dodano magazyn '+result.warehouse.name+
        ' z układem '+template+'.'+(result.warehouse.code?' Wygenerowano kod QR.':''),'info');
      if(result.warehouse.code)showBoxQr(result.warehouse);
    }catch(error){message(error.message||'Nie udało się dodać magazynu.','error');}
    finally{busy(button,false);}
  }
  function warehouseDeletionProtected(warehouse){
    return ['PL-TYCHY','FR-TOULOUSE','FR-PARIS','FR-BELLEVILLE']
      .includes(String(warehouse?.id||''));
  }
  function openWarehouseEditor(warehouse){
    state.warehouseEditing=warehouse;
    $('warehouseEditDescription').textContent=warehouse.name+' · '+
      (warehouse.country_code==='PL'?'Polska':'Francja')+' · '+(warehouse.kind||'GPBS');
    $('warehouseEditStatus').value=warehouse.active?'1':'0';
    $('warehouseDeleteOpen').classList.toggle('hidden',warehouseDeletionProtected(warehouse));
    $('warehouseEditDialog').showModal();
  }
  async function saveWarehouseEditor(event){
    event.preventDefault();
    const warehouse=state.warehouseEditing;
    if(!warehouse)return;
    const active=$('warehouseEditStatus').value==='1';
    if(active===Boolean(warehouse.active)){$('warehouseEditDialog').close();return;}
    if(!await confirmAction({
      title:active?'Aktywować magazyn?':'Dezaktywować magazyn?',
      description:warehouse.name+(active?' będzie ponownie dostępny do pracy.':
        ' nie będzie przyjmować nowych operacji. Historia zostaje zachowana.'),
      confirmLabel:active?'Aktywuj':'Dezaktywuj'
    }))return;
    const button=$('warehouseEditSave');busy(button,true);
    try{
      await post({action:'warehouseStatus',warehouseId:warehouse.id,active});
      $('warehouseEditDialog').close();
      await refreshManagedWarehouses();
      message('Zapisano status magazynu '+warehouse.name+'.','info');
    }catch(error){message(error.message,'error');}
    finally{busy(button,false);}
  }
  function openWarehouseArchiveDialog(){
    const warehouse=state.warehouseEditing;if(!warehouse)return;
    $('warehouseEditDialog').close();
    $('warehouseArchiveForm').reset();
    $('warehouseArchiveError').hidden=true;
    $('warehouseArchiveError').textContent='';
    $('warehouseArchiveDescription').textContent='Magazyn '+warehouse.name+
      ' zostanie przeniesiony do archiwum. Dane i historia pozostaną zachowane.';
    $('warehouseArchiveDialog').showModal();
    $('warehouseArchivePin').focus();
  }
  async function archiveManagedWarehouse(event){
    event.preventDefault();
    const warehouse=state.warehouseEditing;if(!warehouse)return;
    const button=$('warehouseArchiveConfirm');busy(button,true);
    try{
      await post({action:'warehouseArchive',warehouseId:warehouse.id,
        pin:$('warehouseArchivePin').value});
      $('warehouseArchiveDialog').close();
      $('warehouseArchiveForm').reset();
      state.warehouseEditing=null;
      await refreshManagedWarehouses();
      message('Przeniesiono magazyn '+warehouse.name+' do archiwum.','info');
    }catch(error){
      $('warehouseArchivePin').value='';
      $('warehouseArchiveError').textContent=error.message;
      $('warehouseArchiveError').hidden=false;
    }finally{busy(button,false);}
  }
  function openWarehouseDeleteDialog(warehouse){
    if(!warehouse||warehouse.not_configured||warehouseDeletionProtected(warehouse))return;
    state.warehouseEditing=warehouse;
    if($('warehouseEditDialog').open)$('warehouseEditDialog').close();
    $('warehouseDeleteForm').reset();
    $('warehouseDeleteError').hidden=true;
    $('warehouseDeleteError').textContent='';
    $('warehouseDeleteDescription').textContent='Magazyn '+warehouse.name+
      ' · '+(warehouse.country_code==='PL'?'Polska':'Francja')+
      '. Ta operacja usunie jego pustą kartę i kod QR, jeśli istnieje.';
    $('warehouseDeleteDialog').showModal();
    $('warehouseDeletePin').focus();
  }
  async function deleteManagedWarehouse(event){
    event.preventDefault();
    const warehouse=state.warehouseEditing;
    if(!warehouse||warehouseDeletionProtected(warehouse))return;
    const button=$('warehouseDeleteConfirm');busy(button,true);
    try{
      const result=await post({
        action:'warehouseDelete',warehouseId:warehouse.id,pin:$('warehouseDeletePin').value
      });
      $('warehouseDeleteDialog').close();
      state.warehouseEditing=null;
      await refreshManagedWarehouses();
      message('Usunięto pusty magazyn '+(result.name||warehouse.name)+'.','info');
    }catch(error){
      $('warehouseDeletePin').value='';
      $('warehouseDeleteError').textContent=error.message||'Nie można usunąć magazynu.';
      $('warehouseDeleteError').hidden=false;
    }finally{busy(button,false);}
  }
  async function restoreManagedWarehouse(warehouse){
    if(!await confirmAction({
      title:'Przywrócić magazyn '+warehouse.name+'?',
      description:'Magazyn wróci na listę jako nieaktywny. Jego historia pozostanie zachowana.',
      confirmLabel:'Przywróć'
    }))return;
    try{
      await post({action:'warehouseRestore',warehouseId:warehouse.id});
      await refreshManagedWarehouses();
      message('Przywrócono magazyn '+warehouse.name+' jako nieaktywny.','info');
    }catch(error){message(error.message,'error');}
  }
  async function refreshManagedWarehouses(){
    const response=await api('warehouses');
    if(state.view!=='warehouses')return;
    state.records=response;renderList();
  }

  function showBoxQr(warehouse) {
    const code=String(warehouse?.code||'');
    if(!code){message('Ten magazyn nie ma kodu QR.','error');return;}
    if(typeof QRCode!=='function'){
      message('Moduł tworzenia QR nie został załadowany. Odśwież panel.','error');return;
    }
    $('boxQrDialogTitle').textContent='Kod QR · '+warehouse.name;
    $('boxQrPrintName').textContent=warehouse.name;
    $('boxQrPrintCode').textContent=code;
    const preview=$('boxQrPreview');preview.replaceChildren();
    try{
      new QRCode(preview,{
        text:code,width:256,height:256,
        colorDark:'#000000',colorLight:'#ffffff',
        correctLevel:QRCode.CorrectLevel.H
      });
      state.boxQrCurrent=warehouse;
      $('boxQrDialog').showModal();
    }catch(error){message('Nie udało się narysować kodu QR.','error');}
  }

  function downloadBoxQr() {
    const code=state.boxQrCurrent?.code;
    const preview=$('boxQrPreview');
    const canvas=preview.querySelector('canvas');
    const img=preview.querySelector('img');
    const url=img?.src?.startsWith('data:image')?img.src:
      canvas?.toDataURL?.('image/png');
    if(!url){message('Nie można pobrać QR. Odśwież panel i spróbuj ponownie.','error');return;}
    const a=document.createElement('a');
    a.href=url;a.download='GPBS-BOX-'+String(state.boxQrCurrent.id)+'-'+code+'.png';
    a.click();
  }

  function closeSide() {
    $('sidebar').classList.remove('open');
    $('sideOverlay').classList.add('hidden');
  }

  function randomSessionKey() {
    // 48 random bytes -> 64-character base64 secret. Never sent to server.
    const bytes=new Uint8Array(48);
    crypto.getRandomValues(bytes);
    let str='';
    for(const byte of bytes)str+=String.fromCharCode(byte);
    return btoa(str);
  }

  function generateSessionKey() {
    $('sessionSecretOutput').value=randomSessionKey();
    $('copySessionSecret').disabled=false;
    message('Wygenerowano nowy, prywatny klucz. Skopiuj go i wklej do Cloudflare.', 'info');
  }

  async function copySessionKey() {
    const field=$('sessionSecretOutput');
    if(!field.value)return;
    try {
      await navigator.clipboard.writeText(field.value);
      message('Skopiowano klucz. Wklej go do Cloudflare jako PANEL_SESSION_SECRET.', 'info');
    }catch {
      field.type='text';field.focus();field.select();
      message('Zaznaczony klucz skopiuj skrótem Ctrl+C i wklej do Cloudflare.', 'info');
    }
  }

  const EXTRA_RIGHTS=[
    {key:'stocks',label:'Podgląd stanów magazynowych'},
    {key:'pz',label:'Przyjęcia (PZ)'},
    {key:'wz',label:'Wydania (WZ)'},
    {key:'inventory',label:'Inwentaryzacje'},
    {key:'labels',label:'Drukowanie etykiet'},
    {key:'bovis',label:'Podgląd Bovis (Office FR)'}
  ];
  function openPermissionsDialog(user){
    $('permissionsUserId').value=user.id;
    $('permissionsUserName').textContent=user.name+' · '+user.role_code;
    const frozen=Boolean(user.owner_protected);
    $('permissionsOwnerHint').hidden=!frozen;
    $('saveUserPermissions').disabled=frozen;
    for(const right of EXTRA_RIGHTS){
      const input=$('right-'+right.key);
      input.checked=frozen||(right.key==='bovis'?user.extra_permissions?.bovis===true:user.extra_permissions?.[right.key]!==false);
      input.disabled=frozen;
    }
    $('userPermissionsDialog').showModal();
  }
  async function saveUserPermissions(event){
    event.preventDefault();
    const button=$('saveUserPermissions');
    const id=$('permissionsUserId').value;
    if(!id)return;
    const permissions=Object.fromEntries(EXTRA_RIGHTS.map(right=>[
      right.key,$('right-'+right.key).checked
    ]));
    busy(button,true);
    try{
      const result=await post({action:'setUserPermissions',userId:id,permissions});
      const user=state.records.find(x=>x.id===id);
      if(user)user.extra_permissions=result.permissions;
      $('userPermissionsDialog').close();
      message('Zapisano indywidualne uprawnienia użytkownika.','info');
    }catch(error){message(error.message||'Nie udało się zapisać uprawnień.','error');}
    finally{busy(button,false);}
  }

  async function openUserDialog(existing=null) {
    try {
      const [roles,warehouses]=await Promise.all([
        api('roles'),api('warehouseOptions')
      ]);
      const form=$('createUserForm');form.reset();
      $('editUserId').value=existing?.id||'';
      $('userDialogTitle').textContent=existing?'Edytuj użytkownika':'Nowy użytkownik';
      $('userName').value=existing?.name||'';
      $('userFirstName').value=existing?.first_name||'';
      $('userLastName').value=existing?.last_name||'';
      $('userPhone').value=existing?.phone||'';
      const protectedAdmin=Boolean(existing?.owner_protected||String(existing?.name||'').trim().toUpperCase()==='JJ');
      $('userStatusRow').hidden=!existing;
      $('userStatus').value=existing?(existing.active?'1':'0'):'1';
      $('userStatus').disabled=protectedAdmin;
      $('archiveUserBtn').hidden=!existing||protectedAdmin;

      $('protectedAdminHint').hidden=!protectedAdmin;

      const roleInput=$('userRole');roleInput.replaceChildren();
      roleInput.disabled=protectedAdmin;
      for(const role of roles) {
        if(role.code==='ADMIN'&&!protectedAdmin)continue;
        const option=document.createElement('option');
        option.value=role.code;option.textContent=role.name;
        roleInput.append(option);
      }
      if(existing)roleInput.value=existing.role_code==='ADMIN'&&!protectedAdmin?'KIEROWNIK':existing.role_code;
      const pl=$('userMarketPL'),fr=$('userMarketFR'),mobile=$('userAppMobile'),office=$('userAppOffice');
      pl.checked=Boolean(existing?.market_pl);fr.checked=Boolean(existing?.market_fr);
      mobile.checked=Boolean(existing?.app_mobile);office.checked=Boolean(existing?.app_office);
      for(const input of [pl,fr,mobile,office])input.disabled=protectedAdmin;
      const updateRoleAccess=()=>{
        const isCrew=roleInput.value==='EKIPA';
        office.disabled=protectedAdmin||isCrew;
        if(isCrew)office.checked=false;
        $('userName').minLength=isCrew&&fr.checked?1:2;
      };
      roleInput.onchange=updateRoleAccess;
      fr.onchange=updateRoleAccess;
      updateRoleAccess();

      const assigned=new Set((existing?.warehouses||'').split(',').map(x=>x.trim()).filter(Boolean));
      const field=$('userWarehouses');field.replaceChildren();
      const legend=document.createElement('legend');
      legend.textContent='Dostęp do magazynów (opcjonalnie)';field.append(legend);
      for(const warehouse of warehouses.filter(w=>w.active||assigned.has(w.id))) {
        const row=document.createElement('div');row.className='checkbox-row';
        const checkbox=document.createElement('input');
        checkbox.type='checkbox';checkbox.value=warehouse.id;
        checkbox.id='grant-'+warehouse.id;
        checkbox.checked=assigned.has(warehouse.id);
        checkbox.disabled=protectedAdmin;
        const label=document.createElement('label');label.htmlFor=checkbox.id;
        label.textContent=warehouse.name+' ('+warehouse.country_code+')'+(warehouse.active?'':' — nieaktywny');
        row.append(checkbox,label);field.append(row);
      }
      $('userDialog').showModal();
    }catch(error){message(error.message,'error');}
  }

  async function addPlTestCrew(){
    const button=$('addPlTestCrewBtn');
    if(!await confirmAction({
      title:'Utworzyć testową ekipę TEST (PL)?',
      description:'Konto będzie wyłącznie polskie, bez dostępu do magazynów i bez PIN-u. Po testach użyjesz Usuń trwale, aby skasować ekipę razem z jej trasami demonstracyjnymi.',
      confirmLabel:'Utwórz'
    }))return;
    busy(button,true);
    try{
      const result=await post({
        action:'createStaff',nickname:'TEST',firstName:'',lastName:'',phone:'',
        role:'EKIPA',crewMarket:'PL',warehouses:[],testCrew:true
      });
      state.records=await api('users');
      if(state.view==='users')renderList();
      message('Utworzono TEST PL bez PIN-u. Nadaj PIN przy ekipie, aby zalogować się na telefonie.','info');
    }catch(error){
      message(error.message||'Nie udało się utworzyć testowej ekipy.','error');
    }finally{busy(button,false);}
  }

  async function addPlTestStaff(){
    const button=$('addPlTestStaffBtn');
    if(!await confirmAction({
      title:'Utworzyć konta testowe Tychy i Office?',
      description:'TEST-MAG: magazynier Tychy, tylko aplikacja mobilna. TEST-OFFICE: koordynator PL, tylko Office, bez przypisanego magazynu. Oba konta otrzymają oddzielne PIN-y. Istniejące konta nie zostaną zmienione.',
      confirmLabel:'Utwórz konta'
    }))return;
    busy(button,true);
    try{
      const result=await post({action:'createPlTestStaff'});
      showGeneratedPins(result.pins||[]);
      state.records=await api('users');
      if(state.view==='users')renderList();
      message('Utworzono TEST-MAG i TEST-OFFICE. Zapisz PIN-y przed zamknięciem okna.','info');
    }catch(error){message(error.message||'Nie udało się utworzyć kont testowych.','error');}
    finally{busy(button,false);}
  }

  async function saveUser(event) {
    event.preventDefault();
    const button=$('saveUser');busy(button,true);
    try{
      const warehouses=[...$('userWarehouses').querySelectorAll('input:checked')].map(x=>x.value);
      const userId=$('editUserId').value;
      const body={
        action:userId?'updateStaff':'createStaff',
        nickname:$('userName').value.trim(),
        firstName:$('userFirstName').value.trim(),
        lastName:$('userLastName').value.trim(),
        phone:$('userPhone').value.trim(),
        role:$('userRole').value,
        crewMarket:$('userRole').value==='EKIPA' ? ($('userMarketFR').checked?'FR':$('userMarketPL').checked?'PL':null) : null,
        markets:{PL:$('userMarketPL').checked,FR:$('userMarketFR').checked},
        apps:{mobile:$('userAppMobile').checked,office:$('userAppOffice').checked},
        warehouses,
        ...(userId?{userId,active:Number($('userStatus').value)}:{})
      };
      await post(body);
      $('userDialog').close();
      state.records=await api('users');
      if(state.view==='users')renderList();
      message(userId?'Zapisano zmiany użytkownika.':'Dodano użytkownika bez PIN-u.','info');
    }catch(error){message(error.message,'error');}
    finally{busy(button,false);}
  }

  async function archiveCurrentUser(){
    const id=$('editUserId').value;
    const user=state.records.find(item=>item.id===id);
    if(!user||user.owner_protected)return;
    await archiveUser(id,user.name,$('archiveUserBtn'),true);
  }

  async function archiveUser(id,nickname,button,closeEditor=false){
    if(!id||state.showArchives)return;
    if(!await confirmAction({
      title:'Usunąć użytkownika '+nickname+'?',
      description:'Konto zostanie przeniesione do archiwum, zdezaktywowane i utraci PIN. Wszystkie zapisane dokumenty, ruchy i historia operacji pozostaną zachowane. Konto można później przywrócić.',
      confirmLabel:'Usuń użytkownika',danger:true
    }))return;
    busy(button,true);
    try{
      const result=await post({action:'archiveUser',userId:id});
      if(closeEditor)$('userDialog').close();
      state.expandedUserId=null;
      state.records=state.records.filter(item=>item.id!==id);
      if(state.view==='users')renderList();
      message(result.message||('Użytkownik '+nickname+' przeniesiony do archiwum.'),'info');
    }catch(error){message(error.message||'Nie udało się usunąć użytkownika.','error');}
    finally{busy(button,false);}
  }

  async function reviewCrewCarClaim(user,decision,correctedPlate,button){
    if(!user?.car_pending_plate)return;
    const newPlate=String(correctedPlate||'').toUpperCase().replace(/\s+/g,'');
    if(decision==='CORRECT'&&(!/^[A-Z0-9-]{3,20}$/.test(newPlate)||
      newPlate===user.car_pending_plate)){
      message('Wpisz poprawny, inny numer rejestracyjny.','error');return;
    }
    if(!await confirmAction({
      title:decision==='APPROVE'?'Zatwierdzić samochód '+user.car_pending_plate+' dla '+user.name+'?':
        decision==='REJECT'?'Odrzucić samochód '+user.car_pending_plate+'?':
        'Poprawić numer na '+newPlate+'?',
      description:decision==='APPROVE'
        ?'Nowa ekipa przejmie samochód, a jej zapisana inwentaryzacja zostanie zatwierdzona.'
        :decision==='REJECT'?'Zgłoszenie i oczekująca inwentaryzacja nie zmienią stanów samochodu.':
        'Skorygowana rejestracja zostanie przypisana, jeśli nie ma konfliktu.',
      confirmLabel:decision==='APPROVE'?'Zatwierdź':decision==='REJECT'?'Odrzuć':'Popraw',
      danger:decision==='REJECT'
    }))return;
    busy(button,true);
    try{
      const result=await post({action:'resolveFrCarClaim',userId:user.id,decision,
        ...(decision==='CORRECT'?{correctedPlate:newPlate}:{})});
      state.records=await api('users');
      if(state.view==='users')renderList();
      message(result.message||'Zapisano zmianę samochodu.','info');
    }catch(error){message(error.message||'Nie udało się zapisać decyzji.','error');}
    finally{busy(button,false);}
  }

  async function deletePlTestStaff(user,button){
    if(!user?.id||!user.is_pl_test_staff||user.owner_protected)return;
    if(!await confirmAction({
      title:'Trwale usunąć konto '+user.name+'?',
      description:'Usuniemy konto testowe i PIN. Jeżeli pozostały powiązane dokumenty lub operacje, usuwanie zostanie zablokowane. Stany magazynowe nie zostaną zmienione.',
      confirmLabel:'Usuń',danger:true
    }))return;
    busy(button,true);
    try{
      const result=await post({action:'deletePlTestStaff',userId:user.id});
      state.expandedUserId=null;state.records=state.records.filter(item=>item.id!==user.id);
      if(state.view==='users')renderList();
      message(result.message||'Konto testowe usunięte.','info');
    }catch(error){message(error.message||'Nie udało się usunąć konta testowego.','error');}
    finally{busy(button,false);}
  }

  async function deleteUnusedCrew(user,button) {
    if(!user?.id||user.role_code!=='EKIPA'||!user.is_pl_test||user.owner_protected)return;
    if(!await confirmAction({
      title:'Trwale usunąć ekipę '+user.name+'?',
      description:'Usuniemy konto TEST PL, PIN oraz przypisane do niej trasy demonstracyjne z historią i zdjęciami. Prawdziwe trasy i stany magazynowe pozostaną bez zmian.',
      confirmLabel:'Usuń',danger:true
    }))return;
    busy(button,true);
    const parent=button.parentElement;
    parent?.querySelector('.crew-delete-error')?.remove();
    try {
      const result=await post({action:'deleteUnusedCrew',userId:user.id});
      state.expandedUserId=null;
      state.records=state.records.filter(item=>item.id!==user.id);
      if(state.view==='users')renderList();
      message(result.message||('Ekipa '+user.name+' została trwale usunięta z D1.'),'info');
    }catch(error){
      const content=error.message||'Nie udało się usunąć ekipy.';
      message(content,'error');
      if(parent){
        const note=document.createElement('span');
        note.className='crew-delete-error';
        note.setAttribute('role','alert');
        note.style.cssText='display:block;color:#d9534f;font-size:12px;margin-top:5px;max-width:280px;white-space:normal';
        note.textContent=content;
        parent.append(note);
      }
    }finally{busy(button,false);}
  }

  async function restoreUser(user) {
    if(!await confirmAction({
      title:'Przywrócić '+user.name+' z archiwum?',
      description:'Konto pozostanie nieaktywne i będzie wymagać nadania nowego PIN-u.',
      confirmLabel:'Przywróć'
    }))return;
    try {
      await post({action:'restoreUser',userId:user.id});
      state.expandedUserId=null;
      state.records=await api('users');
      if(state.view==='users')renderList();
      message('Przywrócono '+user.name+' jako nieaktywnego. Edytuj status, gdy ma wrócić do pracy.','info');
    }catch(error){message(error.message,'error');}
  }

  // The WhatsApp message is created only in the browser while the one-time PIN
  // is visible. Neither the message nor its PIN is persisted or sent to the API.
  function pinMessage(pin) {
    return [
      'Aplikacja GPBS Storage',
      '',
      'Link do aplikacji:',
      'https://selfstorage-43f.pages.dev/',
      '',
      'PIN: '+pin,
      '',
      'Proszę nie udostępniać PIN-u innym osobom.'
    ].join('\n');
  }

  async function copyPinMessage(pin, label) {
    try {
      await navigator.clipboard.writeText(pinMessage(pin));
      message('Skopiowano wiadomość dla '+label+'. Możesz wkleić ją w WhatsApp.','info');
    } catch {
      message('Nie udało się skopiować wiadomości. Spróbuj ponownie przed zamknięciem okna.','error');
    }
  }

  function showGeneratedPins(entries) {
    const dialog=$('generatedPinsDialog');
    const target=$('generatedPinsResults');target.replaceChildren();
    const valid=entries.map(item=>({
      label:String(item.name||item.userId||'Użytkownik'),
      pin:String(item.pin||'')
    })).filter(item=>/^\d{4}$/.test(item.pin));
    const isBulk=valid.length>1;
    const lines=[];
    for(const {label,pin} of valid) {
      const row=document.createElement('div');row.className='pin-result-item';
      const who=document.createElement('strong');who.textContent=label;
      const value=document.createElement('code');value.textContent=pin;
      row.append(who,value);
      if(isBulk){
        const copy=document.createElement('button');
        copy.type='button';
        copy.className='btn mini pin-copy-message';
        copy.textContent='Kopiuj wiadomość';
        copy.addEventListener('click',()=>copyPinMessage(pin,label));
        row.append(copy);
      }
      target.append(row);
      lines.push(label+': '+pin);
    }
    // With one PIN the main Copy button is a ready-to-send WhatsApp message.
    // For a batch preserve the existing named PIN list and offer per-user copies.
    state.generatedPinText=isBulk?lines.join('\n'):(valid.length?pinMessage(valid[0].pin):'');
    $('copyGeneratedPins').textContent=isBulk?'Kopiuj listę PIN-ów':'Kopiuj wiadomość';
    $('copyGeneratedPins').disabled=valid.length===0;
    dialog.showModal();
  }

  function dismissGeneratedPins() {
    $('generatedPinsDialog').close();
    $('generatedPinsResults').replaceChildren();
    state.generatedPinText='';
    $('copyGeneratedPins').disabled=true;
  }

  async function copyGeneratedPins() {
    if(!state.generatedPinText)return;
    try {
      await navigator.clipboard.writeText(state.generatedPinText);
      message($('copyGeneratedPins').textContent==='Kopiuj wiadomość'
        ?'Skopiowano wiadomość. Możesz wkleić ją w WhatsApp.'
        :'Skopiowano listę PIN-ów. Nie udostępniaj całej listy pracownikom.','info');
    } catch {
      message('Kopiowanie się nie powiodło. Zapisz PIN-y przed zamknięciem okna.','error');
    }
  }

  async function generateUserPin(user,reset=false) {
    if(!state.pinReady) {
      message('Najpierw skonfiguruj PIN_PEPPER w zakładce Bezpieczeństwo.','error');
      return;
    }
    if(reset&&!await confirmAction({
      title:'Resetować PIN użytkownika '+user.name+'?',
      description:'Stary PIN przestanie działać. Nowy PIN wyświetli się tylko raz.',
      confirmLabel:'Resetuj PIN',danger:true
    }))return;
    try {
      const result=await post({action:reset?'pinReset':'pinGenerate',userId:user.id});
      const pins=result.pins||[result];
      showGeneratedPins(pins); // immediately show one-time secrets before any other request
      try {
        state.records=await api('users');
        if(state.view==='users')renderList();
      } catch {
        message('PIN zapisany. Nie udało się odświeżyć listy; skopiuj PIN teraz.','error');
      }
    } catch(error) { message(error.message,'error'); }
  }

  async function generateMissingPins() {
    if(!state.pinReady) {
      navigate('security');
      message('Wygeneruj klucz PIN_PEPPER i zapisz go w Cloudflare jako Secret.','info');
      return;
    }
    const role=$('pinRoleFilter').value;
    const missing=state.records.filter(user=>user.active&&!user.has_pin&&(!role||user.role_code===role));
    if(!missing.length) {
      message('W wybranej grupie nie ma aktywnych użytkowników bez PIN-u.','info');
      return;
    }
    const limited=Math.min(missing.length,100);
    if(!await confirmAction({
      title:'Wygenerować PIN-y dla '+limited+' użytkowników?',
      description:'Nowe PIN-y dostaną tylko osoby, które ich jeszcze nie mają. Istniejące PIN-y pozostaną bez zmian.',
      confirmLabel:'Generuj PIN-y'
    }))return;
    const button=$('generateMissingPins');busy(button,true);
    try {
      const result=await post({action:'pinGenerateMissing',role});
      if(result.generated) showGeneratedPins(result.pins||[]);
      else message('Nie wygenerowano nowych PIN-ów. Dane mogły się już zmienić.','info');
      try {
        state.records=await api('users');
        if(state.view==='users')renderList();
      } catch {
        message('PIN-y zapisano, ale lista nie została odświeżona. Skopiuj PIN-y teraz.','error');
      }
    } catch(error){message(error.message,'error');}
    finally{busy(button,false);}
  }

  function generatePepper() {
    $('pinPepperOutput').value=randomSessionKey();
    $('copyPinPepper').disabled=false;
    message('Skopiuj nowy klucz i zapisz w Cloudflare jako PIN_PEPPER (Secret).','info');
  }

  async function copyPepper() {
    const value=$('pinPepperOutput').value;
    if(!value)return;
    try {
      await navigator.clipboard.writeText(value);
      message('Skopiowano klucz PIN_PEPPER. Wklej go do Cloudflare.','info');
    } catch {
      const field=$('pinPepperOutput');field.type='text';field.select();
      message('Skopiuj zaznaczony klucz Ctrl+C.','info');
    }
  }

  async function submitSuperAdminCredential(event){
    event.preventDefault();
    if(!state.isSuperAdmin){message('Brak dostępu do tej funkcji.','error');return;}
    const pinMode=event.currentTarget.id==='superPinForm';
    const button=$(pinMode?'superPinSave':'superPasswordSave');
    busy(button,true);
    try{
      const currentPassword=$(pinMode?'superPinPassword':'superPasswordCurrent').value;
      const currentPin=$(pinMode?'superPinCurrent':'superPasswordPin').value.trim();
      const payload={action:'superAdminChange',credentialType:pinMode?'pin':'password',
        currentPassword,currentPin};
      if(pinMode){
        payload.newPin=$('superPinNew').value.trim();
        payload.confirmPin=$('superPinConfirm').value.trim();
        if(payload.newPin!==payload.confirmPin)throw Error('Nowe PIN-y nie są identyczne.');
      }else{
        payload.newPassword=$('superPasswordNew').value;
        payload.confirmPassword=$('superPasswordConfirm').value;
        if(payload.newPassword!==payload.confirmPassword)throw Error('Nowe hasła nie są identyczne.');
      }
      await post(payload);
      logoutLocally();
      $('loginNotice').textContent=pinMode
        ?'PIN zmieniony. Zaloguj się nowym PIN-em i dotychczasowym hasłem.'
        :'Hasło zmienione. Zaloguj się nowym hasłem i dotychczasowym PIN-em.';
      $('loginNotice').classList.remove('hidden');
      setError('');
    }catch(error){
      $('superPinForm').reset();
      $('superPasswordForm').reset();
      message(error.message||'Zmiana nie została zapisana.','error');
    }finally{busy(button,false);}
  }

  async function performLogin(event) {
    event.preventDefault();
    const button=$('loginButton');
    busy(button,true);
    setError('');
    $('loginNotice').classList.add('hidden');
    try{
      const payload={
        action:'login',
        password:$('panelPassword').value,
        pin:$('panelPin').value.trim()
      };
      await post(payload);
      $('panelPassword').value='';
      $('panelPin').value='';
      state.loggedIn=true;
      $('loginWrap').classList.add('hidden');
      $('app').classList.remove('hidden');
      await navigate('summary');
    }catch(error){setError(error.message);}
    finally{busy(button,false);}
  }

  async function performLogout() {
    try{await post({action:'logout'});}catch{}
    logoutLocally();
  }



  let moduleCatalog={groups:[],types:[],prefixes:[]},moduleCatalogEdit=null;
  let moduleCatalogSaving=false;
  function resetModulePrefixEditor(){
    if(moduleCatalogSaving)return;
    moduleCatalogEdit=null;
    const dialog=$('moduleCatalogDialog');if(dialog.open)dialog.close();
    $('modulePrefixForm').reset();
    $('moduleCatalogDialogError').classList.add('hidden');
  }
  function openModuleCatalogEditor(mode,group=null,type=null,prefix=null){
    if(moduleCatalogSaving)return;
    resetModulePrefixEditor();
    const isPrefix=mode==='prefix',isGroup=mode==='group';
    const fixedType=isPrefix&&!!type;
    const unassigned=isPrefix&&!type;
    moduleCatalogEdit={mode,groupId:group?.id||'',typeId:type?.id||'',oldPrefix:prefix?.prefix||'',oldTypeId:prefix?.typeId||''};
    $('moduleCatalogEditorTitle').textContent=isPrefix?(prefix?(fixedType?'Edytuj prefiks':'Przypisz prefiks'):'Dodaj prefiks') : isGroup?(group?'Edytuj grupę':'Nowa grupa'):(type?'Edytuj typ modułu':'Nowy typ — '+group.name);
    const name=$('moduleCatalogName'),code=$('modulePrefixCode'),target=$('moduleCatalogTarget');
    $('moduleCatalogNameWrap').classList.toggle('hidden',isPrefix);name.required=!isPrefix;name.disabled=isPrefix;
    $('moduleCatalogTargetWrap').classList.toggle('hidden',!unassigned);target.required=unassigned;target.disabled=!unassigned;
    $('moduleCatalogCodeWrap').classList.toggle('hidden',!isPrefix);code.required=isPrefix;code.disabled=!isPrefix;
    $('moduleCatalogCodeLabel').textContent=prefix?'Prefiks':'Nowy prefiks';
    $('moduleCatalogContext').classList.toggle('hidden',!fixedType);
    $('moduleCatalogContextGroup').textContent=group?.name||'';
    $('moduleCatalogContextType').textContent=type?.name||'';
    $('moduleCatalogExistingWrap').classList.toggle('hidden',!fixedType);
    const existing=$('moduleCatalogExisting');existing.replaceChildren();
    if(fixedType){
      for(const p of moduleCatalog.prefixes.filter(p=>p.typeId===type.id)){
        const chip=document.createElement('span');chip.className='module-catalog-existing-chip';chip.textContent=p.prefix;existing.append(chip);
      }
      if(!existing.children.length)existing.textContent='Brak przypisanych prefiksów';
    }
    name.value=isGroup?(group?.name||''):(type?.name||'');code.value=prefix?.prefix||'';
    target.replaceChildren(new Option('Wybierz typ modułu',''));
    if(unassigned)for(const g of moduleCatalog.groups){
      const optgroup=document.createElement('optgroup');optgroup.label=g.name;
      for(const t of moduleCatalog.types.filter(t=>t.groupId===g.id&&Number(t.active)))optgroup.append(new Option(t.name,t.id));
      if(optgroup.children.length)target.append(optgroup);
    }
    $('moduleCatalogDialog').showModal();
    (isPrefix?(fixedType?code:target):name).focus();
  }
  function catalogButton(label,fn,cls='btn mini ghost'){
    const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.addEventListener('click',()=>fn(b));return b;
  }
  function catalogChips(items,group,type){
    const wrap=document.createElement('div');wrap.className='module-prefix-group';
    if(!items.length){wrap.textContent='—';return wrap;}
    for(const p of items){
      const chip=document.createElement('span');chip.className='module-prefix-chip';
      const edit=catalogButton(p.prefix,()=>openModuleCatalogEditor('prefix',group,type,p),'module-prefix-edit');
      edit.title='Edytuj / przypisz '+p.prefix;edit.disabled=!!type&&!Number(type.active);
      const del=catalogButton('×',b=>removeModulePrefix(p,b),'module-prefix-remove');del.title='Usuń prefiks '+p.prefix;del.setAttribute('aria-label',del.title);
      chip.append(edit,del);wrap.append(chip);
    }
    return wrap;
  }
  function renderModulePrefixes(){
    const {groups,types,prefixes}=moduleCatalog,target=$('modulePrefixRows');target.replaceChildren();
    for(const g of groups){
      const tr=target.insertRow();tr.className='module-catalog-group-row';
      const header=tr.insertCell();header.colSpan=3;
      const bar=document.createElement('div');bar.className='module-catalog-group-bar';
      const title=document.createElement('strong');title.textContent=g.name;bar.append(title);
      bar.append(catalogButton('Edytuj grupę',()=>openModuleCatalogEditor('group',g),'btn mini ghost catalog-edit'),catalogButton('+ Typ modułu',()=>openModuleCatalogEditor('type',g),'btn mini ghost catalog-add'));header.append(bar);
      const entries=types.filter(t=>t.groupId===g.id);
      if(!entries.length){const empty=target.insertRow().insertCell();empty.colSpan=3;empty.className='module-prefix-empty';empty.textContent='Brak typów modułów.';}
      for(const t of entries){
        const row=target.insertRow();if(!Number(t.active))row.className='module-catalog-archived';
        row.append(td(t.name+(Number(t.active)?'':' · ARCHIWUM'),'module-prefix-type'));
        const codes=row.insertCell();codes.className='module-prefix-code';codes.append(catalogChips(prefixes.filter(p=>p.typeId===t.id),g,t));
        const actions=row.insertCell();actions.className='module-prefix-actions';
        const actionGrid=document.createElement('div');actionGrid.className='module-catalog-action-grid';
        if(Number(t.active))actionGrid.append(catalogButton('+ Prefiks',()=>openModuleCatalogEditor('prefix',g,t),'btn mini ghost catalog-add'),catalogButton('Edytuj',()=>openModuleCatalogEditor('type',g,t),'btn mini ghost catalog-edit'));
        actionGrid.append(catalogButton(Number(t.active)?'Archiwizuj':'Przywróć',b=>archiveModuleType(t,b),'btn mini ghost catalog-archive-slot '+(Number(t.active)?'catalog-archive':'catalog-add')));
        actions.append(actionGrid);
      }
    }
    const unassigned=prefixes.filter(p=>!p.typeId);
    if(unassigned.length){
      const cell=target.insertRow().insertCell();cell.colSpan=3;cell.className='module-catalog-unassigned';cell.textContent='PREFIKSY DO PRZYPISANIA — zachowane dotychczasowe reguły skanera';
      for(const p of unassigned){
        const row=target.insertRow();row.append(td(p.moduleType,'module-prefix-type'));
        const codes=row.insertCell();codes.className='module-prefix-code';codes.append(catalogChips([p],null,null));
        const actions=row.insertCell();actions.append(catalogButton('Przypisz do typu',()=>openModuleCatalogEditor('prefix',null,null,p),'btn mini ghost catalog-edit'));
      }
    }
    $('modulePrefixStatus').textContent='Grupy: '+groups.length+' · Typy: '+types.filter(t=>Number(t.active)).length+' · Prefiksy: '+prefixes.length+(unassigned.length?' · Do przypisania: '+unassigned.length:'');
  }
  async function refreshModulePrefixes(){
    const data=await api('moduleCatalog');
    if(state.view!=='modulePrefixes')return;
    if(!Array.isArray(data?.groups)||!Array.isArray(data?.types)||!Array.isArray(data?.prefixes))throw Error('Nieprawidłowe dane katalogu.');
    moduleCatalog=data;renderModulePrefixes();
  }
  async function saveModulePrefix(event){
    event.preventDefault();const edit=moduleCatalogEdit;if(!edit||moduleCatalogSaving)return;
    const button=$('modulePrefixSave'),name=$('moduleCatalogName').value.trim().toUpperCase(),prefix=$('modulePrefixCode').value.trim().toUpperCase(),typeId=edit.typeId||$('moduleCatalogTarget').value;
    const errorBox=$('moduleCatalogDialogError');errorBox.classList.add('hidden');
    let payload;
    if(edit.mode==='group')payload={action:'moduleCatalogGroupSave',groupId:edit.groupId,name};
    else if(edit.mode==='type')payload={action:'moduleCatalogTypeSave',groupId:edit.groupId,typeId:edit.typeId,name};
    else payload={action:'moduleCatalogPrefixSave',typeId,prefix,oldPrefix:edit.oldPrefix,oldTypeId:edit.oldTypeId};
    moduleCatalogSaving=true;busy(button,true);busy($('modulePrefixCancel'),true);
    try{
      await post(payload);
    }catch(error){
      errorBox.textContent=error.message||'Nie udało się zapisać katalogu.';errorBox.classList.remove('hidden');return;
    }finally{moduleCatalogSaving=false;busy(button,false);busy($('modulePrefixCancel'),false);}
    resetModulePrefixEditor();
    try{await refreshModulePrefixes();message('Zapisano katalog modułów.','success');}
    catch(error){message('Zapisano, ale nie udało się odświeżyć listy. Odśwież panel.','error');}
  }
  async function archiveModuleType(t,button){
    const active=!Number(t.active);
    if(!await confirmAction({title:active?'Przywrócić '+t.name+'?':'Archiwizować '+t.name+'?',description:'Historia i istniejące prefiksy pozostaną zachowane. Na tym etapie skaner nadal rozpoznaje zapisane prefiksy.',confirmLabel:active?'Przywróć':'Archiwizuj',danger:!active}))return;
    busy(button,true);try{await post({action:'moduleCatalogTypeArchive',typeId:t.id,active});resetModulePrefixEditor();await refreshModulePrefixes();message('Zapisano zmianę.','success');}catch(error){message(error.message,'error');}finally{busy(button,false);}
  }
  async function removeModulePrefix(item,button){
    if(!await confirmAction({title:'Usunąć prefiks '+item.prefix+'?',description:'Usunięte zostanie tylko to przypisanie. Pozostałe typy z tym prefiksem pozostaną bez zmian.',confirmLabel:'Usuń prefiks',danger:true}))return;
    busy(button,true);try{await post({action:'moduleCatalogPrefixDelete',prefix:item.prefix,typeId:item.typeId||''});resetModulePrefixEditor();await refreshModulePrefixes();message('Usunięto prefiks.','success');}catch(error){message(error.message,'error');}finally{busy(button,false);}
  }
  const mailTypes=['PZ','WZ','CMR'];
  let emailViewVersion=0;
  function resetDocumentEmails(){
    ++emailViewVersion;
    for(const type of mailTypes){
      const field=$('documentEmails'+type);field.value='';field.disabled=true;
    }
    $('documentEmailsSave').disabled=true;
    $('documentEmailsStatus').textContent='';
  }
  function applyDocumentEmails(recipients){
    for(const type of mailTypes){
      const field=$('documentEmails'+type);
      field.value=(recipients[type]||[]).join('\n');
      field.disabled=false;
    }
    $('documentEmailsSave').disabled=false;
  }
  async function loadDocumentEmails(){
    resetDocumentEmails();
    const version=emailViewVersion;
    $('documentEmailsStatus').textContent='Wczytywanie…';
    try{
      const data=await api('documentEmails');
      if(version!==emailViewVersion||!state.loggedIn||state.view!=='documentEmails')return;
      applyDocumentEmails(data);
      $('documentEmailsStatus').textContent='';
    }catch(error){
      if(version===emailViewVersion&&state.view==='documentEmails')
        $('documentEmailsStatus').textContent=error.message||'Nie udało się wczytać adresów.';
    }
  }
  async function saveDocumentEmails(event){
    event.preventDefault();
    if(!state.loggedIn||state.view!=='documentEmails'||$('documentEmailsSave').disabled)return;
    const version=emailViewVersion;
    const recipients=Object.fromEntries(mailTypes.map(type=>[type,$('documentEmails'+type).value]));
    for(const type of mailTypes)$('documentEmails'+type).disabled=true;
    $('documentEmailsSave').disabled=true;
    $('documentEmailsStatus').textContent='Zapisywanie…';
    try{
      const result=await post({action:'saveDocumentEmails',recipients});
      if(version!==emailViewVersion||!state.loggedIn||state.view!=='documentEmails')return;
      applyDocumentEmails(result.recipients);
      $('documentEmailsStatus').textContent='Zapisano odbiorców.';
    }catch(error){
      if(version===emailViewVersion&&state.loggedIn&&state.view==='documentEmails'){
        for(const type of mailTypes)$('documentEmails'+type).disabled=false;
        $('documentEmailsSave').disabled=false;
        $('documentEmailsStatus').textContent=error.message||'Nie udało się zapisać adresów.';
      }
    }
  }
  async function loadBoxSupplyPinStatus(){
    $('boxSupplyPinValue').value='';$('boxSupplyPinStatus').textContent='Sprawdzanie ustawień…';
    $('boxSupplyPinSave').disabled=true;$('boxSupplyPinGenerate').disabled=true;
    const result=await api('boxSupplyPin');if(state.view!=='security')return;
    $('boxSupplyPinStatus').textContent=result.ready?(result.configured?'PIN jest ustawiony.':'PIN nie jest ustawiony. Zaopatrzenie zablokowane.'):'Brak konfiguracji PIN_PEPPER.';
    $('boxSupplyPinSave').disabled=!result.ready;$('boxSupplyPinGenerate').disabled=!result.ready;
  }
  function generateBoxSupplyPin(){
    const a=new Uint16Array(1);do{crypto.getRandomValues(a);}while(a[0]>=60000);
    $('boxSupplyPinValue').value=String(a[0]%10000).padStart(4,'0');
  }
  async function submitBoxSupplyPin(event){
    event.preventDefault();const button=$('boxSupplyPinSave'),field=$('boxSupplyPinValue'),pin=field.value;
    if(button.disabled||!/^[0-9]{4}$/.test(pin))return;
    busy(button,true);$('boxSupplyPinGenerate').disabled=true;
    try{await post({action:'saveBoxSupplyPin',pin});field.value='';$('boxSupplyPinStatus').textContent='PIN jest ustawiony.';message('Zapisano PIN zaopatrzenia obu boxów.','success');}
    catch(error){message(error.message,'error');}finally{busy(button,false);$('boxSupplyPinGenerate').disabled=false;}
  }
  async function loadInventoryPinStatus(){
    $('inventoryPinValue').value='';
    $('inventoryPinStatus').textContent='Sprawdzanie ustawień…';
    $('inventoryPinSave').disabled=true;$('inventoryPinGenerate').disabled=true;
    const result=await api('bellevilleInventoryPin');
    if(state.view!=='security')return;
    $('inventoryPinStatus').textContent=result.ready?(result.configured?'PIN jest ustawiony.':'PIN nie jest ustawiony. Inwentaryzacja jest zablokowana.'):'Brak konfiguracji PIN_PEPPER.';
    $('inventoryPinSave').disabled=!result.ready;$('inventoryPinGenerate').disabled=!result.ready;
  }
  function generateInventoryPin(){
    const a=new Uint16Array(1);do{crypto.getRandomValues(a);}while(a[0]>=60000);
    $('inventoryPinValue').value=String(a[0]%10000).padStart(4,'0');
  }
  async function submitInventoryPin(event){
    event.preventDefault();const button=$('inventoryPinSave'),field=$('inventoryPinValue'),pin=field.value;
    if(button.disabled||!/^[0-9]{4}$/.test(pin))return;
    busy(button,true);$('inventoryPinGenerate').disabled=true;
    try{
      await post({action:'saveBellevilleInventoryPin',pin});
      field.value='';$('inventoryPinStatus').textContent='PIN jest ustawiony.';
      message('Zapisano PIN inwentaryzacji Belleville.','success');
    }catch(error){message(error.message,'error');}
    finally{busy(button,false);$('inventoryPinGenerate').disabled=false;}
  }
  async function saveFrWeeklySettings(event){
    event.preventDefault();
    const button=$('frWeeklySave');busy(button,true);
    try{
      const settings={
        enabled:$('frWeeklyEnabled').checked,
        weekday:Number($('frWeeklyDay').value),
        time:$('frWeeklyTime').value,
        message:$('frWeeklyMessage').value.trim()
      };
      await post({action:'setFrWeeklySettings',settings});
      message('Zapisano harmonogram inwentaryzacji francuskich ekip.','info');
      $('frWeeklyPushNotice').textContent=settings.enabled
        ?'Aktywny harmonogram i raport pominiętych tygodni. Wysyłka Push wymaga uruchomienia usługi w Cloudflare.'
        :'Harmonogram wyłączony.';
    }catch(error){message(error.message||'Nie udało się zapisać ustawień.','error');}
    finally{busy(button,false);}
  }



  function loadingPartIndexLabel(part){
    return String(part.index||'—')+' · '+String(part.name||'');
  }
  async function refreshLoadingListParts(){
    const data=await api('loadingListParts');
    if(state.view!=='loadingListParts')return;
    loadingListEntries=data.entries||[];
    loadingPartCatalogue=data.catalogue||[];
    const rows=$('loadingListPartRows');
    rows.replaceChildren();
    for(const entry of loadingListEntries){
      const tr=rows.insertRow();
      tr.append(td(entry.excelName),td(entry.displayName));
      const cell=td('');
      cell.className='loading-parts-index-cell';
      const indexes=document.createElement('span');
      indexes.className='loading-parts-indexes';
      indexes.textContent=(entry.parts||[]).map(p=>p.index||p.name).join(', ')||'—';
      indexes.title=(entry.parts||[]).map(p=>(p.index||'—')+' · '+p.name).join('\n');
      cell.append(indexes);
      const actions=document.createElement('span');
      actions.className='loading-parts-actions';
      const edit=document.createElement('button');
      edit.type='button';edit.className='btn ghost';edit.textContent='Edytuj';
      edit.addEventListener('click',()=>openLoadingPartEditor(entry));
      const remove=document.createElement('button');
      remove.type='button';remove.className='btn ghost';remove.textContent='Usuń';
      remove.addEventListener('click',()=>{void deleteLoadingPartEntry(entry);});
      actions.append(edit,remove);
      cell.append(actions);
      tr.append(cell);
    }
    if(!loadingListEntries.length){
      const row=rows.insertRow();
      const blank=row.insertCell();blank.colSpan=3;
      blank.className='loading-parts-empty';
      blank.textContent='Brak przypisań. Kliknij „Dodaj pozycję”, aby połączyć nazwę z Excela z indeksem magazynowym.';
    }
    $('loadingListPartStatus').textContent='Zapisano '+loadingListEntries.length+
      ' pozycji · katalog: '+loadingPartCatalogue.length+' aktywnych indeksów.';
  }
  function updateLoadingPartsCount(){
    const selected=Array.from(loadingSelectedParts);
    $('loadingListPartSelected').textContent='Wybrano '+selected.length+
      ' indeksów'+(selected.length?': '+selected.map(id=>
        loadingPartChoiceItems.find(p=>p.id===id)?.index||id).join(', '):'.');
  }
  function renderLoadingPartChoices(){
    const query=$('loadingListPartSearch').value.trim().toLocaleLowerCase('pl-PL');
    const items=loadingPartChoiceItems.filter(p=>loadingSelectedParts.has(p.id)||
      !query||(String(p.index)+' '+String(p.name)).toLocaleLowerCase('pl-PL').includes(query))
      .sort((a,b)=>Number(loadingSelectedParts.has(b.id))-Number(loadingSelectedParts.has(a.id))||
        String(a.index||'').localeCompare(String(b.index||''),'pl'))
      .slice(0,70);
    const box=$('loadingListPartChoices');
    box.replaceChildren();
    for(const part of items){
      const label=document.createElement('label');
      label.className='loading-parts-option';
      const checkbox=document.createElement('input');
      checkbox.type='checkbox';
      checkbox.checked=loadingSelectedParts.has(part.id);
      checkbox.value=part.id;
      checkbox.addEventListener('change',()=>{
        if(checkbox.checked)loadingSelectedParts.add(part.id);
        else loadingSelectedParts.delete(part.id);
        updateLoadingPartsCount();
        renderLoadingPartChoices();
      });
      const value=document.createElement('span');
      const idx=document.createElement('strong');
      idx.textContent=part.index||'—';
      value.append(idx,document.createTextNode(' · '+part.name));
      label.append(checkbox,value);
      box.append(label);
    }
    if(!items.length){
      const empty=document.createElement('p');
      empty.textContent='Nie znaleziono indeksów.';
      empty.className='hint';box.append(empty);
    }
    updateLoadingPartsCount();
  }
  function openLoadingPartEditor(entry=null){
    const dialog=$('loadingListPartDialog');
    $('loadingListPartForm').reset();
    $('loadingListPartId').value=entry?.id||'';
    $('loadingListPartTitle').textContent=entry?'Edytuj przypisanie':'Dodaj pozycję';
    $('loadingListExcelName').value=entry?.excelName||'';
    $('loadingListDisplayName').value=entry?.displayName||'';
    $('loadingListPartError').classList.add('hidden');
    $('loadingListPartError').textContent='';
    loadingSelectedParts=new Set((entry?.parts||[]).map(p=>p.id));
    loadingPartChoiceItems=[...loadingPartCatalogue];
    for(const part of entry?.parts||[]){
      if(!loadingPartChoiceItems.some(p=>p.id===part.id))
        loadingPartChoiceItems.push({id:part.id,index:part.index,name:part.name});
    }
    renderLoadingPartChoices();
    dialog.showModal();
    $('loadingListExcelName').focus();
  }
  async function saveLoadingPartEntry(event){
    event.preventDefault();
    const button=$('loadingListPartSave');
    const selected=Array.from(loadingSelectedParts);
    const error=$('loadingListPartError');
    if(!selected.length){
      error.textContent='Wybierz przynajmniej jeden indeks magazynowy.';
      error.classList.remove('hidden');return;
    }
    busy(button,true);
    try{
      await post({action:'loadingListPartSave',
        id:$('loadingListPartId').value,
        excelName:$('loadingListExcelName').value,
        displayName:$('loadingListDisplayName').value,
        partIds:selected
      });
      $('loadingListPartDialog').close();
      await refreshLoadingListParts();
      message('Zapisano przypisanie nazwy z Excela do indeksów magazynowych.','success');
    }catch(err){
      error.textContent=err.message;
      error.classList.remove('hidden');
    }finally{busy(button,false);}
  }
  async function deleteLoadingPartEntry(entry){
    const yes=await confirmAction({title:'Usuń przypisanie?',
      description:'Usunięcie „'+entry.excelName+'” skasuje tylko słownikowe powiązanie. Nie zmieni części ani stanów magazynowych.',
      confirmLabel:'Usuń',danger:true});
    if(!yes)return;
    try{
      await post({action:'loadingListPartDelete',id:entry.id});
      await refreshLoadingListParts();
      message('Usunięto przypisanie. Katalog i stany magazynowe pozostają bez zmian.','success');
    }catch(err){message(err.message,'error');}
  }

  async function refreshCmrModuleWeights(){
    const data=await api('cmrModuleWeights');
    if(state.view!=='cmrModuleWeights')return;
    const tbody=$('cmrModuleWeightRows');
    tbody.replaceChildren();
    const weights=new Map((data.weights||[]).map(w=>[w.moduleType,w.weightKg]));
    const migration=new Map((data.migration||[]).map(m=>[m.moduleType,m]));
    const automatic=[...migration.values()].filter(m=>m.automatic).length;
    $('cmrWeightMigrate').hidden=!automatic;
    $('cmrWeightMigrate').textContent='Przenieś starsze wagi ('+automatic+')';
    // Display the catalogue as sections with one group header, followed by
    // short module names. Keep the full D1 key (e.g. INDOOR - CU) unchanged.
    const types=[...new Set([...(data.types||[]),...weights.keys()])];
    const groups=new Map();
    const suggestions=$('cmrModuleWeightTypes');
    suggestions.replaceChildren();
    for(const type of types){
      const separator=type.indexOf(' - ');
      const category=migration.has(type)?'STARSZE WPISY':separator>=0?type.slice(0,separator):'STARSZE WPISY';
      const moduleName=migration.has(type)?type:separator>=0?type.slice(separator+3):type;
      if(!groups.has(category))groups.set(category,[]);
      groups.get(category).push({type,moduleName});
      const opt=document.createElement('option');
      opt.value=type;
      suggestions.append(opt);
    }
    for(const [category,items] of groups){
      const groupRow=tbody.insertRow();
      groupRow.className='cmr-module-weight-category';
      const groupHeader=document.createElement('th');
      groupHeader.colSpan=3;
      groupHeader.scope='rowgroup';
      groupHeader.textContent=category==='NEWGEN'?'NEW GEN':category;
      groupRow.append(groupHeader);
      for(const {type,moduleName} of items){
        const row=tbody.insertRow();
        row.insertCell().textContent=moduleName;
        const weight=row.insertCell();
        weight.textContent=weights.has(type)
          ?Number(weights.get(type)).toLocaleString('pl-PL',{maximumFractionDigits:3})+' kg':'—';
        const action=row.insertCell();
        const edit=document.createElement('button');
        edit.type='button';edit.className='btn mini';edit.textContent='Edytuj';
        edit.addEventListener('click',()=>{
          $('cmrModuleWeightType').value=type;
          $('cmrModuleWeightValue').value=weights.has(type)?weights.get(type):'';
          $('cmrModuleWeightValue').focus();
        });
        action.append(edit);
        const pending=migration.get(type);
        if(pending&&!pending.automatic){
          const select=document.createElement('select');
          select.setAttribute('aria-label','Docelowy typ dla '+type);
          select.append(new Option('Wybierz właściwy typ',''));
          for(const target of pending.targets){const opt=new Option(target+(weights.has(target)?' ('+weights.get(target)+' kg)':''),target);opt.disabled=weights.has(target)&&weights.get(target)!==pending.weightKg;select.append(opt);}
          const move=document.createElement('button');move.type='button';move.className='btn mini';move.textContent='Przenieś';move.disabled=true;
          select.onchange=()=>{move.disabled=!select.value;};
          move.onclick=async()=>{if(!select.value)return;const target=select.value;
            if(!await confirmAction({title:'Przenieść wagę '+type+'?',description:pending.weightKg+' kg → '+target+'. Stary wpis zostanie usunięty po zachowaniu wartości.',confirmLabel:'Przenieś'}))return;
            move.disabled=true;try{const result=await post({action:'cmrModuleWeightMigrate',choice:{source:type,target,weightKg:pending.weightKg}});await refreshCmrModuleWeights();message(result.moved?'Waga przeniesiona.':'Wpis zmienił się. Sprawdź listę.',result.moved?'success':'info');}catch(error){message(error.message,'error');}finally{move.disabled=false;}};
          if(pending.targets.length)action.append(select,move);
          else{const note=document.createElement('small');note.textContent='Brak jednoznacznego typu w katalogu wag.';action.append(note);}
        }
        if(weights.has(type)){
          const del=document.createElement('button');
          del.type='button';del.className='btn mini ghost';del.textContent='Usuń wagę';
          del.addEventListener('click',async()=>{
            const yes=await confirmAction({
              title:'Usunąć wagę '+type+'?',
              description:'Ten typ modułu nie będzie uwzględniany w sumie CMR.',
              confirmLabel:'Usuń wagę'
            });
            if(!yes)return;
            try{
              await post({action:'cmrModuleWeightSave',moduleType:type,weightKg:null});
              await refreshCmrModuleWeights();
            }catch(error){message(error.message,'error');}
          });
          action.append(del);
        }
      }
    }
    $('cmrModuleWeightStatus').textContent='Zapisane w D1 · '+weights.size+' typów z wagą.'+(migration.size?' Starsze wpisy: '+migration.size+', do automatycznego przeniesienia: '+automatic+'. Pozostałe wymagają wskazania typu lub porównania wag.':'');
  }
  async function saveCmrModuleWeight(event){
    event.preventDefault();
    const type=$('cmrModuleWeightType').value.trim().replace(/\s+/g,' ').toUpperCase();
    const weight=$('cmrModuleWeightValue').value.trim();
    if(!type||weight===''){message('Wybierz typ i wpisz wagę.','error');return;}
    const btn=event.currentTarget.querySelector('button[type=submit]');
    busy(btn,true);
    try{
      await post({action:'cmrModuleWeightSave',moduleType:type,weightKg:weight});
      $('cmrModuleWeightForm').reset();
      await refreshCmrModuleWeights();
      message('Zapisano wagę modułu '+type+'.','success');
    }catch(error){message(error.message,'error');}
    finally{busy(btn,false);}
  }

  async function init() {
    applyFontSize(storedFontSize(),false);
    applyTheme(storedTheme(),false);
    $('themeOptions').addEventListener('change',event=>{
      const input=event.target;
      if(input.matches('input[name="adminTheme"]'))applyTheme(input.value);
    });
    $('fontOptions').addEventListener('change',event=>{
      const input=event.target;
      if(input.matches('input[name="adminFontSize"]'))applyFontSize(input.value);
    });
    $('loginForm').addEventListener('submit',performLogin);
    $('boxSupplyPinGenerate').addEventListener('click',generateBoxSupplyPin);
    $('boxSupplyPinForm').addEventListener('submit',submitBoxSupplyPin);
    $('inventoryPinGenerate').addEventListener('click',generateInventoryPin);
    $('inventoryPinForm').addEventListener('submit',submitInventoryPin);
    $('frWeeklySettingsForm').addEventListener('submit',saveFrWeeklySettings);
    $('repairSerials').addEventListener('input',updateRepairCount);
    $('repairModulesForm').addEventListener('submit',submitRepairedModules);
    $('cmrTemplateReplace').addEventListener('click',()=>$('cmrTemplateFile').click());
    $('cmrTemplateFile').addEventListener('change',event=>{
      const file=event.target.files?.[0];event.target.value='';
      if(!file)return;
      if(!/\.pdf$/i.test(file.name)||file.size>6*1024*1024){$('cmrTemplateMessage').textContent='Wybierz PDF do 6 MB.';return;}
      void changeTemplate('replace',file);
    });
    $('cmrTemplateDelete').addEventListener('click',()=>void changeTemplate('delete'));
    $('cmrTemplatePreview').addEventListener('click',()=>window.open('/api/panel?view=cmrTemplatePdf','_blank','noopener'));
    $('cmrTemplateDownload').addEventListener('click',()=>{const a=document.createElement('a');a.href='/api/panel?view=cmrTemplatePdf&download=1';a.click();});
    $('documentEmailsForm').addEventListener('submit',saveDocumentEmails);
    for(const id of ['moduleCatalogName','modulePrefixCode']){
      const field=$(id);
      const uppercase=event=>{
        if(event.isComposing)return;
        const value=field.value, upper=value.toUpperCase();
        if(value===upper)return;
        const start=field.selectionStart,end=field.selectionEnd,direction=field.selectionDirection;
        field.value=upper;
        if(start!==null&&end!==null)field.setSelectionRange(value.slice(0,start).toUpperCase().length,value.slice(0,end).toUpperCase().length,direction);
      };
      field.addEventListener('input',uppercase);
      field.addEventListener('compositionend',uppercase);
    }
    $('moduleCatalogAddGroup').addEventListener('click',()=>openModuleCatalogEditor('group'));
    $('modulePrefixForm').addEventListener('submit',saveModulePrefix);
    $('cmrModuleWeightForm').addEventListener('submit',saveCmrModuleWeight);
    $('cmrWeightMigrate').addEventListener('click',async()=>{const btn=$('cmrWeightMigrate');if(btn.disabled)return;
      if(!await confirmAction({title:'Przenieść starsze wagi?',description:'Jednoznaczne wpisy zostaną przeniesione i usunięte. Istniejące różne wagi i niejednoznaczne typy pozostaną bez zmian.',confirmLabel:'Przenieś wagi'}))return;
      btn.disabled=true;try{const result=await post({action:'cmrModuleWeightMigrate'});await refreshCmrModuleWeights();message('Przeniesiono: '+result.moved+'. Pozostało starszych wpisów: '+result.remaining+'.','success');}catch(error){message(error.message,'error');}finally{btn.disabled=false;}});
    $('loadingListPartAdd').addEventListener('click',()=>openLoadingPartEditor());
    $('loadingListPartForm').addEventListener('submit',saveLoadingPartEntry);
    $('loadingListPartSearch').addEventListener('input',renderLoadingPartChoices);
    $('loadingListPartCancel').addEventListener('click',()=>$('loadingListPartDialog').close());
    $('modulePrefixCancel').addEventListener('click',resetModulePrefixEditor);
    $('moduleCatalogDialog').addEventListener('cancel',event=>{event.preventDefault();resetModulePrefixEditor();});
    $('superPinForm').addEventListener('submit',submitSuperAdminCredential);
    $('superPasswordForm').addEventListener('submit',submitSuperAdminCredential);
    $('logoutBtn').addEventListener('click',performLogout);
    $('newPartsAlert').addEventListener('click',()=>navigate('newParts'));
    $('vehicleAddPartBtn').addEventListener('click',()=>openVehiclePartChoice());
    $('boxAddPartBtn').addEventListener('click',()=>openVehiclePartChoice(null,'boxParts'));
    $('vehiclePartSelectCancel').addEventListener('click',()=>$('vehiclePartSelectDialog').close());
    $('vehiclePartSelectDialog').querySelector('form')
      .addEventListener('submit',saveVehiclePartChoice);
    $('mainNav').addEventListener('click',event=>{
      const item=event.target.closest('[data-view]');if(item)navigate(item.dataset.view);
    });
    $('tableSearch').addEventListener('input',renderList);
    $('indexMigrationSearch').addEventListener('input',renderIndexMigration);
    $('warehouseFilter').addEventListener('change',event=>{
      state.currentPartsWarehouse=event.target.value;navigate('parts');
    });
    $('sidebarToggle').addEventListener('click',()=>{
      $('sidebar').classList.toggle('open');
      $('sideOverlay').classList.toggle('hidden',!$('sidebar').classList.contains('open'));
    });
    $('sideOverlay').addEventListener('click',closeSide);
    $('boxWarehouseForm').addEventListener('submit',createBoxQrWarehouse);
    $('warehouseMarket').addEventListener('change',syncWarehouseTemplate);
    $('warehouseKind').addEventListener('change',syncWarehouseTemplate);
    $('warehouseCreateCancel').addEventListener('click',()=>{
      $('warehouseCreation').classList.add('hidden');
      $('showBoxWarehouseFormBtn').setAttribute('aria-expanded','false');
    });
    $('showArchivedWarehousesBtn').addEventListener('click',async()=>{
      state.showWarehouseArchives=!state.showWarehouseArchives;
      await navigate('warehouses');
    });
    $('warehouseEditForm').addEventListener('submit',saveWarehouseEditor);
    $('warehouseEditClose').addEventListener('click',()=>$('warehouseEditDialog').close());
    $('warehouseEditCancel').addEventListener('click',()=>$('warehouseEditDialog').close());
    $('warehouseDeleteOpen').addEventListener('click',()=>{
      openWarehouseDeleteDialog(state.warehouseEditing);
    });
    $('warehouseDeleteForm').addEventListener('submit',deleteManagedWarehouse);
    $('warehouseDeleteClose').addEventListener('click',()=>$('warehouseDeleteDialog').close());
    $('warehouseDeleteCancel').addEventListener('click',()=>$('warehouseDeleteDialog').close());
    $('warehouseDeleteDialog').addEventListener('close',()=>{
      $('warehouseDeleteForm').reset();
      $('warehouseDeleteError').hidden=true;
      $('warehouseDeleteError').textContent='';
    });
    $('warehouseArchiveOpen').addEventListener('click',openWarehouseArchiveDialog);
    $('warehouseArchiveForm').addEventListener('submit',archiveManagedWarehouse);
    $('warehouseArchiveDialog').addEventListener('close',()=>{
      $('warehouseArchiveForm').reset();
      $('warehouseArchiveError').hidden=true;
      $('warehouseArchiveError').textContent='';
    });
    $('warehouseArchiveClose').addEventListener('click',()=>$('warehouseArchiveDialog').close());
    $('warehouseArchiveCancel').addEventListener('click',()=>$('warehouseArchiveDialog').close());
    syncWarehouseTemplate();
    $('showBoxWarehouseFormBtn').addEventListener('click',()=>{
      if(!state.isSuperAdmin||state.view!=='warehouses')return;
      const field=$('warehouseCreation');
      const willOpen=field.classList.contains('hidden');
      field.classList.toggle('hidden',!willOpen);
      $('showBoxWarehouseFormBtn').setAttribute('aria-expanded',String(willOpen));
      if(willOpen){syncWarehouseTemplate();$('warehouseMarket').focus();}
    });
    $('boxQrClose').addEventListener('click',()=>$('boxQrDialog').close());
    $('boxQrDownload').addEventListener('click',downloadBoxQr);
    $('boxQrPrintButton').addEventListener('click',()=>window.print());
    $('addUserBtn').addEventListener('click',()=>openUserDialog());
    $('addPlTestCrewBtn').addEventListener('click',addPlTestCrew);
    $('addPlTestStaffBtn').addEventListener('click',addPlTestStaff);
    $('showArchivedUsers').addEventListener('click',async()=>{
      state.showArchives=!state.showArchives;
      state.expandedUserId=null;
      await navigate('users');
    });
    $('archiveUserBtn').addEventListener('click',archiveCurrentUser);

    $('generateMissingPins').addEventListener('click',generateMissingPins);
    $('generatePinPepper').addEventListener('click',generatePepper);
    $('copyPinPepper').addEventListener('click',copyPepper);
    $('copyGeneratedPins').addEventListener('click',copyGeneratedPins);
    $('closeGeneratedPins').addEventListener('click',dismissGeneratedPins);
    $('doneGeneratedPins').addEventListener('click',dismissGeneratedPins);
    $('generatedPinsDialog').addEventListener('close',()=>{
      state.generatedPinText='';
      $('generatedPinsResults').replaceChildren();
    });
    $('generateSessionSecret').addEventListener('click',generateSessionKey);
    $('copySessionSecret').addEventListener('click',copySessionKey);
    $('userDialog').addEventListener('close',()=>{
      $('editUserId').value='';
    });
    $('closeUserDialog').addEventListener('click',()=>$('userDialog').close());
    $('cancelUser').addEventListener('click',()=>$('userDialog').close());
    $('createUserForm').addEventListener('submit',saveUser);
    $('userPermissionsForm').addEventListener('submit',saveUserPermissions);
    $('closeUserPermissions').addEventListener('click',()=>$('userPermissionsDialog').close());
    $('cancelUserPermissions').addEventListener('click',()=>$('userPermissionsDialog').close());
    $('routePartAddBtn').addEventListener('click',()=>openRoutePartEditor());
    $('routePartImportBtn').addEventListener('click',importRouteParts);
    $('routePartSeedBtn').addEventListener('click',seedRouteParts);
    $('routePartAssignMGBtn').addEventListener('click',assignRoutePartMG);
    $('routePartReviewBtn').addEventListener('click',()=>{routePartReviewMode=!routePartReviewMode;$('tableSearch').value='';renderList();});
    $('routePartCancel').addEventListener('click',()=>$('routePartDialog').close());
    $('routePartForm').addEventListener('submit',saveRoutePart);
    $('routePartMergeBtn').addEventListener('click',mergeRoutePart);
    $('addPartBtn').addEventListener('click',openPartCreate);
    $('partCreateForm').addEventListener('submit',savePartCreate);
    $('partCreateCancel').addEventListener('click',()=>$('partCreateDialog').close());
    $('partEditForm').addEventListener('submit',savePartEditor);
    $('partEditRemovePhoto').addEventListener('click',removePartEditorPhoto);
    $('partEditReplacementPhoto').addEventListener('change',()=>{$('partEditClearSelectedPhoto').hidden=!$('partEditReplacementPhoto').files?.length;});
    $('partEditClearSelectedPhoto').addEventListener('click',()=>{$('partEditReplacementPhoto').value='';$('partEditClearSelectedPhoto').hidden=true;});
    $('partEditDialog').addEventListener('cancel',e=>{if(partPhotoRemoving||$('partEditSave').disabled)e.preventDefault();});
    $('partEditDelete').addEventListener('click',()=>{
      const id=$('partEditId').value;
      const part=state.records.find(item=>item.id===id)||{
        id,name:$('partEditName').value,part_number:$('partEditNumber').value
      };
      removePart(part);
    });
    $('partEditPhoto').addEventListener('error',()=>{
      if(!$('partEditDialog').open||$('partEditPhotoBox').hidden)return;
      $('partEditError').textContent='Zdjęcie jest oznaczone w bazie, ale nie można go wyświetlić. Spróbuj zastąpić je plikiem JPG lub PNG i zapisać dane.';
      $('partEditError').classList.remove('hidden');
    });
    $('partEditCancel').addEventListener('click',()=>$('partEditDialog').close());
    try {
      await api('summary');
    } catch(error) {
      if(!/Zaloguj się|Sesja wygasła/.test(error.message))
        setError(error.message);
      return;
    }
    state.loggedIn=true;
    $('loginWrap').classList.add('hidden');
    $('app').classList.remove('hidden');
    await navigate('summary');
  }
  document.addEventListener('DOMContentLoaded',init);
})();
