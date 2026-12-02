/* Office: local column sorting for PL and FR tables.
   No API calls; move original DOM nodes, preserving controls and details. */
(()=>{
'use strict';
const collator=new Intl.Collator('pl',{numeric:true,sensitivity:'base'});
const installed=new WeakSet(),metadata=new WeakMap(),preferences=new Map();
const ownTables=root=>Array.from(root.querySelectorAll('table'));
const normalize=value=>String(value??'').replace(/[\u00a0\u202f]/g,' ').replace(/[\u2212]/g,'-').replace(/\s+/g,' ').trim();
const missing=value=>!value||/^(?:[-—–]+(?:\s*\/\s*[-—–]+)?|brak powiązania|brak danych|nie drukowano)$/i.test(value);
function sortValue(raw,label=''){
  const value=normalize(raw);
  if(missing(value)||/^—\s+nie drukowano/i.test(value))return {type:0,value:0};
  const date=value.match(/(?:^|[\s✓])(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?(?:\b|$)/);
  const local=value.match(/(?:^|[\s✓])(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:\b|$)/);
  if(date||local){
    const [y,m,d]=date?[date[1],date[2],date[3]]:[local[3],local[2],local[1]],a=date||local;
    return {type:1,value:Date.UTC(+y,+m-1,+d,+(a[4]||0),+(a[5]||0),+(a[6]||0))};
  }
  // Numbers with Polish grouping, signed differences and optional unit/confirmation note.
  const number=value.match(/^([+-]?(?:\d{1,3}(?: \d{3})+|\d+)(?:[,.]\d+)?)(?:\s*(?:szt\.?|poz\.?|kg|m²|%|\(\d[\d ]*\)))?$/i);
  if(number&&!/^(?:indeks|numer seryjny|s\/n|trasa\b)/i.test(label)){
    const n=Number(number[1].replace(/ /g,'').replace(',','.'));
    if(Number.isFinite(n))return {type:1,value:n};
  }
  return {type:2,value};
}
function compare(a,b,direction){
  if(!a.type||!b.type)return a.type? -1:b.type?1:0; // unknown always last
  const factor=direction==='asc'?1:-1;
  if(a.type===1&&b.type===1)return (a.value-b.value)*factor;
  if(a.type!==b.type)return (a.type-b.type)*factor;
  return collator.compare(String(a.value),String(b.value))*factor;
}
function cellText(cell,label){
  if(!cell)return '';
  if(cell.dataset.sortValue!==undefined)return cell.dataset.sortValue;
  const input=cell.querySelector('input:not([type=hidden]),select');
  if(input)return input.type==='checkbox'?(input.checked?'1':'0'):input.value;
  if(cell.matches('.fr-mov-date'))return [cell.querySelector('strong')?.textContent,cell.querySelector('small')?.textContent].filter(Boolean).join(' ');
  if(cell.matches('.fr-mov-week')){
    const week=normalize(cell.textContent).match(/^(\d+)\s*\/\s*(\d{4})$/);
    if(week)return String(+week[2]*100+ +week[1]);
  }
  if(cell.querySelector('.fr-mov-team-button'))return cell.querySelector('.fr-mov-team-button').textContent;
  if(cell.matches('.label-action-cell'))return cell.querySelector('.label-remove')?'1':cell.querySelector('.label-add')?'0':'';
  if(cell.matches('.fr-matrix-number.is-empty'))return '0';
  if(cell.matches('.aggregate-modules-table .num')){
    const parts=normalize(cell.textContent).split('/').map(x=>x.trim());
    if(parts.length===2&&parts.every(x=>/^\d+$/.test(x)))return String(+parts[0]+ +parts[1]);
  }
  const primary=cell.querySelector('.vehicle-current-compact strong,.belle-serial-receipt,.fr-paris-serial-number,.vehicle-report-part-label,.doc-party-name,.pl-route-status-badge,.balance-difference-value');
  if(primary)return primary.textContent;
  if(cell.matches('.pl-balance-in-route'))return cell.querySelector('span')?.firstChild?.textContent||cell.textContent;
  if(cell.matches('.bovis-percent-cell'))return cell.querySelector('.bovis-used-pct')?.textContent||cell.textContent;
  // Some table cells include an edit button or a secondary badge. Retain the row's data,
  // not labels belonging to interactive controls.
  const clone=cell.cloneNode(true);
  clone.querySelectorAll('button:not(.row-link),svg,.bel-manual-star,.pl-route-presentation-star,.pl-route-row-indicators,.belleville-doc-comment-mark,.pl-balance-pending').forEach(node=>node.remove());
  const text=clone.textContent;
  if(/^(?:tydz\.?|tydzień)$/i.test(label)){
    const year=cell.title.match(/Rok tygodnia ISO:\s*(\d{4})/);
    if(year&&/^\d+$/.test(normalize(text)))return String(+year[1]*100+Number(text));
  }
  return text;
}
function headers(table){
  const grid=[],out=[];
  for(const [ri,row] of Array.from(table.tHead?.rows||[]).entries()){
    grid[ri]??=[];
    let c=0;
    for(const th of row.cells){
      while(grid[ri][c])c++;
      const span=th.colSpan||1,rs=th.rowSpan||1;
      for(let y=ri;y<ri+rs;y++){
        grid[y]??=[];
        for(let x=c;x<c+span;x++)grid[y][x]=true;
      }
      out.push({th,index:c,span});
      c+=span;
    }
  }
  return {columns:Math.max(0,...grid.map(r=>r.length)),items:out};
}
function cellAt(row,index){
  let col=0;
  for(const cell of row.cells){
    const next=col+(cell.colSpan||1);
    if(index>=col&&index<next)return cell;
    col=next;
  }
  return null;
}
function rowKind(row,columns){
  if(row.matches('.module-grand-total,.bovis-total-row,.module-group-row,.pl-route-detail-location-heading,.total-row,.summary-total-row')||row.querySelector('th[scope=rowgroup]'))return 'anchor';
  if(row.matches('.receipt-expansion-row,.inventory-summary-row,.fr-mov-expansion,.belleville-doc-expansion,.bel-service-expanded-row,.vehicle-report-movement-row'))return 'detail';
  const cells=Array.from(row.cells);
  if(cells.length===1&&cells[0].colSpan>1){
    if(cells[0].querySelector('table')&&!cells[0].querySelector('th[scope=rowgroup]'))return 'detail';
    return 'anchor';
  }
  if(cells.some(c=>c.rowSpan>1)||cells.reduce((n,c)=>n+c.colSpan,0)!==columns)return 'anchor';
  return 'row';
}
function sortBody(body,columns,index,label,direction){
  const rows=Array.from(body.rows);
  // A vertically merged data cell would be corrupted by row moves.
  if(rows.some(r=>Array.from(r.cells).some(c=>c.rowSpan>1)))return;
  const output=[],block=[];
  function flush(){
    block.sort((a,b)=>compare(a.key,b.key,direction)||a.original-b.original);
    for(const entry of block)output.push(...entry.rows);
    block.length=0;
  }
  rows.forEach((row,i)=>{
    const kind=rowKind(row,columns);
    if(kind==='row'){
      block.push({key:sortValue(cellText(cellAt(row,index),label),label),rows:[row],original:i});
    }else if(kind==='detail'&&block.length){
      block[block.length-1].rows.push(row);
    }else{flush();output.push(row);}
  });
  flush();
  if(output.some((r,i)=>r!==rows[i]))body.append(...output);
}
const isSerial=table=>table.matches('.belleville-serial-grid,.fr-paris-serial-table');
function sortSerial(table,index,label,direction){
  for(const body of table.tBodies){
    const rows=Array.from(body.rows);
    const cells=rows.map(r=>cellAt(r,index));
    if(cells.some(c=>!c||c.colSpan!==1||c.rowSpan!==1))continue;
    const ordered=cells.map((cell,i)=>({cell,i,key:sortValue(cellText(cell,label),'Numer seryjny')}))
      .sort((a,b)=>compare(a.key,b.key,direction)||a.i-b.i).map(e=>e.cell);
    if(ordered.every((c,i)=>c===cells[i]))continue;
    // Serial columns are independent lists, not records of the same machine.
    const markers=cells.map(c=>{const p=document.createComment('sort');c.before(p);return p;});
    markers.forEach((m,i)=>m.replaceWith(ordered[i]));
  }
}
function pairTables(table){
  const pair=table.closest('.vehicle-preview-split-table');
  if(!pair||!table.matches('.vehicle-split-fixed-table,.vehicle-split-history-table'))return [table];
  return Array.from(pair.querySelectorAll('table.vehicle-split-fixed-table,table.vehicle-split-history-table'));
}
function sortPair(tables,source,index,label,direction){
  const body=source.tBodies[0];
  if(!body)return false;
  const sourceRows=Array.from(body.rows);
  const rows=tables.map(t=>Array.from(t.tBodies[0]?.rows||[]));
  if(rows.some(list=>list.length!==sourceRows.length)||rows.some(list=>list.some(r=>Array.from(r.cells).some(c=>c.rowSpan!==1||c.colSpan!==1))))return false;
  const order=sourceRows.map((r,i)=>({i,key:sortValue(cellText(cellAt(r,index),label),label)}))
    .sort((a,b)=>compare(a.key,b.key,direction)||a.i-b.i).map(e=>e.i);
  tables.forEach((t,i)=>{if(order.some((n,j)=>n!==j))t.tBodies[0].append(...order.map(n=>rows[i][n]));});
  return true;
}
function svg(){
  const ns='http://www.w3.org/2000/svg',el=document.createElementNS(ns,'svg');
  for(const [k,v] of Object.entries({viewBox:'0 0 12 16','aria-hidden':'true',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round',focusable:'false'}))el.setAttribute(k,v);
  el.setAttribute('class','office-column-sort-icon');
  for(const [cls,d] of [['up','M2.5 6 6 2.5 9.5 6'],['down','M2.5 10 6 13.5 9.5 10']]){
    const path=document.createElementNS(ns,'path');path.setAttribute('class','office-sort-'+cls);path.setAttribute('d',d);el.append(path);
  }
  return el;
}
function labelOf(node){return normalize(node.textContent);}
function makeButton(th,index,label,host=th,iconOnly=false){
  const button=document.createElement('button');button.type='button';button.className='office-column-sort'+(iconOnly?' is-icon-only':'');
  button.dataset.officeSortColumn=String(index);button.dataset.officeSortLabel=label;
  button.title='Sortuj: '+label;button.setAttribute('aria-label','Sortuj: '+label);
  if(!iconOnly){
    const caption=document.createElement('span');caption.className='office-column-sort-label';
    while(host.firstChild)caption.append(host.firstChild);
    button.append(caption);
  }
  button.append(svg());host.append(button);
  return button;
}
function tableKey(table,info){
  const context=window.GPBSOfficeSortScope?.()||'office';
  const pair=table.matches('.vehicle-split-fixed-table,.vehicle-split-history-table')?table.closest('.vehicle-preview-split-table'):null;
  const root=table.closest('[id]')?.id||'';
  const group=table.closest('.pl-route-history-group,.belleville-serial-group');
  const groupLabel=normalize(group?.querySelector('.pl-route-history-toggle,.belleville-serial-group-heading')?.textContent);
  const signature=info.items.map(h=>labelOf(h.th)).join('|');
  return [context,root,pair?'vehicle-split':table.className,groupLabel,pair?'':signature].join('::');
}
function updateButtons(tables,active,direction,independent=false){
  for(const table of tables){
    const buttons=metadata.get(table)?.buttons||[];
    for(const button of buttons){
      if(independent&&button!==active)continue;
      const isActive=button===active;
      const th=button.closest('th');
      button.dataset.direction=isActive?direction:'';
      button.setAttribute('aria-label','Sortuj: '+button.dataset.officeSortLabel+' — '+(isActive&&direction==='asc'?'malejąco':'rosnąco'));
      button.querySelector('.office-sort-up')?.classList.toggle('is-active',isActive&&direction==='asc');
      button.querySelector('.office-sort-down')?.classList.toggle('is-active',isActive&&direction==='desc');
      if(th&&th.colSpan===1)th.setAttribute('aria-sort',isActive?(direction==='asc'?'ascending':'descending'):'none');
    }
  }
}
function perform(table,button,direction,remember=true){
  const meta=metadata.get(table);
  if(!meta)return;
  const index=Number(button.dataset.officeSortColumn),label=button.dataset.officeSortLabel;
  const tables=pairTables(table),serial=isSerial(table);
  if(tables.length>1){
    if(!sortPair(tables,table,index,label,direction))return;
  }else if(serial)sortSerial(table,index,label,direction);
  else for(const body of table.tBodies)sortBody(body,meta.columns,index,label,direction);
  updateButtons(tables,button,direction,serial);
  if(remember){
    const previous=serial?(preferences.get(meta.key)||[]):[];
    preferences.set(meta.key,[...previous.filter(x=>x.index!==index),{index,label,direction,side:table.matches('.vehicle-split-history-table')?'right':'left'}]);
    if(preferences.size>160)preferences.delete(preferences.keys().next().value);
  }
}
function init(table){
  if(installed.has(table)||!table.isConnected||!table.tHead||!table.tBodies.length)return;
  // Print sheets and unlike-unit dashboard measurements are not sortable records.
  if(table.closest('#docPrintModal,.doc-print-sheet,[data-no-sort]')||table.matches('.doc-print-parts,.bovis-warehouses-table'))return;
  // Existing real route and Belleville document sorters keep their data-aware comparison.
  if(table.tHead.querySelector('[data-pl-route-sort],[data-bel-doc-sort]'))return;
  installed.add(table);
  const info=headers(table),key=tableKey(table,info),buttons=[];
  metadata.set(table,{key,columns:info.columns,buttons});
  for(const {th,index,span} of info.items){
    const label=labelOf(th);
    if(!label||/^(?:akcje|działania|szczegóły|drukuj|edytuj)$/i.test(label)||th.scope==='rowgroup')continue;
    if(span>1){
      // Vehicle newest audit has two real columns under a clickable audit title.
      const sub=th.querySelector('.vehicle-split-subhead');
      if(sub&&sub.children.length===span){
        Array.from(sub.children).forEach((host,i)=>buttons.push(makeButton(th,index+i,labelOf(host),host)));
      }
      continue;
    }
    const interactive=th.querySelector('button,a,input,select');
    if(interactive&&!table.matches('.vehicle-split-history-table'))continue;
    buttons.push(makeButton(th,index,label,th,Boolean(interactive)));
  }
  const saved=preferences.get(key);
  if(!saved)return;
  const tables=pairTables(table);
  if(tables.length>1){
    if(tables.some(t=>!metadata.has(t)))return;
    const pref=saved[0];
    const target=tables.find(t=>t.matches('.vehicle-split-history-table')===(pref.side==='right'));
    const button=metadata.get(target)?.buttons.find(b=>+b.dataset.officeSortColumn===pref.index&&b.dataset.officeSortLabel===pref.label);
    if(button)perform(target,button,pref.direction,false);
  }else for(const pref of saved){
    const button=buttons.find(b=>+b.dataset.officeSortColumn===pref.index&&b.dataset.officeSortLabel===pref.label);
    if(button)perform(table,button,pref.direction,false);
  }
}
document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-office-sort-column]');
  if(!button)return;
  event.preventDefault();event.stopPropagation();
  const table=button.closest('table');
  if(table)perform(table,button,button.dataset.direction==='asc'?'desc':'asc');
},true);
// Tables are dynamically rendered by each Office tab; only examine added tables.
const scan=root=>{if(root.nodeType!==1)return;if(root.matches('table'))init(root);for(const table of ownTables(root))init(table);};
const observer=new MutationObserver(records=>{
  for(const record of records){
    for(const node of record.addedNodes)scan(node);
    if(record.target.nodeType===1){
      const table=record.target.closest('table');
      if(table&&!installed.has(table))init(table);
    }
  }
});
observer.observe(document.body,{childList:true,subtree:true});
scan(document.body);
})();