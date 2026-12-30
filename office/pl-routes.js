// GPBS Storage — Polish route editor and D1-backed route list.
// Photo recognition is read-only until a worker confirms and saves the editable form.
(()=>{
  'use strict';
  const byId=id=>document.getElementById(id);
  const html=value=>String(value??'').replace(/[&<>"']/g,ch=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[ch]));
  const endpoint='/api/pl-routes';
  // Temporarily prefer one OCR pass; keep the fragment implementation available.
  const ROUTE_OCR_FRAGMENTED=false;
  let savedRouteId=null; // Retry a failed R2 upload without duplicating the D1 route.
  let photoPreviewUrl=null;
  let photoZoomFactor=1;
  let rawAiText=''; // Current unsaved AI response, never sent to D1/R2.
  let recognitionSequence=0;
  let routeReviewTimer=null;
  let photoRecognitionBusy=false;
  let editingRouteId=null; // Existing route opened for corrections before team confirmation.
  let editingRouteRevision=0;
  let locationMode=false,routeCataloguePromise=null;
  let mainRouteCrop=null,photoAwaitingCrop=false;
  const routeAuditCache=new Map();
  const crewCommentsCache=new Map();
  const returnApprovalsCache=new Map();
  let busy=false;
  let loadSeq=0;
  let activeRoutesForSort=[];
  let activeRouteSort={key:'week',direction:'desc'};
  const partSuggestionsEndpoint='/api/pl-route-parts';
  // Shared Office cache: the same five-minute rule as warehouse views.
  async function cachedRouteRead(key,loader){
    const cache=window.GPBSOfficeCache;
    if(!cache?.read)return loader();
    return cache.read('pl-routes:'+key,async()=>{
      const response=await loader();
      cache.markRead?.();
      return response;
    });
  }
  // A Monday rollover changes route eligibility without mutating the records.
  function routeCacheWeek(){
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
      timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'
    }).formatToParts(new Date()).filter(x=>
      ['year','month','day'].includes(x.type)).map(x=>[x.type,x.value]));
    const monday=new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day)));
    monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
    return monday.toISOString().slice(0,10);
  }
  window.readPlCurrentBalance=()=>cachedRouteRead('balance:'+routeCacheWeek(),async()=>jsonResponse(await fetch('/api/pl-route-balance',{credentials:'same-origin',cache:'no-store'})));
  const routeContext=()=>typeof window.getPlRoutesContext==='function'
    ?window.getPlRoutesContext():null;
  function errorMessage(message=''){
    const element=byId('plRouteError');
    element.textContent=message;
    element.hidden=!message;
  }
  function resetRawAiCopy(){
    rawAiText='';
    const button=byId('plRouteCopyAi');
    button.hidden=true;
    button.disabled=true;
    button.textContent='Kopiuj wynik';
  }
  function setRawAiCopy(value){
    rawAiText=typeof value==='string'?value:'';
    const button=byId('plRouteCopyAi');
    button.hidden=!rawAiText;
    button.disabled=!rawAiText;
    button.textContent='Kopiuj wynik';
  }
  async function copyRawAiResult(){
    if(!rawAiText||photoRecognitionBusy)return;
    const content=rawAiText;
    const button=byId('plRouteCopyAi');
    try{
      if(navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(content);
      }else{
        // Works in browsers without async Clipboard API.
        const temp=document.createElement('textarea');
        temp.value=content;
        temp.readOnly=true;
        temp.style.position='fixed';
        temp.style.top='-9999px';
        document.body.append(temp);
        temp.select();
        const copied=document.execCommand('copy');
        temp.remove();
        if(!copied)throw Error('Clipboard unavailable');
      }
      if(content===rawAiText&&byId('plRouteDialog').open)
        button.textContent='Skopiowano ✓';
    }catch{
      if(content===rawAiText&&byId('plRouteDialog').open)
        button.textContent='Nie udało się skopiować';
    }
  }
  function setBusy(next){
    busy=next;
    byId('plRouteSubmit').disabled=next||photoRecognitionBusy||photoAwaitingCrop;
    byId('plRouteCropRead').disabled=next||photoRecognitionBusy||!mainRouteCrop?.ready||Boolean(savedRouteId)||byId('plRouteCropPanel').hidden;
    byId('plRoutePhotoPick').disabled=next||photoRecognitionBusy;
    byId('plRouteCancel').disabled=next||photoRecognitionBusy;
    byId('plRouteClose').disabled=next||photoRecognitionBusy;
    byId('plRouteSubmit').textContent=next?'Zapisywanie…':
      (savedRouteId?'Ponów zapis zdjęcia':editingRouteId?'Zapisz zmiany':'Zapisz trasę');
  }
  function photoZoomOpen(){
    return Boolean(photoPreviewUrl)&&!byId('plRoutePhotoViewer').hidden;
  }
  let photoPan=null;
  function setPhotoZoom(){
    if(!photoZoomOpen())return;
    const viewport=byId('plRoutePhotoZoomViewport'),img=byId('plRoutePhotoPreview');
    if(!img.naturalWidth||!img.naturalHeight||!viewport.clientWidth||!viewport.clientHeight)return;
    const maxW=Math.max(1,viewport.clientWidth-16),maxH=Math.max(1,viewport.clientHeight-16);
    const fit=Math.min(img.naturalWidth,maxW,maxH*img.naturalWidth/img.naturalHeight);
    img.style.width=Math.max(1,Math.round(fit*photoZoomFactor))+'px';
    img.style.height='auto';
    byId('plRouteZoomReset').textContent=Math.round(photoZoomFactor*100)+'%';
    byId('plRouteZoomOut').disabled=photoZoomFactor<=1;
    byId('plRouteZoomIn').disabled=photoZoomFactor>=6;
    viewport.classList.toggle('is-zoomed',photoZoomFactor>1);
  }
  function changePhotoZoom(change,point){
    if(!photoZoomOpen())return;
    const v=byId('plRoutePhotoZoomViewport'),img=byId('plRoutePhotoPreview');
    const before=img.getBoundingClientRect(),vr=v.getBoundingClientRect();
    const cx=point?.x??vr.left+v.clientWidth/2,cy=point?.y??vr.top+v.clientHeight/2;
    const fx=Math.max(0,Math.min(1,(cx-before.left)/Math.max(1,before.width)));
    const fy=Math.max(0,Math.min(1,(cy-before.top)/Math.max(1,before.height)));
    photoZoomFactor=Math.max(1,Math.min(6,Math.round((photoZoomFactor+change)*100)/100));
    setPhotoZoom();
    const after=img.getBoundingClientRect();
    v.scrollLeft+=after.left+after.width*fx-cx;
    v.scrollTop+=after.top+after.height*fy-cy;
  }
  function resetPhotoZoom(){
    photoPan=null;
    photoZoomFactor=1;
    const v=byId('plRoutePhotoZoomViewport');
    v.classList.remove('is-panning');
    setPhotoZoom();
    v.scrollLeft=0;v.scrollTop=0;
  }
  function showPhotoViewer(){
    byId('plRoutePhotoViewer').hidden=false;
    byId('plRouteCropPanel').hidden=true;
    byId('plRouteCropRead').disabled=true;
    resetPhotoZoom();
    requestAnimationFrame(setPhotoZoom);
  }
  function setOcrReading(reading){
    byId('plRouteOcrLoading').hidden=!reading;
    const fields=byId('plRouteEditFields');
    fields.inert=reading;
    fields.classList.toggle('is-reading',reading);
    fields.setAttribute('aria-busy',String(reading));
    byId('plRouteCancel').disabled=reading||busy;
    byId('plRouteClose').disabled=reading||busy;
    if(reading){
      setRouteCalendarOpen(false);
      partRows().forEach(hidePartSuggestions);
    }
  }
  function resetRouteReview(){
    clearTimeout(routeReviewTimer);
    routeReviewTimer=null;
    const dialog=byId('plRouteReviewDialog');
    if(dialog.open)dialog.close();
    byId('plRouteReviewNotice').hidden=true;
  }
  function dismissRouteReview(){
    clearTimeout(routeReviewTimer);
    routeReviewTimer=null;
    const dialog=byId('plRouteReviewDialog');
    if(dialog.open)dialog.close();
    if(byId('plRouteDialog').open)byId('plRouteReviewNotice').hidden=false;
  }
  function showRouteReview(){
    resetRouteReview();
    if(!byId('plRouteDialog').open)return;
    const dialog=byId('plRouteReviewDialog');
    try{
      dialog.showModal();
      routeReviewTimer=setTimeout(dismissRouteReview,2000);
    }catch(error){
      // A failure to display the modal must never hide the review reminder.
      byId('plRouteReviewNotice').hidden=false;
    }
  }
  function clearPhoto(){
    resetRawAiCopy();
    recognitionSequence++;
    photoRecognitionBusy=false;
    photoAwaitingCrop=false;
    setOcrReading(false);
    byId('plRoutePhotoPick').disabled=busy;
    mainRouteCrop?.clear();
    byId('plRouteCropPanel').hidden=true;
    byId('plRouteCropRead').disabled=true;
    byId('plRoutePhotoViewer').hidden=true;
    byId('plRouteDocumentEmpty').hidden=false;
    resetPhotoZoom();
    if(photoPreviewUrl)URL.revokeObjectURL(photoPreviewUrl);
    photoPreviewUrl=null;
    byId('plRoutePhoto').value='';
    byId('plRoutePhotoFile').textContent='Nie wybrano zdjęcia.';
    byId('plRoutePhotoPreview').removeAttribute('src');
    byId('plRoutePhotoPreview').style.removeProperty('width');
    byId('plRouteAiStatus').textContent='';
    byId('plRouteAiStatus').className='pl-route-ai-status';
    resetRouteReview();
    byId('plRouteSubmit').disabled=busy;
  }
  const partRows=()=>[...byId('plRouteParts').querySelectorAll('.pl-route-part-row')];
  const locationGroups=()=>[...byId('plRouteParts').querySelectorAll('.pl-route-location-group')];
  const partKey=value=>exactPartKey(value);
  function setLocationMode(value){
    locationMode=Boolean(value);
    byId('plRouteParts').classList.toggle('is-located',locationMode);
    byId('plRouteFlatPartsColumns').hidden=locationMode;
    byId('plRouteExtraSeparator').hidden=!locationMode;
    byId('plRouteAddPart').textContent=locationMode?'+ Dodaj lokalizację':'+ Dodaj część';
    byId('plRouteAddExtra').hidden=!locationMode;
    byId('plRouteDraftSummary').hidden=!locationMode;
    byId('plRoutePartsDescription').textContent=locationMode
      ?'Uzupełnij dane trasy: numery lokalizacji, pobrane części i ich ilości.':'Uzupełnij dane trasy: pobrane części i ich ilości.';
  }
  async function loadRouteCatalogue(){
    if(!routeCataloguePromise)routeCataloguePromise=(async()=>{
      const result=await jsonResponse(await fetch(partSuggestionsEndpoint+'?all=1',{credentials:'same-origin',cache:'no-store'}));
      return {parts:Array.isArray(result.parts)?result.parts:[],truncated:result.truncated===true};
    })().catch(()=>({parts:[],truncated:true,unavailable:true}));
    return routeCataloguePromise;
  }
  // Exact spelling (ignoring accents, case and ordinary word separators).
  // Preserve decimal separators between digits: 2.5 m is not 25 m.
  const exactPartKey=value=>String(value??'').normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'').replace(/[łŁ]/g,'l').toLowerCase()
    .replace(/(\d),(?=\d)/g,'$1.')
    .replace(/(?<!\d)[.,]|[.,](?!\d)|[\s_]/g,'');
  const catalogueSpellings=part=>[part.name,part.code,...(Array.isArray(part.aliases)?part.aliases:[])];
  function exactCatalogueMatch(name,catalogue){
    if(catalogue.truncated)return null;
    const key=exactPartKey(name);
    if(!key)return null;
    const matches=catalogue.parts.filter(part=>catalogueSpellings(part).some(value=>exactPartKey(value)===key));
    return matches.length===1?matches[0]:null;
  }
  // Suggestions may use a small edit distance, but only unique exact
  // normalized matches are ever automatically selected.
  function partDistance(a,b){
    if(Math.abs(a.length-b.length)>1)return 2;
    let i=0,j=0,d=0;
    while(i<a.length&&j<b.length){
      if(a[i]===b[j]){i++;j++;continue;}
      if(++d>1)return d;
      if(a.length>=b.length)i++;
      if(b.length>=a.length)j++;
    }
    return d+(a.length-i)+(b.length-j);
  }
  function updateDraftSummary(){
    const el=byId('plRouteDraftSummary');
    if(!locationMode){el.hidden=true;return;}
    el.hidden=false;
    const sums=new Map();
    for(const row of partRows()){
      const name=row.querySelector('[data-pl-route-part-name]').value.trim();
      const code=row.querySelector('[data-pl-route-part-code]').value.trim();
      const qty=Number(row.querySelector('[data-pl-route-part-quantity]').value);
      if((!name&&!code)||!Number.isSafeInteger(qty)||qty<1)continue;
      const key=row.dataset.catalogPartId||partKey(name||code);
      const old=sums.get(key)||{name:name||code,quantity:0};
      old.quantity+=qty;sums.set(key,old);
    }
    el.innerHTML='<summary>Zbiorcza lista załadunkowa ('+sums.size+' pozycji)</summary>'+
      '<table><tbody>'+[...sums.values()].map(item=>'<tr><td>'+html(item.name)+'</td><td>'+html(item.quantity)+'</td></tr>').join('')+'</tbody></table>';
  }
  function renumberLocationGroups(){
    let n=0;
    for(const group of locationGroups()){
      group.querySelector('[data-pl-location-label]').textContent=group.dataset.additional==='true'?'Części dodatkowe':'Lp. '+(++n);
    }
  }
  function addLocationGroup(data={}){
    const target=byId('plRouteParts');
    if(data.additional){
      const existing=locationGroups().find(group=>group.dataset.additional==='true');
      if(existing)return existing;
    }
    if(locationGroups().length>=150||partRows().length+Math.max(1,data.parts?.length||0)>150){
      errorMessage('W jednej trasie można wpisać maksymalnie 150 pozycji części.');
      return null;
    }
    const group=document.createElement('section');
    group.className='pl-route-location-group';
    group.dataset.additional=String(data.additional===true);
    group.innerHTML='<div class="pl-route-location-head"><strong data-pl-location-label></strong>'+
      (data.additional?'':'<label class="pl-route-location-code-field"><span>Nr lokalizacji</span><input data-pl-location-code maxlength="40" autocomplete="off" spellcheck="false" placeholder="Kod paczkomatu" aria-label="Numer lokalizacji"></label>')+
      '<button type="button" class="pl-route-location-remove" data-pl-location-remove aria-label="Usuń lokalizację"><svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>'+ 
      (data.workNotes?.length?'<p class="pl-route-location-note">'+html(data.workNotes.join(', '))+'</p>':'')+
      '<div class="pl-route-parts-columns pl-route-group-columns" aria-hidden="true"><span>Indeks</span><span>Nazwa części</span><span>Ilość</span><span></span></div>'+
      '<div class="pl-route-group-parts"></div><div class="pl-route-location-actions"><button type="button" class="btn outline" data-pl-location-add>+ Dodaj część</button></div>';
    const input=group.querySelector('[data-pl-location-code]');
    if(input)input.value=data.locationCode||'';
    const extra=locationGroups().find(g=>g.dataset.additional==='true');
    target.insertBefore(group,data.additional?null:extra||null);
    renumberLocationGroups();
    const rows=data.parts||[];
    if(rows.length)rows.forEach(item=>addPartRow(item,group.querySelector('.pl-route-group-parts')));
    else addPartRow({missing:data.missing===true},group.querySelector('.pl-route-group-parts'));
    return group;
  }
  function addPartRow(data={},target=byId('plRouteParts')){
    if(partRows().length>=150){
      errorMessage('W jednej trasie można wpisać maksymalnie 150 pozycji.');
      return;
    }
    const row=document.createElement('div');
    row.className='pl-route-part-row';
    row.innerHTML='<label class="pl-route-part-code"><span class="pl-route-visually-hidden">Indeks (opcjonalnie)</span>'+
      '<input type="text" data-pl-route-part-code maxlength="100" autocomplete="off" placeholder="Indeks części"></label>'+
      '<div class="pl-route-part-name-wrap"><label class="pl-route-part-name"><span class="pl-route-visually-hidden">Nazwa części</span>'+
      '<input type="text" data-pl-route-part-name maxlength="180" autocomplete="off" aria-autocomplete="list" placeholder="Nazwa części"></label>'+
      '<div class="pl-route-part-suggestions hidden" data-pl-route-suggestions role="listbox"></div></div>'+
      '<div class="pl-route-part-quantity"><input type="number" data-pl-route-part-quantity min="1" max="999999" step="1" inputmode="numeric" aria-label="Ilość" placeholder="Ilość">'+
      '<div class="pl-route-quantity-steppers"><button type="button" data-pl-qty-step="1" tabindex="-1" aria-label="Zwiększ ilość"><svg width="9" height="6" viewBox="0 0 10 6" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M1 5l4-4 4 4"/></svg></button>'+
      '<button type="button" data-pl-qty-step="-1" tabindex="-1" aria-label="Zmniejsz ilość"><svg width="9" height="6" viewBox="0 0 10 6" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l4 4 4-4"/></svg></button></div></div>'+
      '<button type="button" class="pl-route-remove-part" data-pl-route-remove-part aria-label="Usuń pozycję"><svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>';
    row.classList.toggle('ai-review',data.review===true);
    row.classList.toggle('ai-missing',data.missing===true);
    row.dataset.aiMissing=data.missing===true?'true':'false';
    row.dataset.aiPosition=data.position||'';
    if(data.position)row.title='WZ, pozycja '+data.position+(data.review?' — do sprawdzenia':'');
    row.dataset.catalogPartId=data.catalogPartId||'';
    row.dataset.rawPartName=data.rawPartName||'';
    row.dataset.catalogSelectedName=data.partName||'';
    row.dataset.catalogSelectedCode=data.partCode||'';
    row.querySelector('[data-pl-route-part-code]').value=data.partCode||'';
    row.querySelector('[data-pl-route-part-name]').value=data.partName||'';
    row.querySelector('[data-pl-route-part-quantity]').value=data.quantity??'';
    target.append(row);
    updateDraftSummary();
    return row;
  }

  // ISO 8601: weeks begin on Monday and week 1 contains January 4.
  let calendarMonth=null;
  const formatIsoUTC=d=>d.getUTCFullYear()+'-'+
    String(d.getUTCMonth()+1).padStart(2,'0')+'-'+
    String(d.getUTCDate()).padStart(2,'0');
  function isoWeekNumber(day){
    const thursday=new Date(Date.UTC(
      day.getUTCFullYear(),day.getUTCMonth(),day.getUTCDate()
    ));
    thursday.setUTCDate(thursday.getUTCDate()+4-(thursday.getUTCDay()||7));
    const yearStart=Date.UTC(thursday.getUTCFullYear(),0,1);
    return Math.ceil(((thursday.getTime()-yearStart)/86400000+1)/7);
  }
  function routeDateObject(){
    const value=byId('plRouteDate').value;
    const valid=/^\d{4}-\d{2}-\d{2}$/.test(value);
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
      timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'
    }).formatToParts(new Date()).map(p=>[p.type,p.value]));
    const today=new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day)));
    const date=valid?new Date(value+'T00:00:00Z'):today;
    return Number.isNaN(date.getTime())?today:date;
  }
  function drawRouteCalendar(){
    if(!calendarMonth)calendarMonth=routeDateObject();
    const y=calendarMonth.getUTCFullYear();
    const m=calendarMonth.getUTCMonth();
    byId('plRouteCalendarMonth').textContent=
      new Intl.DateTimeFormat('pl-PL',{month:'long',year:'numeric',timeZone:'UTC'})
        .format(new Date(Date.UTC(y,m,1)));
    const firstDayOfMonth=new Date(Date.UTC(y,m,1));
    const back=(firstDayOfMonth.getUTCDay()+6)%7;
    const daysInMonth=new Date(Date.UTC(y,m+1,0)).getUTCDate();
    const numberOfWeeks=Math.ceil((back+daysInMonth)/7);
    const selected=byId('plRouteDate').value;
    const now=new Date();
    const todayParts=new Intl.DateTimeFormat('en-US',{
      timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'
    }).formatToParts(now);
    const tp=Object.fromEntries(todayParts.filter(p=>
      ['year','month','day'].includes(p.type)).map(p=>[p.type,p.value]));
    const today=tp.year+'-'+tp.month+'-'+tp.day;
    let markup='<span class="pl-route-calendar-week-header">Tydz.</span>'+
      ['Pn','Wt','Śr','Cz','Pt','So','Nd'].map(x=>
        '<span class="pl-route-calendar-day-header">'+x+'</span>').join('');
    for(let week=0;week<numberOfWeeks;week++){
      const monday=new Date(Date.UTC(y,m,1-back+week*7));
      const number=isoWeekNumber(monday);
      markup+='<span class="pl-route-calendar-week" title="Tydzień '+number+
        '" aria-label="Tydzień '+number+'">'+String(number).padStart(2,'0')+'</span>';
      for(let d=0;d<7;d++){
        const current=new Date(Date.UTC(y,m,1-back+week*7+d));
        const value=formatIsoUTC(current);
        const classes=['pl-route-calendar-day'];
        if(current.getUTCMonth()!==m)classes.push('is-outside');
        if(value===selected)classes.push('is-selected');
        else if(value===today)classes.push('is-today');
        markup+='<button type="button" class="'+classes.join(' ')+
          '" data-pl-route-day="'+value+'" aria-label="'+value+
          '"'+(value===selected?' aria-pressed="true"':'')+'>'+
          current.getUTCDate()+'</button>';
      }
    }
    byId('plRouteCalendarDays').innerHTML=markup;
  }
  function setRouteCalendarOpen(open){
    const calendar=byId('plRouteCalendar');
    calendar.classList.toggle('hidden',!open);
    byId('plRouteCalendarToggle').setAttribute('aria-expanded',String(open));
    if(open){
      const date=routeDateObject();
      calendarMonth=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1));
      drawRouteCalendar();
    }
  }
  function changeRouteCalendarMonth(offset){
    if(!calendarMonth)calendarMonth=routeDateObject();
    calendarMonth=new Date(Date.UTC(
      calendarMonth.getUTCFullYear(),calendarMonth.getUTCMonth()+offset,1
    ));
    drawRouteCalendar();
  }

  // Shared D1 suggestions; never create new catalogue entries merely by typing.
  // Position the list in the dialog's visible area instead of letting the
  // scrollable form body clip it below the last part row.
  function positionPartSuggestions(row){
    const list=row?.querySelector('[data-pl-route-suggestions]');
    const dialog=byId('plRouteDialog');
    if(!list||list.classList.contains('hidden')||!dialog.open)return;
    const focused=document.activeElement;
    const field=row.contains(focused)&&focused.matches?.(
      '[data-pl-route-part-name],[data-pl-route-part-code]'
    )?focused:row.querySelector('[data-pl-route-part-name]');
    const input=field.getBoundingClientRect();
    const frame=dialog.getBoundingClientRect();
    const scroller=byId('plRouteEditFields').getBoundingClientRect();
    if(input.bottom<=scroller.top||input.top>=scroller.bottom){
      hidePartSuggestions(row);
      return;
    }
    const leftEdge=Math.max(8,frame.left+12);
    const rightEdge=Math.min(window.innerWidth-8,frame.right-12);
    const width=Math.min(440,Math.max(320,input.width),rightEdge-leftEdge);
    const left=Math.max(leftEdge,Math.min(input.left,rightEdge-width));
    const topEdge=Math.max(8,frame.top+12);
    const bottomEdge=Math.min(window.innerHeight-8,frame.bottom-12);
    const gap=5;
    const spaceBelow=Math.max(0,bottomEdge-input.bottom-gap);
    const spaceAbove=Math.max(0,input.top-topEdge-gap);
    const above=spaceBelow<170&&spaceAbove>spaceBelow;
    const height=Math.max(0,Math.min(245,list.scrollHeight,
      above?spaceAbove:spaceBelow));
    list.style.left=Math.round(left)+'px';
    list.style.top=Math.round(above?input.top-gap-height:input.bottom+gap)+'px';
    list.style.width=Math.round(width)+'px';
    list.style.maxHeight=Math.floor(height)+'px';
  }
  function hidePartSuggestions(row){
    row?.querySelector('[data-pl-route-suggestions]')?.classList.add('hidden');
  }
  function pickPartSuggestion(row,part){
    if(!part)return;
    row.querySelector('[data-pl-route-part-name]').value=part.name||'';
    row.querySelector('[data-pl-route-part-code]').value=part.code||'';
    row.dataset.catalogPartId=part.id;
    row.dataset.catalogSelectedName=part.name||'';
    row.dataset.catalogSelectedCode=part.code||'';
    row.classList.remove('ai-review');
    updateDraftSummary();
    row.dataset.suggestionSequence=String(Number(row.dataset.suggestionSequence||0)+1);
    hidePartSuggestions(row);
    row.querySelector('[data-pl-route-part-quantity]').focus();
  }
  async function searchPartSuggestions(row,query,seq){
    try{
      const catalogue=await loadRouteCatalogue();
      const key=partKey(query);
      const matches=key?catalogue.parts.filter(part=>catalogueSpellings(part).map(partKey).some(k=>k&&(k.includes(key)||(key.length>=5&&partDistance(k,key)<=1)))):[];
      const result=catalogue.truncated?await jsonResponse(await fetch(partSuggestionsEndpoint+'?q='+encodeURIComponent(query),{credentials:'same-origin',cache:'no-store'})):{parts:matches};
      if(!row.isConnected||Number(row.dataset.suggestionSequence)!==seq||
         byId('plRouteDialog').open===false)return;
      const target=row.querySelector('[data-pl-route-suggestions]');
      target.replaceChildren();
      const items=(result.parts||[]).slice(0,35);
      row._routePartSuggestions=items;
      if(!items.length){hidePartSuggestions(row);return;}
      items.forEach((part,index)=>{
        const button=document.createElement('button');
        button.type='button';
        button.className='pl-route-part-suggestion';
        button.dataset.plRouteSuggestionIndex=String(index);
        button.textContent=part.name+(part.code?' · '+part.code:'');
        target.append(button);
      });
      target.classList.remove('hidden');
      positionPartSuggestions(row);
    }catch(error){
      // Never prevent manual entry when the suggestion service is unavailable.
      hidePartSuggestions(row);
    }
  }
  function queuePartSuggestions(row,field){
    const term=field?.value.trim()??(row.querySelector('[data-pl-route-part-name]').value.trim()||
      row.querySelector('[data-pl-route-part-code]').value.trim());
    const seq=Number(row.dataset.suggestionSequence||0)+1;
    row.dataset.suggestionSequence=String(seq);
    clearTimeout(row._routeSuggestionTimer);
    if(term.length<2){hidePartSuggestions(row);return;}
    row._routeSuggestionTimer=setTimeout(()=>searchPartSuggestions(row,term,seq),160);
  }
  function lockSavedRouteFields(locked){
    // After the D1 record exists, retrying a failed photo upload must not
    // imply that edits to the visible form would update the stored route.
    for(const id of ['plRouteNumber','plRouteCrewSymbol']){
      byId(id).readOnly=locked;
    }
    byId('plRouteDate').disabled=locked;
    byId('plRouteCalendarToggle').disabled=locked;
    byId('plRouteAddPart').disabled=locked;
    byId('plRouteAddExtra').disabled=locked;
    byId('plRouteParts').querySelectorAll('input,button').forEach(field=>{
      field.disabled=locked;
    });
  }
  function openForm(){
    if(busy)return;
    const allowed=['ADMIN','KIEROWNIK','KOORDYNATOR'].includes(routeContext()?.role);
    if(!allowed)return;
    const dialog=byId('plRouteDialog');
    byId('plRouteForm').reset();
    savedRouteId=null;
    editingRouteId=null;
    editingRouteRevision=0;
    routeCataloguePromise=null;
    setLocationMode(true);
    byId('plRouteTitle').textContent='Dodaj trasę';
    byId('plRouteSubmit').textContent='Zapisz trasę';
    lockSavedRouteFields(false);
    errorMessage();
    clearPhoto();
    byId('plRouteParts').replaceChildren();
    addLocationGroup();
    updateDraftSummary();
    // Require an explicit selection. The calendar opens at the current month.
    byId('plRouteDate').value='';
    setRouteCalendarOpen(false);
    dialog.showModal();
    byId('plRouteEditFields').scrollTop=0;
    byId('plRoutePhotoStage').scrollTop=0;
    byId('plRouteCrewSymbol').focus();
  }
  async function editRoute(button){
    if(busy||byId('plRouteDialog').open)return;
    if(!['ADMIN','KIEROWNIK','KOORDYNATOR'].includes(routeContext()?.role))return;
    const id=button.dataset.plRouteEdit||'';
    if(!/^PL-ROUTE-[a-f0-9-]{36}$/.test(id))return;
    const status=byId('plRoutesListStatus');
    button.disabled=true;
    try{
      const result=await jsonResponse(await fetch(
        endpoint+'?id='+encodeURIComponent(id),{
          credentials:'same-origin',cache:'no-store'
        }
      ));
      if(!result.route?.canEdit){
        await window.renderPlRoutesList({force:true});
        status.classList.add('is-error');
        status.textContent='Edycja jest zablokowana: trasa została potwierdzona przez ekipę.';
        return;
      }
      openForm();
      editingRouteId=id;
      editingRouteRevision=Number(result.route.editRevision)||0;
      byId('plRouteTitle').textContent='Edytuj trasę';
      byId('plRouteSubmit').textContent='Zapisz zmiany';
      byId('plRouteNumber').value=result.route.routeNumber||'';
      byId('plRouteCrewSymbol').value=result.route.crewSymbol||'';
      byId('plRouteDate').value=result.route.routeDate||'';
      const target=byId('plRouteParts');
      target.replaceChildren();
      if(result.locationPlan?.locations?.length){
        setLocationMode(true);
        const linesByPosition=new Map((result.lines||[]).map(line=>[Number(line.position),line]));
        for(const group of result.locationPlan.locations){
          const parts=group.parts.map(item=>{
            const line=linesByPosition.get(Number(item.linePosition));
            if(!line)throw Error('Niekompletny zapis planu lokalizacji. Nie zapisuj edycji.');
            return {...line,quantity:item.quantity};
          });
          addLocationGroup({locationCode:group.locationCode,additional:group.position===0,parts});
        }
      }else{
        // Historical routes without a location allocation retain their original flat list.
        setLocationMode(false);
        (result.lines||[]).forEach(line=>addPartRow(line));
      }
      if(!partRows().length){if(locationMode)addLocationGroup();else addPartRow();}
      updateDraftSummary();
      const photoCount=result.documents?.length||0;
      byId('plRoutePhotoFile').textContent=photoCount
        ?'Zapisane zdjęcia: '+photoCount+'. Zostaną zachowane. Możesz dodać nowe zdjęcie.'
        :'Nie dołączono zdjęcia. Możesz je dodać podczas edycji.';
      byId('plRouteNumber').focus();
    }catch(error){
      status.classList.add('is-error');
      status.textContent=error.message||'Nie udało się otworzyć edycji trasy.';
    }finally{
      button.disabled=false;
    }
  }
  function closeForm(){
    if(busy||photoRecognitionBusy)return;
    byId('plRouteDialog').close();
  }
  async function validateRoutePhoto(file){
    // The picker filter alone is not security: verify the actual file
    // signature and make sure the extension and declared MIME agree.
    const ext=String(file?.name||'').split('.').pop().toLowerCase();
    const supported={jpg:'image/jpeg',jpeg:'image/jpeg',jpe:'image/jpeg',
      png:'image/png',webp:'image/webp',heic:'image/heic',heif:'image/heic'};
    if(!Object.hasOwn(supported,ext))
      throw Error('Dozwolone są wyłącznie zdjęcia JPG, PNG, WEBP lub HEIC/HEIF.');
    if(!Number.isSafeInteger(file.size)||file.size<100||file.size>15*1024*1024)
      throw Error('Zdjęcie musi mieć od 100 bajtów do 15 MB.');
    const bytes=new Uint8Array(await file.slice(0,40).arrayBuffer());
    const four=pos=>String.fromCharCode(...bytes.slice(pos,pos+4));
    let detected=null;
    if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)detected='image/jpeg';
    else if(bytes[0]===137&&four(1).slice(0,3)==='PNG'&&
      bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)
      detected='image/png';
    else if(four(0)==='RIFF'&&four(8)==='WEBP')detected='image/webp';
    else if(four(4)==='ftyp'&&
      ['heic','heix','hevc','hevx','heif','heis','hevm','mif1']
        .includes(four(8)))detected='image/heic';
    const declared={'image/jpg':'image/jpeg','image/pjpeg':'image/jpeg',
      'image/heif':'image/heic'}[file.type]||file.type;
    if(!detected||detected!==supported[ext]||(declared&&declared!==detected))
      throw Error('Plik nie jest poprawnym zdjęciem lub jego format nie zgadza się z rozszerzeniem.');
    return detected;
  }
  async function visionReadyPhoto(file){
    const type=await validateRoutePhoto(file);
    // Send the selected original when supported and under Clairic's 4 MiB limit.
    // Larger/HEIC files need a high-resolution conversion BEFORE R2 compression.
    if(['image/jpeg','image/png','image/webp'].includes(type)&&
       file.size<=4*1024*1024)return file;
    let bitmap=null,url=null;
    try{
      if(typeof createImageBitmap==='function'){
        bitmap=await createImageBitmap(file);
      }else{
        url=URL.createObjectURL(file);
        bitmap=await new Promise((resolve,reject)=>{
          const image=new Image();
          image.onload=()=>resolve(image);
          image.onerror=()=>reject(Error('Przeglądarka nie może odczytać formatu zdjęcia.'));
          image.src=url;
        });
      }
      const width=bitmap.width||bitmap.naturalWidth;
      const height=bitmap.height||bitmap.naturalHeight;
      if(!width||!height||width*height>48000000)
        throw Error('Zdjęcie ma nieobsługiwane wymiary.');
      const canvas=document.createElement('canvas');
      const context=canvas.getContext('2d');
      if(!context)throw Error('Nie można przygotować zdjęcia.');
      for(const [edge,quality] of [[3800,.92],[3800,.82],[3200,.85],[2800,.8],[2400,.75]]){
        const scale=Math.min(1,edge/Math.max(width,height));
        canvas.width=Math.max(1,Math.round(width*scale));
        canvas.height=Math.max(1,Math.round(height*scale));
        context.fillStyle='#fff';
        context.fillRect(0,0,canvas.width,canvas.height);
        context.drawImage(bitmap,0,0,canvas.width,canvas.height);
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(
          result=>result?resolve(result):reject(Error('Konwersja zdjęcia nie powiodła się.')),
          'image/jpeg',quality
        ));
        if(blob.size<=4*1024*1024)
          return new File([blob],'wz-do-odczytu.jpg',{type:'image/jpeg'});
      }
      throw Error('Zdjęcie jest zbyt duże do analizy AI.');
    }finally{
      if(url)URL.revokeObjectURL(url);
      bitmap?.close?.();
    }
  }
  async function prepareTableCrop(file){
    // Read the table in an enlarged central crop of the selected image.
    // No R2 copy is involved; this JPEG is used only for AI.
    let bitmap=null,url=null;
    try{
      if(typeof createImageBitmap==='function'){
        bitmap=await createImageBitmap(file);
      }else{
        url=URL.createObjectURL(file);
        bitmap=await new Promise((resolve,reject)=>{
          const image=new Image();
          image.onload=()=>resolve(image);
          image.onerror=()=>reject(Error('Nie można otworzyć zdjęcia tabeli.'));
          image.src=url;
        });
      }
      const width=bitmap.width||bitmap.naturalWidth;
      const height=bitmap.height||bitmap.naturalHeight;
      if(!width||!height||width*height>48000000)
        throw Error('Nieprawidłowe wymiary zdjęcia tabeli.');
      const sx=Math.round(width*.025);
      const sy=Math.round(height*.18);
      const sw=Math.min(width-sx,Math.round(width*.95));
      const sh=Math.min(height-sy,Math.round(height*.70));
      if(sw<180||sh<180)throw Error('Zdjęcie za małe do powiększenia tabeli.');
      const canvas=document.createElement('canvas');
      const context=canvas.getContext('2d',{alpha:false});
      if(!context)throw Error('Nie można przygotować tabeli do AI.');
      for(const [edge,quality] of [[3400,.92],[3400,.82],[3000,.8],[2600,.76]]){
        const scale=Math.min(1,edge/Math.max(sw,sh));
        canvas.width=Math.max(1,Math.round(sw*scale));
        canvas.height=Math.max(1,Math.round(sh*scale));
        context.fillStyle='#fff';
        context.fillRect(0,0,canvas.width,canvas.height);
        context.drawImage(bitmap,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(
          result=>result?resolve(result):reject(Error('Nie udało się przygotować tabeli.')),
          'image/jpeg',quality
        ));
        if(blob.size<=4*1024*1024)
          return new File([blob],'tabela-wz.jpg',{type:'image/jpeg'});
      }
      throw Error('Powiększona tabela jest zbyt duża do przesłania.');
    }finally{
      if(url)URL.revokeObjectURL(url);
      bitmap?.close?.();
    }
  }
  function photoAiStatus(message,kind=''){
    const target=byId('plRouteAiStatus');
    target.textContent=message;
    target.className='pl-route-ai-status'+(kind?' is-'+kind:'');
  }
  // Pixel coordinates are derived from normalized frame edges, never from
  // a screenshot of the preview. Rendering size does not affect the crop.
  function moveCrop(rect,edge,dx,dy){
    const limit=(v,min,max)=>Math.min(max,Math.max(min,v));
    let {left,top,right,bottom}=rect;
    const min=.025;
    if(edge==='move'){
      dx=limit(dx,-left,1-right);dy=limit(dy,-top,1-bottom);
      return {left:left+dx,top:top+dy,right:right+dx,bottom:bottom+dy};
    }
    if(edge.includes('w'))left=limit(left+dx,0,right-min);
    if(edge.includes('e'))right=limit(right+dx,left+min,1);
    if(edge.includes('n'))top=limit(top+dy,0,bottom-min);
    if(edge.includes('s'))bottom=limit(bottom+dy,top+min,1);
    return {left,top,right,bottom};
  }
  function cropPixelBounds(rect,width,height){
    const x=Math.max(0,Math.min(width-1,Math.floor(rect.left*width+1e-8)));
    const y=Math.max(0,Math.min(height-1,Math.floor(rect.top*height+1e-8)));
    const right=Math.max(x+1,Math.min(width,Math.ceil(rect.right*width-1e-8)));
    const bottom=Math.max(y+1,Math.min(height,Math.ceil(rect.bottom*height-1e-8)));
    return {x,y,w:right-x,h:bottom-y};
  }
  function createRouteCrop(host){
    host.innerHTML='<div class="pl-route-crop-stage"><img class="pl-route-crop-image" alt="Zdjęcie dokumentu do kadrowania" draggable="false"><div class="pl-route-crop-frame" tabindex="0" role="group" aria-label="Zaznaczony obszar. Przeciągnij krawędzie lub użyj strzałek.">'+
      [['nw','lewy górny narożnik'],['n','górna krawędź'],['ne','prawy górny narożnik'],['w','lewa krawędź'],['e','prawa krawędź'],['sw','lewy dolny narożnik'],['s','dolna krawędź'],['se','prawy dolny narożnik']].map(([edge,label])=>'<button type="button" class="pl-route-crop-handle" data-crop-edge="'+edge+'" aria-label="Przesuń: '+label+'"></button>').join('')+
      '</div></div>';
    const stage=host.querySelector('.pl-route-crop-stage'),img=stage.querySelector('img'),frame=stage.querySelector('.pl-route-crop-frame');
    let rect={left:0,top:0,right:1,bottom:1},drag=null,ready=false,locked=false,generation=0;
    function draw(){
      frame.style.left=(rect.left*100)+'%';frame.style.top=(rect.top*100)+'%';
      frame.style.width=((rect.right-rect.left)*100)+'%';frame.style.height=((rect.bottom-rect.top)*100)+'%';
    }
    function lock(value){
      locked=Boolean(value);drag=null;
      host.classList.toggle('is-locked',locked);
      frame.tabIndex=locked?-1:0;
      frame.querySelectorAll('button').forEach(button=>button.disabled=locked);
    }
    function clear(){
      generation++;ready=false;drag=null;lock(false);
      img.removeAttribute('src');host.hidden=true;
      rect={left:0,top:0,right:1,bottom:1};draw();
    }
    async function setImage(url){
      clear();
      const seq=generation;
      host.hidden=false;
      img.src=url;
      try{
        if(typeof img.decode==='function')await img.decode();
        else if(!img.complete)await new Promise((resolve,reject)=>{
          img.addEventListener('load',resolve,{once:true});img.addEventListener('error',reject,{once:true});
        });
        if(seq!==generation)return false;
        if(!img.naturalWidth||!img.naturalHeight)throw Error('Nie można otworzyć obrazu.');
        if(img.naturalWidth*img.naturalHeight>48000000)throw Error('Zdjęcie przekracza 48 megapikseli.');
        ready=true;draw();return true;
      }catch(error){
        if(seq!==generation)return false;
        host.hidden=true;
        throw Error('Nie można wyświetlić zdjęcia do kadrowania. Wybierz czytelny plik JPG, PNG lub WEBP.');
      }
    }
    frame.addEventListener('pointerdown',event=>{
      if(locked||!ready||event.button!==0)return;
      const bounds=stage.getBoundingClientRect();
      if(!bounds.width||!bounds.height)return;
      event.preventDefault();
      drag={id:event.pointerId,edge:event.target.closest('[data-crop-edge]')?.dataset.cropEdge||'move',
        x:event.clientX,y:event.clientY,w:bounds.width,h:bounds.height,start:{...rect}};
      frame.setPointerCapture(event.pointerId);
    });
    frame.addEventListener('pointermove',event=>{
      if(!drag||event.pointerId!==drag.id)return;
      rect=moveCrop(drag.start,drag.edge,(event.clientX-drag.x)/drag.w,(event.clientY-drag.y)/drag.h);draw();
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])frame.addEventListener(type,event=>{
      if(drag?.id===event.pointerId)drag=null;
    });
    frame.addEventListener('keydown',event=>{
      if(!ready||locked)return;
      const vector={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
      if(!vector)return;
      event.preventDefault();
      const step=event.shiftKey?.05:.01;
      rect=moveCrop(rect,event.target.closest('[data-crop-edge]')?.dataset.cropEdge||'move',vector[0]*step,vector[1]*step);draw();
    });
    async function prepare(file,bounds=cropPixelBounds(rect,img.naturalWidth,img.naturalHeight)){
      if(!ready)throw Error('Najpierw wybierz i wykadruj zdjęcie.');
      const full=bounds.x===0&&bounds.y===0&&bounds.w===img.naturalWidth&&bounds.h===img.naturalHeight;
      if(full)return {file:await prepareOriginalRoutePhoto(file),width:bounds.w,height:bounds.h,cropped:false};
      const canvas=document.createElement('canvas');
      canvas.width=bounds.w;canvas.height=bounds.h;
      try{
        const ctx=canvas.getContext('2d',{alpha:false});
        if(!ctx)throw Error('Nie można przygotować zaznaczenia.');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,bounds.w,bounds.h);
        ctx.drawImage(img,bounds.x,bounds.y,bounds.w,bounds.h,0,0,bounds.w,bounds.h);
        const encode=(type,quality)=>new Promise((resolve,reject)=>canvas.toBlob(
          blob=>blob?resolve(blob):reject(Error('Nie udało się zapisać zaznaczenia.')),type,quality));
        // Prefer a lossless crop when possible. Keep the existing 4 MiB
        // API limit; if necessary, compress but do not resize the pixels.
        let blob=await encode('image/png');
        if(blob.size<=4*1024*1024)return {file:new File([blob],'wz-kadr.png',{type:'image/png'}),width:bounds.w,height:bounds.h,cropped:true};
        for(const quality of [.98,.94,.9,.85,.8,.75]){
          blob=await encode('image/jpeg',quality);
          if(blob.size<=4*1024*1024)return {file:new File([blob],'wz-kadr.jpg',{type:'image/jpeg'}),width:bounds.w,height:bounds.h,cropped:true};
        }
        throw Error('Zaznaczenie przekracza 4 MiB. Zmniejsz obszar kadru.');
      }finally{canvas.width=0;canvas.height=0;}
    }
    async function prepareFragments(file){
      const bounds=cropPixelBounds(rect,img.naturalWidth,img.naturalHeight);
      if(bounds.h<40)throw Error('Kadr jest za mały do odczytu fragmentami.');
      // Each strip covers 65% of the crop height: 30% shared overlap.
      // All three images come directly from original pixels, not a JPEG re-encode.
      const strip=Math.ceil(bounds.h*.65);
      const full=await prepare(file,bounds);
      const top=await prepare(file,{...bounds,h:strip});
      const bottom=await prepare(file,{...bounds,y:bounds.y+bounds.h-strip,h:strip});
      return {full,top,bottom};
    }
    clear();
    return {get ready(){return ready;},setImage,clear,lock,prepare,prepareFragments};
  }
  async function prepareOriginalRoutePhoto(file){
    // Preserve source pixels. Supported files within the endpoint limit
    // are sent unchanged; otherwise re-encode at full resolution only.
    const type=await validateRoutePhoto(file);
    if(['image/jpeg','image/png','image/webp'].includes(type)&&file.size<=4*1024*1024)
      return file;
    let bitmap=null,url=null;
    try{
      if(typeof createImageBitmap==='function')bitmap=await createImageBitmap(file);
      else{
        url=URL.createObjectURL(file);
        bitmap=await new Promise((resolve,reject)=>{
          const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Nie udało się otworzyć zdjęcia.'));i.src=url;
        });
      }
      const w=bitmap.width||bitmap.naturalWidth,h=bitmap.height||bitmap.naturalHeight;
      if(!w||!h||w*h>48000000)throw Error('Nieobsługiwane wymiary zdjęcia.');
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d',{alpha:false});
      if(!ctx)throw Error('Nie można przygotować zdjęcia.');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
      ctx.drawImage(bitmap,0,0,w,h);
      for(const quality of [.98,.94,.9,.85,.8,.75]){
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Konwersja nie powiodła się.')),'image/jpeg',quality));
        if(blob.size<=4*1024*1024)return new File([blob],'test-wz.jpg',{type:'image/jpeg'});
      }
      throw Error('Zdjęcie przekracza limit 4 MiB nawet po kompresji bez zmiany rozdzielczości.');
    }finally{if(url)URL.revokeObjectURL(url);bitmap?.close?.();}
  }
  async function applyRecognizedRoute(result,seq){
    const manuallyFilled=Boolean(editingRouteId)||
      locationGroups().some(group=>group.querySelector('[data-pl-location-code]')?.value.trim())||partRows().some(row=>
      row.querySelector('[data-pl-route-part-name]').value.trim()||
      row.querySelector('[data-pl-route-part-code]').value.trim()||
      row.querySelector('[data-pl-route-part-quantity]').value.trim());
    if(manuallyFilled&&!await window.GPBSDialogs.confirm(
      'Odczyt AI zastąpi aktualną listę lokalizacji i części. Numer trasy i data pozostaną bez zmian. Kontynuować?'))return false;
    const catalogue=await loadRouteCatalogue();
    if(recognitionSequence!==seq||!byId('plRouteDialog').open)return false;
    const groups=(result.locations||[]).map(row=>({...row,parts:row.parts||[]}));
    const expected=Number(result.expectedPositions)||0;
    const found=new Set(groups.map(row=>Number(row.position)));
    if(expected>150)throw Error('Dokument ma zbyt wiele pozycji do pojedynczej trasy.');
    for(let i=1;i<=expected;i++)if(!found.has(i))groups.push({position:i,locationCode:'',parts:[],review:true});
    groups.sort((a,b)=>(a.position||999)-(b.position||999));
    if((result.additional||[]).length)groups.push({additional:true,parts:result.additional});
    if(!groups.length)groups.push({parts:[]});
    if(groups.reduce((sum,g)=>sum+Math.max(1,g.parts.length),0)>150)
      throw Error('Dokument przekracza 150 pozycji części. Dotychczasowy formularz nie został zastąpiony.');
    // Route number and loading date are always entered manually.
    byId('plRouteParts').replaceChildren();
    setLocationMode(true);
    let matched=0,unmatched=0;
    for(const group of groups){
      const parts=group.parts.map(part=>{
        const match=exactCatalogueMatch(part.name,catalogue);
        if(match)matched++;else unmatched++;
        return {partName:match?.name||part.name,partCode:match?.code||'',catalogPartId:match?.id||'',rawPartName:part.name||'',quantity:part.quantity,review:!match||part.review===true};
      });
      addLocationGroup({locationCode:group.locationCode,additional:group.additional,workNotes:group.workNotes,parts,missing:!parts.length,fromOcr:true});
    }
    updateDraftSummary();
    return {matched,unmatched,catalogueUnavailable:catalogue.unavailable===true};
  }
  async function recognizeRoutePhoto(file,seq){
    if(photoRecognitionBusy||busy||savedRouteId||!mainRouteCrop?.ready)return;
    photoAwaitingCrop=false;
    photoRecognitionBusy=true;
    byId('plRouteSubmit').disabled=true;
    byId('plRouteCropRead').disabled=true;
    byId('plRoutePhotoPick').disabled=true;
    mainRouteCrop.lock(true);
    setOcrReading(true);
    photoAiStatus('');
    let completed=false,reviewRequired=false;
    try{
      const prepared=ROUTE_OCR_FRAGMENTED
        ?await mainRouteCrop.prepareFragments(file)
        :{full:await mainRouteCrop.prepare(file)};
      if(recognitionSequence!==seq)return;
      const form=new FormData();
      form.append('photo',prepared.full.file);
      if(ROUTE_OCR_FRAGMENTED){
        form.append('topPhoto',prepared.top.file);
        form.append('bottomPhoto',prepared.bottom.file);
      }
      form.append('mode','structured-test');
      const result=await jsonResponse(await fetch('/api/pl-routes-recognize',{
        method:'POST',credentials:'same-origin',body:form
      }));
      if(result.mode!=='structured-test'||result.model!=='@cf/qwen/qwen3.8-27b'||result.scope!=='parts-locations')
        throw Error('Nowy odczyt Qwen nie jest jeszcze dostępny.');
      if(recognitionSequence!==seq||!byId('plRouteDialog').open)return;
      setRawAiCopy(result.rawAiText);
      const usage=result.usage||{};
      const usageText='\nAI: '+(usage.passes||1)+'/'+(usage.attemptedPasses||1)+' odczytów'+(Number.isFinite(usage.estimatedNeurons)?' · ok. '+Math.round(usage.estimatedNeurons)+' neuronów.':' · brak pełnego oszacowania neuronów.');
      const applied=savedRouteId?false:await applyRecognizedRoute(result,seq);
      if(recognitionSequence!==seq||!byId('plRouteDialog').open)return;
      reviewRequired=Boolean(applied);
      photoAiStatus(applied?'Rozpoznano '+(result.locations||[]).length+' lokalizacji. Dopasowano '+applied.matched+' pozycji części do katalogu.'+
        (applied.unmatched?' Do sprawdzenia: '+applied.unmatched+'.':'')+
        (applied.catalogueUnavailable?' Nie udało się pobrać katalogu.':'')+
        usageText+(result.warnings?.length?'\n'+result.warnings.join('\n'):'')
        :'Dotychczasowe dane formularza pozostawiono bez zmian.'+usageText,
        applied?(applied.unmatched||result.warnings?.length?'warning':'success'):'');
      completed=true;
      errorMessage();
    }catch(error){
      if(recognitionSequence!==seq)return;
      photoAiStatus(error.message||'Nie udało się odczytać zdjęcia. Dane możesz wpisać ręcznie.','error');
    }finally{
      if(recognitionSequence===seq){
        photoRecognitionBusy=false;
        setOcrReading(false);
        byId('plRoutePhotoPick').disabled=busy;
        byId('plRouteSubmit').disabled=busy;
        mainRouteCrop.lock(false);
        if(completed){
          showPhotoViewer();
          if(reviewRequired)showRouteReview();
        }else byId('plRouteCropRead').disabled=busy||!mainRouteCrop.ready;
      }
    }
  }
  async function selectedPhoto(){
    resetRawAiCopy();
    resetRouteReview();
    const file=byId('plRoutePhoto').files?.[0];
    const seq=++recognitionSequence;
    photoRecognitionBusy=false;photoAwaitingCrop=false;
    mainRouteCrop.clear();
    byId('plRouteCropPanel').hidden=true;
    byId('plRouteCropRead').disabled=true;
    byId('plRoutePhotoViewer').hidden=true;
    byId('plRouteDocumentEmpty').hidden=false;
    resetPhotoZoom();
    if(photoPreviewUrl)URL.revokeObjectURL(photoPreviewUrl);
    photoPreviewUrl=null;
    if(!file){clearPhoto();return;}
    photoAwaitingCrop=true; // Only while validating/preparing the local preview, not while waiting for OCR.
    byId('plRouteSubmit').disabled=true;
    try{
      await validateRoutePhoto(file);
      if(recognitionSequence!==seq||byId('plRoutePhoto').files?.[0]!==file)return;
    }catch(error){
      if(recognitionSequence!==seq)return;
      clearPhoto();
      byId('plRoutePhotoFile').textContent=error.message;
      errorMessage(error.message);
      return;
    }
    photoPreviewUrl=URL.createObjectURL(file);
    byId('plRoutePhotoPreview').src=photoPreviewUrl;
    byId('plRouteDocumentEmpty').hidden=true;
    byId('plRoutePhotoFile').textContent='Wybrano: '+file.name;
    errorMessage();
    if(savedRouteId){photoAwaitingCrop=false;byId('plRouteSubmit').disabled=busy;showPhotoViewer();photoAiStatus('Zdjęcie zostanie dołączone do zapisanej trasy.');return;}
    photoAwaitingCrop=true;
    byId('plRouteSubmit').disabled=true;
    byId('plRoutePhotoViewer').hidden=true;
    byId('plRouteCropPanel').hidden=false;
    photoAiStatus('');
    try{
      const ready=await mainRouteCrop.setImage(photoPreviewUrl);
      if(recognitionSequence!==seq||!ready)return;
      photoAwaitingCrop=false;
      byId('plRouteSubmit').disabled=busy;
      byId('plRouteCropRead').disabled=false;
    }catch(error){
      if(recognitionSequence!==seq)return;
      photoAwaitingCrop=false;
      showPhotoViewer();
      byId('plRouteSubmit').disabled=busy;
      photoAiStatus(error.message,'error');
    }
  }
  function routeData(){
    const routeNumber=byId('plRouteNumber').value.trim().toUpperCase();
    const routeDate=byId('plRouteDate').value;
    const crewSymbol=byId('plRouteCrewSymbol').value.trim().toUpperCase();
    if(!routeNumber){
      byId('plRouteNumber').focus();
      throw Error('Wpisz numer trasy ręcznie.');
    }
    if(!/^\d{4}-\d{2}-\d{2}$/.test(routeDate)){
      byId('plRouteDate').focus();
      throw Error('Uzupełnij datę załadunku w kalendarzu.');
    }
    const lines=[];
    const groupInfo=new Map();let nextPosition=0;
    if(locationMode)for(const group of locationGroups()){
      const additional=group.dataset.additional==='true';
      const input=group.querySelector('[data-pl-location-code]');
      const code=additional?'':input.value.trim().toUpperCase();
      if(!additional&&!/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(code)){input.focus();throw Error('Uzupełnij poprawny kod lokalizacji.');}
      groupInfo.set(group,{locationPosition:additional?0:++nextPosition,locationCode:code,count:0});
    }
    for(const row of partRows()){
      const partCode=row.querySelector('[data-pl-route-part-code]').value.trim();
      const nameInput=row.querySelector('[data-pl-route-part-name]');
      const qtyInput=row.querySelector('[data-pl-route-part-quantity]');
      const partName=nameInput.value.trim();
      const rawQty=qtyInput.value.trim();
      const prefix=row.dataset.aiPosition?'Lp. '+row.dataset.aiPosition+': ':'';
      if(!partCode&&!partName&&!rawQty){
        if(row.dataset.aiMissing==='true'){
          nameInput.focus();
          throw Error(prefix+'nieodczytana pozycja. Uzupełnij ją ze zdjęcia lub usuń wiersz.');
        }
        continue;
      }
      if(!partCode&&!partName){
        nameInput.focus();
        throw Error(prefix+'wpisz indeks lub nazwę części.');
      }
      if(!rawQty){
        qtyInput.focus();
        throw Error(prefix+'wpisz ilość części.');
      }
      const quantity=Number(rawQty);
      if(!Number.isSafeInteger(quantity)||quantity<1||quantity>999999){
        qtyInput.focus();
        throw Error(prefix+'wpisz prawidłową dodatnią ilość.');
      }
      const line={partCode,partName,quantity,catalogPartId:row.dataset.catalogPartId||'',rawPartName:row.dataset.rawPartName||''};
      if(locationMode){
        const info=groupInfo.get(row.closest('.pl-route-location-group'));
        if(!info)throw Error('Część nie ma przypisanej lokalizacji.');
        line.locationPosition=info.locationPosition;line.locationCode=info.locationCode;info.count++;
      }
      lines.push(line);
    }
    if(!lines.length)throw Error('Dodaj co najmniej jedną część do trasy.');
    if(locationMode&&[...groupInfo.values()].some(info=>info.count===0))throw Error('Uzupełnij części w każdej lokalizacji lub usuń pustą grupę.');
    return {action:'create',routeNumber,routeDate,crewSymbol,lines,locationMode};
  }
  async function jsonResponse(response){
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)throw Error(data.error||'Błąd komunikacji z D1.');
    return data;
  }
  async function compressRouteDocument(file){
    // The original photo stays local at full resolution; future AI reading
    // will use it before archiving the lighter, legible JPEG derivative.
    let bitmap=null,temporaryUrl=null;
    try{
      await validateRoutePhoto(file);
      if(typeof createImageBitmap==='function'){
        bitmap=await createImageBitmap(file);
      }else{
        temporaryUrl=URL.createObjectURL(file);
        bitmap=await new Promise((resolve,reject)=>{
          const image=new Image();
          image.onload=()=>resolve(image);
          image.onerror=()=>reject(Error('Nie udało się otworzyć zdjęcia w przeglądarce.'));
          image.src=temporaryUrl;
        });
      }
      const width=bitmap.width||bitmap.naturalWidth;
      const height=bitmap.height||bitmap.naturalHeight;
      if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||
         width<250||height<250||width*height>48000000)
        throw Error('Zdjęcie ma nieprawidłowe wymiary lub przekracza 48 megapikseli.');
      const canvas=document.createElement('canvas');
      const context=canvas.getContext('2d',{alpha:false});
      if(!context)throw Error('Nie można przetworzyć zdjęcia w przeglądarce.');
      const encode=(longEdge,quality)=>new Promise((resolve,reject)=>{
        const ratio=Math.min(1,longEdge/Math.max(width,height));
        canvas.width=Math.max(1,Math.round(width*ratio));
        canvas.height=Math.max(1,Math.round(height*ratio));
        context.fillStyle='#ffffff';
        context.fillRect(0,0,canvas.width,canvas.height);
        context.drawImage(bitmap,0,0,canvas.width,canvas.height);
        canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Kompresja zdjęcia nie powiodła się.')),
          'image/jpeg',quality);
      });
      // Prefer a clear 2600px document. Reduce JPEG quality first rather
      // than aggressively shrinking small print on the route sheet.
      const target=900*1024;
      let blob=await encode(2600,0.84);
      if(blob.size>target)blob=await encode(2600,0.77);
      if(blob.size>target)blob=await encode(2600,0.70);
      if(blob.size>1500*1024){
        const smaller=await encode(2350,0.75);
        if(smaller.size<blob.size)blob=smaller;
      }
      if(blob.size>2300*1024){
        const smaller=await encode(2100,0.72);
        if(smaller.size<blob.size)blob=smaller;
      }
      if(blob.size>4*1024*1024)
        throw Error('Zdjęcie po kompresji przekracza 4 MB. Wybierz czytelne zdjęcie dokumentu.');
      return new File([blob],'dokument-trasy.jpg',{type:'image/jpeg'});
    }catch(error){
      throw Error(error?.message==='Nie udało się otworzyć zdjęcia w przeglądarce.'
        ?'Nie można pomniejszyć tego zdjęcia. Zapisz je jako JPG lub PNG i wybierz ponownie.'
        :error?.message||'Nie udało się przygotować zdjęcia do R2.');
    }finally{
      if(temporaryUrl)URL.revokeObjectURL(temporaryUrl);
      bitmap?.close?.();
    }
  }
  async function archiveRouteDocument(routeId,file){
    const compressed=await compressRouteDocument(file);
    const form=new FormData();
    form.append('routeId',routeId);
    form.append('photo',compressed);
    return jsonResponse(await fetch('/api/pl-routes-photo',{
      method:'POST',credentials:'same-origin',body:form
    }));
  }
  async function saveRoute(event){
    event.preventDefault();
    if(busy)return;
    if(photoRecognitionBusy){errorMessage('Poczekaj na zakończenie odczytu AI.');return;}
    if(photoAwaitingCrop){errorMessage('Trwa przygotowywanie zdjęcia.');return;}
    if(!byId('plRouteForm').reportValidity())return;
    let payload;
    if(!savedRouteId){
      try{
        payload=routeData();
        if(editingRouteId){
          payload.action='update';
          payload.id=editingRouteId;
          payload.baseRevision=editingRouteRevision;
        }
      }catch(error){errorMessage(error.message);return;}
    }
    if(!savedRouteId&&!await confirmRouteAction(editingRouteId
      ?'Czy na pewno wszystkie zmienione dane trasy są poprawne? Zapisać edycję?'
      :'Czy na pewno wszystkie dane trasy zostały wprowadzone poprawnie? Zapisać trasę?'))return;
    setBusy(true);
    errorMessage();
    try{
      if(!savedRouteId){
        const result=await jsonResponse(await fetch(endpoint,{
          method:'POST',credentials:'same-origin',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify(payload)
        }));
        savedRouteId=result.id;
        window.GPBSOfficeCache?.invalidate();
        lockSavedRouteFields(true);
      }
      const file=byId('plRoutePhoto').files?.[0];
      if(file)await archiveRouteDocument(savedRouteId,file);
      const wasEdit=Boolean(editingRouteId);
      if(!wasEdit)activeRouteSort={key:'week',direction:'desc'};
      savedRouteId=null;
      editingRouteId=null;
      editingRouteRevision=0;
      byId('plRouteDialog').close();
      await window.renderPlRoutesList({force:true});
      byId('plRoutesListStatus').textContent=(wasEdit?'Zapisano zmiany trasy.':'Trasa zapisana w D1.')+
        (file?' Dodano zdjęcie dokumentu do R2.':'');
    }catch(error){
      errorMessage(savedRouteId
        ?(editingRouteId?'Zmiany trasy zapisano w D1, ale zdjęcia nie udało się dodać. '
          :'Trasa jest zapisana w D1, ale zdjęcia nie udało się dodać. ')+
          (error.message||'Spróbuj ponownie.')+
          ' Kliknij „Ponów zapis zdjęcia”, aby ponowić samo zdjęcie.'
        :error.message||'Nie udało się zapisać trasy.');
    }finally{
      setBusy(false);
    }
  }
  function routeWeekNumber(dateText){
    // Interpret the stored route date in UTC, independent of the browser timezone.
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText||'')))return '—';
    const date=new Date(dateText+'T00:00:00Z');
    return Number.isNaN(date.getTime())?'—':isoWeekNumber(date);
  }
  function statusInfo(route){
    if(route.status==='AWAITING_CONFIRMATION'&&Number(route.groupCount)>0)
      return {label:'Odbiór '+route.pickupCount+' z '+route.groupCount+' etapów',className:'is-pending'};
    if(route.status==='COMPLETED'&&Number(route.discrepancyCount)>0)
      return {label:'Zakończona · Do wyjaśnienia',className:'is-discrepancy'};
    if(route.status==='COMPLETED'&&Number(route.pendingReturnApprovals)>0)
      return {label:'Do rozliczenia zwrotów',className:'is-pending'};
    const discrepancy=Number(route.discrepancyCount)>0||
      ['REVIEW_REQUIRED','DISCREPANCY'].includes(route.status);
    if(discrepancy)
      return {label:'Do weryfikacji – niezgodność',className:'is-discrepancy'};
    if(route.status==='COMPLETED'&&Number(route.unconfirmedCount)>0)
      return {label:'Do weryfikacji',className:'is-discrepancy'};
    const hadDiscrepancy=Number(route.hadDiscrepancy)>0;
    const hadVerification=Number(route.hadVerification)>0;
    const note=hadVerification?' – po weryfikacji':hadDiscrepancy?' – były różnice':'';
    if(route.status==='COMPLETED')
      return {label:'Trasa zakończona'+note,className:'is-completed'};
    if(route.status==='CONFIRMED'||route.status==='REVIEW_EXPLAINED'&&
       Number(route.unconfirmedCount)===0)
      return {label:'Potwierdzony odbiór'+note,className:'is-confirmed'};
    return {label:'Oczekuje na potwierdzenie',className:'is-pending'};
  }
  function routeWeekYear(dateText){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText||'')))return null;
    const date=new Date(dateText+'T00:00:00Z');
    if(Number.isNaN(date.getTime()))return null;
    const thursday=new Date(date.getTime());
    thursday.setUTCDate(thursday.getUTCDate()+4-(thursday.getUTCDay()||7));
    return thursday.getUTCFullYear();
  }
  // Compare the actual Monday of each ISO week, not a string or the route status.
  function routeWeekStart(dateText){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(dateText||'')))return -Infinity;
    const date=new Date(dateText+'T00:00:00Z');
    if(Number.isNaN(date.getTime()))return -Infinity;
    date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));
    return date.getTime();
  }
  function compareRouteWeeks(a,b){
    const first=routeWeekStart(a.routeDate),second=routeWeekStart(b.routeDate);
    return first===second?0:first>second?-1:1;
  }
  // Match the API's status priority, but never let it override the week.
  function routeStatusPriority(route){
    const needsReview=Number(route.pendingReturnApprovals)>0||
      Number(route.discrepancyCount)>0||
      (route.status==='COMPLETED'&&Number(route.unconfirmedCount)>0)||
      ['REVIEW_REQUIRED','DISCREPANCY'].includes(route.status);
    if(needsReview)return 1;
    if(route.status==='COMPLETED')return 4;
    if(route.status==='CONFIRMED'||route.status==='REVIEW_EXPLAINED'&&
       Number(route.unconfirmedCount)===0)return Number(route.hadVerification)>0?2:3;
    return 0;
  }
  const routeSortColumns=[
    ['week','Numer tygodnia'],['routeNumber','Numer trasy'],['crewSymbol','Symbol ekipy'],
    ['routeDate','Data'],['positions','Pozycje'],['status','Status'],['enteredBy','Dodał']
  ];
  const routeSortText=(a,b)=>String(a??'').localeCompare(String(b??''),'pl',{numeric:true,sensitivity:'base'});
  function sortActiveRoutes(routes,sort=activeRouteSort){
    const sign=sort.direction==='asc'?1:-1;
    const week=route=>Number(routeWeekNumber(route.routeDate))||0;
    const defaultCompare=(a,b)=>
      week(b)-week(a)||
      (routeWeekYear(b.routeDate)||0)-(routeWeekYear(a.routeDate)||0)||
      routeStatusPriority(a)-routeStatusPriority(b)||
      compareRouteWeeks(a,b)||routeSortText(b.routeDate,a.routeDate)||routeSortText(a.id,b.id);
    return [...routes].sort((a,b)=>{
      if(sort.key==='week'){
        if(!week(a)||!week(b))return Number(!week(a))-Number(!week(b))||defaultCompare(a,b);
        return sign*(week(a)-week(b))||defaultCompare(a,b);
      }
      const cmp=sort.key==='status'?routeStatusPriority(a)-routeStatusPriority(b):
        sort.key==='positions'?(Number(a.positions)||0)-(Number(b.positions)||0):
        routeSortText(a[sort.key],b[sort.key]);
      return sign*cmp||defaultCompare(a,b);
    });
  }
  function routeSortHeading(key,label,sort){
    const active=sort.key===key;
    const direction=active?sort.direction:'none';
    return '<th scope="col" aria-sort="'+(active?(direction==='asc'?'ascending':'descending'):'none')+'">'+
      '<button type="button" class="pl-route-sort-button" data-pl-route-sort="'+key+'" title="Sortuj: '+html(label)+'">'+
      '<span>'+html(label)+'</span><svg class="pl-route-sort-icon" viewBox="0 0 12 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+
      '<path class="pl-route-sort-up'+(direction==='asc'?' is-active':'')+'" d="M2.5 6 6 2.5 9.5 6"/>'+
      '<path class="pl-route-sort-down'+(direction==='desc'?' is-active':'')+'" d="M2.5 10 6 13.5 9.5 10"/>'+
      '</svg></button></th>';
  }
  function routeStatusIndicators(route){
    const hasComment=Number(route.hasCrewComment)>0;
    const edited=Number(route.wasEdited)>0;
    if(!hasComment&&!edited)return '';
    const comment=hasComment?'<span class="pl-route-indicator" '+
      'title="Ekipa dodała komentarz" aria-label="Ekipa dodała komentarz">'+
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" '+
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+
      '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/>'+
      '</svg></span>':'';
    const pencil=edited?'<span class="pl-route-indicator" '+
      'title="Trasa została edytowana" aria-label="Trasa została edytowana">'+
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" '+
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+
      '<path d="m16 5 3 3M4 20l4.5-1L19 8.5a2.12 2.12 0 0 0-3-3L5.5 16z"/>'+
      '</svg></span>':'';
    return '<span class="pl-route-row-indicators">'+comment+pencil+'</span>';
  }
  function listTable(routes,sort=null){
    if(!routes.length)
      return '<div class="pl-routes-empty">Brak tras do wyświetlenia.</div>';
    const header='<table class="pl-route-list-table"><thead><tr>'+
      routeSortColumns.map(([key,label])=>sort?routeSortHeading(key,label,sort):'<th scope="col">'+html(label)+'</th>').join('')+
      '<th></th></tr></thead><tbody>';
    let previousWeek=null;
    const sortedRoutes=sort?sortActiveRoutes(routes,sort):[...routes].sort(compareRouteWeeks);
    const rows=sortedRoutes.map((item,index)=>{
      const status=statusInfo(item);
      const weekKey=String(routeWeekYear(item.routeDate))+'-'+
        String(routeWeekNumber(item.routeDate)).padStart(2,'0');
      const newWeek=(!sort||sort.key==='week')&&index>0&&weekKey!==previousWeek;
      previousWeek=weekKey;
      const rowClasses=[
        status.className==='is-discrepancy'?'pl-route-needs-review':'',
        item.status==='COMPLETED'&&Number(item.pendingReturnApprovals)>0
          ?'pl-route-awaiting-returns':'',
        newWeek?'pl-route-week-separator':''
      ].filter(Boolean);
      return '<tr'+(rowClasses.length?' class="'+rowClasses.join(' ')+'"':'')+
        '><td title="Rok tygodnia ISO: '+html(routeWeekYear(item.routeDate)||'—')+'"><strong>'+html(routeWeekNumber(item.routeDate))+'</strong></td>'+
        '<td><strong>'+html(item.routeNumber)+'</strong>'+
        (Number(item.isPresentation)===1
          ?'<sup class="pl-route-presentation-star" title="Trasa prezentacyjna" aria-label="Trasa prezentacyjna">*</sup>'
          :'')+'</td>'+
        '<td>'+html(item.crewSymbol)+'</td>'+
        '<td>'+html(item.routeDate)+'</td>'+
        '<td>'+html(item.positions)+'</td>'+
        '<td><span class="pl-route-status-cell">'+
          '<span class="pl-route-status-badge '+status.className+'">'+
            html(status.label)+'</span>'+
          routeStatusIndicators(item)+'</span></td>'+
        '<td>'+html(item.enteredBy||'—')+'</td>'+
        '<td><button type="button" class="pl-route-details-button" data-pl-route-details="'+
        html(item.id)+'">Szczegóły</button></td></tr>';
    }).join('');
    return header+rows+'</tbody></table>';
  }
  function historyTable(routes){
    if(!routes.length){
      return '<div class="pl-routes-empty">Brak zakończonych tras. Trasy pojawią się tutaj po zakończeniu i rozliczeniu przez ekipę.</div>';
    }
    const groups=new Map();
    for(const route of routes){
      const year=routeWeekYear(route.routeDate);
      const week=routeWeekNumber(route.routeDate);
      const key=String(year||'—')+'-'+String(week).padStart(2,'0');
      if(!groups.has(key))groups.set(key,{year,week,routes:[]});
      groups.get(key).routes.push(route);
    }
    return [...groups.values()]
      .sort((a,b)=>(b.year||0)-(a.year||0)||Number(b.week||0)-Number(a.week||0))
      .map(group=>{
        const year=group.year===null?'—':group.year;
        const key=String(year)+'-'+String(group.week).padStart(2,'0');
        return '<section class="pl-route-history-group">'+
          '<button type="button" class="pl-route-history-toggle" data-pl-route-week="'+html(key)+
          '" aria-expanded="false"><span>Tydzień '+html(group.week)+' / '+html(year)+'</span>'+
          '<span>'+html(group.routes.length)+' tras</span>'+
          '<span aria-hidden="true">⌄</span></button>'+
          '<div class="pl-route-history-content hidden">'+listTable(group.routes)+'</div></section>';
      }).join('');
  }
  function balanceAmount(value){
    if(value===null||value===undefined||value==='')return '—';
    const amount=Number(value);
    return Number.isSafeInteger(amount)&&amount>=0
      ?new Intl.NumberFormat('pl-PL').format(amount):'—';
  }
  function balanceDate(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return '—';
    const [year,month,day]=value.split('-');
    return day+'.'+month+'.'+year;
  }
  let lastBalance=null, balanceArchiveMonth='';
  function balanceToolbar(data){
    if(data.stockAccess===false)return '';
    const items=[{month:'',label:'Bieżący'},...(data.archives||[]).map(a=>({month:a.month,label:a.month+(data.demo?' (test)':'')}))];
    const current=items.find(a=>a.month===balanceArchiveMonth)||items[0];
    const options=items.map(a=>'<button type="button" class="pl-balance-month-option" data-balance-month-option="'+html(a.month)+'"'+(current.month===a.month?' aria-current="true"':'')+'><span>'+html(a.label)+'</span>'+(current.month===a.month?'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>':'')+'</button>').join('');
    return '<div class="pl-balance-toolbar"><div class="pl-balance-picker"><span>Bilans:</span><details class="pl-balance-month-menu"><summary aria-label="Wybierz bilans: '+html(current.label)+'"><span>'+html(current.label)+'</span><svg class="pl-balance-month-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><div class="pl-balance-month-options">'+options+'</div></details></div>'+
      (data.demo&&routeContext()?.role==='ADMIN'&&!balanceArchiveMonth?'<button type="button" class="btn" data-balance-capture>Zapisz próbny bilans miesiąca</button>':'')+
      (data.archive?'<small>Zapis '+html(new Date(data.archive.capturedAt).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'}))+(data.archive.demo?' · dane testowe':'')+'</small>':
        data.demo?'<small>Tryb prezentacji · dane testowe</small>':'')+'</div>';
  }
  function displayBalance(data){
    lastBalance=data;balanceArchiveMonth=data.archive?.month||'';
    const period=data.period||{};
    byId('plRoutesTable').innerHTML=balanceToolbar(data)+'<div class="pl-balance-scroll">'+balanceTable(data.parts||[],data.stockAccess!==false,data.differenceScope)+'</div>';
    byId('plRouteBalanceExport').disabled=!(data.parts||[]).length;
    byId('plRoutesListStatus').textContent=(data.archive?'Archiwum · ':'Bilans na ')+balanceDate(period.asOf)+(period.firstDocumentDate?' · Pierwsza trasa: '+balanceDate(period.firstDocumentDate):'')+' · OK + NOK'+
      (data.parts?.some(p=>p.vehicleShortfall>0)?' · Zużycie z auta przekracza skorygowany stan. Sprawdź raport części.':'')+
      (data.parts?.some(p=>p.pzExcess>0)?' · Nadwyżki PZ od ekip do wyjaśnienia w przyjęciach Tychów.':'')+
      (data.parts?.some(p=>p.unassignedWz>0)?' · Nieprzypisane wydania ekip — sprawdź WZ w Tychach.':'')+
      (data.parts?.some(p=>p.unclassifiedWz>0)?' · WZ do sprawdzenia — sprawdź odbiorców w wydaniach Tychów.':'')+
      (data.stockAccess===false?' Brak uprawnień do stanów Tychów.':'');
  }
  async function loadBalanceMonth(month=''){
    const seq=++loadSeq,status=byId('plRoutesListStatus');
    status.classList.remove('is-error');status.textContent='Wczytywanie bilansu…';
    try{
      const data=month?await cachedRouteRead('balance:'+routeCacheWeek()+':'+month,async()=>jsonResponse(await fetch('/api/pl-route-balance?month='+encodeURIComponent(month),{credentials:'same-origin',cache:'no-store'}))):await window.readPlCurrentBalance();
      if(seq===loadSeq&&routeContext()?.tab==='balance')displayBalance(data);
    }catch(error){if(seq===loadSeq){status.classList.add('is-error');status.textContent=error.message;}}
  }
  window.showBalanceRouteHistory=async function(context){
    const seq=++loadSeq,status=byId('plRoutesListStatus'),table=byId('plRoutesTable');
    status.classList.remove('is-error');status.textContent='Wczytywanie tras dla części…';
    byId('plRouteBalanceExport').disabled=true;
    const toolbar='<div class="pl-balance-toolbar"><button type="button" class="btn" data-balance-history-back>← Wróć do bilansu</button><strong>'+html(context.mg||'—')+' · '+html(context.name||'')+'</strong></div>';
    table.innerHTML=toolbar;
    try{
      const params=new URLSearchParams({view:'routes',part:context.partId,...(context.from?{from:context.from}:{})});
      const data=await cachedRouteRead('balance-trace:'+params.toString(),async()=>jsonResponse(await fetch('/api/pl-route-balance?'+params,{credentials:'same-origin',cache:'no-store'})));
      if(seq!==loadSeq||routeContext()?.tab!=='balance')return;
      const rows=(data.trace||[]).map(r=>'<tr><td>'+html(balanceDate(r.routeDate))+'</td><td>'+html(r.routeNumber)+'</td><td>'+html(r.crewSymbol)+'</td><td>'+html(r.quantity)+'</td><td>'+html(r.verifiedQuantity??r.confirmedQuantity??'—')+'</td><td>'+html(r.returnedQuantity??'—')+'</td><td>'+html(r.returnLocation||'—')+'</td><td><button class="pl-route-details-button" type="button" data-pl-route-details="'+html(r.routeId)+'">Szczegóły</button></td></tr>').join('');
      table.innerHTML=toolbar+(rows?'<table class="pl-balance-route-history"><thead><tr><th>Data</th><th>Trasa</th><th>Ekipa</th><th>W dokumencie</th><th>Pobrano</th><th>Zwrot</th><th>Miejsce zwrotu</th><th></th></tr></thead><tbody>'+rows+'</tbody></table>':'<div class="pl-routes-empty">Brak pasujących tras.</div>');
      status.textContent='Pozycje części w trasach: '+(data.trace||[]).length;
    }catch(error){if(seq===loadSeq){status.classList.add('is-error');status.textContent=error.message;}}
  };
  document.addEventListener('click',e=>{
    const menu=byId('plRoutesTable')?.querySelector('.pl-balance-month-menu[open]');
    if(menu&&!menu.contains(e.target))menu.open=false;
  });
  byId('plRoutesTable').addEventListener('keydown',e=>{
    const menu=e.target.closest('.pl-balance-month-menu[open]');
    if(menu&&e.key==='Escape'){e.preventDefault();menu.open=false;menu.querySelector('summary')?.focus();}
  });
  function signedBalance(value){
    if(value===null||value===undefined)return '—';
    const n=Number(value);return Number.isSafeInteger(n)?(n>0?'+':'')+n:'—';
  }
  function balanceTable(parts,stockAccess,scope){
    // Historical snapshots retain their original definitions and column layout.
    if(!parts.length||!Object.hasOwn(parts[0],'companyStock'))return legacyBalanceTable(parts);
    // Keep a combined column only for snapshots that never stored the split.
    const companyDiff=!balanceArchiveMonth||scope==='companyOk';
    const splitTychy=parts.every(p=>Object.hasOwn(p,'stockOk')&&Object.hasOwn(p,'stockNok'));
    const oldStock=balanceArchiveMonth&&!Object.hasOwn(parts[0],'beforeCountNet');
    const oldInpost=balanceArchiveMonth&&parts.some(p=>p.receivedInpost>p.issued);
    const company=[
      [stockAccess?(oldInpost?'InPost łącznie z PZ':'Pobrano z InPost'):'Odbiory tras',stockAccess?'receivedInpost':'issued'],
      ['Wykorzystano','used'],['Zwrot do InPost','returnedInpost'],
      ...(stockAccess?[[oldStock?'Stan ewidencyjny firmy':'Pozostało w firmie','companyStock']]:[]),
      ['W trasach','inRoute'],['Na samochodach','onVehicles'],
      ...(stockAccess&&parts.every(p=>Object.hasOwn(p,'companyOk'))?[['Stan łączny OK','companyOk'],...(companyDiff?[['Różnica','difference']]:[])]:[]),
      ...(stockAccess&&parts.some(p=>p.unassignedWz>0)?[['Nieprzypisane WZ','unassignedWz']]:[])
    ];
    const warehouse=stockAccess?[
      ['Stan początkowy','initialCount'],['Dostawy PZ','deliveries'],['Wydano z Tychów','issuedTychy'],
      ['WZ dla ekip','issuedToCrews'],['WZ do InPost','returnedInpostWz'],
      ...(parts.some(p=>p.pzExcess>0)?[['Nadwyżka PZ','pzExcess']]:[]),
      ...(parts.some(p=>p.unclassifiedWz>0)?[['WZ do sprawdzenia','unclassifiedWz']]:[]),
      ['Stan oczekiwany','expected'],
      ...(splitTychy?[['Tychy OK','stockOk'],['Tychy NOK','stockNok']]:[['Stan Tychy','warehouse']]),
      ...(!companyDiff?[['Różnica Tychy','difference']]:[])
    ]:[];
    const fields=[...company,...warehouse];
    const head='<table class="pl-route-balance-table pl-company-balance"><thead><tr>'+
      '<th rowspan="2" scope="col">Indeks GPBS</th><th rowspan="2" scope="col">Nazwa części</th>'+
      '<th scope="colgroup" colspan="'+company.length+'">'+(stockAccess?'Bilans firmy':'Rozliczenie tras')+'</th>'+
      (stockAccess?'<th scope="colgroup" colspan="'+warehouse.length+'">Magazyn Tychy</th>':'')+
      '</tr><tr>'+fields.map(([name,key])=>'<th scope="col" data-field="'+key+'">'+name+'</th>').join('')+'</tr></thead><tbody>';
    const rows=parts.map(p=>{
      const hints={
        receivedInpost:oldInpost?'Archiwum obejmuje również PZ z InPost. Nie sumuj tej kolumny z dostawami.':'Tylko potwierdzone odbiory ekip na trasach.',
        returnedInpost:'Z tras '+(p.returnedInpost-p.returnedInpostWz)+' · WZ z Tychów '+p.returnedInpostWz,
        companyStock:p.companyStock==null?'Brak powiązania z magazynem':oldStock?'Archiwalna suma stanów ewidencyjnych':
          'Stan początkowy + odbiory ekip + dostawy PZ − wykorzystanie − zwroty do InPost.'+
          (p.beforeCountNet?' Uwzględniono saldo ruchów objętych pierwszym spisem ('+signedBalance(p.beforeCountNet)+' szt.).':'')+
          (p.initialCount==null?' Brak spisu. Obliczono od zera.':''),
        used:'Z bieżących odbiorów: '+(p.used-(p.usedFromVehicle||0))+' · z auta: '+(p.usedFromVehicle||0),
        unassignedWz:'Części wydane ekipom oczekującym na potwierdzenie symbolu lub rejestrację.',
        companyOk:p.companyOk==null?'Brak powiązania z magazynem':'Tychy OK + w trasach + na samochodach. Uwzględnia też wydania OK oczekujące na przypisanie do ekipy. Bez NOK.',
        stockOk:'Części sprawne w magazynie Tychy.',
        stockNok:'Części uszkodzone w magazynie Tychy.',
        warehouse:'Archiwalny stan łączny bez podziału na OK i NOK.',
        initialCount:p.initialCount==null?'Brak pierwszej inwentaryzacji':'Pierwsza inwentaryzacja w Tychach',
        inRoute:'Odebrano i nie rozliczono. W nawiasie podano osobno ilość do odbioru.',
        deliveries:'Dostawy zewnętrzne bezpośrednio do Tychów, w tym z InPost. Bez zwrotów od ekip.',
        issuedTychy:'Wszystkie WZ, w tym wydania dla ekip i zwroty do InPost.'
      };
      const report=stockAccess&&!balanceArchiveMonth&&p.reportKey?
        '<button type="button" class="pl-part-report" data-part-report="'+html(p.reportKey)+'" aria-label="Raport części '+html(p.name)+'">Raport</button>':'';
      return '<tr data-pl-route-balance-part="'+html(p.catalogPartId||'')+'"><td>'+html(p.mg||'—')+report+'</td><td title="'+html(p.name)+'">'+html(p.name||'—')+'</td>'+
        fields.map(([,key])=>{
          const v=p[key];
          if(key==='difference')return '<td class="balance-difference '+(v==null?'is-unknown':v===0?'is-match':'is-mismatch')+'">'+
            (v==null?'Brak powiązania':p.partId&&!balanceArchiveMonth?
              '<button type="button" class="pl-diff-value" title="Historia rozbieżności" data-diff-log="'+html(p.partId)+'">'+html(signedBalance(v))+'</button>'+
              (v?'<button type="button" class="pl-balance-explain" data-balance-explain="'+html(p.partId)+'">Wyjaśnij</button>':''):
              html(signedBalance(v)))+'</td>';
          const pending=key==='inRoute'&&p.unconfirmed?' <small class="pl-balance-pending">('+balanceAmount(p.unconfirmed)+' do odbioru)</small>':'';
          return '<td data-field="'+key+'"'+(hints[key]?' title="'+html(hints[key])+'"':'')+'>'+
            (v<0?html(signedBalance(v)):balanceAmount(v))+pending+'</td>';
        }).join('')+'</tr>';
    }).join('');
    return head+rows+'</tbody></table>';
  }
  function showDifferenceLog(part,data){
    const dialog=document.createElement('dialog');
    dialog.className='pl-diff-log';
    dialog.setAttribute('aria-labelledby','plDiffTitle');
    const format=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',dateStyle:'medium',timeStyle:'medium'});
    const rows=data.events.map((e,i)=>{
      const label=e.kind==='INV'?'Inwentaryzacja':e.label||e.kind;
      const link=e.id?'<button type="button" data-doc-index="'+i+'">'+html(label+' · '+e.id)+'</button>':html(label);
      return '<tr><td>'+html(format.format(e.time))+'</td><td>'+link+'</td><td>'+signedBalance(e.delta)+'</td><td>'+signedBalance(e.balance)+'</td></tr>';
    }).join('');
    dialog.innerHTML='<form method="dialog"><button>Zamknij</button></form><h3 id="plDiffTitle">Historia rozbieżności</h3>'+
      '<strong>'+html(part.mg)+' · '+html(part.name)+'</strong><p>Aktualna różnica <b>'+signedBalance(data.difference)+' szt.</b>'+
      (data.since!=null?' · od '+html(format.format(data.since)):'')+'</p>'+
      (part.difference!==data.difference?'<p role="alert">Wynik zmienił się. Odśwież bilans.</p>':'')+
      (!data.complete?'<p role="alert">Historia nie wyjaśnia całego salda. Nie można ustalić daty powstania różnicy ani sald po operacjach.</p>':'')+
      (rows?'<div><table><thead><tr><th>Data i godzina</th><th>Operacja</th><th>Zmiana</th><th>Różnica</th></tr></thead><tbody>'+rows+'</tbody></table></div>':
        '<p>Brak zapisanych zmian różnicy.</p>')+
      '<small>Na podstawie dostępnych zapisów. Data wskazuje ujawnienie różnicy. Czas polski.</small>';
    dialog.addEventListener('click',event=>{
      const button=event.target.closest('[data-doc-index]');
      if(!button)return;
      const doc=data.events[Number(button.dataset.docIndex)];
      dialog.close();
      window.openBalanceExplanation?.(part,lastBalance?.period||{},doc);
    });
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
  }
  function legacyBalanceTable(parts){
    if(!parts.length)return '<div class="pl-routes-empty">Brak ruchów części w bilansie.</div>';
    const headings=['Indeks GPBS','Nazwa części','Pobrano z InPost','Dostawy','Wykorzystano','Zwrot InPost','W trasach','Na samochodach','Wydano z Tychów','Stan oczekiwany','Stan Tychy','Różnica'];
    const head='<table class="pl-route-balance-table"><thead><tr>'+
      headings.map(name=>'<th scope="col">'+html(name)+'</th>').join('')+'</tr></thead><tbody>';
    const rows=parts.map(part=>{
      const columns=[part.mg||'—',part.name||'—',balanceAmount(part.issued),
        balanceAmount(part.deliveries),balanceAmount(part.used),balanceAmount(part.returnedInpost),balanceAmount(part.inRoute),
        balanceAmount(part.onVehicles),balanceAmount(part.issuedTychy),part.expected==null?'—':String(part.expected),balanceAmount(part.warehouse)];
      const diff=part.difference,valid=diff!==null&&diff!==undefined;
      const difference='<td class="balance-difference '+(!valid?'is-unknown':diff===0?'is-match':'is-mismatch')+'">'+
        (!valid?'Brak powiązania':diff===0?'0':html(signedBalance(diff))+
          (part.partId&&!balanceArchiveMonth?'<button type="button" class="pl-balance-explain" data-balance-explain="'+html(part.partId)+'">Wyjaśnij</button>':''))+'</td>';
      return '<tr data-pl-route-balance-part="'+html(part.catalogPartId||'')+'">'+
        columns.map((value,i)=>{
          if(i===6){
            const pending=Number(part.unconfirmed)||0;
            const tooltip=String(value)+' szt. w trasach'+(pending>0?', w tym '+balanceAmount(pending)+' szt. oczekuje na potwierdzenie odbioru przez ekipę.\nIlość w nawiasie jest już wliczona w stan w trasach.':'.');
            return '<td class="pl-balance-in-route"><span title="'+html(tooltip)+'" aria-label="'+html(tooltip)+'">'+html(value)+(pending>0?' <small class="pl-balance-pending">('+html(balanceAmount(pending))+')</small>':'')+'</span></td>';
          }
          return '<td'+(i===10&&part.warehouse!=null?' title="OK: '+html(part.stockOk)+' · NOK: '+html(part.stockNok)+'"':'')+'>'+html(value)+'</td>';
        }).join('')+difference+'</tr>';
    }).join('');
    return head+rows+'</tbody></table>';
  }
  window.renderPlRoutesList=async function({force=false}={}){
    if(force)window.GPBSOfficeCache?.invalidate();
    const panel=byId('plRoutesListPanel');
    if(!panel)return;
    const context=routeContext();
    const selected=context?.view==='plRoutes'&&
      ['list','history','balance'].includes(context.tab);
    panel.classList.toggle('hidden',!selected);
    byId('officePlRoutesMessage').classList.toggle('hidden',selected);
    if(!selected)return;
    const history=context.tab==='history';
    const balance=context.tab==='balance';
    panel.querySelector('.pl-routes-toolbar').classList.toggle('hidden',balance);
    panel.querySelector('.pl-routes-heading').classList.toggle('hidden',history||balance);
    byId('plRoutesTopActions').classList.toggle('hidden',!balance);
    byId('plRoutesSectionTitle').textContent=balance?'Bilans części':
      history?'Historia tras':'Aktualne trasy';
    byId('plRoutesSectionDescription').textContent=balance
      ?'Bilans wszystkich tras i ruchów Tychów, z bieżącym tygodniem.'
      :history?'Zakończone trasy według tygodnia realizacji.'
      :'Lista tras w trakcie realizacji.';
    const role=context?.role;
    byId('plRouteAdd').classList.toggle('hidden',balance||history||
      !['ADMIN','KIEROWNIK','KOORDYNATOR'].includes(role));
    byId('plRouteIconLegend').classList.toggle('hidden',balance);
    byId('plRouteBalanceExport').classList.toggle('hidden',!balance);
    byId('plRouteBalanceExport').disabled=true;
    byId('plRoutesClearPresentation').classList.toggle('hidden',true);
    const seq=++loadSeq;
    const status=byId('plRoutesListStatus');
    const table=byId('plRoutesTable');
    status.classList.remove('is-error');
    status.textContent=balance?'Pobieranie części z tras…':'Pobieranie tras…';
    try{
      if(balance){
        const result=await window.readPlCurrentBalance();
        if(seq!==loadSeq)return;
        routeAuditCache.clear(); crewCommentsCache.clear(); returnApprovalsCache.clear();
        const period=result.period||{};
        displayBalance(result);
        return;
      }
      const result=await cachedRouteRead(
        (history?'history':'active')+':'+routeCacheWeek(),async()=>
        jsonResponse(await fetch(
          endpoint+'?scope='+(history?'history':'active'),{
            credentials:'same-origin',cache:'no-store'
          }
        ))
      );
      if(seq!==loadSeq)return;
      byId('plRoutesClearPresentation').classList.toggle('hidden',
        history||role!=='ADMIN'||result.presentationMode!==true);
      routeAuditCache.clear(); crewCommentsCache.clear(); returnApprovalsCache.clear();
      const orderedRoutes=[...(result.routes||[])].sort(compareRouteWeeks);
      if(!history)activeRoutesForSort=orderedRoutes;
      table.innerHTML=history?historyTable(orderedRoutes):listTable(activeRoutesForSort,activeRouteSort);
      status.textContent='';
    }catch(error){
      if(seq!==loadSeq)return;
      table.replaceChildren();
      status.classList.add('is-error');
      status.textContent=error.message||'Nie udało się pobrać tras.';
    }
  };
  function routeQuantity(value){
    return value===null||value===undefined?'—':html(value);
  }
  function auditTime(stamp){
    const date=new Date(stamp||'');
    return Number.isNaN(date.getTime())?'—':new Intl.DateTimeFormat('pl-PL',{
      dateStyle:'short',timeStyle:'short',timeZone:'Europe/Warsaw'
    }).format(date);
  }
  function routeQuantityIndicator(value,kind,title){
    const quantity=routeQuantity(value);
    if(!kind)return quantity;
    const mark=kind==='ok'
      ?'<path d="m3 8 3.2 3.2L13 4.5"/>'
      :kind==='verified'?'<path d="m10.5 3.2 2.3 2.3M3 13l3.3-.8 7-7a1.6 1.6 0 0 0-2.3-2.3l-7 7L3 13z"/>'
      :'<circle cx="8" cy="8" r="6"/><path d="M8 4.8v3.7M8 11.1h.01"/>';
    return '<span class="pl-route-quantity-mark">'+
      '<span>'+quantity+'</span><span class="pl-route-quantity-icon is-'+kind+'" title="'+html(title)+'" aria-label="'+html(title)+'" role="img">'+
      '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="'+(kind==='ok'?'2.4':'1.7')+'" stroke-linecap="round" stroke-linejoin="round">'+mark+'</svg></span></span>';
  }
  function routeDetailsMarkup(result){
    const route=result.route;
    const history=routeContext()?.tab==='history';
    const lines=result.lines||[];
    const mismatches=lines.filter(line=>
      line.confirmedQuantity!=null&&line.verifiedQuantity==null&&
      Number(line.confirmedQuantity)!==Number(line.quantity)
    );
    const completed=route.status==='COMPLETED';
    const approvalsByPosition=new Map((result.returnApprovals||[])
      .map(approval=>[Number(approval.position),approval]));
    const returnedLines=lines.filter(line=>Number(line.returnedQuantity)>0);
    const pendingReturns=returnedLines.filter(line=>{
      const approval=approvalsByPosition.get(Number(line.position));
      return !approval||
        Number(approval.quantity)!==Number(line.returnedQuantity)||
        String(approval.location)!==String(line.returnLocation||'').trim();
    });
    // Show verification only when a discrepancy was reported, or a verified
    // quantity was recorded. Ordinary agreed routes stay compact.
    const showVerification=lines.some(line=>
      line.verifiedQuantity!=null||
      line.confirmedQuantity!=null&&Number(line.confirmedQuantity)!==Number(line.quantity)
    );
    const cols='<th>#</th><th>Indeks</th><th>Nazwa części</th>'+
      '<th>Wydano</th><th>Potwierdzono (ekipa)</th>'+
      (showVerification?'<th>Po weryfikacji</th>':'')+
      (completed?'<th>Wykorzystano</th><th>Zwrócono</th>':'<th>Zakończono</th>')+
      '<th>Magazyn</th>';
    const rows=lines.map(line=>{
      const mismatch=line.confirmedQuantity!=null&&line.verifiedQuantity==null&&
        Number(line.confirmedQuantity)!==Number(line.quantity);
      const hasConfirmation=line.confirmedQuantity!=null;
      const confirmationMatches=hasConfirmation&&Number(line.confirmedQuantity)===Number(line.quantity);
      const verified=line.verifiedQuantity!=null;
      const confirmationKind=hasConfirmation?(confirmationMatches||verified?'ok':'mismatch'):'';
      const confirmationTitle=verified?'Rozbieżność wyjaśniona przez biuro. Ilość po weryfikacji: '+line.verifiedQuantity:
        confirmationMatches?'Ilość potwierdzona przez ekipę zgodna z wydaną':'Rozbieżność ilości potwierdzonej i wydanej';
      const location=String(line.returnLocation||'').trim();
      const approval=approvalsByPosition.get(Number(line.position));
      const hasReturn=completed&&Number(line.returnedQuantity)>0;
      const approved=Boolean(hasReturn&&location&&approval&&
        Number(approval.quantity)===Number(line.returnedQuantity)&&
        String(approval.location||'')===location);
      let row='<tr'+(mismatch?' class="pl-route-detail-mismatch"':'')+'>'+
        '<td>'+html(line.position)+'</td>'+
        '<td>'+html(line.partCode||'—')+'</td>'+
        '<td>'+html(line.partName||'—')+'</td>'+
        '<td>'+html(line.quantity)+'</td>'+
        '<td>'+routeQuantityIndicator(line.confirmedQuantity,confirmationKind,confirmationTitle)+'</td>';
      if(showVerification)row+='<td>'+routeQuantityIndicator(line.verifiedQuantity,verified?'verified':'','Ilość zweryfikowana przez biuro')+'</td>';
      if(completed){
        // Used = actual confirmed/verified pieces minus returned pieces.
        // The crew report remains visible during Office review.
        const actual=line.verifiedQuantity??line.confirmedQuantity;
        const returned=line.returnedQuantity;
        const valid=actual!=null&&returned!=null&&
          Number.isSafeInteger(Number(actual))&&Number.isSafeInteger(Number(returned))&&
          Number(actual)>=Number(returned)&&Number(returned)>=0;
        const returnKind=returned==null?'':!valid?'mismatch':Number(returned)===0||approved?'ok':'remaining';
        const returnTitle=!valid?'Niespójne dane rozliczenia':
          Number(returned)===0?'Zakończono – brak części do zwrotu':
          approved?'Zwrot lub pozostawienie części zatwierdzone':'Pozostałe części zgłoszone do zwrotu lub pozostawienia';
        row+='<td>'+routeQuantity(valid?Number(actual)-Number(returned):null)+'</td>'+
          '<td>'+routeQuantityIndicator(returned,returnKind,returnTitle)+'</td>';
      }else{
        row+='<td>—</td>';
      }
      const placeKey=location.toLocaleLowerCase('pl-PL');
      const tych=hasReturn&&/tychy/.test(placeKey);
      const receivedTychy=Number(line.receivedTychyOk||0)+Number(line.receivedTychyNok||0);
      const receiptHint=tych?'Przyjęto w Tychach: '+receivedTychy+'/'+line.returnedQuantity+' (OK: '+Number(line.receivedTychyOk||0)+', NOK: '+Number(line.receivedTychyNok||0)+')':'';
      const placeLabel=/tychy/.test(placeKey)?'Tychy':
        /inpost|opole/.test(placeKey)?'InPost':
        /samoch[oó]d|aucie|auto|pojazd/.test(placeKey)?'Samochód':location;
      const approvalTitle='Zwrot zatwierdzony'+(approval?.approvedBy?' – '+approval.approvedBy:'')+
        (approval?.approvedAt?' · '+auditTime(approval.approvedAt):'');
      row+='<td class="pl-route-return-place">'+(hasReturn&&location
        ?'<span class="pl-route-return-place-label"'+(tych?' title="'+html(receiptHint)+'"':'')+'>'+html(placeLabel)+(tych&&!approved?' '+html(receivedTychy+'/'+line.returnedQuantity):'')+
          (approved?'<span class="pl-route-return-check" title="'+html(approvalTitle)+'" aria-label="'+html(approvalTitle)+'">'+
            '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8 3.2 3.2L13 4.5"/></svg></span>':'')+
          '</span>'
        :'—')+'</td>';
      return row+'</tr>';
    }).join('');
    const warning=mismatches.length
      ?'<p class="pl-route-detail-warning">'+
       'Niezgodność w '+mismatches.length+
          ' pozycjach. Zweryfikuj ilości i dodaj komentarz.'+
       '</p>':'';
    const caption=history
      ?(completed?'Rozliczenie zakończonej trasy ':'Archiwalne dane trasy ')
      :'Wydane i potwierdzone części dla trasy ';
    const role=routeContext()?.role;
    const canWork=['ADMIN','KIEROWNIK','KOORDYNATOR'].includes(role);
    const editable=!history&&route.canEdit===true&&canWork;
    const explainable=!history&&canWork&&mismatches.length>0;
    const crewComments=(result.crewComments||[])
      .filter(item=>String(item.comment||'').trim());
    crewCommentsCache.set(route.id,crewComments);
    const crewNotesByStage=new Map(crewComments.map(note=>[note.stage,note]));
    const photoButtons=(result.documents||[]).length
      ?result.documents.map((doc,index)=>
        '<button type="button" class="pl-route-document-button" '+
          'data-pl-route-document="'+html(doc.id)+'" '+
          'data-pl-route-document-route="'+html(route.id)+'" '+
          'title="Otwórz zapisane zdjęcie WZ">'+
          (result.documents.length===1?'Zdjęcie WZ':'Zdjęcie WZ '+(index+1))+
        '</button>'
      ).join('')
      :'<button type="button" class="pl-route-document-button" disabled '+
        'title="Do tej trasy nie dołączono zdjęcia WZ">Zdjęcie WZ</button>';
    const editButton=editable
      ?'<button type="button" class="pl-route-edit-button" '+
        'data-pl-route-edit="'+html(route.id)+'">Edytuj</button>'
      :'';
    const explainButton=explainable
      ?'<button type="button" class="pl-route-explain-button" '+
        'data-pl-route-explain="'+html(route.id)+'">Wyjaśnij niezgodność</button>'
      :'';
    const returnApprovalButton=route.canApproveReturns===true
      ?'<button type="button" class="pl-route-return-approve-button" '+
        'data-pl-route-approve-returns="'+html(route.id)+'">Zatwierdź zwroty</button>'
      :'';
    const exportButton='<button type="button" class="pl-route-export-button" '+
      'data-pl-route-export="'+html(route.id)+'" '+
      'data-pl-route-export-number="'+html(route.routeNumber)+'">Eksportuj</button>';
    // Always group actual recorded events by meaning, not by timestamp:
    // discrepancies first, then edits, approvals and crew confirmations/reports.
    // A crew confirmation and its optional comment share exactly one card.
    const auditEvents=(result.audit||[]).slice().sort((a,b)=>{
      const rank=item=>item.action==='EXPLAIN'?0:1;
      return rank(a)-rank(b)||
        String(b.createdAt||'').localeCompare(String(a.createdAt||''));
    });
    const editCards=auditEvents.map(event=>{
      routeAuditCache.set(event.id,event);
      return '<button type="button" class="pl-route-audit-event" '+
        'data-pl-route-audit="'+html(event.id)+'" '+
        'title="Otwórz szczegóły zapisanej operacji">'+
        '<span>'+html(event.action==='EXPLAIN'?'Wyjaśnienie niezgodności':'Edytował')+
          ' – '+html(event.actor||'Użytkownik')+
          ' – '+html(auditTime(event.createdAt))+'</span>'+
      '</button>';
    }).join('');
    // One event card per approval operation, with all returned items in its details.
    const approvalGroups=[];
    const groupsByKey=new Map();
    const partByPosition=new Map(lines.map(part=>[Number(part.position),part]));
    for(const event of (result.returnApprovals||[]).slice()
      .sort((a,b)=>String(b.approvedAt||'').localeCompare(String(a.approvedAt||'')))){
      const key=String(event.approvedById||event.approvedBy||'')+'|'+String(event.approvedAt||'').slice(0,19)+'|'+String(event.comment||'');
      let group=groupsByKey.get(key);
      if(!group){
        group={actor:event.approvedBy||'Użytkownik',approvedAt:event.approvedAt,
          comment:String(event.comment||'').trim(),items:[]};
        groupsByKey.set(key,group);
        approvalGroups.push(group);
      }
      const part=partByPosition.get(Number(event.position));
      group.items.push({
        position:Number(event.position),
        name:part?.partName||part?.partCode||'Poz. '+event.position,
        quantity:event.quantity,
        location:event.location
      });
    }
    returnApprovalsCache.set(route.id,approvalGroups);
    const approvalCards=approvalGroups.map((group,index)=>
      '<button type="button" class="pl-route-audit-event pl-route-return-approved-card" '+
        'data-pl-route-return-approval="'+html(route.id)+'" '+
        'data-pl-route-return-group="'+index+'" '+
        'title="Otwórz szczegóły zatwierdzonego zwrotu">'+
        '<span>Zwrot zatwierdzony – '+html(group.actor)+
          ' – '+html(auditTime(group.approvedAt))+'</span>'+
      '</button>'
    ).join('');
    const crewActivity=(result.crewActivity||[]).slice()
      .sort((a,b)=>(a.action==='PICKUP'?0:1)-(b.action==='PICKUP'?0:1)||
        String(a.createdAt||'').localeCompare(String(b.createdAt||'')));
    // Older routes may have a saved note but lack an activity record.
    // Still display that note once, without inventing a confirmation timestamp.
    const recordedStages=new Set(crewActivity.map(entry=>entry.action));
    for(const note of crewComments){
      if(recordedStages.has(note.stage))continue;
      crewActivity.push({
        action:note.stage,actor:note.actor||route.crewSymbol,
        createdAt:note.createdAt
      });
      recordedStages.add(note.stage);
    }
    crewActivity.sort((a,b)=>(a.action==='PICKUP'?0:1)-(b.action==='PICKUP'?0:1)||
      String(a.createdAt||'').localeCompare(String(b.createdAt||'')));
    const crewName=route.crewSymbol||crewActivity[0]?.actor||'Ekipa';
    const crewSections=['PICKUP','REPORT'].map(stage=>{
      const event=crewActivity.find(item=>item.action===stage);
      const note=crewNotesByStage.get(stage);
      if(!event&&!note)return '';
      const title=stage==='PICKUP'?'Komentarz z odbioru':'Komentarz raportu zdawczego';
      const fallback=stage==='PICKUP'?'Potwierdzony odbiór':'Raport końcowy';
      return '<span class="pl-route-crew-comment-section">'+
        '<span class="pl-route-crew-comment-line">'+
          '<span class="pl-route-crew-comment-label">'+html(note?title:fallback)+'</span>'+
          '<small>'+html(auditTime(note?.createdAt||event?.createdAt))+'</small>'+
        '</span>'+
        (note?'<span class="pl-route-crew-comment-text">'+html(note.comment)+'</span>':'')+
      '</span>';
    }).filter(Boolean);
    const hasCrewNotes=crewComments.length>0;
    const crewCards=crewSections.length
      ?(hasCrewNotes
        ?'<button type="button" class="pl-route-crew-comment-preview" '+
          'data-pl-route-crew-comment="'+html(route.id)+'" '+
          'data-pl-route-crew-name="'+html(crewName)+'" '+
          'title="Otwórz komentarze ekipy">'
        :'<div class="pl-route-crew-comment-preview pl-route-audit-static">')+
        '<strong class="pl-route-crew-card-heading">Komentarz ekipy – '+html(crewName)+'</strong>'+
        crewSections.join('')+
        (hasCrewNotes?'</button>':'</div>')
      :'';
    const receiptGroups=new Map();
    for(const entry of result.tychReceipts||[]){
      let group=receiptGroups.get(entry.sessionId);
      if(!group){group={...entry,ok:0,nok:0};receiptGroups.set(entry.sessionId,group);}
      group.ok+=Number(entry.okQuantity);group.nok+=Number(entry.nokQuantity);
    }
    const receiptCards=[...receiptGroups.values()].map(entry=>
      '<div class="pl-route-audit-event pl-route-receipt-card" title="'+html(entry.sessionId)+'"><span>Przyjęcie – '+html(entry.warehouseName||'Tychy')+' – '+html(entry.actor)+' – '+html(auditTime(entry.createdAt))+
      ' · '+html(entry.ok)+' OK / '+html(entry.nok)+' NOK</span>'+
      '<button type="button" class="pl-route-linked-pz" data-pl-route-pz="'+html(entry.sessionId)+'" data-pl-route-pz-warehouse="'+html(entry.warehouseId||'PL-TYCHY')+'">Zobacz PZ</button></div>').join('');
    const activity=editCards+approvalCards+receiptCards+crewCards;
    const activityPanel=activity
      ?'<div class="pl-route-detail-feed">'+
          '<div class="pl-route-activity-list" aria-label="Historia operacji i komentarze">'+
            activity+'</div>'+
        '</div>'
      :'';
    const plannedLocations=result.locationPlan?.locations||[];
    const usageByLocation=new Map((result.locationUsage||[]).map(g=>[Number(g.position),new Map(g.parts.map(p=>[Number(p.linePosition),Number(p.quantity)]))]));
    for(const receipt of result.locationPlan?.pickups||[]){
      if(receipt.usage&&!usageByLocation.has(receipt.position))
        usageByLocation.set(receipt.position,new Map(Object.entries(receipt.usage.used).map(([p,q])=>[Number(p),q])));
    }
    const hasLocationUsage=usageByLocation.size>0;
    const pickups=new Map((result.locationPlan?.pickups||[]).map(r=>[r.position,r]));
    const showPickup=pickups.size>0||route.status==='AWAITING_CONFIRMATION';
    const locationCols=hasLocationUsage?5:4;
    const locationMarkup=plannedLocations.length
      ?'<section class="pl-route-detail-location-plan" aria-label="Części według lokalizacji">'+
        '<table class="pl-route-location-detail-table"><thead><tr>'+
        '<th>#</th><th>Indeks</th><th>Nazwa części</th><th>'+(showPickup?'Odb./wyd.':'Wydano')+'</th>'+(hasLocationUsage?'<th>Zużyto</th>':'')+'</tr></thead><tbody>'+
        [...plannedLocations].sort((a,b)=>(Number(a.position)||Infinity)-(Number(b.position)||Infinity)).map(group=>
          '<tr class="pl-route-detail-location-heading"><th colspan="'+locationCols+'" scope="rowgroup">'+
          html(Number(group.position)===0?'Części dodatkowe':'Lokalizacja '+group.position+' – '+group.locationCode)+
          (showPickup?(()=>{
            const receipt=pickups.get(Number(group.position));
            return receipt?' · ✓ '+html(receipt.actor)+' · '+html(auditTime(receipt.at))+
              (receipt.comment?'<br><span style="white-space:normal;overflow-wrap:anywhere">'+html(receipt.comment)+'</span>':''):' · Oczekuje';
          })():'')+
          '</th></tr>'+(()=>{
            const receipt=pickups.get(Number(group.position));
            const used=usageByLocation.get(Number(group.position));
            const items=[...group.parts];
            if(used)for(const [pos,q] of used)if(q>0&&!items.some(x=>Number(x.linePosition)===pos))items.push({linePosition:pos,quantity:0});
            return items.map((item,index)=>{
              const part=partByPosition.get(Number(item.linePosition));
              return '<tr><td>'+html(index+1)+'</td><td>'+html(part?.partCode||'—')+'</td>'+
                '<td>'+html(part?.partName||'Pozycja '+item.linePosition)+'</td><td>'+(showPickup?(receipt?
                  (Number(receipt.received[item.linePosition]??0)!==Number(item.quantity)?
                    '<strong style="color:#b42318">⚠ '+html(receipt.received[item.linePosition]??0)+'</strong>':
                    html(receipt.received[item.linePosition]??0)):'—')+'/':'')+html(item.quantity)+'</td>'+
                (hasLocationUsage?'<td>'+html(used?(used.get(Number(item.linePosition))||0):'—')+'</td>':'')+'</tr>';
            }).join('')+(receipt?.usage?.vehicle||[]).map((v,i)=>
              '<tr><td>'+html(items.length+i+1)+'</td><td>'+html(v.mg||'—')+'</td><td>'+html(v.name)+
              '</td><td>Z auta</td><td>'+html(v.quantity)+'</td></tr>').join('');
          })()
        ).join('')+'</tbody></table></section>'
      :'';
    const additionalActions=explainButton+returnApprovalButton;
    const headMarkup='<div class="pl-route-detail-head">'+
      '<strong>'+caption+html(route.routeNumber)+(Number(route.isPresentation)===1?' *':'')+'</strong>'+
      '<div class="pl-route-primary-actions">'+editButton+exportButton+photoButtons+'</div></div>';
    const fromCar=new Map();
    for(const receipt of pickups.values())for(const part of receipt.usage?.vehicle||[]){
      const item=fromCar.get(part.partId)||{...part,quantity:0};
      item.quantity+=part.quantity;
      fromCar.set(part.partId,item);
    }
    const carTotals=fromCar.size?'<table><thead><tr><th>Indeks</th><th>Wykorzystano z auta</th><th>Szt.</th></tr></thead><tbody>'+
      [...fromCar.values()].map(v=>'<tr><td>'+html(v.mg||'—')+'</td><td>'+html(v.name)+'</td><td>'+html(v.quantity)+'</td></tr>').join('')+'</tbody></table>':'';
    const totalsMarkup='<table><thead><tr>'+cols+'</tr></thead><tbody>'+rows+'</tbody></table>'+
      (history?'':'<p class="pl-route-detail-note">„—” oznacza brak danych o potwierdzeniu lub zakończeniu, nie zero sztuk.</p>');
    return '<div class="pl-route-detail-layout">'+warning+
      '<div class="pl-route-detail-content'+(locationMarkup?' has-location-plan':'')+'">'+
        headMarkup+
        (locationMarkup?'<div class="pl-route-detail-lines pl-route-detail-location-column">'+
          '<h4 class="pl-route-detail-location-title">Części według lokalizacji ('+
          plannedLocations.filter(g=>Number(g.position)!==0).length+')</h4>'+locationMarkup+'</div>':'')+
        '<div class="pl-route-detail-lines pl-route-detail-total-column">'+
          (locationMarkup?'<h4 class="pl-route-detail-total-heading">Zestawienie zbiorcze – cała trasa</h4>':'')+
          totalsMarkup+carTotals+
          (additionalActions||activityPanel?'<div class="pl-route-detail-side pl-route-detail-bottom">'+
            (additionalActions?'<div class="pl-route-detail-actions">'+additionalActions+'</div>':'')+
            activityPanel+'</div>':'')+
        '</div>'+
      '</div></div>';
  }
  let routeConfirmResolve=null;
  function finishRouteConfirmation(approved){
    const resolve=routeConfirmResolve;
    routeConfirmResolve=null;
    const dialog=byId('plRouteConfirmDialog');
    if(dialog.open)dialog.close();
    if(resolve)resolve(Boolean(approved));
  }
  function confirmRouteAction(message){
    if(routeConfirmResolve)return Promise.resolve(false);
    return new Promise(resolve=>{
      routeConfirmResolve=resolve;
      byId('plRouteConfirmMessage').textContent=message;
      try{
        byId('plRouteConfirmDialog').showModal();
        byId('plRouteConfirmCancel').focus();
      }catch{
        finishRouteConfirmation(false);
      }
    });
  }
  let explainSaving=false;
  async function openDiscrepancyExplanation(button){
    if(explainSaving||byId('plRouteExplainDialog').open)return;
    const id=button.dataset.plRouteExplain||'';
    if(!/^PL-ROUTE-[a-f0-9-]{36}$/.test(id))return;
    button.disabled=true;
    try{
      const result=await jsonResponse(await fetch(
        endpoint+'?id='+encodeURIComponent(id),{
          credentials:'same-origin',cache:'no-store'
        }
      ));
      const wrong=(result.lines||[]).filter(line=>
        line.confirmedQuantity!=null&&line.verifiedQuantity==null&&
        Number(line.confirmedQuantity)!==Number(line.quantity));
      if(!wrong.length)
        throw Error('Ta trasa nie wymaga już wyjaśnienia niezgodności.');
      const dialog=byId('plRouteExplainDialog');
      byId('plRouteExplainForm').reset();
      byId('plRouteExplainError').hidden=true;
      byId('plRouteExplainLines').innerHTML=
        '<div class="pl-route-explain-head"><span>Część</span>'+
          '<span>Magazyn wpisał</span><span>Ekipa zgłosiła</span>'+
          '<span>Po weryfikacji</span></div>'+
        wrong.map(line=>
          '<div class="pl-route-explain-line" data-pl-route-explain-row="'+html(line.position)+'">'+
            '<strong>'+html(line.partName||line.partCode||'Poz. '+line.position)+'</strong>'+
            '<span>'+html(line.quantity)+'</span>'+
            '<span>'+html(line.confirmedQuantity)+'</span>'+
            '<input type="number" min="0" max="999999" step="1" required '+
              'data-pl-route-explain-quantity data-used="'+html(line.usedAtStops||0)+'" '+
              'aria-label="Ilość po weryfikacji: '+html(line.partName||line.partCode||line.position)+'" '+
              'value="'+html(line.confirmedQuantity)+'">'+
          '</div>'
        ).join('');
      if(result.route.status==='COMPLETED'){
        for(const row of byId('plRouteExplainLines').querySelectorAll('[data-pl-route-explain-row]')){
          const line=wrong.find(l=>Number(l.position)===Number(row.dataset.plRouteExplainRow));
          const field=row.querySelector('input');
          const used=Number(line.confirmedQuantity)-Number(line.returnedQuantity);
          field.dataset.used=String(used);
          const info=document.createElement('div');
          info.style.gridColumn='1 / -1';
          const note=document.createElement('span');
          const select=document.createElement('select');
          select.setAttribute('aria-label','Miejsce nowej nadwyżki');
          for(const place of ['','Magazyn Tychy','InPost','Samochód'])select.add(new Option(place||'Wybierz miejsce',place));
          info.append(note,select);row.append(info);
          const refresh=()=>{
            const left=Number(field.value)-used;
            note.textContent='Wykorzystano '+used+' · '+(left<0?'Ilość poniżej zużycia':'Pozostaje '+left+(left>0&&line.returnLocation?' · '+line.returnLocation:''))+' ';
            select.hidden=!(left>0&&!line.returnLocation);
            select.required=!select.hidden;
          };
          field.addEventListener('input',refresh);refresh();
        }
      }
      dialog.dataset.routeId=id;
      dialog.dataset.revision=String(result.route.editRevision||0);
      dialog.showModal();
      byId('plRouteExplainComment').focus();
    }catch(error){
      const status=byId('plRoutesListStatus');
      status.classList.add('is-error');
      status.textContent=error.message||'Nie można otworzyć weryfikacji.';
    }finally{
      button.disabled=false;
    }
  }
  async function submitDiscrepancyExplanation(event){
    event.preventDefault();
    if(explainSaving)return;
    const form=byId('plRouteExplainForm');
    if(!form.reportValidity())return;
    const comment=byId('plRouteExplainComment').value.trim();
    const error=byId('plRouteExplainError');
    if(!comment){
      error.hidden=false;
      error.textContent='Opisz wyjaśnienie niezgodności.';
      byId('plRouteExplainComment').focus();
      return;
    }
    const corrections=[...byId('plRouteExplainLines').querySelectorAll(
      '[data-pl-route-explain-row]'
    )].map(row=>{
      const field=row.querySelector('[data-pl-route-explain-quantity]');
      return {
        position:Number(row.dataset.plRouteExplainRow),
        returnLocation:row.querySelector('select:not([hidden])')?.value,
        quantity:field.value.trim()===''?NaN:Number(field.value)
      };
    });
    if(!corrections.length||corrections.some(row=>
      !Number.isSafeInteger(row.position)||row.position<1||
      !Number.isSafeInteger(row.quantity)||row.quantity<0||row.quantity>999999)){
      error.hidden=false;
      error.textContent='Wpisz prawidłową ilość po weryfikacji dla każdej części.';
      return;
    }
    for(const field of form.querySelectorAll('[data-pl-route-explain-quantity]')){
      if(Number(field.value)>=Number(field.dataset.used))continue;
      error.hidden=false;
      error.textContent='Nie można zmniejszyć ilości odebranych części poniżej ilości wykorzystanej na lokalizacjach. Minimum: '+field.dataset.used+' szt.';
      field.focus();
      return;
    }
    if(!await confirmRouteAction(
      'Zatwierdzić ilości po weryfikacji i zapisać komentarz?'))return;
    explainSaving=true;
    byId('plRouteExplainSave').disabled=true;
    error.hidden=true;
    try{
      await jsonResponse(await fetch(endpoint,{
        method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          action:'explainDiscrepancy',
          id:byId('plRouteExplainDialog').dataset.routeId,
          baseRevision:Number(byId('plRouteExplainDialog').dataset.revision),
          comment,corrections
        })
      }));
      byId('plRouteExplainDialog').close();
      await window.renderPlRoutesList({force:true});
      const status=byId('plRoutesListStatus');
      status.classList.remove('is-error');
      status.textContent='Weryfikacja i komentarz zapisane w historii trasy.';
    }catch(ex){
      error.hidden=false;
      error.textContent=ex.message||'Nie udało się zatwierdzić weryfikacji.';
    }finally{
      explainSaving=false;
      byId('plRouteExplainSave').disabled=false;
    }
  }
  function openCrewComments(button){
    const stage=button.dataset.plRouteCrewStage||'';
    const notes=(crewCommentsCache.get(button.dataset.plRouteCrewComment||'')||[])
      .filter(note=>!stage||note.stage===stage);
    if(!notes.length)return;
    const content=notes.map(note=>
      '<section class="pl-route-crew-comment-entry">'+
        '<strong>'+html(note.stage==='PICKUP'?'Komentarz z odbioru':'Komentarz raportu zdawczego')+'</strong>'+
        '<small>'+html(note.actor||'Ekipa')+' · '+html(auditTime(note.createdAt))+'</small>'+
        '<p>'+html(note.comment)+'</p>'+
      '</section>'
    ).join('');
    byId('plRouteAuditTitle').textContent='Komentarz ekipy – '+
      (button.dataset.plRouteCrewName||'Ekipa');
    byId('plRouteAuditContent').innerHTML=content;
    byId('plRouteAuditDialog').showModal();
  }
  function openReturnApprovalDetails(button){
    const groups=returnApprovalsCache.get(button.dataset.plRouteReturnApproval||'')||[];
    const index=Number(button.dataset.plRouteReturnGroup);
    if(!Number.isSafeInteger(index)||index<0||index>=groups.length)return;
    const group=groups[index];
    byId('plRouteAuditTitle').textContent='Potwierdzenie zwrotu';
    byId('plRouteAuditContent').innerHTML=
      '<p class="pl-route-audit-meta">Zwrot zatwierdzony – '+
        html(group.actor)+' · '+html(auditTime(group.approvedAt))+'</p>'+
      '<div class="pl-route-return-detail-list">'+
        group.items.map(item=>
          '<div class="pl-route-return-detail-item">'+
            '<strong>'+html(item.name)+'</strong>'+
            '<span>'+html(item.quantity)+' szt. · '+html(item.location||'—')+'</span>'+
          '</div>'
        ).join('')+
      '</div>'+
      '<h3>Komentarz zatwierdzającego</h3>'+
      '<p class="pl-route-audit-comment">'+html(group.comment||
        'Brak komentarza – zatwierdzenie sprzed wprowadzenia tego wymogu.')+'</p>';
    byId('plRouteAuditDialog').showModal();
  }
  function openRouteAudit(button){
    const entry=routeAuditCache.get(button.dataset.plRouteAudit||'');
    if(!entry)return;
    let details;
    try{details=JSON.parse(entry.detailsJson||'{}');}
    catch{details={};}
    const isExplain=entry.action==='EXPLAIN';
    byId('plRouteAuditTitle').textContent=isExplain?'Weryfikacja niezgodności':'Historia edycji trasy';
    let content='<p class="pl-route-audit-meta">'+html(entry.actor||'Użytkownik')+
      ' · '+html(auditTime(entry.createdAt))+'</p>';
    if(isExplain){
      content+='<h3>Komentarz</h3>'+
        '<p class="pl-route-audit-comment">'+html(details.comment||'Brak ogólnego komentarza (starszy zapis).')+'</p>'+
        '<h3>Zweryfikowane ilości</h3>'+
        '<div class="pl-route-audit-table-wrap"><table class="pl-route-audit-quantity-table">'+
        '<thead><tr><th>Część</th><th>Magazyn wpisał</th>'+
        '<th>Ekipa zgłosiła</th><th>Po weryfikacji</th></tr></thead><tbody>';
      for(const item of details.positions||[]){
        // Older audit events can have an unresolved difference. Do not
        // misrepresent an unverified quantity as the final actual count.
        const isNew=item.verified===true;
        const legacyMatched=item.decision==='MATCH_CREW'||
          (!item.decision&&item.after!=null&&Number(item.after)===Number(item.confirmed));
        const actual=isNew?item.after:(legacyMatched?item.confirmed:null);
        content+='<tr'+(actual!==null?' class="pl-route-audit-corrected"':'')+'>'+
          '<td>'+html(item.partName||'Pozycja '+item.position)+'</td>'+
          '<td>'+html(item.before)+'</td>'+
          '<td>'+html(item.confirmed)+'</td>'+
          '<td>'+html(actual===null?'—':actual)+'</td></tr>';
      }
      content+='</tbody></table></div>';
      for(const item of details.positions||[]){
        if(item.previousReturn==null||item.previousReturn===item.returned)continue;
        content+='<p class="pl-route-audit-help">'+html(item.partName||'Poz. '+item.position)+
          ' · Pozostało przed korektą: '+html(item.previousReturn)+' '+html(item.previousLocation||'')+
          ' · Po korekcie: '+html(item.returned)+' '+html(item.returnLocation||'')+'</p>';
      }
      const olderNotes=(details.positions||[]).filter(item=>item.note);
      if(olderNotes.length){
        content+='<p class="pl-route-audit-help">Wcześniejsze uwagi do pozycji: '+
          olderNotes.map(item=>html(item.partName||'Poz. '+item.position)+
            ' — '+html(item.note)).join(' · ')+'</p>';
      }
    }else{
      const prev=details.before||{},next=details.after||{};
      const changed=[];
      const addChange=(name,before,after)=>{
        if(String(before??'')!==String(after??''))
          changed.push({name,before:before??'—',after:after??'—'});
      };
      for(const [name,key] of [
        ['Numer trasy','routeNumber'],['Data','routeDate'],['Symbol ekipy','crewSymbol']
      ])addChange(name,prev[key],next[key]);
      if(prev.status!==undefined&&next.status!==undefined){
        const friendlyStatus=status=>({
          COMPLETED:'Trasa zakończona',CONFIRMED:'Potwierdzony odbiór',
          AWAITING_CONFIRMATION:'Oczekuje na potwierdzenie',
          REVIEW_REQUIRED:'Do weryfikacji – niezgodność'
        }[status]||status);
        addChange('Status trasy',friendlyStatus(prev.status),friendlyStatus(next.status));
      }
      const beforeLines=prev.lines||[],afterLines=next.lines||[];
      for(let index=0;index<Math.max(beforeLines.length,afterLines.length);index++){
        const original=beforeLines[index],updated=afterLines[index];
        const position=index+1;
        if(!original&&updated){
          changed.push({name:'Dodano: '+(updated.partName||updated.partCode||'Część')+
            ' (poz. '+position+')',before:'—',after:updated.quantity+' szt.'});
          continue;
        }
        if(original&&!updated){
          changed.push({name:'Usunięto: '+(original.partName||original.partCode||'Część')+
            ' (poz. '+position+')',before:original.quantity+' szt.',after:'—'});
          continue;
        }
        if(!original||!updated)continue;
        const partLabel=updated.partName||original.partName||updated.partCode||
          original.partCode||'Pozycja '+position;
        addChange('Nazwa części (poz. '+position+')',original.partName,updated.partName);
        addChange('Indeks – '+partLabel,original.partCode,updated.partCode);
        addChange(partLabel,original.quantity,updated.quantity);
        if(original.confirmedQuantity!==undefined||updated.confirmedQuantity!==undefined)
          addChange('Potwierdzenie ekipy – '+partLabel,
            original.confirmedQuantity,updated.confirmedQuantity);
        if(original.returnedQuantity!==undefined||updated.returnedQuantity!==undefined)
          addChange('Zwrot – '+partLabel,original.returnedQuantity,updated.returnedQuantity);
        if(original.returnLocation!==undefined||updated.returnLocation!==undefined)
          addChange('Miejsce zwrotu – '+partLabel,
            original.returnLocation||'—',updated.returnLocation||'—');
      }
      content+='<h3>Zmienione dane</h3>';
      if(changed.length){
        content+='<div class="pl-route-audit-table-wrap">'+
          '<table class="pl-route-audit-quantity-table pl-route-audit-edit-table">'+
          '<thead><tr><th>Zmieniona pozycja</th><th>Przed edycją</th>'+
          '<th>Po edycji</th></tr></thead><tbody>'+
          changed.map(item=>'<tr>'+
            '<td>'+html(item.name)+'</td>'+
            '<td>'+html(item.before)+'</td>'+
            '<td>'+html(item.after)+'</td>'+
          '</tr>').join('')+'</tbody></table></div>';
      }else{
        content+='<p class="pl-route-audit-empty">Zapisano bez zmian.</p>';
      }
    }
    byId('plRouteAuditContent').innerHTML=content;
    const dialog=byId('plRouteAuditDialog');
    if(dialog.open)dialog.close();
    dialog.showModal();
  }
  let viewedDocumentUrl=null;
  let photoLoadId=0;
  function resetRouteDocumentViewer(){
    ++photoLoadId;
    const image=byId('plRouteDocumentImage');
    image.hidden=true;
    image.removeAttribute('src');
    if(viewedDocumentUrl){
      URL.revokeObjectURL(viewedDocumentUrl);
      viewedDocumentUrl=null;
    }
    const status=byId('plRouteDocumentStatus');
    status.hidden=false;
    status.textContent='';
  }
  async function showRouteDocument(button){
    const routeId=button.dataset.plRouteDocumentRoute||'';
    const documentId=button.dataset.plRouteDocument||'';
    if(!/^PL-ROUTE-[a-f0-9-]{36}$/.test(routeId)||
       !/^PL-DOC-[a-f0-9-]{36}$/.test(documentId))return;
    const dialog=byId('plRouteDocumentDialog');
    if(dialog.open)dialog.close();
    resetRouteDocumentViewer();
    const seq=photoLoadId;
    byId('plRouteDocumentTitle').textContent=button.textContent.trim();
    const status=byId('plRouteDocumentStatus');
    status.hidden=false;
    status.textContent='Otwieranie zapisanego zdjęcia…';
    dialog.showModal();
    try{
      const response=await fetch('/api/pl-routes-photo?routeId='+
        encodeURIComponent(routeId)+'&documentId='+encodeURIComponent(documentId),{
          credentials:'same-origin',cache:'no-store'
        });
      if(!response.ok)throw Error('Nie udało się otworzyć zdjęcia dokumentu.');
      const type=(response.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
      if(type!=='image/jpeg')throw Error('Serwer nie zwrócił zdjęcia JPEG.');
      const blob=await response.blob();
      if(blob.size===0||blob.size>4*1024*1024)
        throw Error('Zdjęcie ma nieprawidłowy rozmiar.');
      if(seq!==photoLoadId||!dialog.open)return;
      viewedDocumentUrl=URL.createObjectURL(blob);
      const image=byId('plRouteDocumentImage');
      image.onload=()=>{
        if(seq!==photoLoadId||!dialog.open)return;
        image.hidden=false;
        status.hidden=true;
      };
      image.onerror=()=>{
        if(seq!==photoLoadId||!dialog.open)return;
        image.hidden=true;
        status.hidden=false;
        status.textContent='Nie można wyświetlić zdjęcia dokumentu.';
      };
      image.src=viewedDocumentUrl;
    }catch(error){
      if(seq!==photoLoadId||!dialog.open)return;
      status.hidden=false;
      status.textContent=error.message||'Nie udało się pobrać zdjęcia.';
    }
  }
  async function showDetails(button){
    if(!/^PL-ROUTE-[a-f0-9-]{36}$/.test(button.dataset.plRouteDetails||''))return;
    const row=button.closest('tr');
    if(!row)return;
    if(row.nextElementSibling?.classList.contains('pl-route-expanded')){
      row.nextElementSibling.remove();
      button.textContent='Szczegóły';
      return;
    }
    const detail=document.createElement('tr');
    detail.className='pl-route-expanded';
    detail.innerHTML='<td colspan="8">Pobieranie pozycji…</td>';
    row.after(detail);
    button.textContent='Zwiń';
    try{
      const routeId=button.dataset.plRouteDetails;
      const result=await cachedRouteRead('details:'+routeId,async()=>
        jsonResponse(await fetch(endpoint+'?id='+encodeURIComponent(routeId),{
          credentials:'same-origin',cache:'no-store'
        }))
      );
      if(!detail.isConnected)return;
      detail.innerHTML='<td colspan="8">'+routeDetailsMarkup(result)+'</td>';
    }catch(error){
      if(detail.isConnected)detail.firstElementChild.textContent=
        error.message||'Nie udało się odczytać pozycji.';
    }
  }
    async function clearPresentationRoutes(){
    if(busy||routeContext()?.role!=='ADMIN')return;
    if(!await window.GPBSDialogs.confirm(
      'PEŁNY RESET TESTÓW PL\n\nUsunąć trasy testowe, ich rozliczenia i zdjęcia oraz WSZYSTKIE dane operacyjne magazynu Tychy (stany, PZ/WZ, inwentaryzacje, części niekompletne i historię wydruków)?\n\n'+
      'Katalogi części, indeksy, szablony, konta i rynek francuski pozostaną bez zmian. '+
      'Tryb prezentacji pozostanie aktywny. Zakończ pracę wszystkich ekip i magazynierów przed resetem.\n\n'+
      'Tej operacji nie można cofnąć.'
    ))return;
    const confirmation=await window.GPBSDialogs.prompt('Wpisz dokładnie RESET TRAS PL, aby potwierdzić:',{title:'Potwierdzenie resetu'});
    if(confirmation===null||busy||routeContext()?.role!=='ADMIN')return;
    if(confirmation!=='RESET TRAS PL'){
      byId('plRoutesListStatus').textContent='Nieprawidłowe potwierdzenie resetu.';
      return;
    }
    const pin=await window.GPBSDialogs.prompt('Potwierdź reset 4-cyfrowym PIN-em administratora:',{pin:true,title:'PIN administratora'});
    if(pin===null||busy||routeContext()?.role!=='ADMIN')return;
    const status=byId('plRoutesListStatus');
    status.classList.remove('is-error');
    if(!/^\d{4}$/.test(pin)){
      status.classList.add('is-error');
      status.textContent='Wpisz prawidłowy 4-cyfrowy PIN administratora.';
      return;
    }
    const button=byId('plRoutesClearPresentation');
    button.disabled=true;
    try{
      const result=await jsonResponse(await fetch(endpoint,{
        method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'resetPlDemoData',confirm:confirmation,pin})
      }));
      window.GPBSOfficeCache?.invalidate();
      routeAuditCache.clear();crewCommentsCache.clear();returnApprovalsCache.clear();
      await window.renderPlRoutesList({force:true});
      status.classList.remove('is-error');
      status.textContent='Reset zakończony: usunięto '+Number(result.deletedRoutes||0)+
        ' tras testowych i '+Number(result.deletedPhotos||0)+
        ' zdjęć. Wyczyszczono '+Number(result.warehouseReset?.warehouse_stock||0)+
        ' zapisów stanów Tychy, '+Number(result.warehouseReset?.pl_warehouse_sessions||0)+
        ' sesji PZ/WZ oraz '+Number(result.warehouseReset?.pl_warehouse_inventories||0)+
        ' inwentaryzacji. Katalogi zachowane. Tryb prezentacji nadal aktywny.';
    }catch(error){
      status.classList.add('is-error');
      status.textContent=error.message||'Nie udało się wyczyścić tras.';
    }finally{
      button.disabled=false;
    }
  }
  byId('plRoutesClearPresentation').addEventListener('click',clearPresentationRoutes);
  byId('plRouteCalendarToggle').addEventListener('click',()=>{
    setRouteCalendarOpen(byId('plRouteCalendar').classList.contains('hidden'));
  });
  byId('plRouteDate').addEventListener('click',()=>setRouteCalendarOpen(true));
  byId('plRouteCalendarPrev').addEventListener('click',()=>changeRouteCalendarMonth(-1));
  byId('plRouteCalendarNext').addEventListener('click',()=>changeRouteCalendarMonth(1));
  byId('plRouteCalendarDays').addEventListener('click',event=>{
    const day=event.target.closest('button[data-pl-route-day]');
    if(!day)return;
    byId('plRouteDate').value=day.dataset.plRouteDay;
    setRouteCalendarOpen(false);
    byId('plRouteDate').focus();
  });
  document.addEventListener('click',event=>{
    const calendar=byId('plRouteCalendar');
    if(calendar.classList.contains('hidden'))return;
    if(calendar.contains(event.target)||
       byId('plRouteDate').contains(event.target)||
       byId('plRouteCalendarToggle').contains(event.target))return;
    setRouteCalendarOpen(false);
  });

  // Uppercase visible text during typing and pasting, without moving the caret.
  for(const id of ['plRouteNumber','plRouteCrewSymbol']){
    const input=byId(id);
    const uppercase=()=>{
      const value=input.value;
      const upper=value.toUpperCase();
      if(value===upper)return;
      const start=input.selectionStart;
      const end=input.selectionEnd;
      input.value=upper;
      if(start!==null&&end!==null){
        input.setSelectionRange(value.slice(0,start).toUpperCase().length,
          value.slice(0,end).toUpperCase().length);
      }
    };
    input.addEventListener('input',event=>{if(!event.isComposing)uppercase();});
    input.addEventListener('compositionend',uppercase);
    input.addEventListener('change',uppercase);
  }
  byId('plRouteAdd').addEventListener('click',openForm);
  byId('plRouteClose').addEventListener('click',closeForm);
  byId('plRouteCancel').addEventListener('click',closeForm);
  byId('plRouteAddPart').addEventListener('click',()=>{
    if(busy||photoRecognitionBusy||savedRouteId)return;
    const group=locationMode?addLocationGroup():null;
    if(locationMode)group?.querySelector('[data-pl-location-code]')?.focus();
    else addPartRow()?.querySelector('[data-pl-route-part-name]')?.focus();
  });
  byId('plRouteAddExtra').addEventListener('click',()=>{
    if(busy||photoRecognitionBusy||savedRouteId||!locationMode)return;
    addLocationGroup({additional:true})?.querySelector('[data-pl-route-part-name]')?.focus();
  });
  byId('plRouteParts').addEventListener('click',event=>{
    const add=event.target.closest('[data-pl-location-add]');
    const remove=event.target.closest('[data-pl-location-remove]');
    if(busy||photoRecognitionBusy||savedRouteId)return;
    const step=event.target.closest('[data-pl-qty-step]');
    if(step){
      const input=step.closest('.pl-route-part-row').querySelector('[data-pl-route-part-quantity]');
      if(input.disabled)return;
      const before=input.value;
      if(input.value===''){
        if(step.dataset.plQtyStep==='1')input.value='1';
      }else if(step.dataset.plQtyStep==='1')input.stepUp();
      else input.stepDown();
      if(input.value!==before)input.dispatchEvent(new Event('input',{bubbles:true}));
      return;
    }
    if(add)addPartRow({},add.closest('.pl-route-location-group').querySelector('.pl-route-group-parts'))?.querySelector('[data-pl-route-part-name]')?.focus();
    if(remove){remove.closest('.pl-route-location-group').remove();renumberLocationGroups();updateDraftSummary();}
  });
  // The selected catalogue ID is invalidated whenever the user edits its name/index.
  byId('plRouteParts').addEventListener('input',event=>{
    const field=event.target;
    const row=field.closest('.pl-route-part-row');
    if(row?.dataset.aiPosition){
      const hasPart=Boolean(row.querySelector('[data-pl-route-part-name]').value.trim()||
        row.querySelector('[data-pl-route-part-code]').value.trim());
      const amount=row.querySelector('[data-pl-route-part-quantity]').value.trim();
      const validQty=amount!==''&&Number.isSafeInteger(Number(amount))&&Number(amount)>0;
      if(hasPart&&validQty){
        row.dataset.aiMissing='false';
        row.classList.remove('ai-review','ai-missing');
        row.title='WZ, pozycja '+row.dataset.aiPosition;
      }
    }
    if(field.matches('[data-pl-route-part-name],[data-pl-route-part-code]')&&row){
      row.dataset.catalogPartId='';row.classList.add('ai-review');queuePartSuggestions(row,field);
    }
    updateDraftSummary();
  });
  // Keep the floating list aligned when the user scrolls or resizes Office.
  function repositionVisiblePartSuggestions(){
    byId('plRouteParts').querySelectorAll('.pl-route-part-row').forEach(row=>{
      const list=row.querySelector('[data-pl-route-suggestions]');
      if(list&&!list.classList.contains('hidden'))positionPartSuggestions(row);
    });
  }
  byId('plRouteDialog').querySelector('.pl-route-form-body')
    .addEventListener('scroll',repositionVisiblePartSuggestions,{passive:true});
  byId('plRouteEditFields').addEventListener('scroll',repositionVisiblePartSuggestions,{passive:true});
  window.addEventListener('resize',repositionVisiblePartSuggestions);
  byId('plRouteParts').addEventListener('focusin',event=>{
    const input=event.target;
    if(!input.matches('[data-pl-route-part-name],[data-pl-route-part-code]'))return;
    const row=input.closest('.pl-route-part-row');
    if(row&&input.value.trim().length>=2)queuePartSuggestions(row,input);
  });
  byId('plRouteParts').addEventListener('focusout',event=>{
    const row=event.target.closest?.('.pl-route-part-row');
    if(row)setTimeout(()=>{
      if(!row.contains(document.activeElement))hidePartSuggestions(row);
    },160);
  });
  byId('plRouteParts').addEventListener('click',event=>{
    const button=event.target.closest('[data-pl-route-suggestion-index]');
    if(!button)return;
    const row=button.closest('.pl-route-part-row');
    const part=row?._routePartSuggestions?.[Number(button.dataset.plRouteSuggestionIndex)];
    if(row&&part)pickPartSuggestion(row,part);
  });
  // Enter in a part line adds the next line; it must never submit the route.
  byId('plRouteParts').addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing)return;
    const input=event.target;
    if(input.matches('[data-pl-location-code]')){
      event.preventDefault();
      if(!event.repeat&&!busy&&!photoRecognitionBusy&&!savedRouteId){
        const group=input.closest('.pl-route-location-group');
        const first=group.querySelector('[data-pl-route-part-name]')||addPartRow({},group.querySelector('.pl-route-group-parts'))?.querySelector('[data-pl-route-part-name]');
        first?.focus();
      }
      return;
    }
    const row=input.closest?.('.pl-route-part-row');
    if(!row||!input.matches('input'))return;
    event.preventDefault();
    if(event.repeat||busy||photoRecognitionBusy||savedRouteId)return;
    if(input.matches('[data-pl-route-part-name],[data-pl-route-part-code]')){
      const suggestions=row.querySelector('[data-pl-route-suggestions]');
      if(suggestions&&!suggestions.classList.contains('hidden')&&row._routePartSuggestions?.length){
        pickPartSuggestion(row,row._routePartSuggestions[0]);
        return;
      }
    }
    const code=row.querySelector('[data-pl-route-part-code]');
    const name=row.querySelector('[data-pl-route-part-name]');
    const qty=row.querySelector('[data-pl-route-part-quantity]');
    const quantity=Number(qty.value);
    if(!code.value.trim()&&!name.value.trim()){
      errorMessage('Wpisz indeks lub nazwę części przed dodaniem kolejnej pozycji.');
      name.focus();
      return;
    }
    if(!qty.value.trim()||!Number.isSafeInteger(quantity)||quantity<1||
       quantity>999999){
      errorMessage('Wpisz prawidłową ilość, aby dodać kolejną część.');
      qty.focus();
      return;
    }
    errorMessage();
    const next=addPartRow({},row.parentElement);
    next?.querySelector('[data-pl-route-part-code]').focus();
  });
  byId('plRouteParts').addEventListener('click',e=>{
    const remove=e.target.closest('[data-pl-route-remove-part]');
    if(!remove)return;
    const row=remove.closest('.pl-route-part-row');
    if(locationMode||partRows().length>1)row.remove();
    else{
      row.querySelectorAll('input').forEach(input=>input.value='');
      row.dataset.catalogPartId='';
      hidePartSuggestions(row);
    }
    updateDraftSummary();
  });
  byId('plRoutePhotoPreview').addEventListener('load',setPhotoZoom);
  byId('plRouteZoomOut').addEventListener('click',()=>changePhotoZoom(-.5));
  byId('plRouteZoomIn').addEventListener('click',()=>changePhotoZoom(.5));
  byId('plRouteZoomReset').addEventListener('click',resetPhotoZoom);
  const photoViewport=byId('plRoutePhotoZoomViewport');
  photoViewport.addEventListener('wheel',event=>{
    if(!photoZoomOpen()||photoRecognitionBusy)return;
    event.preventDefault();
    changePhotoZoom(event.deltaY<0?.25:-.25,{x:event.clientX,y:event.clientY});
  },{passive:false});
  photoViewport.addEventListener('dblclick',event=>{
    if(photoRecognitionBusy)return;
    event.preventDefault();resetPhotoZoom();
  });
  photoViewport.addEventListener('pointerdown',event=>{
    if(event.button!==0||event.pointerType==='touch'||photoZoomFactor<=1||!event.target.closest('img'))return;
    event.preventDefault();
    photoPan={id:event.pointerId,x:event.clientX,y:event.clientY,left:photoViewport.scrollLeft,top:photoViewport.scrollTop};
    photoViewport.setPointerCapture(event.pointerId);
    photoViewport.classList.add('is-panning');
  });
  photoViewport.addEventListener('pointermove',event=>{
    if(photoPan?.id!==event.pointerId)return;
    photoViewport.scrollLeft=photoPan.left-(event.clientX-photoPan.x);
    photoViewport.scrollTop=photoPan.top-(event.clientY-photoPan.y);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])photoViewport.addEventListener(type,event=>{
    if(photoPan?.id===event.pointerId){photoPan=null;photoViewport.classList.remove('is-panning');}
  });
  window.addEventListener('resize',setPhotoZoom);
  if(typeof ResizeObserver==='function')new ResizeObserver(setPhotoZoom).observe(photoViewport);

  mainRouteCrop=createRouteCrop(byId('plRouteCrop'));
  byId('plRouteCropRead').addEventListener('click',()=>{
    const file=byId('plRoutePhoto').files?.[0];
    if(file)recognizeRoutePhoto(file,recognitionSequence);
  });

  byId('plRouteReviewClose').addEventListener('click',dismissRouteReview);
  byId('plRouteReviewDialog').addEventListener('cancel',event=>{
    event.preventDefault();
    dismissRouteReview();
  });
  byId('plRouteCopyAi').addEventListener('click',copyRawAiResult);
  byId('plRoutePhotoPick').addEventListener('click',()=>byId('plRoutePhoto').click());
  byId('plRoutePhoto').addEventListener('change',selectedPhoto);
  byId('plRouteForm').addEventListener('submit',saveRoute);
  byId('plRouteDialog').addEventListener('close',clearPhoto);
  byId('plRouteDialog').addEventListener('cancel',event=>{
    if(busy||photoRecognitionBusy){event.preventDefault();return;}
    if(!byId('plRouteCalendar').classList.contains('hidden')){
      event.preventDefault();
      setRouteCalendarOpen(false);
    }
  });
  byId('plRouteDialog').addEventListener('close',()=>{
    clearPhoto();
    if(!busy)errorMessage();
  });
  byId('plRouteConfirmApprove').addEventListener('click',()=>finishRouteConfirmation(true));
  byId('plRouteConfirmCancel').addEventListener('click',()=>finishRouteConfirmation(false));
  byId('plRouteConfirmDialog').addEventListener('close',()=>finishRouteConfirmation(false));
  byId('plRouteExplainForm').addEventListener('submit',submitDiscrepancyExplanation);
  byId('plRouteExplainClose').addEventListener('click',()=>{
    if(!explainSaving)byId('plRouteExplainDialog').close();
  });
  byId('plRouteExplainCancel').addEventListener('click',()=>{
    if(!explainSaving)byId('plRouteExplainDialog').close();
  });
  byId('plRouteExplainDialog').addEventListener('cancel',event=>{
    if(explainSaving)event.preventDefault();
  });
  byId('plRouteAuditClose').addEventListener('click',()=>byId('plRouteAuditDialog').close());
  byId('plRouteDocumentClose').addEventListener('click',()=>
    byId('plRouteDocumentDialog').close());
  byId('plRouteDocumentDialog').addEventListener('close',()=>{
    // A pending close event must not clear a new preview opened immediately.
    if(!byId('plRouteDocumentDialog').open)resetRouteDocumentViewer();
  });
  byId('plRouteDocumentDialog').addEventListener('click',event=>{
    if(event.target===byId('plRouteDocumentDialog'))
      byId('plRouteDocumentDialog').close();
  });
  let routeExportBusy=false;
  let routePreviewReady=false;
  const routeExportDialog=byId('plRouteExportDialog');
  const routePreview=byId('plRouteExportPreview');
  function setRoutePreviewReady(ready){
    routePreviewReady=ready;
    byId('plRouteExportLoading').hidden=ready;
    for(const id of ['plRouteExportPdf','plRouteExportExcel','plRouteExportPrint'])
      byId(id).disabled=!ready||routeExportBusy;
  }
  function openRouteExport(button){
    if(routeExportBusy||routeExportDialog.open)return;
    const id=String(button.dataset.plRouteExport||'');
    if(!/^PL-ROUTE-[a-f0-9-]{36}$/.test(id))return;
    routeExportDialog.dataset.routeId=id;
    byId('plRouteExportTitle').textContent='Karta trasy – '+
      (button.dataset.plRouteExportNumber||'trasa');
    byId('plRouteExportHint').textContent=
      'PDF: w oknie drukowania wybierz „Zapisz jako PDF”. Zdjęcia nie są dołączane.';
    const error=byId('plRouteExportError');
    error.hidden=true;
    error.textContent='';
    setRoutePreviewReady(false);
    routeExportDialog.showModal();
    routePreview.src='/office/pl-routes-print.html?id='+
      encodeURIComponent(id)+'&embed=1';
  }
  function openBalanceExport(part=null){
    if(routeExportBusy||routeExportDialog.open||
       routeContext()?.tab!=='balance')return;
    routeExportDialog.dataset.routeId='BALANCE';
    byId('plRouteExportTitle').textContent=part?'Raport części · '+part.name:'Bilans części – Trasy PL';
    byId('plRouteExportHint').textContent=
      'PDF: w oknie drukowania wybierz „Zapisz jako PDF”. Bilans obejmuje wszystkie tygodnie.';
    const error=byId('plRouteExportError');
    error.hidden=true;
    error.textContent='';
    setRoutePreviewReady(false);
    routeExportDialog.showModal();
    routeExportDialog.dataset.balanceMonth=balanceArchiveMonth;
    routePreview.src='/office/pl-routes-print.html?balance=1&embed=1'+(part?'&key='+encodeURIComponent(part.reportKey):'')+(balanceArchiveMonth?'&month='+encodeURIComponent(balanceArchiveMonth):'');
  }
  byId('plRouteBalanceExport').addEventListener('click',()=>openBalanceExport());
  function closeRouteExport(){
    if(routeExportBusy)return;
    routeExportDialog.close();
    routePreview.src='about:blank';
    setRoutePreviewReady(false);
  }
  byId('plRouteExportClose').addEventListener('click',closeRouteExport);
  routeExportDialog.addEventListener('cancel',event=>{
    if(routeExportBusy)event.preventDefault();
  });
  routeExportDialog.addEventListener('close',()=>{
    routePreview.src='about:blank';
    routePreviewReady=false;
  });
  window.addEventListener('message',event=>{
    if(event.origin!==window.location.origin||
       event.source!==routePreview.contentWindow||
       !routeExportDialog.open||
       !event.data||event.data.routeId!==routeExportDialog.dataset.routeId)
      return;
    if(event.data.type==='gpbs-route-export-preview-ready'){
      setRoutePreviewReady(true);
    }else if(event.data.type==='gpbs-route-export-preview-error'){
      byId('plRouteExportLoading').hidden=true;
      const error=byId('plRouteExportError');
      error.textContent='Nie udało się przygotować podglądu eksportu.';
      error.hidden=false;
    }
  });
  function printRoutePreview(){
    if(!routePreviewReady||!routeExportDialog.open)return;
    // Same A4 document for Print and PDF. In the print dialog the user
    // selects the printer or the "Save as PDF" destination.
    const frame=routePreview.contentWindow;
    if(!frame)return;
    frame.focus();
    frame.print();
  }
  byId('plRouteExportPdf').addEventListener('click',printRoutePreview);
  byId('plRouteExportPrint').addEventListener('click',printRoutePreview);
  byId('plRouteExportExcel').addEventListener('click',async()=>{
    if(routeExportBusy||!routePreviewReady)return;
    const id=routeExportDialog.dataset.routeId;
    if(id!=='BALANCE'&&!/^PL-ROUTE-[a-f0-9-]{36}$/.test(String(id||'')))return;
    const error=byId('plRouteExportError');
    routeExportBusy=true;
    setRoutePreviewReady(true);
    error.hidden=true;
    try{
      if(!window.PlRouteExport)throw Error('Moduł Excel nie został załadowany.');
      if(id==='BALANCE'){
        const data=routePreview.contentWindow?.balanceSnapshot;
        if(!data)throw Error('Otwórz ponownie podgląd raportu.');
        window.PlRouteExport.saveBalanceXlsx(data);
      }else{
        const data=await window.PlRouteExport.getRoute(id);
        window.PlRouteExport.saveXlsx([data],'GPBS-Trasa-'+
          (data.route.routeNumber||'Raport'));
      }
    }catch(ex){
      error.textContent=ex.message||'Nie udało się zapisać pliku Excel.';
      error.hidden=false;
    }finally{
      routeExportBusy=false;
      setRoutePreviewReady(routePreviewReady);
    }
  });
  let returnApprovalResolve=null;
  const returnApprovalDialog=byId('plRouteReturnApprovalDialog');
  const returnApprovalComment=byId('plRouteReturnApprovalComment');
  function finishReturnApproval(approved){
    const resolve=returnApprovalResolve;
    if(!resolve)return;
    returnApprovalResolve=null;
    const value=approved?returnApprovalComment.value.trim():null;
    if(returnApprovalDialog.open)returnApprovalDialog.close();
    resolve(value);
  }
  function confirmReturnApproval(message){
    if(returnApprovalResolve)return Promise.resolve(null);
    return new Promise(resolve=>{
      returnApprovalResolve=resolve;
      returnApprovalComment.value='';
      returnApprovalComment.setCustomValidity('');
      byId('plRouteReturnApprovalDescription').textContent=message;
      try{
        returnApprovalDialog.showModal();
        returnApprovalComment.focus();
      }catch{
        finishReturnApproval(false);
      }
    });
  }
  byId('plRouteReturnApprovalForm').addEventListener('submit',event=>{
    event.preventDefault();
    const comment=returnApprovalComment.value.trim();
    returnApprovalComment.setCustomValidity(
      !comment?'Wpisz komentarz.':''
    );
    if(!returnApprovalComment.reportValidity())return;
    finishReturnApproval(true);
  });
  returnApprovalComment.addEventListener('input',()=>{
    returnApprovalComment.setCustomValidity('');
  });
  byId('plRouteReturnApprovalCancel').addEventListener('click',()=>{
    finishReturnApproval(false);
  });
  returnApprovalDialog.addEventListener('cancel',event=>{
    event.preventDefault();
    finishReturnApproval(false);
  });
  returnApprovalDialog.addEventListener('close',()=>finishReturnApproval(false));
  let approvingReturns=false;
  async function approveRouteReturns(button){
    if(approvingReturns||!['KOORDYNATOR','ADMIN'].includes(routeContext()?.role))return;
    const id=button.dataset.plRouteApproveReturns;
    if(!/^PL-ROUTE-[a-f0-9-]{36}$/.test(String(id||'')))return;
    approvingReturns=true;
    button.disabled=true;
    try{
      const detail=await jsonResponse(await fetch(
        endpoint+'?id='+encodeURIComponent(id),
        {credentials:'same-origin',cache:'no-store'}
      ));
      if(detail.route?.canApproveReturns!==true)
        throw Error('W tej trasie nie ma już zwrotów do zatwierdzenia.');
      const approvals=new Map((detail.returnApprovals||[])
        .map(x=>[Number(x.position),x]));
      const returns=(detail.lines||[]).filter(line=>{
        if(!(Number(line.returnedQuantity)>0)||/tychy/i.test(String(line.returnLocation||'')))return false;
        const approval=approvals.get(Number(line.position));
        return !approval||
          Number(approval.quantity)!==Number(line.returnedQuantity)||
          String(approval.location)!==String(line.returnLocation||'').trim();
      });
      if(!returns.length)throw Error('Zwroty zostały już zatwierdzone.');
      const message='Potwierdź, że wymienione części zostały rzeczywiście zwrócone:\n\n'+
        returns.map(x=>(x.partName||x.partCode||'Poz. '+x.position)+
          ': '+x.returnedQuantity+' szt. → '+(x.returnLocation||'BRAK MIEJSCA')
        ).join('\n')+'\n\nKomentarz jest wymagany. Opisz, czy zwrot był uzgodniony '+
        'z magazynem, gdzie trafiły części lub komu je przekazano.';
      const comment=await confirmReturnApproval(message);
      if(!comment)return;
      const response=await jsonResponse(await fetch(endpoint,{
        method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          action:'approveReturns',id,baseRevision:detail.route.editRevision,comment
        })
      }));
      await window.renderPlRoutesList({force:true});
      const status=byId('plRoutesListStatus');
      status.classList.remove('is-error');
      status.textContent=Number(response.approved)>0
        ?'Zatwierdzono '+response.approved+' pozycje zwrotu. Zapisano osobę, czas i komentarz.'
        :'Wszystkie zwroty w tej trasie są już zatwierdzone.';
    }catch(error){
      const status=byId('plRoutesListStatus');
      status.classList.add('is-error');
      status.textContent=error.message||'Nie udało się zatwierdzić zwrotów.';
    }finally{
      approvingReturns=false;
      button.disabled=false;
    }
  }
  byId('plRoutesTable').addEventListener('click',e=>{
    const monthOption=e.target.closest('[data-balance-month-option]');
    if(monthOption&&routeContext()?.tab==='balance'){
      const menu=monthOption.closest('.pl-balance-month-menu');
      if(menu){menu.open=false;menu.querySelector('summary')?.focus();}
      const month=monthOption.dataset.balanceMonthOption;
      if(month!==balanceArchiveMonth)void loadBalanceMonth(month);
      return;
    }
    const sortButton=e.target.closest('[data-pl-route-sort]');
    if(sortButton&&routeContext()?.tab==='list'){
      const key=sortButton.dataset.plRouteSort;
      if(!routeSortColumns.some(column=>column[0]===key))return;
      activeRouteSort={key,direction:activeRouteSort.key===key
        ?(activeRouteSort.direction==='asc'?'desc':'asc')
        :(['week','routeDate','positions'].includes(key)?'desc':'asc')};
      byId('plRoutesTable').innerHTML=listTable(activeRoutesForSort,activeRouteSort);
      byId('plRoutesTable').querySelector('[data-pl-route-sort="'+key+'"]')?.focus({preventScroll:true});
      return;
    }
    const linkedPz=e.target.closest('[data-pl-route-pz]');
    if(linkedPz){e.preventDefault();e.stopPropagation();window.openLinkedRoutePz?.(linkedPz.dataset.plRoutePzWarehouse,linkedPz.dataset.plRoutePz);return;}
    const approveButton=e.target.closest('[data-pl-route-approve-returns]');
    if(approveButton){approveRouteReturns(approveButton);return;}
    const exportButton=e.target.closest('[data-pl-route-export]');
    if(exportButton){openRouteExport(exportButton);return;}
    const returnButton=e.target.closest('[data-pl-route-return-approval]');
    if(returnButton){openReturnApprovalDetails(returnButton);return;}
    const commentButton=e.target.closest('[data-pl-route-crew-comment]');
    if(commentButton){openCrewComments(commentButton);return;}
    const auditButton=e.target.closest('[data-pl-route-audit]');
    if(auditButton){openRouteAudit(auditButton);return;}
    const explainButton=e.target.closest('[data-pl-route-explain]');
    if(explainButton){openDiscrepancyExplanation(explainButton);return;}
    const editButton=e.target.closest('[data-pl-route-edit]');
    if(editButton){
      editRoute(editButton);
      return;
    }
    const photoButton=e.target.closest('[data-pl-route-document]');
    if(photoButton){
      showRouteDocument(photoButton);
      return;
    }
    const week=e.target.closest('[data-pl-route-week]');
    if(week){
      const container=week.nextElementSibling;
      const expanded=week.getAttribute('aria-expanded')==='true';
      week.setAttribute('aria-expanded',String(!expanded));
      container.classList.toggle('hidden',expanded);
      return;
    }
    if(e.target.closest('[data-balance-history-back]')){void loadBalanceMonth();return;}
    const capture=e.target.closest('[data-balance-capture]');
    if(capture&&routeContext()?.tab==='balance'){
      void (async()=>{
        if(capture.disabled)return;
        if(!await window.GPBSDialogs.confirm('Zapisać niezmienny próbny bilans bieżącego miesiąca? Zostanie usunięty podczas pełnego resetu danych testowych PL.','Archiwum testowe'))return;
        capture.disabled=true;
        try{
          const data=await jsonResponse(await fetch('/api/pl-route-balance',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'captureDemo'})}));
          window.GPBSOfficeCache?.invalidate();
          await loadBalanceMonth(data.month);
        }catch(error){const status=byId('plRoutesListStatus');status.classList.add('is-error');status.textContent=error.message;}
        finally{capture.disabled=false;}
      })();return;
    }
    const reportButton=e.target.closest('[data-part-report]');
    if(reportButton&&!balanceArchiveMonth&&routeContext()?.tab==='balance'){
      const part=lastBalance?.parts?.find(p=>p.reportKey===reportButton.dataset.partReport);
      if(part)openBalanceExport(part);
      return;
    }
    const log=e.target.closest('[data-diff-log]');
    if(log&&!balanceArchiveMonth&&routeContext()?.tab==='balance'){
      const part=lastBalance?.parts?.find(p=>p.partId===log.dataset.diffLog);
      if(!part||log.disabled)return;
      log.disabled=true;
      fetch('/api/pl-route-balance?view=history&part='+encodeURIComponent(part.partId),{credentials:'same-origin',cache:'no-store'})
        .then(response=>jsonResponse(response)).then(data=>{
          if(log.isConnected&&routeContext()?.tab==='balance')showDifferenceLog(part,data);
        }).catch(error=>{
          if(!log.isConnected)return;
          const status=byId('plRoutesListStatus');status.classList.add('is-error');status.textContent=error.message;
        }).finally(()=>{log.disabled=false;});
      return;
    }
    const explain=e.target.closest('[data-balance-explain]');
    if(explain&&routeContext()?.tab==='balance'){
      const part=lastBalance?.parts?.find(p=>p.partId===explain.dataset.balanceExplain);
      if(part){
        void (async()=>{
          explain.disabled=true;
          try{
            const data=await cachedRouteRead('balance-explain:'+part.partId+':'+routeCacheWeek(),async()=>jsonResponse(await fetch('/api/pl-route-balance?view=explain&part='+encodeURIComponent(part.partId),{credentials:'same-origin',cache:'no-store'})));
            if(explain.isConnected&&routeContext()?.tab==='balance')window.openBalanceExplanation?.({...part,investigateFrom:data.from||''},lastBalance?.period||{});
          }catch(error){const status=byId('plRoutesListStatus');status.classList.add('is-error');status.textContent=error.message;}
          finally{explain.disabled=false;}
        })();
      }
      return;
    }
    const button=e.target.closest('[data-pl-route-details]');
    if(button)showDetails(button);
  });
  if(routeContext()?.view==='plRoutes')
    window.renderPlRoutesList();
})();
