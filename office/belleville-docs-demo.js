/* Belleville PZ/WZ: production document history and print views. */
(()=>{
  'use strict';
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[char]);
  let documents=[],sortKey='id',sortDirection='desc';
  const activeDocs=()=>documents;
  const setTestDocuments=docs=>{documents=Array.isArray(docs)?docs:[];};
  const byId=id=>activeDocs().find(doc=>doc.id===id)||null;
  const number=doc=>doc.number||doc.id;
  function clearLocal(){documents=[];resetSort();}
  const related=doc=>doc.visit
    ?activeDocs().find(item=>item.visit===doc.visit&&item.direction!==doc.direction):null;
  const groupModules=modules=>{
    const groups=new Map();
    for(const item of modules){
      const key=item.type+'|'+item.status;
      if(!groups.has(key))groups.set(key,{type:item.type,status:item.status,serials:[]});
      groups.get(key).serials.push(item.serial);
    }
    return [...groups.values()].sort((a,b)=>a.type.localeCompare(b.type,'pl')||
      (a.status==='OK'?-1:1));
  };
  const formatDate=doc=>doc.date?doc.date.slice(8,10)+'.'+doc.date.slice(5,7)+'.'+doc.date.slice(0,4):doc.sourceDate||'—';
  const statusLabel=status=>'<span class="belleville-doc-status belleville-doc-status-'+
    (status==='NOK'?'nok':status==='OK'?'ok':'unknown')+'">'+escape(status)+'</span>';
  const moduleRows=doc=>groupModules(doc.modules).map(group=>
    '<tr><td class="belleville-doc-type">'+escape(group.type)+'</td>'+
    '<td class="belleville-doc-status-cell">'+statusLabel(group.status)+'</td>'+
    '<td class="num">'+group.serials.length+'</td>'+
    '<td><div class="belleville-doc-serials">'+group.serials.map(s=>
      '<span class="belleville-doc-serial'+
        (doc.direction==='PZ'&&group.status==='NOK'?' belleville-doc-serial-nok':'')+
        '">'+escape(s)+'</span>').join('')+'</div></td></tr>'
  ).join('');
  const partRows=doc=>doc.parts.map(part=>
    '<tr><td>'+escape(part.sap||'—')+'</td><td>'+escape(part.name)+'</td>'+
    '<td class="num">'+escape(part.qty)+'</td></tr>'
  ).join('');
  function irregularities(doc,print=false){
    if(!doc.discrepancies?.length)return '';
    const items=doc.discrepancies.map(x=>{
      const description=x.kind==='PART'
        ?[x.name,x.sap?'('+x.sap+')':''].filter(Boolean).join(' ')+': stan przed wydaniem '+x.stockBefore+' szt., wydano '+x.issued+' szt., brak '+x.shortage+' szt.'
        :[x.type,x.serial].filter(Boolean).join(' · ')+': '+(x.reason||'Rozbieżność modułu');
      return '<div class="bel-doc-irregularity-item">'+escape(description)+'</div>';
    }).join('');
    const explanation=doc.discrepancyComment;
    return '<section class="bel-doc-irregularities'+(print?' bel-doc-irregularities-print':'')+'">'+
      '<h3>Nieprawidłowości</h3>'+items+
      '<div class="bel-doc-irregularity-explanation"><strong>Wyjaśnienie</strong>'+
      '<p>'+escape(explanation?.text||'Oczekuje na wyjaśnienie.')+'</p>'+
      (explanation?'<small>'+escape([explanation.worker,explanation.date,explanation.time].filter(Boolean).join(' · '))+'</small>':'')+
      '</div></section>';
  }
  const details=(doc,editable)=>{
    const linked=related(doc);
    const modules=doc.modules.length
      ?'<div class="belleville-doc-subtable"><table><thead><tr>'+
        '<th>Typ</th><th>Status</th><th>Ilość</th><th>Numery seryjne</th></tr></thead>'+
        '<tbody>'+moduleRows(doc)+'</tbody></table></div>'
      :'<p class="belleville-doc-muted">W tej operacji nie było modułów.</p>';
    const parts=doc.parts.length
      ?'<div class="belleville-doc-subtable belleville-doc-parts"><table><thead><tr>'+
        '<th>Indeks SAP</th><th>Nazwa części</th><th>Ilość (szt.)</th></tr></thead>'+
        '<tbody>'+partRows(doc)+'</tbody></table></div>'
      :'<p class="belleville-doc-muted">Brak części w tej operacji.</p>';
    return '<div class="belleville-doc-detail">'+
      '<div class="belleville-doc-detail-head"><strong>'+escape(number(doc))+'</strong>'+
      '<span class="bel-doc-edit-head">'+(doc.lastEdit?'Ostatnia edycja: '+escape([doc.lastEdit.worker,doc.lastEdit.date,doc.lastEdit.time].filter(Boolean).join(' · ')):'')+(editable&&!doc.test?'<button type="button" class="belleville-doc-action" data-bel-document-edit="'+escape(doc.id)+'" title="Edytuj dokument" aria-label="Edytuj '+escape(number(doc))+'">✎</button>':'')+'</span></div>'+
      '<div class="belleville-doc-top-grid">'+
        '<div class="belleville-doc-meta">'+
          '<div class="belleville-doc-field-carrier"><span>Przewoźnik</span><strong>'+escape(doc.carrier)+'</strong></div>'+
          '<div class="belleville-doc-field-driver"><span>Kierowca</span><strong>'+escape(doc.driver)+'</strong></div>'+
          '<div class="belleville-doc-field-worker"><span>'+(doc.direction==='PZ'?'Przyjmował':'Wydawał')+'</span><strong>'+escape(doc.worker)+'</strong></div>'+
          '<div class="belleville-doc-vehicle belleville-doc-field-truck"><span>Samochód</span><strong>'+escape(doc.truck)+'</strong></div>'+
          '<div class="belleville-doc-vehicle belleville-doc-field-trailer"><span>Przyczepa / naczepa</span><strong>'+escape(doc.trailer)+'</strong></div>'+
          '<div class="belleville-doc-field-date"><span>Data</span><strong>'+formatDate(doc)+'</strong></div>'+
        '</div>'+
        '<div class="belleville-doc-comment"><div class="belleville-doc-comment-head"><strong>Dodatkowe informacje</strong>'+
          (editable&&!doc.test?'<button type="button" class="belleville-doc-action bel-doc-comment-pencil" data-bel-document-comment="'+escape(doc.id)+'" title="Edytuj komentarz" aria-label="Edytuj dodatkowe informacje '+escape(number(doc))+'">✎</button>':'')+'</div><p>'+
          escape(doc.comment||'Brak dodatkowych informacji.')+'</p></div>'+
      '</div>'+
      '<section class="belleville-doc-section"><h3>Moduły — '+doc.modules.length+' szt.</h3>'+
        modules+'</section>'+
      '<section class="belleville-doc-section"><h3>Części — '+doc.parts.length+' '+(doc.parts.length===1?'pozycja':'pozycje')+'</h3>'+
        parts+'</section>'+
      irregularities(doc)+
      '<div class="belleville-doc-actions">'+
        (linked?'<button type="button" class="belleville-doc-action" data-belleville-demo-related="'+
          escape(linked.id)+'">Zobacz powiązaną '+linked.direction+' · '+escape(number(linked))+'</button>':'')+
        '<button type="button" class="belleville-doc-action" data-belleville-demo-print="'+
          escape(doc.id)+'">Podgląd wydruku '+doc.direction+'</button>'+
        (editable&&!doc.test&&!doc.historical?'<button type="button" class="belleville-doc-action bel-doc-delete" data-bel-document-cancel="'+escape(doc.id)+'">Usuń '+doc.direction+'</button>':'')+

      '</div></div>';
  };
  const matches=(doc,term)=>{
    if(!term)return true;
    const haystack=[number(doc),doc.week,doc.date,doc.time,doc.route,doc.carrier,
      doc.driver,doc.truck,doc.trailer,doc.worker,doc.comment,doc.discrepancyComment?.text,
      ...(doc.discrepancies||[]).flatMap(x=>[x.name,x.sap,x.serial,x.type,x.reason]),
      ...doc.modules.flatMap(m=>[m.type,m.status,m.serial]),
      ...doc.parts.flatMap(p=>[p.sap,p.name,p.qty])
    ].join(' ').toLocaleLowerCase('pl');
    return haystack.includes(term);
  };
  const sortFields={id:'desc',week:'desc',route:'asc',date:'desc',modules:'desc',parts:'desc',worker:'asc'};
  function resetSort(){sortKey='id';sortDirection='desc';}
  function sortBy(key){
    if(!Object.hasOwn(sortFields,key))return false;
    sortDirection=sortKey===key?(sortDirection==='asc'?'desc':'asc'):sortFields[key];
    sortKey=key;return true;
  }
  const collator=new Intl.Collator('pl',{numeric:true,sensitivity:'base'});
  const byNumber=(a,b)=>collator.compare(number(b),number(a));
  function compareDocs(a,b){
    const value=d=>sortKey==='modules'?d.modules.length:sortKey==='parts'?d.parts.length:
      sortKey==='date'?(d.date?d.date+' '+d.time:''):sortKey==='week'?Number(d.week||0):String(d[sortKey]??'');
    const x=value(a),y=value(b);
    if(sortKey==='date'&&Boolean(x)!==Boolean(y))return x?-1:1;
    const comparison=typeof x==='number'?x-y:collator.compare(x,y);
    return comparison*(sortDirection==='asc'?1:-1)||byNumber(a,b);
  }
  function sortHeader(key,label){
    const active=sortKey===key,next=active?(sortDirection==='asc'?'desc':'asc'):sortFields[key];
    const hint='Sortuj: '+label+' — '+(next==='asc'?'rosnąco':'malejąco');
    return '<th'+(active?' aria-sort="'+(sortDirection==='asc'?'ascending':'descending')+'"':'')+'><button type="button" class="bel-doc-sort'+(active?' is-active':'')+'" data-bel-doc-sort="'+key+'" title="'+escape(hint)+'" aria-label="'+escape(hint)+'"><span>'+escape(label)+'</span><svg class="office-column-sort-icon" viewBox="0 0 12 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path class="'+(active&&sortDirection==='asc'?'is-active':'')+'" d="M2.5 6 6 2.5 9.5 6"/><path class="'+(active&&sortDirection==='desc'?'is-active':'')+'" d="M2.5 10 6 13.5 9.5 10"/></svg></button></th>';
  }
  function render(view,search,expanded,editable=false){
    const direction=view==='wz'?'WZ':'PZ';
    const documents=activeDocs().filter(d=>d.direction===direction);
    const list=documents
      .filter(d=>matches(d,String(search||'').trim().toLocaleLowerCase('pl')))
      .sort(compareDocs);
    const rows=list.map(doc=>{
      const isExpanded=expanded===doc.id;
      const comment=doc.comment&&doc.comment!=='-'
        ?'<span class="belleville-doc-comment-mark" title="Dodatkowe informacje">✎</span>':'';
      return '<tr class="belleville-doc-main-row">'+
        '<td><strong>'+escape(number(doc))+'</strong>'+comment+'</td>'+
        '<td>'+doc.week+'</td>'+
        '<td>'+escape(doc.route)+'</td>'+
        '<td><div class="belleville-doc-datetime">'+
          '<span class="belleville-doc-date">'+formatDate(doc)+'</span>'+
          '<span class="belleville-doc-time">'+escape(doc.time)+'</span>'+
          '</div></td>'+
        '<td class="num">'+doc.modules.length+' szt.</td>'+
        '<td class="num">'+doc.parts.length+' poz.</td>'+
        '<td>'+escape(doc.worker)+'</td>'+
        '<td><button type="button" class="belleville-doc-toggle" aria-expanded="'+
          String(isExpanded)+'" data-belleville-demo-toggle="'+escape(doc.id)+'">'+
          (isExpanded?'Zwiń':'Szczegóły')+
          '<svg class="belleville-doc-chevron" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+
            '<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'+
          '</svg></button></td>'+
        (doc.direction==='WZ'
          ?'<td class="belleville-doc-cmr-cell"><button type="button" class="belleville-doc-action belleville-doc-cmr-action" '+
            'data-belleville-demo-cmr="'+escape(doc.id)+'" aria-label="Drukuj CMR dla '+escape(number(doc))+'">CMR</button></td>'
          :'')+
        '<td class="belleville-doc-print-cell"><button type="button" class="belleville-doc-action" '+
          'data-belleville-demo-direct-print="'+escape(doc.id)+'" aria-label="Drukuj '+escape(number(doc))+'">Drukuj</button></td></tr>'+
        (isExpanded?'<tr class="belleville-doc-expansion"><td colspan="'+
          (doc.direction==='WZ'?'10':'9')+'">' +details(doc,editable)+'</td></tr>':'');
    }).join('')||'<tr><td class="belleville-doc-no-results" colspan="'+(direction==='WZ'?'10':'9')+'">Brak dokumentów.</td></tr>';
    return {
      html:'<div class="belleville-doc-demo">'+
        '<div class="belleville-doc-table-scroll">'+
        '<table class="table belleville-doc-table"><thead><tr>'+
        sortHeader('id','Numer '+direction)+sortHeader('week','Tydz.')+sortHeader('route','Trasa')+
        sortHeader('date','Data i godzina')+sortHeader('modules','Moduły')+sortHeader('parts','Części')+
        sortHeader('worker',direction==='PZ'?'Przyjął':'Wydał')+'<th></th><th></th>'+
        (direction==='WZ'?'<th></th>':'')+
        '</tr></thead><tbody>'+rows+'</tbody></table></div></div>',
      shown:list.length,total:documents.length
    };
  }
  // Printable Belleville document prototype; mock data only, with the same
  // grouping and original receipt-condition status used by Office PZ/WZ.
  function printHtml(id){
    const doc=byId(id);
    if(!doc)return null;
    const incoming=doc.direction==='PZ';
    const groups=groupModules(doc.modules);
    const field=(label,value)=>'<div class="doc-print-field"><span>'+escape(label)+
      '</span><strong>'+escape(value||'—')+'</strong></div>';
    const signature=(title,person)=>'<div class="doc-print-signature">'+
      '<div class="doc-print-sign-line"></div><strong>'+escape(title)+'</strong>'+
      '<span>'+escape(person)+'</span></div>';
    const moduleLines=groups.map(group=>{
      const serials='<div class="belleville-demo-print-serials">'+group.serials.map(serial=>
        '<span class="'+(group.status==='NOK'?'belleville-demo-print-nok-serial':'')+
        '">'+escape(serial)+'</span>').join('')+'</div>';
      return '<tr><td><strong>'+escape(group.type)+'</strong> '+
        '<span class="belleville-demo-print-status '+(group.status==='NOK'?'nok':group.status==='OK'?'ok':'unknown')+
        '">'+escape(group.status)+'</span></td>'+
        '<td class="doc-print-qty">'+group.serials.length+'</td>'+
        '<td>'+serials+'</td></tr>';
    }).join('')||'<tr><td colspan="3">Brak modułów</td></tr>';
    const partLines=doc.parts.map(item=>
      '<tr><td>'+escape(item.sap||'—')+'</td><td>'+escape(item.name)+'</td>'+
      '<td class="doc-print-qty">'+escape(item.qty)+'</td></tr>'
    ).join('')||'<tr><td colspan="3">Brak części</td></tr>';
    const ok=doc.modules.filter(item=>item.status==='OK').length;
    const nok=doc.modules.filter(item=>item.status==='NOK').length;
    const unknown=doc.modules.length-ok-nok;
    return {direction:doc.direction,localImport:!!doc.localImport,html:
      '<div class="belleville-demo-print">'+
        (doc.test?'<p style="font-weight:bold;text-align:center">TEST — DANE FIKCYJNE — NIE JEST DOKUMENTEM MAGAZYNOWYM</p>':'')+
        '<div class="doc-print-letterhead">'+
          '<div class="doc-print-brand"><img class="belleville-demo-print-logo" src="./gpbs-logo-print.svg?v=1" alt="Logo GPBS"></div>'+
          '<div class="belleville-demo-print-heading">'+
            '<h2>'+(incoming?'POTWIERDZENIE PRZYJĘCIA':'WYDANIE ZEWNĘTRZNE')+'</h2>'+
            '<strong class="belleville-demo-print-number">'+escape(number(doc))+'</strong>'+
          '</div>'+
        '</div>'+
        '<div class="doc-print-fields">'+
          field('Trasa',doc.route)+
          field('Tydzień',doc.week)+
          field('Data',formatDate(doc))+
          field(incoming?'Przyjął':'Wydał',doc.worker)+
          field('Przewoźnik',doc.carrier)+
          field('Kierowca',doc.driver)+
          field('Samochód',doc.truck)+
          field('Przyczepa / naczepa',doc.trailer)+
        '</div>'+
        '<section class="belleville-demo-print-section">'+
          '<div class="doc-print-section-title">Moduły — '+doc.modules.length+' szt.'+
            (doc.modules.length?' <small>OK: '+ok+' · NOK: '+nok+(unknown?' · Nieustalony: '+unknown:'')+'</small>':'')+
          '</div>'+
          '<table class="doc-print-parts belleville-demo-print-modules">'+
            '<thead><tr><th>Typ / status</th><th>Ilość</th><th>Numery seryjne</th></tr></thead>'+
            '<tbody>'+moduleLines+'</tbody>'+
          '</table>'+
        '</section>'+
        '<div class="belleville-demo-print-lower">'+
          '<section class="belleville-demo-print-section">'+
            '<div class="doc-print-section-title">Części — '+doc.parts.length+
              (doc.parts.length===1?' pozycja':' pozycji')+'</div>'+
            '<table class="doc-print-parts belleville-demo-print-parts">'+
              '<thead><tr><th>Indeks SAP</th><th>Nazwa części</th><th>Ilość (szt.)</th></tr></thead>'+
              '<tbody>'+partLines+'</tbody>'+
            '</table>'+
          '</section>'+
        '</div>'+
        irregularities(doc,true)+
        '<div class="doc-print-bottom">'+
          '<div class="doc-print-notes"><strong>Dodatkowe informacje</strong>'+
            '<div class="belleville-demo-print-write-lines">'+
              (String(doc.comment||'').trim()?'<p class="belleville-demo-print-note-text"><span>'+escape(doc.comment)+'</span></p>':'<div></div>')+
              '<div></div><div></div><div></div>'+
            '</div></div>'+
          '<div class="doc-print-signatures">'+
            signature(incoming?'Przyjmujący — magazynier':'Wydający — magazynier',
              doc.worker)+
            signature(incoming?'Przekazujący — kierowca':'Odbierający — kierowca',
              doc.driver)+
          '</div>'+
        '</div>'+
      '</div>'
    };
  }
  window.GPBSBellevilleDocsDemo={render,printHtml,find:byId,clearLocal,setTestDocuments,resetSort,sortBy};
})();
