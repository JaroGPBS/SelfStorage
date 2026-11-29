/* FIKCYJNY PODGLĄD: jedna wizyta ekipy w Belleville, przyjęcia i wydania razem.
   Bez API, bez zapisu w D1, bez korekt stanu magazynowego. */
(()=>{
  'use strict';
  const EXAMPLE={
    id:'ZE-0001',
    date:'2026-11-26',
    time:'10:45',
    week:48,
    crew:'AA (DEMO)',
    warehouse:'Belleville',
    worker:'Magazynier DEMO',
    note:'Wizyta przykładowa — ekipa zwróciła niewykorzystane części i pobrała zaopatrzenie.',
    lines:[
      {sap:'DEMO-101',name:'Karty SIM Orange',received:0,issued:5},
      {sap:'DEMO-102',name:'Kotwy do betonu',received:2,issued:6},
      {sap:'DEMO-103',name:'Separator INDOOR',received:4,issued:0},
      {sap:'DEMO-104',name:'Płyta betonowa 2 m',received:1,issued:1},
      {sap:'DEMO-105',name:'Linka górna OUTDOOR',received:0,issued:2}
    ]
  };
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[char]);
  let testVisits=null;
  const visits=()=>testVisits===null?[EXAMPLE]:testVisits;
  const setTestVisits=items=>{testVisits=Array.isArray(items)?items:null;};
  const find=id=>visits().find(v=>v.id===id);
  const sum=(v,key)=>v.lines.reduce((total,line)=>total+line[key],0);
  const countPositions=(v,key)=>v.lines.filter(line=>line[key]>0).length;
  const formatDate=value=>value.slice(8,10)+'.'+value.slice(5,7)+'.'+value.slice(0,4);
  const number=value=>value>0?String(value):'—';
  const positionWord=value=>value===1?'pozycja':
    (value%10>=2&&value%10<=4&&(value%100<12||value%100>14)?'pozycje':'pozycji');
  const summaryLabel=(v,key,label)=>'<span>'+label+': <strong>'+countPositions(v,key)+' poz.</strong></span>';
  const rowsFor=VISIT=>VISIT.lines.map(line=>
    '<tr><td>'+esc(line.sap||'—')+'</td><td>'+esc(line.name)+'</td>'+
    '<td class="bel-service-qty bel-service-in">'+number(line.received)+'</td>'+
    '<td class="bel-service-qty bel-service-out">'+number(line.issued)+'</td></tr>'
  ).join('');
  function irregularities(visit,print=false){
    if(!visit.discrepancies?.length)return '';
    const items=visit.discrepancies.map(x=>{
      const description=x.kind==='PART'
        ?[x.name,x.sap?'('+x.sap+')':''].filter(Boolean).join(' ')+': stan przed wydaniem '+x.stockBefore+' szt., wydano '+x.issued+' szt., brak '+x.shortage+' szt.'
        :[x.type,x.serial].filter(Boolean).join(' · ')+': '+(x.reason||'Rozbieżność modułu');
      return '<div class="bel-doc-irregularity-item">'+esc(description)+'</div>';
    }).join('');
    const explanation=visit.discrepancyComment;
    return '<section class="bel-doc-irregularities'+(print?' bel-doc-irregularities-print':'')+'">'+
      '<h3>Nieprawidłowości</h3>'+items+
      '<div class="bel-doc-irregularity-explanation"><strong>Wyjaśnienie</strong>'+
      '<p>'+esc(explanation?.text||'Oczekuje na wyjaśnienie.')+'</p>'+
      (explanation?'<small>'+esc([explanation.worker,explanation.date,explanation.time].filter(Boolean).join(' · '))+'</small>':'')+
      '</div></section>';
  }
  function matchesVisit(VISIT,search){
    const query=String(search||'').trim().toLocaleLowerCase('pl');
    const haystack=[VISIT.id,VISIT.date,formatDate(VISIT.date),VISIT.crew,VISIT.worker,
      VISIT.warehouse,VISIT.note,VISIT.discrepancyComment?.text,...(VISIT.discrepancies||[]).flatMap(x=>[x.name,x.sap,x.serial,x.type,x.reason]),...VISIT.lines.flatMap(line=>[line.sap,line.name])].join(' ')
      .toLocaleLowerCase('pl');
    return !query||haystack.includes(query);
  }
  const filteredVisits=search=>visits().filter(v=>matchesVisit(v,search));
  function renderVisit(VISIT,expanded){
    const open=expanded===VISIT.id;
    const receivedPositions=countPositions(VISIT,'received');
    const issuedPositions=countPositions(VISIT,'issued');
    const comment=String(VISIT.note||'').trim();
    const commentMark=comment?'<span class="bel-service-comment-mark" title="Dodano komentarz" aria-label="Dodano komentarz">✎</span>':'';
    const commentPanel=comment?'<aside class="bel-service-comment"><strong>Komentarz</strong><p>'+esc(comment)+'</p></aside>':'';
    const details='<tr class="bel-service-expanded-row"><td colspan="8">'+
      '<div class="bel-service-expanded">'+
      '<div class="bel-service-expanded-head"><strong>Wizyta '+esc(VISIT.id)+'</strong></div>'+
      '<div class="bel-service-expanded-grid">'+
      '<div class="bel-service-table-scroll"><table class="bel-service-lines"><thead>'+
      '<tr><th>Indeks SAP</th><th>Nazwa części</th><th>Przyjęto</th><th>Wydano</th></tr>'+
      '</thead><tbody>'+rowsFor(VISIT)+'</tbody>'+
      '<tfoot><tr><td colspan="2">RAZEM</td>'+
      '<td class="bel-service-qty bel-service-in">'+sum(VISIT,'received')+'</td>'+
      '<td class="bel-service-qty bel-service-out">'+sum(VISIT,'issued')+'</td>'+
      '</tr></tfoot></table></div>'+commentPanel+'</div>'+
      irregularities(VISIT)+
      '</div></td></tr>';
    const table='<tr>'+
      '<td><strong>'+esc(VISIT.id)+'</strong>'+commentMark+'</td>'+
      '<td>'+VISIT.week+'</td>'+
      '<td>'+formatDate(VISIT.date)+' <span class="bel-service-time">'+esc(VISIT.time)+'</span></td>'+
      '<td>'+esc(VISIT.crew)+'</td>'+
      '<td class="bel-service-in"><strong>'+receivedPositions+'</strong> '+positionWord(receivedPositions)+'</td>'+
      '<td class="bel-service-out"><strong>'+issuedPositions+'</strong> '+positionWord(issuedPositions)+'</td>'+
      '<td>'+esc(VISIT.worker)+'</td>'+
      '<td class="bel-service-actions">'+
      '<button type="button" class="belleville-doc-toggle" data-bel-service-toggle="'+esc(VISIT.id)+'" aria-expanded="'+String(open)+'">'+
      (open?'Zwiń':'Szczegóły')+'</button> '+
      '<button type="button" class="belleville-doc-action" data-bel-service-print="'+esc(VISIT.id)+'">Drukuj</button>'+
      '</td></tr>'+(open?details:'');
    return {html:table,shown:1,total:1};
  }
  function render(search,expanded){
    const entries=visits(),visible=filteredVisits(search).map(v=>renderVisit(v,expanded));
    if(!visible.length)return {html:'<div class="empty">'+(entries.length?'Nie znaleziono wizyt.':'Brak zapisanych wizyt.')+'</div>',shown:0,total:entries.length};
    return {html:'<div class="bel-service-table-scroll"><table class="table bel-service-demo-table">'+
      '<thead><tr><th>Nr</th><th>Tydzień</th><th>Data</th><th>Ekipa</th>'+
      '<th>Przyjęto</th><th>Wydano</th><th>Obsługiwał</th><th></th></tr></thead>'+
      '<tbody>'+visible.map(r=>r.html).join('')+'</tbody></table></div>',shown:visible.length,total:entries.length};
  }
  function printHtml(id){
    const VISIT=find(id);if(!VISIT)return null;
    const field=(title,value)=>'<div class="doc-print-field"><span>'+esc(title)+
      '</span><strong>'+esc(value)+'</strong></div>';
    const signature=(title,subtitle)=>'<div class="doc-print-signature">'+
      '<div class="doc-print-sign-line"></div><strong>'+esc(title)+'</strong>'+
      '<span>'+esc(subtitle)+'</span></div>';
    const visitComment=String(VISIT.note||'').trim();
    const printComment=visitComment
      ?'<div class="bel-service-print-comment"><strong>Komentarz z wizyty</strong>'+
        '<p>'+esc(visitComment)+'</p></div>'
      :'';
    const printRows=VISIT.lines.map((line,i)=>
      '<tr><td class="doc-print-number">'+(i+1)+'</td>'+
      '<td>'+esc(line.sap||'—')+'</td><td>'+esc(line.name)+'</td>'+
      '<td class="doc-print-qty">'+number(line.received)+'</td>'+
      '<td class="doc-print-qty">'+number(line.issued)+'</td></tr>'
    ).join('');
    return '<div class="bel-service-print">'+
      '<div class="doc-print-letterhead bel-service-print-heading">'+
        '<div class="doc-print-brand"><img class="bel-service-print-logo" src="./gpbs-logo-print.svg?v=1" alt="GPBS"></div>'+
        '<div class="bel-service-print-title">'+
          '<h2>ZAOPATRZENIE EKIPY</h2>'+
          '<div class="bel-service-print-number">Nr '+esc(VISIT.id)+'</div>'+
        '</div>'+
      '</div>'+
      '<div class="bel-service-print-demo-mark">WZÓR · DANE FIKCYJNE · NIE JEST DOKUMENTEM MAGAZYNOWYM</div>'+
      '<div class="doc-print-fields">'+
        field('Magazyn',VISIT.warehouse)+
        field('Tydzień',VISIT.week)+
        field('Data',formatDate(VISIT.date))+
        field('Ekipa',VISIT.crew)+
        field('Obsługiwał',VISIT.worker)+
      '</div>'+
      '<div class="doc-print-section-title">Części przyjęte i wydane podczas jednej wizyty</div>'+
      '<table class="doc-print-parts"><thead><tr>'+
        '<th>Lp.</th><th>Indeks SAP</th><th>Nazwa części</th><th>Przyjęto</th><th>Wydano</th>'+
      '</tr></thead><tbody>'+printRows+'</tbody></table>'+
      '<div class="doc-print-totals"><span>Pozycji: <strong>'+VISIT.lines.length+'</strong></span>'+
        summaryLabel(VISIT,'received','Przyjęto')+summaryLabel(VISIT,'issued','Wydano')+'</div>'+
      irregularities(VISIT,true)+
      printComment+
      '<div class="doc-print-bottom">'+
        '<div class="doc-print-notes"><strong>Uwagi:</strong><div></div><div></div><div></div><div></div></div>'+
        '<div class="doc-print-signatures">'+
          signature('Magazynier — przyjął / wydał','Podpis osoby obsługującej wizytę')+
          signature('Ekipa — zwróciła / odebrała','Czytelny podpis przedstawiciela ekipy')+
        '</div>'+
      '</div></div>';
  }
  function exportRows(search){
    return filteredVisits(search).flatMap(v=>{
      const discrepancies=(v.discrepancies||[]).map(x=>x.kind==='PART'
        ?[x.name,x.sap,'Stan przed wydaniem: '+x.stockBefore,'Wydano: '+x.issued,'Brak: '+x.shortage].filter(Boolean).join(' · ')
        :[x.type,x.serial,x.reason||'Rozbieżność modułu'].filter(Boolean).join(' · ')).join('\n');
      const explanation=v.discrepancyComment;
      return (v.lines.length?v.lines:[{}]).map(line=>[
        v.test?'D1 TEST':'DANE POKAZOWE',v.id,v.week,v.date,v.time,v.crew,v.warehouse,v.worker,
        line.sap,line.name,line.received,line.issued,v.note||'',discrepancies,
        explanation?.text||((v.discrepancies||[]).length?'Oczekuje na wyjaśnienie.':''),
        explanation?.worker||'',explanation?.date||'',explanation?.time||''
      ]);
    });
  }
  window.GPBSBellevilleTeamSupplyDemo={render,printHtml,find,setTestVisits,exportRows,id:EXAMPLE.id};
})();