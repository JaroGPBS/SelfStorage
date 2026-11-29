/* Belleville Office / Przewoźnicy. Shared D1 catalogue, no customer database. */
(()=>{
  'use strict';
  let entries=[];
  let loaded=false;
  let canManage=false;
  let sessionVersion=0;
  let page=null;
  let generation=0;
  let active=()=>false;
  let onCount=()=>{};
  let busy=false;
  let selectedId='';
  const $=id=>page?.querySelector('#'+id);
  async function request(method,payload){
    const response=await fetch('/api/cmr-belleville'+(method==='GET'?'?view=carriers':''),{
      method,credentials:'same-origin',cache:'no-store',
      ...(method==='POST'?{
        headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
      }:{})
    });
    const json=await response.json().catch(()=>({}));
    if(!response.ok||!json.ok)throw Error(json.error||'Nie udało się pobrać przewoźników.');
    return json;
  }
  async function list(force=false){
    if(!loaded||force){
      const version=sessionVersion;
      const data=await request('GET');
      if(version!==sessionVersion)return [];
      canManage=data.canManage===true;
      entries=data.carriers||[];
      loaded=true;
    }
    return entries;
  }
  function notice(text,bad=false){
    const el=$('belCarrierStatus');
    if(!el)return;
    el.textContent=text||'';
    el.classList.toggle('is-error',bad);
  }
  function init(){
    if(page)return;
    page=document.createElement('section');
    page.className='bel-carrier-page';
    page.setAttribute('aria-label','Przewoźnicy Belleville');
    page.innerHTML=[
        '<div class="bel-carrier-content">',
          '<div class="bel-carrier-list">',
            '<button type="button" id="belCarrierNew" class="btn dark">+ Dodaj przewoźnika</button>',
            '<div id="belCarrierRows"></div>',
          '</div>',
          '<form id="belCarrierForm" class="bel-carrier-form">',
            '<h3 id="belCarrierDetailTitle">Dane przewoźnika</h3>',
            '<input type="hidden" id="belCarrierId">',
            '<label>Nazwa przewoźnika<input id="belCarrierName" maxlength="120" required autocomplete="off" placeholder="Np. BERNIHOL"></label>',
            '<label>Adres i dane przewoźnika<textarea id="belCarrierAddress" rows="4" maxlength="1600" placeholder="Adres firmy"></textarea></label>',
            '<label>Dane do pola 23 CMR (opcjonalnie)<textarea id="belCarrierCmrText" rows="6" maxlength="400" placeholder="Wklej dane firmy, po jednej pozycji w wierszu."></textarea></label>',
            '<p>Tekst zostanie wydrukowany w polu 23 CMR. Pod nim pozostanie miejsce na podpis kierowcy.</p>',
            '<p id="belCarrierStatus" role="status"></p>',
            '<div class="bel-carrier-form-actions">',
              '<button type="button" id="belCarrierDelete" class="btn subtle">Usuń przewoźnika</button>',
              '<button type="submit" id="belCarrierSave" class="btn dark">Zapisz</button>',
            '</div>',
          '</form>',
        '</div>'
    ].join('');
    $('belCarrierNew').addEventListener('click',()=>{if(!busy)select('',true);});
    $('belCarrierForm').addEventListener('submit',save);
    $('belCarrierDelete').addEventListener('click',remove);
  }
  function draw(){
    const box=$('belCarrierRows');box.replaceChildren();
    for(const item of entries){
      const btn=document.createElement('button');
      btn.className='bel-carrier-row'+(item.id===selectedId?' active':'');
      btn.type='button';btn.textContent=item.name;
      btn.disabled=busy;
      btn.setAttribute('aria-pressed',String(item.id===selectedId));
      btn.addEventListener('click',()=>{if(!busy)select(item.id);});
      box.append(btn);
    }
  }
  function select(id,focus=false){
    selectedId=id;
    const selected=entries.find(x=>x.id===id);
    $('belCarrierDetailTitle').textContent=selected?'Dane przewoźnika: '+selected.name:'Nowy przewoźnik';
    $('belCarrierId').value=id;
    $('belCarrierName').value=selected?.name||'';
    $('belCarrierAddress').value=selected?.address||'';
    $('belCarrierCmrText').value=selected?.cmrText||'';
    $('belCarrierDelete').disabled=busy||!id;
    notice('');
    draw();
    onCount(entries.length);
    if(focus)$('belCarrierName').focus();
  }
  function applyPermissions(){
    for(const el of [
      $('belCarrierNew'),
      $('belCarrierSave').closest('.bel-carrier-form-actions')
    ]){el.hidden=!canManage;el.style.display=canManage?'':'none';}
    $('belCarrierName').readOnly=!canManage;
    $('belCarrierAddress').readOnly=!canManage;
    $('belCarrierCmrText').readOnly=!canManage;
  }
  function setBusy(value){
    busy=value;
    for(const el of page.querySelectorAll('input,textarea,button'))el.disabled=value;
    if(!value)$('belCarrierDelete').disabled=!selectedId||!canManage;
  }
  async function save(e){
    e.preventDefault();
    if(busy||!active()||!canManage)return;
    const token=generation;
    setBusy(true);notice('');
    try{
      const data=await request('POST',{
        action:'saveCarrier',id:$('belCarrierId').value,
        name:$('belCarrierName').value.trim(),address:$('belCarrierAddress').value.trim(),
        cmrText:$('belCarrierCmrText').value.trim()
      });
      await list(true);
      if(token!==generation||!active())return;
      select(data.carrier.id);
      notice('Zapisano przewoźnika w D1.');
    }catch(err){if(token===generation&&active())notice(err.message,true);}
    finally{if(token===generation)setBusy(false);}
  }
  async function remove(){
    if(busy||!active()||!canManage)return;
    const token=generation;
    const item=entries.find(x=>x.id===selectedId);
    if(!item||!await window.GPBSDialogs.confirm('Usunąć przewoźnika '+item.name+'?','Usunięcie przewoźnika'))return;
    if(token!==generation||busy||!active()||!canManage||selectedId!==item.id)return;
    setBusy(true);
    try{
      await request('POST',{action:'deleteCarrier',id:item.id});
      await list(true);
      if(token!==generation||!active())return;
      select(entries[0]?.id||'');notice('Usunięto przewoźnika.');
    }catch(err){if(token===generation&&active())notice(err.message,true);}
    finally{if(token===generation)setBusy(false);}
  }
  async function openManager(host,isActive,count){
    init();
    const token=++generation;
    active=isActive;
    onCount=count;
    host.replaceChildren(page);
    canManage=false;applyPermissions();
    setBusy(true);
    $('belCarrierRows').replaceChildren();
    $('belCarrierName').value='';$('belCarrierAddress').value='';
    $('belCarrierCmrText').value='';
    $('belCarrierDetailTitle').textContent='Dane przewoźnika';
    notice('Wczytywanie...');
    try{
      await list(true);
      if(token!==generation||!active())return;
      applyPermissions();
      select(entries.some(x=>x.id===selectedId)?selectedId:(entries[0]?.id||''));
      setBusy(false);
    }catch(err){
      if(token===generation&&active())notice(err.message,true);
    }
  }
  function reset(){
    ++generation;active=()=>false;onCount=()=>{};
    ++sessionVersion;canManage=false;
    entries=[];loaded=false;selectedId='';
    if(page){page.remove();page=null;}
    busy=false;
  }
  window.GPBSBellevilleCmrCarriers={list,openManager,reset,get:()=>entries};
})();