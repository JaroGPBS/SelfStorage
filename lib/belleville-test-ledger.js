// Isolated acceptance-test ledger; no production stock or documents are changed.
export const testKey=s=>String(s||'').trim().replace(/\s+/g,' ').toUpperCase();
export function projectTest(rows){
 const modules=new Map(),parts=new Map(),documents=[],visits=[],inventories=[];
 function part(p,sign){
  const before=parts.get(p.key)||{key:p.key,name:p.name,sap:p.sap,quantity:0};
  const quantity=before.quantity+sign*p.qty;
  if(!Number.isSafeInteger(quantity)||quantity<0)throw Error('Za mało części w stanie TEST: '+p.name+'. Najpierw wykonaj przyjęcie.');
  parts.set(p.key,{...before,quantity});
 }
 function mod(m,dir){
  const old=modules.get(m.serial);
  if(dir==='PZ'){
   if(old)throw Error('Moduł już jest w magazynie TEST: '+m.serial);
   modules.set(m.serial,m);
  }else{
   if(!old)return {serial:m.serial,type:m.type,status:m.status,reason:'Modułu nie było na stanie'};
   if(old.type!==m.type||old.status!==m.status)throw Error('Niezgodny typ lub stan modułu TEST: '+m.serial);
   modules.delete(m.serial);
  }
 }
 for(const row of rows){
  const e=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
  const no=String(row.seq).padStart(4,'0'),meta={date:e.date,time:e.time,week:e.week,worker:e.worker,test:true};
  if(e.kind==='VISIT'){
   for(const direction of ['PZ','WZ']){
    const op=e.operations[direction];if(!op.modules.length&&!op.parts.length)continue;
    const discrepancies=[];
    for(const m of op.modules){const issue=mod(m,direction);if(issue)discrepancies.push(issue);}
    for(const p of op.parts)part(p,direction==='PZ'?1:-1);
    documents.push({...meta,id:direction+'-TEST-'+no,direction,visit:'TEST-'+no,route:e.route,carrier:e.carrier,driver:e.driver,truck:e.plate,trailer:e.trailer,comment:'DANE TESTOWE',loadingPlanId:e.loadingPlanId,modules:op.modules,parts:op.parts,discrepancies,discrepancyComment:null});
   }
  }else if(e.kind==='SUPPLY'){
   const grouped=new Map();
   for(const p of e.lines.filter(x=>x.direction==='PZ'))part(p,1);
   for(const p of e.lines.filter(x=>x.direction==='WZ'))part(p,-1);
   for(const p of e.lines){
    const l=grouped.get(p.key)||{sap:p.sap,name:p.name,received:0,issued:0};
    l[p.direction==='PZ'?'received':'issued']+=p.qty;grouped.set(p.key,l);
   }
   visits.push({...meta,id:'ZE-TEST-'+no,crew:e.team,warehouse:'Belleville TEST',note:'DANE TESTOWE',lines:[...grouped.values()]});
   }else if(e.kind==='COMMENT'){
   const doc=documents.find(d=>d.id===e.documentId&&d.discrepancies?.length);
   if(!doc||doc.discrepancyComment)throw Error('Brak nierozliczonego ostrzeżenia.');
   doc.discrepancyComment={text:e.text,worker:e.worker,date:e.date,time:e.time};
   doc.comment='DANE TESTOWE · Wydanie spoza stanu: '+doc.discrepancies.map(x=>x.serial).join(', ')+' · Wyjaśnienie: '+e.text+' ('+e.worker+', '+e.date+' '+e.time+')';
  }else if(e.kind==='INVENTORY'){
   modules.clear();
   for(const m of e.rows)mod(m,'PZ');
   inventories.push({...meta,id:'INV-TEST-'+no,modules:e.rows});
  }else throw Error('Nieznany rodzaj zapisu TEST.');
 }
 return {documents:documents.reverse(),visits:visits.reverse(),inventories:inventories.reverse(),modules:[...modules.values()],parts:[...parts.values()]};
}
