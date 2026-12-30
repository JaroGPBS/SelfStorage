// GPBS Storage: Polish crew routes, pickup, final report and own history.
(() => {
  'use strict';
  const get=id=>document.getElementById(id);
  const activeContainer=get('plCrewActiveRoutes');
  const historyButton=get('plCrewRoutesButton');
  const title=get('plCrewRouteTitle');
  const routeScreen=get('crewRouteScreen');
  const errorNode=get('plCrewRoutesError');
  const back=get('plCrewRoutesBack');
  const list=get('plCrewRoutesList');
  const searchWrap=get('plCrewHistorySearchWrap');
  const searchInput=get('plCrewHistorySearch');
  const more=get('plCrewHistoryMore');
  const detail=get('plCrewRouteDetail');
  const routeMeta=get('plCrewRouteMeta');
  const pickupForm=get('plCrewPickupForm');
  const pickupLines=get('plCrewPickupLines');
  const pickupComment=get('plCrewPickupComment');
  const pickupButton=get('plCrewConfirmPickup');
  const reportForm=get('plCrewReportForm');
  const reportLines=get('plCrewReportLines');
  const reportComment=get('plCrewReportComment');
  const reportButton=get('plCrewSubmitReport');
  const reportConfirmDialog=get('plCrewReportConfirmDialog');
  const reportConfirmCancel=get('plCrewReportConfirmCancel');
  const reportConfirmApprove=get('plCrewReportConfirmApprove');
  const readOnly=get('plCrewRouteReadOnly');
  const summary=get('plCrewRouteSummary');
  const comments=get('plCrewRouteComments');
  const dialog=get('plCrewAfterPickup');
  const dialogTitle=get('plCrewAfterPickupTitle');
  const path='/api/pl/route';
  // Manual outbox: one immutable, account-scoped submission per route.
  const outboxPrefix=()=> 'gpbs-pl-crew-outbox:v1:'+encodeURIComponent(String(user?.id||''))+':';
  function pendingFor(routeId){
    if(!user?.id)return null;
    const raw=localStorage.getItem(outboxPrefix()+routeId);
    if(!raw)return null;
    const entry=JSON.parse(raw);
    if(entry?.body?.id!==routeId||!entry.body.operationId||entry.userId!==String(user.id))
      throw Error('Nie można odczytać zapisanych danych. Skontaktuj się z biurem.');
    return entry;
  }
  function pendingEntries(){
    if(!user?.id)return [];
    const result=[];
    try{
      const prefix=outboxPrefix();
      for(let i=0;i<localStorage.length;i++){
        const key=localStorage.key(i);
        if(key?.startsWith(prefix)){
          const entry=pendingFor(key.slice(prefix.length));
          if(entry)result.push(entry);
        }
      }
    }catch(e){error('Nie można odczytać wszystkich danych zapisanych w telefonie. '+e.message);}
    return result;
  }
  function storeSubmission(data,body,draftKey=null){
    if(!user?.id)throw Error('Zaloguj się ponownie.');
    const existing=pendingFor(body.id);
    if(existing)return existing;
    const entry={userId:String(user.id),route:data.route,body:{...body,operationId:crypto.randomUUID()},
      pickupLabel:data.pickupLabel,draftKey,parts:data.lines.map(x=>({position:x.position,name:x.partName||x.partCode||'Część'}))};
    const key=outboxPrefix()+body.id;
    localStorage.setItem(key,JSON.stringify(entry));
    if(pendingFor(body.id)?.body.operationId!==entry.body.operationId)
      throw Error('Nie udało się potwierdzić zapisu w telefonie.');
    return entry;
  }
  function forgetSubmission(entry){
    const currentEntry=pendingFor(entry.body.id);
    if(currentEntry?.body.operationId!==entry.body.operationId)return;
    localStorage.removeItem(outboxPrefix()+entry.body.id);
    if(entry.draftKey)localStorage.removeItem(entry.draftKey);
  }
  function pendingMessage(e){
    if(e?.code==='ROUTE_CHANGED'||e?.code==='ROUTE_DATA_INCONSISTENT')
      return 'Nie można potwierdzić zapisu: trasa została zmieniona. Dane pozostają w telefonie. Skontaktuj się z biurem.';
    if(e?.status===401||e?.status===403)
      return 'Nie potwierdzono zapisu. Dane pozostają w telefonie. Zaloguj się ponownie na swoje konto i ponów wysyłanie.';
    if(!navigator.onLine||!e?.status)
      return 'Brak połączenia z internetem lub serwerem. Nie potwierdzono zapisu. Dane są zapisane w telefonie. Spróbuj ponownie po odzyskaniu połączenia.';
    return 'Nie potwierdzono zapisu. Dane są zapisane w telefonie. Spróbuj ponownie. '+(e.message||'');
  }
  function showPending(entry,message='Dane oczekują na potwierdzenie zapisu. Wyślij je ponownie po odzyskaniu połączenia.'){
    current=null;screen='detail';from='action';locationReport=null;
    routeScreen.classList.remove('is-report');routeMeta.hidden=false;
    list.hidden=true;searchWrap.hidden=true;more.hidden=true;detail.hidden=false;
    pickupForm.hidden=true;reportForm.hidden=true;readOnly.hidden=false;
    title.textContent='Trasa '+entry.route.routeNumber;
    routeMeta.textContent=dateLabel(entry.route.routeDate)+' · Oczekuje na wysłanie';
    summary.replaceChildren();comments.replaceChildren();
    if(entry.pickupLabel)summary.append(el('strong','',entry.pickupLabel));
    const names=new Map(entry.parts.map(x=>[x.position,x.name]));
    for(const line of entry.body.lines){
      const row=el('div','crew-route-summary-row');
      row.append(el('strong','',names.get(line.position)||'Pozycja '+line.position));
      const info=entry.body.action==='confirmUsage'?'Wykorzystano: '+line.quantity:
        entry.body.action==='confirmPickup'?'Odebrano: '+line.quantity:
        'Zużyto: '+line.used+' · Zwrócono: '+line.returned+(line.returnLocation?' · '+line.returnLocation:'');
      row.append(el('span','',info));summary.append(row);
    }
    for(const part of entry.body.vehicle||[]){
      const row=el('div','crew-route-summary-row');
      row.append(el('strong','',part.name||part.partId),el('span','','Z auta: '+part.quantity));
      summary.append(row);
    }
    if(entry.body.comment)comments.append(el('p','',entry.body.comment));
    const retry=el('button',pickupButton.className,'Wyślij ponownie');
    retry.type='button';retry.disabled=busy;
    retry.addEventListener('click',()=>sendSavedSubmission(entry));
    comments.append(retry);error(message);
  }
  async function sendSavedSubmission(entry){
    if(busy||!user||String(user.id)!==entry.userId)return;
    const account=user;
    const before=current;
    busy=true;showPending(entry,'Wysyłanie danych…');
    try{
      const result=await request('POST',path,entry.body);
      if(result.id!==entry.body.id||result.operationId!==entry.body.operationId)
        throw Error('Serwer nie potwierdził tej operacji.');
      if(user?.id!==account.id)return;
      forgetSubmission(entry);
      if(result.partial||result.receipt){
        busy=false;
        if(before?.route.id===entry.body.id&&(result.receipt||result.usage)&&before.route.revision===entry.body.revision){
          current=before;
          current.route.revision++;
          current.usageStock=result.usageStock;
          if(result.usage){
            const receipt=current.locationPlan.pickups.find(r=>r.position===result.usage.position);
            receipt.usage=result.usage;
            for(const use of result.usage.vehicle||[]){
              const part=current.vehicleParts?.find(p=>p.partId===use.partId);
              if(part)part.quantity=Math.max(0,part.quantity-use.quantity);
            }
          }else (current.locationPlan.pickups??=[]).push(result.receipt);
          if(result.confirmed){
            for(const line of current.lines)line.confirmedQuantity=result.confirmed[line.position];
            Object.assign(current.route,{pendingPickup:false,pendingReport:true,status:result.status,
              needsExplanation:result.needsExplanation,requiresOfficeReview:result.discrepancy});
            const tile=active.find(r=>r.id===current.route.id);
            if(tile)Object.assign(tile,current.route);
          }
          routeMeta.textContent=dateLabel(current.route.routeDate)+' · '+statusLabel(current.route);
          error();renderTile();showNextStep(current);
        }else await openDetail(entry.body.id,'action');
        return;
      }
      const route=entry.route;
      if(entry.body.action==='confirmPickup'){
        const existing=active.find(r=>r.id===route.id);
        if(existing){existing.pendingPickup=false;existing.pendingReport=true;
          existing.status=result.status;existing.requiresOfficeReview=Boolean(result.discrepancy);}
        dialogTitle.textContent=result.discrepancy
          ?'Odbiór zapisany — różnice przekazano do biura':'Odbiór potwierdzony';
      }else active=active.filter(r=>r.id!==route.id);
      current=null;screen='home';error();renderTile();hideScreen?.();
      if(entry.body.action==='confirmPickup'&&dialog&&!dialog.open)dialog.showModal();
      await refresh(account);
    }catch(e){
      if(user?.id===account.id){
        busy=false;showPending(entry,pendingMessage(e));renderTile();
        if(e.code==='COMMENT_REQUIRED'||e.code==='VEHICLE_CHANGED'){
          forgetSubmission(entry);renderTile();await openDetail(entry.body.id,'action');error(e.message);return;
        }
        if(e.code==='ROUTE_CHANGED'){
          const reopen=el('button','btn btn-outline','Otwórz aktualną trasę');
          reopen.type='button';
          reopen.onclick=async()=>{
            if(busy||!window.confirm('Odrzucić niewysłane ilości i pobrać aktualny stan odbiorów?'))return;
            forgetSubmission(entry);renderTile();await openDetail(entry.body.id,'action');
          };
          comments.append(reopen);
        }
      }
    }finally{
      busy=false;
    }
  }

  let user=null, active=[], history=[], hasMore=false, nextOffset=0;
  let current=null, screen='home', from='action', busy=false, sequence=0;
  let locationReport=null;
  let showScreen=null, hideScreen=null;
  const cleanNumber=value=>Number.isSafeInteger(value)&&value>=0&&value<=999999;
  const el=(tag,className,content)=>{
    const node=document.createElement(tag);
    if(className)node.className=className;
    if(content!==undefined)node.textContent=String(content);
    return node;
  };
  function error(message=''){
    errorNode.textContent=message;
    errorNode.hidden=!message;
  }
  async function request(method,url,body){
    const response=await fetch(url,{
      method,credentials:'same-origin',cache:'no-store',
      ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
    });
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data?.ok){
      const err=Error(data?.error||'Nie udało się odczytać danych trasy.');
      err.status=response.status;err.code=data?.code||'';throw err;
    }
    return data;
  }
  async function fetchRouteDetail(id){
    const url=path+'?id='+encodeURIComponent(id);
    let data;
    try{data=await request('GET',url);}
    catch(e){
      if(e.code!=='ROUTE_DATA_INCONSISTENT')throw e;
      // Retry once, never auto-submit and never fall back to stale data.
      data=await request('GET',url);
    }
    if(data.route?.id!==id)throw Error('Otrzymano dane innej trasy. Otwórz trasę ponownie.');
    return data;
  }
  const priority=r=>r.pendingPickup?0:r.pendingReport?1:2;
  const activeSorted=()=>[...active].sort((a,b)=>priority(a)-priority(b)||
    String(b.routeDate).localeCompare(String(a.routeDate))||
    String(b.routeNumber).localeCompare(String(a.routeNumber),'pl',{numeric:true}));
  function renderTile(){
    const pending=new Map(pendingEntries().map(entry=>[entry.body.id,entry]));
    const routes=activeSorted().filter(r=>r.status!=='COMPLETED');
    for(const entry of pending.values())
      if(!routes.some(r=>r.id===entry.body.id))routes.unshift(entry.route);
    activeContainer.replaceChildren();
    activeContainer.hidden=routes.length===0;
    for(const route of routes){
      const button=el('button','crew-active-route '+(route.pendingPickup?'pickup':'report'));
      button.type='button';button.dataset.activeRouteId=route.id;
      const label=el('span','crew-active-route-label');
      const heading=el('span','crew-active-route-heading');
      heading.append(el('strong','',route.routeNumber),el('small','',dateLabel(route.routeDate)));
      const task=pending.has(route.id)?'Niewysłane dane — wyślij ponownie':route.pendingPickup?'Potwierdź odbiór części':
        route.requiresOfficeReview?'Rozlicz trasę · różnica w odbiorze':
        route.pendingReport?'Rozlicz trasę':statusLabel(route);
      label.append(heading,el('span','crew-active-route-task',task));
      button.append(label,el('span','crew-active-route-arrow','›'));
      activeContainer.append(button);
    }
  }
  async function refresh(nextUser){
    if(nextUser?.role!=='EKIPA'||!nextUser?.markets?.PL)return;
    user=nextUser;
    renderTile();
    const token=++sequence, userId=user.id;
    try{
      const result=await request('GET',path+'?view=active');
      if(token!==sequence||user?.id!==userId)return;
      const routes=Array.isArray(result.routes)?[...result.routes]:[];
      let page=result;
      while(page.hasMore){
        const offset=Number(page.nextOffset);
        if(!Number.isSafeInteger(offset)||offset<=0||offset>100000)throw Error('Nie można pobrać pełnej listy tras.');
        page=await request('GET',path+'?view=active&offset='+offset);
        if(token!==sequence||user?.id!==userId)return;
        if(page.hasMore&&Number(page.nextOffset)<=offset)throw Error('Nie można pobrać pełnej listy tras.');
        if(Array.isArray(page.routes))routes.push(...page.routes);
      }
      active=[...new Map(routes.map(r=>[r.id,r])).values()];
      renderTile();
    }catch(e){
      if(token===sequence&&screen!=='home')error(e.message);
    }
  }
  function clear(){
    sequence++;
    user=null;active=[];history=[];current=null;locationReport=null;
    hasMore=false;nextOffset=0;screen='home';busy=false;
    error();list.replaceChildren();pickupLines.replaceChildren();
    reportLines.replaceChildren();summary.replaceChildren();comments.replaceChildren();
    routeScreen.classList.remove('is-report');
    routeMeta.hidden=false;
    detail.hidden=true;pickupForm.hidden=true;reportForm.hidden=true;readOnly.hidden=true;
    searchWrap.hidden=true;more.hidden=true;
    activeContainer.replaceChildren();activeContainer.hidden=true;
    finishReportConfirmation(false);
    if(dialog?.open)dialog.close();
  }
  const dateLabel=date=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date||'')))return String(date||'');
    return date.slice(8)+'.'+date.slice(5,7)+'.'+date.slice(0,4);
  };
  const timeLabel=stamp=>{
    if(!stamp)return '';
    const date=new Date(stamp);
    if(Number.isNaN(date.getTime()))return '';
    return new Intl.DateTimeFormat('pl-PL',{dateStyle:'short',timeStyle:'short',
      timeZone:'Europe/Warsaw'}).format(date);
  };
  function weekLabel(value){
    const d=new Date(String(value)+'T00:00:00Z');
    if(Number.isNaN(d.getTime()))return 'Pozostałe trasy';
    d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
    const first=new Date(Date.UTC(d.getUTCFullYear(),0,1));
    const week=Math.ceil((((d-first)/86400000)+1)/7);
    return 'Tydzień '+week+' / '+d.getUTCFullYear();
  }
  function statusLabel(route){
    if(route.pendingPickup)return 'Do potwierdzenia odbioru';
    if(route.status==='COMPLETED')return 'Trasa rozliczona';
    if(route.requiresOfficeReview)return 'Odbiór zgłoszony — weryfikacja w Office';
    return 'Odbiór potwierdzony';
  }
  function showHistoryList(){
    screen='history';current=null;detail.hidden=true;searchWrap.hidden=false;
    routeScreen.classList.remove('is-report');routeMeta.hidden=false;
    list.hidden=false;title.textContent='Trasy';error();
    const filter=searchInput.value.trim().toLocaleUpperCase('pl');
    // The API filters across all saved weeks, not only already loaded pages.
    let lastWeek='';
    list.replaceChildren();
    for(const r of history){
      if(filter&&!String(r.routeNumber||'').toLocaleUpperCase('pl').includes(filter))
        continue;
      const week=weekLabel(r.routeDate);
      if(week!==lastWeek){
        list.append(el('h3','crew-week-heading',week));
        lastWeek=week;
      }
      const button=el('button','crew-route-row');
      button.type='button';
      if(r.pendingPickup||r.pendingReport)button.classList.add('pending');
      button.append(el('strong','',r.routeNumber),
        el('small','',dateLabel(r.routeDate)),
        el('span','crew-route-row-status',statusLabel(r)));
      button.addEventListener('click',()=>openDetail(r.id,'history'));
      list.append(button);
    }
    if(!list.childElementCount)list.append(el('p','section-info','Brak tras.'));
    more.hidden=!hasMore;
  }
  async function loadHistory(reset=true){
    if(!user||busy)return;
    const token=++sequence, id=user.id, offset=reset?0:nextOffset;
    const search=searchInput.value.trim().slice(0,80);
    if(reset){history=[];nextOffset=0;hasMore=false;}
    screen='history';searchWrap.hidden=false;detail.hidden=true;list.hidden=false;
    title.textContent='Trasy';more.hidden=true;error();
    try{
      const data=await request('GET',path+'?view=history&offset='+offset+
        '&search='+encodeURIComponent(search));
      if(token!==sequence||user?.id!==id||screen!=='history')return;
      history=reset?(data.routes||[]):[...history,...(data.routes||[])];
      nextOffset=Number(data.nextOffset||0);
      hasMore=Boolean(data.hasMore);
      showHistoryList();
    }catch(e){if(token===sequence)error(e.message);}
  }
  function lineHeader(line){
    const wrapper=el('div','crew-pickup-description');
    wrapper.append(el('strong','',line.partName||line.partCode||'Część'));
    const code=String(line.partCode||'').trim();
    if(code)wrapper.append(el('small','',code));
    return wrapper;
  }
  function quantityInput(value,label,position,field){
    const input=el('input','crew-route-quantity');
    input.type='number';input.inputMode='numeric';
    input.min='0';input.max='999999';input.step='1';
    input.required=true;input.value=String(value);
    input.dataset.position=String(position);
    input.dataset.field=field;
    input.setAttribute('aria-label',label);
    return input;
  }
  // A local stepper keeps the existing one-request pickup payload intact.
  function pickupStepper(line,initialOverride,limit=999999,usage=false){
    const name=line.partName||line.partCode||'Część';
    const initial=Number(initialOverride??line.confirmedQuantity??line.quantity);
    const expected=Number(line.quantity);
    const wrapper=el('div','crew-pickup-stepper');
    const input=el('input');input.type='hidden';input.dataset.position=String(line.position);
    if(line.vehicleId)input.dataset.vehicleId=line.vehicleId;
    input.dataset.field='quantity';input.value=String(initial);
    const minus=el('button','crew-pickup-step','−');
    const plus=el('button','crew-pickup-step','+');
    minus.type=plus.type='button';
    minus.setAttribute('aria-label','Zmniejsz ilość: '+name);
    plus.setAttribute('aria-label','Zwiększ ilość: '+name);
    const number=el('output','crew-pickup-count',initial);
    number.setAttribute('aria-label','Odebrano: '+name);
    number.setAttribute('aria-live','polite');
    function update(value){
      if(!cleanNumber(value)||value>limit)return;
      input.value=String(value);number.textContent=String(value);
      minus.disabled=value===0;plus.disabled=value===limit;
      if(usage){
        number.title='Dostępne: '+limit+' szt.';
        number.setAttribute('aria-label',name+': wykorzystano '+value+' z '+limit);
        return;
      }
      wrapper.classList.toggle('has-difference',value!==expected);
      number.title='Wydano: '+expected+' szt.';
      number.setAttribute('aria-label',name+': odebrano '+value+', wydano '+expected);
    }
    minus.addEventListener('click',()=>{if(!busy)update(Number(input.value)-1);});
    plus.addEventListener('click',()=>{if(!busy)update(Number(input.value)+1);});
    wrapper.append(minus,number,plus,input);update(initial);
    return wrapper;
  }
  function showNextStep(data){
    data.usingParts=false;
    if(Object.values(data.usageStock?.spare||{}).some(q=>q<0)){
      showReadOnly(data);
      error('Po weryfikacji liczba części jest mniejsza niż zapisane zużycie. Skontaktuj się z biurem.');
      return;
    }
    if(data.route.pendingPickup||data.locationPlan?.pickups?.some(r=>r.position&&!r.usage))showPickup(data);
    else showReport(data);
  }
  function showUsage(data,stop){
    const position=Number(stop.position);
    const own=data.usageStock?.reserved[position];
    if(!own){error('Odśwież trasę, aby sprawdzić dostępne części.');return;}
    data.usingParts=true;data.locationPosition=position;
    data.pickupLabel='Lokalizacja '+position+' · '+stop.locationCode;
    pickupButton.hidden=pickupButton.disabled=false;
    pickupButton.textContent='Potwierdź wykorzystanie';
    const back=el('button','btn btn-outline','‹ Wszystkie etapy');
    back.type='button';back.onclick=()=>showPickup(data);
    pickupLines.replaceChildren();
    pickupLines.append(back,el('strong','',data.pickupLabel),
      el('p','crew-location-progress','Podaj, ile wykorzystano. Jeśli użyto części zestawu, policz cały zestaw.'));
    const rows=new Map(data.lines.map(l=>[Number(l.position),l]));
    function add(p,q,initial){
      const line=rows.get(Number(p));
      const row=el('div','crew-pickup-line is-compact');
      row.append(el('strong','crew-pickup-name',(line.partName||line.partCode||'Część')+' · '+q+' szt.'),
        pickupStepper(line,initial,q,true));
      pickupLines.append(row);
    }
    for(const [p,q] of Object.entries(own))add(p,q,q);
    const extra=Object.entries(data.usageStock.spare).filter(([,q])=>q>0);
    if(extra.length)pickupLines.append(el('strong','crew-location-progress','Dodatkowe części dostępne na samochodzie'));
    for(const [p,q] of extra)add(p,q,0);
    const previous=(data.vehicleParts||[]).filter(p=>p.quantity>0);
    if(previous.length)pickupLines.append(el('strong','crew-location-progress','Z auta · wcześniejsze trasy i WZ'));
    for(const part of previous){
      const row=el('div','crew-pickup-line is-compact');
      row.append(el('strong','crew-pickup-name',part.name+' · '+part.quantity+' szt.'+(part.mg?' · '+part.mg:'')),
        pickupStepper({vehicleId:part.partId,partName:part.name,position:0},0,part.quantity,true));
      pickupLines.append(row);
    }
  }
  function showPickup(data,{group=null,preserved=new Map(),comment='',notice=''}={}){
    routeScreen.classList.remove('is-report');routeMeta.hidden=false;
    pickupLines.replaceChildren();pickupComment.value=comment;
    pickupForm.hidden=false;reportForm.hidden=true;readOnly.hidden=true;
    const groups=(data.locationPlan?.locations||[]).filter(g=>g.parts.length)
      .sort((a,b)=>(Number(a.position)||Infinity)-(Number(b.position)||Infinity));
    const choosing=groups.length>0&&!group;
    pickupButton.hidden=pickupButton.disabled=pickupComment.hidden=choosing;
    for(const label of pickupComment.labels||[]){
      label.hidden=choosing;
      label.textContent='Komentarz ekipy (wymagany przy różnicy w odbiorze)';
    }
    const labelOf=g=>Number(g.position)===0?'Części dodatkowe':'Lokalizacja '+g.position+' · '+g.locationCode;
    data.pickupLabel=group?labelOf(group):undefined;
    data.locationPosition=group?Number(group.position):undefined;
    data.usingParts=false;data.pickupLines=[];
    if(choosing){
      const receipts=new Map((data.locationPlan.pickups||[]).map(r=>[r.position,r]));
      pickupLines.append(el('strong','crew-location-progress','Odbiory '+receipts.size+' / '+groups.length));
      for(const stop of groups){
        const done=receipts.get(Number(stop.position));
        const use=done&&done.position&&!done.usage;
        const closed=done&&!use;
        const button=el('button','crew-location-head');
        button.append(el('span','crew-location-mark'+(closed?' done':''),closed?'✓':'○'),
          el('strong','',labelOf(stop)),el('span','crew-location-chevron',
            use?'Wykorzystanie ›':done?(done.usage?'Rozliczono':'Odebrano'):'Odbiór ›'));
        button.type='button';button.disabled=!!closed;
        button.onclick=()=>{
          if(busy||current!==data||closed)return;
          if(use)showUsage(data,stop);else showPickup(data,{group:stop});
        };
        const card=el('div','crew-location-card');
        card.append(button);pickupLines.append(card);
      }
      return;
    }
    let lines=data.lines;
    if(group){
      const back=el('button','btn btn-outline','‹ Wszystkie etapy');
      back.type='button';back.onclick=()=>showPickup(data);
      pickupLines.append(back,el('strong','',labelOf(group)));
      const byPosition=new Map(data.lines.map(l=>[Number(l.position),l]));
      lines=group.parts.map(p=>({...byPosition.get(Number(p.linePosition)),quantity:Number(p.quantity)}));
    }
    data.pickupLines=lines;
    pickupButton.textContent=group?'Potwierdź ten odbiór':'Potwierdź odbiór części';
    if(notice)pickupLines.append(el('div','crew-pickup-update-notice',notice));
    for(const line of lines){
      const row=el('div','crew-pickup-line is-compact');
      row.append(el('strong','crew-pickup-name',line.partName||line.partCode||'Część'),pickupStepper(line,preserved.get(Number(line.position))));
      pickupLines.append(row);
    }
    pickupForm.hidden=false;
    reportForm.hidden=true;readOnly.hidden=true;
  }
  function reportDraftKey(data){
    return 'gpbs-pl-report:'+String(user?.id||'')+':'+data.route.id+':'+data.route.revision;
  }
  const receivedOf=line=>Number(line.verifiedQuantity??line.confirmedQuantity);
  function showLocationReport(data,groups){
    const draftKey=reportDraftKey(data);
    const rows=new Map(data.lines.map(x=>[Number(x.position),x]));
    const receipts=new Map((data.locationPlan.pickups||[]).map(r=>[r.position,r.usage?.used]));
    const staged=receipts.size>0&&data.locationPlan.locations.every(g=>!g.parts.length||receipts.has(Number(g.position)));
    const items=groups.map(g=>({
      position:Number(g.position),locationCode:g.locationCode,
      parts:staged?new Map(Object.entries(receipts.get(Number(g.position))||{}).map(([p,q])=>[Number(p),q])):
        new Map(g.parts.map(part=>[Number(part.linePosition),Number(part.quantity)])),done:staged
    }));
    let draft=null;
    try{draft=JSON.parse(localStorage.getItem(draftKey)||'null');}catch{}
    const destinations=new Map();
    if((draft?.version===1||draft?.version===2)&&Array.isArray(draft.groups)&&draft.groups.length===items.length){
      for(const group of items){
        const saved=draft.groups.find(g=>g.position===group.position);
        if(!saved||!Array.isArray(saved.parts))continue;
        const valid=saved.parts.every(p=>Array.isArray(p)&&rows.has(p[0])&&cleanNumber(p[1]));
        if(valid&&!staged){group.parts=new Map(saved.parts);group.done=saved.done===true;}
      }
      if(Array.isArray(draft.destinations))for(const d of draft.destinations)
        if(Array.isArray(d)&&rows.has(d[0])&&['Magazyn Tychy','InPost','Samochód'].includes(d[1]))destinations.set(d[0],d[1]);
    }
    locationReport={data,items,rows,destinations,draftKey,staged,
      step:staged?'returns':'locations',opened:items.find(g=>!g.done)?.position??null};
    reportComment.value=typeof draft?.comment==='string'?draft.comment.slice(0,1000):'';
    routeScreen.classList.add('is-report');routeMeta.hidden=true;
    reportForm.hidden=false;pickupForm.hidden=true;readOnly.hidden=true;
    renderLocationReport();
  }
  function saveLocationDraft(){
    const r=locationReport;if(!r)return;
    try{localStorage.setItem(r.draftKey,JSON.stringify({version:r.staged?2:1,
      groups:r.items.map(g=>({position:g.position,parts:[...g.parts],done:g.done})),
      destinations:[...r.destinations],comment:reportComment.value}));}catch{/* Storage may be disabled. */}
  }
  function reportTotals(r,confirmedOnly=false,except=null){
    const sums=new Map();
    for(const g of r.items){
      if(g===except||confirmedOnly&&!g.done)continue;
      for(const [p,q] of g.parts)sums.set(p,(sums.get(p)||0)+q);
    }
    return sums;
  }
  function groupFits(r,g){
    const other=reportTotals(r,true,g);
    return [...g.parts].every(([p,q])=>q+(other.get(p)||0)<=receivedOf(r.rows.get(p)));
  }
  function locationUsageStepper(r,g,p){
    const line=r.rows.get(p),name=line.partName||line.partCode||'Część';
    const wrap=el('div','crew-pickup-stepper');
    const minus=el('button','crew-pickup-step','−'),plus=el('button','crew-pickup-step','+');
    const count=el('output','crew-pickup-count');
    minus.type=plus.type='button';
    minus.setAttribute('aria-label','Zmniejsz zużycie: '+name);
    plus.setAttribute('aria-label','Zwiększ zużycie: '+name);
    const original=r.data.locationPlan.locations.find(x=>Number(x.position)===g.position)?.parts.find(x=>Number(x.linePosition)===p)?.quantity||0;
    function update(){
      const q=g.parts.get(p)||0,max=Math.max(0,receivedOf(line)-(reportTotals(r,true,g).get(p)||0));
      count.textContent=String(q);count.title='Plan: '+original+'; dostępne: '+max;
      count.setAttribute('aria-label',name+': zużyto '+q);
      minus.disabled=q===0;plus.disabled=q>=max;
      wrap.classList.toggle('has-difference',q!==original);
    }
    function change(delta){
      if(busy)return;
      const q=(g.parts.get(p)||0)+delta,max=Math.max(0,receivedOf(line)-(reportTotals(r,true,g).get(p)||0));
      if(q<0||delta>0&&q>max)return;
      g.parts.set(p,q);g.done=r.staged;update();saveLocationDraft();
      if(r.staged)return;
      const mark=reportLines.querySelector('[data-location-mark="'+g.position+'"]');
      if(mark){mark.textContent='○';mark.classList.remove('done');}
      updateLocationProgress();
    }
    minus.addEventListener('click',()=>change(-1));plus.addEventListener('click',()=>change(1));
    wrap.append(minus,count,plus);update();return wrap;
  }
  function reportDateBlocked(route){return route?.canFinishOnDate===false;}
  function reportBlockMessage(route){
    const messages=[];
    if(reportDateBlocked(route))messages.push('Zakończenie trasy będzie możliwe dopiero od daty jej rozpoczęcia: '+dateLabel(route.routeDate)+'.');
    if(route?.requiresOfficeReview)messages.push(route.needsExplanation?'Wyjaśnij różnicę w komentarzu końcowym.':'Różnicę sprawdzi biuro. Nie musisz ponownie jej opisywać.');
    return messages.join('\n');
  }
  function updateReportBlockNotice(route,finalStep=true){
    let notice=reportForm.querySelector('#plCrewReportBlockNotice');
    if(!notice){
      notice=el('p','crew-pickup-update-notice');notice.id='plCrewReportBlockNotice';
      notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');
      reportButton.before(notice);
    }
    const message=finalStep?reportBlockMessage(route):'';
    notice.textContent=message;notice.hidden=!message;
  }
  function updateFinalReportBlock(route){
    updateReportBlockNotice(route);
    reportButton.disabled=reportDateBlocked(route);
  }
  function updateLocationProgress(){
    const r=locationReport;if(!r)return;
    const n=r.items.filter(g=>g.done).length;
    const label=reportLines.querySelector('.crew-location-progress');
    if(label)label.textContent='Zatwierdzono '+n+' / '+r.items.length;
    reportButton.disabled=r.step==='locations'&&!r.items.every(g=>g.done);
  }
  function renderLocationReport(){
    const r=locationReport;if(!r)return;
    const heading=reportForm.querySelector('.crew-report-heading');
    const commentBox=reportForm.querySelector('.crew-report-comment');
    reportLines.replaceChildren();reportButton.hidden=false;
    const locationStep=r.step==='locations';
    heading.querySelector('strong').textContent=locationStep?'ROZLICZENIE LOKALIZACJI':'ROZLICZENIE ZWROTÓW';
    heading.querySelector('small').textContent=locationStep?'Potwierdź faktyczne zużycie na każdej lokalizacji.':'Wskaż miejsce zwrotu pozostałych części.';
    if(r.staged){
      heading.querySelector('strong').textContent='ZAKOŃCZENIE TRASY';
      heading.querySelector('small').textContent='Wskaż, gdzie trafiły nadwyżki.';
    }
    commentBox.hidden=locationStep;
    if(locationStep){
      updateReportBlockNotice(r.data.route,false);
      reportButton.textContent=r.staged?'Wróć do podsumowania':'Przejdź do rozliczenia zwrotów';
      if(!r.staged)reportLines.append(el('div','crew-location-progress'));
      for(const g of r.items){
        const card=el('section','crew-location-card');
        const head=el('button','crew-location-head');head.type='button';
        const mark=el('span','crew-location-mark'+(g.done?' done':''),g.done?'✓':'○');
        mark.dataset.locationMark=String(g.position);
        if(r.staged)mark.hidden=true;
        head.append(mark,el('strong','',g.locationCode||('Lokalizacja '+g.position)),el('span','crew-location-chevron',r.opened===g.position?'⌃':'⌄'));
        head.setAttribute('aria-expanded',String(r.opened===g.position));
        head.addEventListener('click',()=>{if(!busy){r.opened=r.opened===g.position?null:g.position;renderLocationReport();}});
        card.append(head);
        if(r.opened===g.position){
          const body=el('div','crew-location-body');
          for(const [p] of g.parts){
            const line=r.rows.get(p),row=el('div','crew-pickup-line is-compact');
            row.append(el('strong','crew-pickup-name',line.partName||line.partCode||'Część'),locationUsageStepper(r,g,p));body.append(row);
          }
          const available=[...r.rows].filter(([p,line])=>!g.parts.has(p)&&receivedOf(line)>0);
          if(available.length){
            const select=el('select','crew-location-add');
            const placeholder=el('option','','+ Dodaj inną część z trasy');placeholder.value='';select.append(placeholder);
            for(const [p,line] of available){const option=el('option','',line.partName||line.partCode||'Część');option.value=String(p);select.append(option);}
            select.addEventListener('change',()=>{if(busy||!select.value)return;g.parts.set(Number(select.value),0);g.done=r.staged;saveLocationDraft();renderLocationReport();});
            body.append(select);
          }
          const confirm=el('button','btn btn-outline crew-location-confirm','Zatwierdź lokalizację');confirm.type='button';
          confirm.addEventListener('click',()=>{
            if(busy)return;
            if(!groupFits(r,g)){error('Zużycie przekracza dostępne części. Popraw ilości w tej lokalizacji.');return;}
            error();g.done=true;r.opened=r.items.find(x=>!x.done)?.position??null;saveLocationDraft();renderLocationReport();
          });
          if(!r.staged)body.append(confirm);
          card.append(body);
        }
        reportLines.append(card);
      }
      updateLocationProgress();
    }else{
      reportButton.textContent='Zakończ trasę';
      updateFinalReportBlock(r.data.route);
      if(!r.staged){
        const backTo=el('button','btn btn-outline crew-location-confirm','← Wróć do lokalizacji');backTo.type='button';
        backTo.addEventListener('click',()=>{if(!busy){r.step='locations';renderLocationReport();}});
        reportLines.append(backTo);
      }
      const totals=reportTotals(r);
      let count=0;
      for(const [p,line] of r.rows){
        const left=receivedOf(line)-(totals.get(p)||0);
        if(left<=0)continue;count++;
        const row=el('section','crew-location-return');
        const head=el('div','crew-location-return-head');
        head.append(el('strong','',line.partName||line.partCode||'Część'),el('b','',left+' szt.'));
        row.append(head);
        const choices=el('div','crew-location-destinations');
        for(const [value,label] of [['InPost','InPost'],['Magazyn Tychy','Tychy'],['Samochód','Samochód']]){
          const button=el('button','crew-location-destination',label);button.type='button';
          button.classList.toggle('selected',r.destinations.get(p)===value);
          button.setAttribute('aria-pressed',String(r.destinations.get(p)===value));
          button.addEventListener('click',()=>{if(busy)return;r.destinations.set(p,value);saveLocationDraft();
            for(const b of choices.children){b.classList.toggle('selected',b===button);b.setAttribute('aria-pressed',String(b===button));}
          });choices.append(button);
        }
        row.append(choices);reportLines.append(row);
      }
      if(!count){
        if(r.staged)heading.querySelector('small').textContent='Brak nadwyżek.';
        else reportLines.append(el('p','crew-location-empty','Wszystkie części zostały wykorzystane. Brak zwrotów.'));
      }
    }
  }
  function locationReportPayload(r){
    if(!r.items.every(g=>g.done))return null;
    const totals=reportTotals(r),lines=[];
    for(const [p,line] of r.rows){
      const used=totals.get(p)||0,returned=receivedOf(line)-used;
      if(!cleanNumber(used)||!cleanNumber(returned))return null;
      const returnLocation=returned?r.destinations.get(p)||'':'';
      if(returned&&!returnLocation)return null;
      lines.push({position:p,used,returned,returnLocation});
    }
    if(r.staged)return {lines};
    return {lines,locations:r.items.map(g=>({position:g.position,parts:[...g.parts].map(([linePosition,quantity])=>({linePosition,quantity}))}))};
  }
  function showReport(data){
    locationReport=null;
    for(const label of reportComment.labels||[])label.textContent=data.route.needsExplanation?
      'Wyjaśnienie rozbieżności (wymagane)':'Komentarz ekipy (opcjonalnie)';
    const groups=(data.locationPlan?.locations||[]).filter(g=>Number(g.position)>0);
    if(groups.length||data.locationPlan?.pickups?.length){showLocationReport(data,groups);return;}
    const lines=data.lines;
    reportForm.querySelector('.crew-report-heading strong').textContent='RAPORT KOŃCOWY ZDAWCZY';
    reportForm.querySelector('.crew-report-heading small').textContent='Wpisz ilości zwrócone. Zużycie zostanie obliczone automatycznie.';
    reportForm.querySelector('.crew-report-comment').hidden=false;
    reportButton.hidden=false;
    reportButton.textContent='Zdaj raport z wykorzystanych części';
    updateFinalReportBlock(data.route);
    reportLines.replaceChildren();
    reportComment.value='';
    routeScreen.classList.add('is-report');
    routeMeta.hidden=true;
    for(const line of lines){
      const accepted=line.verifiedQuantity??line.confirmedQuantity;
      const actual=Number(accepted);
      const partName=line.partName||line.partCode||'Część';
      const row=el('div','crew-report-line');
      const head=el('div','crew-report-part');
      head.append(el('strong','',partName),
        el('small','crew-report-received','Odebrano: '+actual+' szt.'));
      const code=String(line.partCode||'').trim();
      if(code&&code!==partName)head.append(el('small','crew-report-part-code',code));

      // Used quantity is read-only and always follows the entered return count.
      const used=el('output','crew-report-used',String(actual));
      used.setAttribute('aria-label','Zużyto: '+partName);
      const returned=quantityInput(line.returnedQuantity??0,
        'Zwrot: '+partName,line.position,'returned');
      returned.max=String(actual);
      returned.classList.add('crew-report-returned');

      const placeLabel=el('label','crew-report-place','Miejsce zwrotu');
      const place=el('select','crew-place-input');
      for(const [value,label] of [
        ['','Wybierz miejsce zwrotu'],
        ['Magazyn Tychy','Magazyn Tychy'],
        ['InPost','InPost'],
        ['Samochód','Samochód']
      ]){
        const option=el('option','',label);
        option.value=value;place.append(option);
      }
      place.value=line.returnLocation||'';
      place.dataset.position=String(line.position);
      place.dataset.field='returnLocation';
      place.setAttribute('aria-label','Miejsce zwrotu: '+partName);
      placeLabel.append(place);

      function recalculate(){
        const raw=returned.value.trim();
        const count=raw===''?NaN:Number(raw);
        const valid=Number.isSafeInteger(count)&&count>=0&&count<=actual;
        returned.setCustomValidity(valid?'':'Zwrócono: wpisz liczbę od 0 do '+actual+'.');
        used.textContent=valid?String(actual-count):'—';
        used.classList.toggle('crew-report-invalid',!valid);
        placeLabel.hidden=!valid||count===0;
        place.required=valid&&count>0;
        if(valid&&count===0)place.value='';
      }
      // Tapping the default zero starts a fresh entry instead of producing 10/01.
      // A blank abandoned field returns to the original zero (no unintended edits).
      returned.addEventListener('focus',()=>{
        if(returned.value==='0'){
          returned.value='';
          recalculate();
        }
      });
      returned.addEventListener('blur',()=>{
        if(returned.value.trim()===''){
          returned.value='0';
          recalculate();
        }
      });
      returned.addEventListener('input',recalculate);
      recalculate();
      const usedGroup=el('div','crew-report-quantity');
      usedGroup.append(el('span','crew-report-quantity-label','Zużyto'),used);
      const returnedGroup=el('label','crew-report-quantity');
      returnedGroup.append(el('span','crew-report-quantity-label','Zwrot'),returned);
      row.append(head,usedGroup,returnedGroup,placeLabel);
      reportLines.append(row);
    }
    reportForm.hidden=false;
    pickupForm.hidden=true;readOnly.hidden=true;
  }
  function showReadOnly(data){
    routeScreen.classList.remove('is-report');routeMeta.hidden=false;
    summary.replaceChildren();comments.replaceChildren();
    const r=data.route;
    for(const line of data.lines||[]){
      const row=el('div','crew-route-summary-row');
      row.append(lineHeader(line));
      const values=el('div','crew-route-summary-values');
      values.append(el('span','','Wydano: '+line.quantity));
      if(line.confirmedQuantity!==null)
        values.append(el('span','','Odebrano: '+line.confirmedQuantity));
      if(line.verifiedQuantity!==null)
        values.append(el('span','','Po weryfikacji: '+line.verifiedQuantity));
      if(line.returnedQuantity!==null){
        const actual=line.verifiedQuantity??line.confirmedQuantity;
        if(actual!==null)
          values.append(el('span','','Zużyto: '+(Number(actual)-Number(line.returnedQuantity))));
        values.append(el('span','','Zwrócono: '+line.returnedQuantity));
        if(line.returnLocation)values.append(el('span','','Zwrot: '+line.returnLocation));
      }
      row.append(values);summary.append(row);
    }
    for(const receipt of data.locationPlan?.pickups||[]){
      if(!receipt.usage)continue;
      const stop=data.locationPlan.locations.find(g=>Number(g.position)===receipt.position);
      const box=el('section','crew-history-note');
      box.append(el('strong','','Wykorzystanie · '+stop.locationCode),el('small','',timeLabel(receipt.usage.at)));
      for(const [p,q] of Object.entries(receipt.usage.used)){
        const line=data.lines.find(l=>Number(l.position)===Number(p));
        box.append(el('p','',(line.partName||line.partCode)+' · '+q+' szt.'));
      }
      for(const v of receipt.usage.vehicle||[])box.append(el('p','',v.name+' · z auta '+v.quantity+' szt.'));
      comments.append(box);
    }
    for(const note of data.crewComments||[]){
      if(!note.comment)continue;
      const box=el('section','crew-history-note');
      box.append(el('strong','',note.stage==='PICKUP'?'Komentarz do odbioru':'Komentarz do raportu'));
      const timestamp=timeLabel(note.createdAt);
      if(timestamp)box.append(el('small','',timestamp));
      box.append(el('p','',note.comment));
      comments.append(box);
    }
    if(data.pickupAt||data.reportAt){
      const log=el('p','crew-route-stamps');
      if(data.pickupAt)log.append(el('span','','Odbiór: '+timeLabel(data.pickupAt)));
      if(data.reportAt)log.append(el('span','','Raport: '+timeLabel(data.reportAt)));
      comments.append(log);
    }
    pickupForm.hidden=true;reportForm.hidden=true;readOnly.hidden=false;
  }
  async function openDetail(routeId,origin){
    if(busy||!user)return;
    const token=++sequence,id=user.id;
    from=origin;
    screen='detail';current=null;error();
    routeScreen.classList.remove('is-report');routeMeta.hidden=false;
    list.hidden=true;searchWrap.hidden=true;more.hidden=true;
    detail.hidden=true;
    title.textContent='Trasa';
    try{
      const data=await fetchRouteDetail(routeId);
      if(token!==sequence||user?.id!==id||screen!=='detail')return;
      if(data.route?.id!==routeId)throw Error('Otrzymano dane innej trasy. Otwórz trasę ponownie.');
      current=data;
      const route=data.route;
      title.textContent='Trasa '+route.routeNumber;
      routeMeta.textContent=dateLabel(route.routeDate)+' · '+statusLabel(route);
      detail.hidden=false;
      if(origin==='action'&&(route.pendingPickup||route.pendingReport))showNextStep(data);
      else showReadOnly(data);
    }catch(e){if(token===sequence)error(e.message);}
  }
  function setup(userAccount,show,hide){
    user=userAccount;showScreen=show;hideScreen=hide;showScreen?.();
    error();screen='home';current=null;
  }
  async function openAction(userAccount,show,hide,routeId){
    if(busy||!routeId)return;
    user=userAccount;
    let pending;
    try{pending=pendingFor(routeId);}catch(e){setup(userAccount,show,hide);error(e.message);return;}
    if(!pending&&!active.some(r=>r.id===routeId&&r.status!=='COMPLETED'))return;
    setup(userAccount,show,hide);
    if(pending){showPending(pending);return;}
    await openDetail(routeId,'action');
  }
  async function openHistory(userAccount,show,hide){
    setup(userAccount,show,hide);
    searchInput.value='';
    await loadHistory(true);
  }
  function goBack(){
    if(reportConfirmResolve){finishReportConfirmation(false);return;}
    if(busy)return;
    if(screen==='detail'&&from==='history'){
      showHistoryList();
      return;
    }
    screen='home';current=null;sequence++;
    routeScreen.classList.remove('is-report');routeMeta.hidden=false;
    hideScreen?.();
  }
  function payload(formFields,sumUsage=false){
    const items=new Map();
    for(const input of formFields){
      const position=Number(input.dataset.position);
      let item=items.get(position);
      if(!item){item={position};items.set(position,item);}
      const field=input.dataset.field;
      const value=input.value.trim();
      if(field==='returnLocation')item[field]=value;
      else{
        if(!/^\d+$/.test(value)||!cleanNumber(Number(value)))return null;
        item[field]=Number(value)+(sumUsage?item[field]||0:0);
      }
    }
    return [...items.values()];
  }
  // Match by catalogue identity (or exact name/code for legacy lines), not mutable row order.
  function reconcilePickup(before,after,entered){
    const key=x=>x.catalogPartId?'id:'+x.catalogPartId:'name:'+JSON.stringify([x.partCode||'',x.partName||'']);
    const allocation=(data,line)=>JSON.stringify((data.locationPlan?.locations||[]).flatMap(g=>
      (g.parts||[]).filter(p=>Number(p.linePosition)===Number(line.position))
        .map(p=>[Number(g.position),String(g.locationCode||''),Number(p.quantity)])
    ).sort((a,b)=>a[0]-b[0]||a[1].localeCompare(b[1])||a[2]-b[2]));
    const index=lines=>{
      const map=new Map();
      for(const line of lines||[]){
        const k=key(line);
        if(!map.has(k))map.set(k,[]);
        map.get(k).push(line);
      }
      return map;
    };
    const old=index(before.lines),fresh=index(after.lines);
    const enteredByPosition=new Map(entered.map(x=>[Number(x.position),x.quantity]));
    const preserved=new Map(),changes=[];
    const name=x=>x.partName||x.partCode||'Część';
    for(const [k,items] of fresh){
      const previous=old.get(k)||[];
      if(items.length!==1||previous.length!==1){
        for(const line of items)changes.push(name(line)+': '+(previous.length?'sprawdź ponownie, zmieniono pozycje':'nowa pozycja – '+line.quantity+' szt.'));
        continue;
      }
      const line=items[0],prior=previous[0];
      const value=enteredByPosition.get(Number(prior.position));
      const same=Number(prior.quantity)===Number(line.quantity)&&
        prior.partName===line.partName&&prior.partCode===line.partCode&&
        allocation(before,prior)===allocation(after,line);
      if(same){
        if(cleanNumber(value))preserved.set(Number(line.position),value);
      }else{
        changes.push(name(line)+': '+prior.quantity+' → '+line.quantity+
          (cleanNumber(value)&&value!==Number(prior.quantity)?' (poprzednio wpisano '+value+')':'')+
          (Number(prior.quantity)===Number(line.quantity)?' – zmieniono dane lub lokalizację':''));
      }
    }
    for(const [k,items] of old)if(!fresh.has(k))
      for(const line of items)changes.push(name(line)+': usunięto z listy (było '+line.quantity+' szt.)');
    return {preserved,changes};
  }
  async function refreshPickupAfterConflict(before,entered,comment){
    const data=await fetchRouteDetail(before.route.id);
    current=data;
    title.textContent='Trasa '+data.route.routeNumber;
    routeMeta.textContent=dateLabel(data.route.routeDate)+' · '+statusLabel(data.route);
    if(!data.route.pendingPickup){
      showReadOnly(data);
      error('Odbiór nie oczekuje już na potwierdzenie. Wyświetlono aktualny stan trasy.');
      return;
    }
    const {preserved,changes}=reconcilePickup(before,data,entered);
    showPickup(data,{preserved,comment,notice:'Dane trasy zaktualizowano. Sprawdź listę i ponownie potwierdź odbiór.'+
      (changes.length?'\n\n'+changes.join('\n'):'')});
    error();
  }
  async function submitPickup(event){
    event.preventDefault();
    if(busy||!current||!user||(!current.route.pendingPickup&&!current.usingParts))return;
    const fields=[...pickupLines.querySelectorAll('[data-field]')];
    const usage=current.usingParts;
    const lines=payload(fields.filter(x=>!x.dataset.vehicleId),usage);
    const vehicle=fields.filter(x=>x.dataset.vehicleId&&Number(x.value)>0).map(x=>({
      partId:x.dataset.vehicleId,quantity:Number(x.value),
      name:current.vehicleParts.find(p=>p.partId===x.dataset.vehicleId)?.name
    }));
    if(!lines?.length||(!usage&&lines.length!==current.pickupLines.length)){
      error('Wpisz prawidłowe ilości odebranych części.');return;
    }
    const before=current,account=user,comment=pickupComment.value.trim();
    if(!usage&&!comment&&current.pickupLines.some(l=>
        lines.find(x=>x.position===Number(l.position))?.quantity!==Number(l.quantity))){
      error('Wyjaśnij różnicę w odbiorze w komentarzu.');pickupComment.focus();return;
    }
    if(reportConfirmResolve)return;
    pickupButton.disabled=true;
    const approved=await confirmSubmission(true,usage);
    if(before!==current||account!==user)return;
    pickupButton.disabled=false;
    if(!approved||busy)return;
    try{
      const entry=storeSubmission(before,{action:usage?'confirmUsage':'confirmPickup',id:before.route.id,
        revision:before.route.revision,locationPosition:before.locationPosition,lines,comment,...(vehicle.length?{vehicle}:{})});
      renderTile();
      await sendSavedSubmission(entry);
    }catch(e){error('Nie udało się zapisać danych w pamięci telefonu. Nie wysłano operacji. '+e.message);}
  }
  let reportConfirmResolve=null;
  function finishReportConfirmation(approved){
    const resolve=reportConfirmResolve;
    if(!resolve)return;
    reportConfirmResolve=null;
    if(reportConfirmDialog.open)reportConfirmDialog.close();
    resolve(Boolean(approved));
  }
  function confirmSubmission(pickup=false,usage=false){
    if(reportConfirmResolve)return Promise.resolve(false);
    return new Promise(resolve=>{
      reportConfirmResolve=resolve;
      try{
        get('plCrewReportConfirmTitle').textContent=usage?'Potwierdzenie wykorzystania':pickup?'Potwierdzenie odbioru':'Zakończenie trasy';
        get('plCrewReportConfirmMessage').textContent=usage?'Zatwierdzić wykorzystanie części na tej lokalizacji?':pickup
          ?'Czy na pewno chcesz zatwierdzić odbiór?':'Czy na pewno chcesz zakończyć trasę i wysłać raport?';
        reportConfirmCancel.textContent=pickup?'Nie':'Nie, wróć';
        reportConfirmApprove.textContent=pickup?'Tak':'Tak, wyślij';
        reportConfirmDialog.showModal();
        reportConfirmCancel.focus();
      }catch{
        finishReportConfirmation(false);
      }
    });
  }
  async function submitReport(event){
    event.preventDefault();
    if(busy||reportConfirmResolve||!current?.route?.pendingReport||!user)return;
    let usage=null;
    if(locationReport){

      if(locationReport.step==='locations'){
        if(!locationReport.items.every(g=>g.done)||[...reportTotals(locationReport)].some(([p,q])=>q>receivedOf(locationReport.rows.get(p)))){
          error(locationReport.staged?'Zużycie przekracza odebraną ilość.':'Potwierdź wszystkie lokalizacje i sprawdź sumę zużycia.');return;
        }
        error();locationReport.step='returns';renderLocationReport();return;
      }
      usage=locationReportPayload(locationReport);
      if(!usage){error('Sprawdź ilości i wybierz miejsce dla każdej pozostałej części.');return;}
    }
    if(current.route.needsExplanation&&!reportComment.value.trim()){
      error('Wyjaśnij różnicę w komentarzu końcowym.');reportComment.focus();return;
    }
    if(reportDateBlocked(current.route)){
      updateFinalReportBlock(current.route);return;
    }
    const fields=[...reportLines.querySelectorAll('[data-field]')];
    const lines=usage?usage.lines:payload(fields);
    if(!lines||lines.length!==current.lines.length){
      error('Sprawdź ilości zużyte i zwrócone.');return;
    }
    for(const line of lines){
      const source=current.lines.find(x=>Number(x.position)===line.position);
      const received=Number(source?.verifiedQuantity??source?.confirmedQuantity);
      if(!source||!cleanNumber(received)||!cleanNumber(line.returned)||
          line.returned>received){
        error('Zwrócona ilość nie może przekraczać liczby odebranych sztuk.');
        return;
      }
      line.used=received-line.returned;
      if(line.returned>0&&!line.returnLocation){
        error('Podaj miejsce zwrotu dla każdej zwracanej części.');
        return;
      }
      if(line.returned===0)line.returnLocation='';
    }
    reportButton.disabled=true;
    const before=current;
    const confirmed=await confirmSubmission();
    if(current!==before)return;
    if(!confirmed){
      reportButton.disabled=false;
      return;
    }
    if(busy||!current?.route?.pendingReport||!user){
      reportButton.disabled=false;
      return;
    }
    try{
      const route=current.route;
      const entry=storeSubmission(current,{action:'submitReport',id:route.id,revision:route.revision,
        lines,comment:reportComment.value.trim(),...(usage?{locations:usage.locations}:{})},locationReport?.draftKey||null);
      renderTile();
      await sendSavedSubmission(entry);
    }catch(e){error('Nie udało się zapisać danych w pamięci telefonu. Nie wysłano operacji. '+e.message);}
    finally{if(current)updateFinalReportBlock(current.route);}
  }
  back.addEventListener('click',goBack);
  more.addEventListener('click',()=>loadHistory(false));
  let searchTimer=null;
  searchInput.addEventListener('input',()=>{
    if(searchTimer!==null)clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>{if(screen==='history')loadHistory(true);},350);
  });
  pickupForm.addEventListener('submit',submitPickup);
  reportForm.addEventListener('submit',submitReport);
  reportComment.addEventListener('input',saveLocationDraft);
  reportConfirmCancel.addEventListener('click',()=>finishReportConfirmation(false));
  reportConfirmApprove.addEventListener('click',()=>finishReportConfirmation(true));
  reportConfirmDialog.addEventListener('cancel',event=>{
    event.preventDefault();
    finishReportConfirmation(false);
  });
  reportConfirmDialog.addEventListener('close',()=>{if(!reportConfirmDialog.open)finishReportConfirmation(false);});
  get('plCrewAfterPickupClose').addEventListener('click',()=>dialog.close());
  window.GPBSPlCrewRoutes={refresh,openAction,openHistory,clear,goBack};
})();
