// Production Belleville ledger. Separate from acceptance-test records.
import {belleSerialMissingMessage} from '../js/belleville-serial-match.js';
import {applyDocumentEdit} from './belleville-document-edit.js';
import {applyDocumentCancel} from './belleville-document-cancel.js';
export const ledgerKey=s=>String(s||'').trim().replace(/\s+/g,' ').toUpperCase();
// Older events used GPBS warehouse indices as a fallback in the SAP field.
// Suppress known internal formats on projection only; never rewrite event history.
export function documentSap(value){
 const sap=String(value??'').trim();
 return !sap||/^(?:TEST|[-—–])$/i.test(sap)||/^MG(?:[\s-]*FR[\s-]*\d|[\s-]*\d)/i.test(sap)?'':sap;
}
const partForDocument=p=>({...p,sap:documentSap(p.sap)});
export function describeDiscrepancy(x){
 if(x.kind==='PART')return x.name+(documentSap(x.sap)?' ('+documentSap(x.sap)+')':'')+': stan przed wydaniem '+x.stockBefore+' szt., wydano '+x.issued+' szt., brak '+x.shortage+' szt.';
 return (x.serial||'')+' ('+(x.type||'')+'): '+(x.reason||'Rozbieżność modułu');
}
export function eventWarnings(projection,seq){
 const n=String(seq).padStart(4,'0');
 return [...projection.documents,...projection.visits].filter(d=>['PZ-'+n,'WZ-'+n,'ZE-'+n].includes(d.id)).flatMap(d=>(d.discrepancies||[]).map(x=>({...x,documentId:d.id,message:describeDiscrepancy(x)})));
}
// Legacy ledger events have Paris-local dates/times, sometimes only a date.
// Use the end of the recorded minute/day (latest DST interpretation), never
// guess an earlier instant that could make a previous repair look current.
const parisMinute=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function eventNokBoundary(e,row){
 if(e.kind==='OPENING_MODULES'&&row.request_id==='OPENING_MODULES:MagBelleville:2026-11-30')return Date.parse('2026-11-30T23:00:00Z');
 if(Number.isSafeInteger(e.recordedAt)&&e.recordedAt>0)return e.recordedAt;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(e.date||''))return null;
 const timed=/^\d{2}:\d{2}$/.test(e.time||'');
 const day=Date.parse(e.date+'T00:00:00Z');
 if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==e.date)return null;
 const date=timed?e.date:new Date(day+86400000).toISOString().slice(0,10);
 const time=timed?e.time:'00:00';
 const target=date+' '+time,utc=Date.parse(date+'T'+time+':00Z');
 if(!Number.isFinite(utc))return null;
 const matches=[60,120].map(offset=>utc-offset*60000).filter(ms=>parisMinute.format(ms).replace(',','')===target);
 return matches.length?Math.max(...matches)+(timed?60000:0):null;
}
// Date-only service receipts take effect at the end of that Paris day.
// Keep the real NOK boundary separately in the ledger for stale repair protection.
export function receiptDayEnd(date){
 const next=eventNokBoundary({kind:'VISIT',date},{});
 return next===null?null:next-1;
}
export function projectBelleville(rows,{statusChangesDay=null}={}){
 const statusChanges=[];
 let priorTypeIds={},pzNumber=0,wzNumber=0,nokBoundary=null;
 function sameType(a,b){
  const aId=a.typeId||priorTypeIds[a.serial],bId=b.typeId;
  return aId&&bId?aId===bId:a.type===b.type;
 }
 const modules=new Map(),parts=new Map(),documents=[],visits=[],inventories=[],labels=new Map();
 const documentSources=new Map(),moduleTouched=new Map(),partTouched=new Map();let inventorySeq=0;
 const stockLabel=m=>({...m,id:'STOCK:'+m.serial,date:m.receiptDate||'',route:m.receiptRoute||'',pending:false});
 function part(p,sign,touch){
  const before=parts.get(p.key)||{key:p.key,name:p.name,sap:p.sap,quantity:0};
  const quantity=before.quantity+sign*p.qty;
  if(!Number.isSafeInteger(quantity))throw Error('Ilość przekracza dozwolony zakres.');
  parts.set(p.key,{...before,quantity:Math.max(0,quantity)});partTouched.set(p.key,touch);
  if(quantity<0)return {kind:'PART',key:p.key,name:p.name,sap:documentSap(p.sap),stockBefore:before.quantity,issued:p.qty,shortage:-quantity,reason:'Wydanie powyżej stanu'};
 }
 function mod(m,dir,receipt=null){
  const old=modules.get(m.serial);
  if(dir==='PZ'){
   if(old)return {kind:'MODULE',serial:m.serial,type:m.type,status:m.status,reason:'Przyjęcie numeru już znajdującego się na stanie (stan nie został podwojony)'};
   modules.set(m.serial,{...m,receiptDate:receipt?.receiptDate||null,receiptRoute:receipt?.receiptRoute||null,receiptDocumentId:receipt?.receiptDocumentId||null,manuallyAdded:receipt?.manuallyAdded===true,nokSince:m.status==='NOK'?(receipt?.status==='NOK'&&Object.hasOwn(receipt,'nokSince')?receipt.nokSince:nokBoundary):null});
  }else{
   if(!old)return {serial:m.serial,type:m.type,status:m.status,reason:'Modułu nie było na stanie'};
   modules.delete(m.serial);
   if(!sameType(old,m)||old.status!==m.status)return {kind:'MODULE',serial:m.serial,type:m.type,status:m.status,reason:'Niezgodny typ lub status: w ewidencji '+old.type+' / '+old.status+', wydano '+m.type+' / '+m.status};
  }
 }
 for(const row of rows){
  const e=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
  // Compare only genuine in-stock condition changes on the requested Paris day.
  const candidate=statusChangesDay&&['MODULE_REPAIR_BATCH','MODULE_CORRECTION','DOCUMENT_EDIT','INVENTORY'].includes(e.kind);
  const recorded=candidate&&Number.isSafeInteger(e.recordedAt)&&e.recordedAt>0?parisMinute.format(e.recordedAt).replace(',',''):null;
  const changeDate=recorded?recorded.slice(0,10):e.date;
  const track=candidate&&changeDate===statusChangesDay;
  const beforeStatus=track?new Map(modules):null;
  priorTypeIds=e.priorTypeIds||{};
  nokBoundary=['OPENING_MODULES','VISIT','INVENTORY','MODULE_CORRECTION'].includes(e.kind)?eventNokBoundary(e,row):null;
  const no=String(row.seq).padStart(4,'0'),meta={date:e.date,time:e.time,week:e.week,worker:e.worker,test:false};
  if(e.kind==='OPENING_MODULES'){
   if(modules.size||documents.length||visits.length||inventories.length||parts.size||labels.size)throw Error('Stan początkowy musi być pierwszym zapisem Belleville.');
   for(const m of e.rows){
    if(modules.has(m.serial))throw Error('Powtórzony numer seryjny w stanie początkowym.');
    mod(m,'PZ');moduleTouched.set(m.serial,row.seq);
   }
  }else if(e.kind==='OPENING_PARTS'){
   if(parts.size||documents.length||visits.length||inventories.length)throw Error('Stan początkowy części wymaga niezmienionej ewidencji części.');
   for(const p of e.rows){
    if(parts.has(p.key)||!(p.qty===null||Number.isSafeInteger(p.qty)&&p.qty>=0))throw Error('Nieprawidłowy stan początkowy części.');
    parts.set(p.key,{key:p.key,name:p.name,sap:p.sap,quantity:p.qty});
   }
  }else if(e.kind==='HISTORY_PZ'||e.kind==='HISTORY_WZ'){
   for(const doc of e.documents){
    if(doc.direction!==(e.kind==='HISTORY_PZ'?'PZ':'WZ')||documents.some(d=>d.id===doc.id))throw Error('Powtórzony lub nieprawidłowy dokument historyczny.');
    if(doc.direction==='WZ')wzNumber=Math.max(wzNumber,Number(doc.id.slice(3))||0);
    if(doc.direction==='PZ')pzNumber=Math.max(pzNumber,Number(doc.id.slice(3))||0);
    documents.push({...doc,test:false,historical:true});
   }
  }else if(e.kind==='HISTORY_ZE'){
   for(const visit of e.visits){
    if(!/^ZE-\d{4}$/.test(visit.id)||visits.some(v=>v.id===visit.id))throw Error('Powtórzony lub nieprawidłowy dokument historyczny ZE.');
    visits.push({...visit,test:false,historical:true});
   }
  }else if(e.kind==='VISIT'){
   for(const direction of ['PZ','WZ']){
    const op=e.operations[direction];if(!op.modules.length&&!op.parts.length)continue;
    // A date-only PZ never backdates the WZ or the immutable visit timestamp.
    const dated=direction==='PZ'&&op.receiptDate;
    const docMeta=dated?{...meta,date:op.receiptDate,week:op.receiptWeek,time:'',recordedAt:e.recordedAt}:meta;
    const discrepancies=[],lineSources=[],partSources=new Map(),documentId=direction+'-'+no;
    for(const m of op.modules){
     const previous=direction==='WZ'?modules.get(m.serial):null,oldLabel=direction==='WZ'?labels.get(m.serial):null;
     const issue=mod(m,direction,direction==='PZ'?{receiptDate:docMeta.date,receiptRoute:e.route,receiptDocumentId:'PZ-'+no}:null);
     if(issue){
      const suggestion=direction==='WZ'&&Array.isArray(e.wzSerialSuggestions)?e.wzSerialSuggestions.find(x=>x.serial===m.serial):null;
      if(suggestion&&issue.reason==='Modułu nie było na stanie'){
       issue.kind='MODULE';
       issue.reason=belleSerialMissingMessage(m.serial,suggestion.candidates)+(suggestion.more?' Istnieją również inne podobne numery.':'');
      }
      discrepancies.push(issue);
     }
     if(direction==='PZ'&&!issue)labels.set(m.serial,{...m,id:'PZ-'+no+':'+m.serial,date:docMeta.date,route:e.route,pending:true});
     if(direction==='WZ')labels.delete(m.serial);
     lineSources.push({lastSeq:row.seq,accepted:!issue,stock:previous?{...previous}:null,label:oldLabel?{...oldLabel}:null});
     moduleTouched.set(m.serial,row.seq);
    }
    for(const p of op.parts){
     if(!partSources.has(p.key))partSources.set(p.key,{key:p.key,before:parts.has(p.key)?{...parts.get(p.key)}:null});
     const issue=part(p,direction==='PZ'?1:-1,documentId);if(issue)discrepancies.push(issue);
     partSources.get(p.key).after={...parts.get(p.key)};
    }
    documents.push({...docMeta,id:direction+'-'+no,number:direction+'-'+String(direction==='WZ'?++wzNumber:++pzNumber).padStart(4,'0'),direction,visit:'BEL-'+no,route:e.route,carrier:e.carrier,driver:e.driver,truck:e.plate,trailer:e.trailer,comment:String(op.comment??''),loadingPlanId:e.loadingPlanId,modules:op.modules,parts:op.parts.map(partForDocument),discrepancies,discrepancyComment:null});
    documentSources.set(documentId,{seq:row.seq,lines:lineSources,parts:[...partSources.values()]});
   }
  }else if(e.kind==='SUPPLY'){
   const grouped=new Map(),discrepancies=[];
   for(const p of e.lines.filter(x=>x.direction==='PZ'))part(p,1,row.seq);
   for(const p of e.lines.filter(x=>x.direction==='WZ')){const issue=part(p,-1,row.seq);if(issue)discrepancies.push(issue);}
   for(const p of e.lines){
    const l=grouped.get(p.key)||{sap:documentSap(p.sap),name:p.name,received:0,issued:0};
    l[p.direction==='PZ'?'received':'issued']+=p.qty;grouped.set(p.key,l);
   }
   visits.push({...meta,id:'ZE-'+no,crew:e.team,warehouse:'Belleville',note:'',lines:[...grouped.values()],discrepancies,discrepancyComment:null});
   }else if(e.kind==='DOCUMENT_EDIT'){
   const doc=documents.find(d=>d.id===e.documentId);
   applyDocumentEdit({doc,e,seq:row.seq,modules,labels,sources:documentSources,touched:moduleTouched,inventorySeq,sameType});
   }else if(e.kind==='DOCUMENT_CANCEL'){
   const index=documents.findIndex(d=>d.id===e.documentId),doc=documents[index];
   applyDocumentCancel({doc,e,seq:row.seq,modules,parts,labels,sources:documentSources,moduleTouched,partTouched,inventorySeq,sameType});
   documents.splice(index,1);
   documentSources.delete(e.documentId);
   }else if(e.kind==='COMMENT'){
   const doc=[...documents,...visits].find(d=>d.id===e.documentId&&d.discrepancies?.length);
   if(!doc||doc.discrepancyComment)throw Error('Brak nierozliczonego ostrzeżenia.');
   doc.discrepancyComment={text:e.text,worker:e.worker,date:e.date,time:e.time};
   // PZ, WZ and ZE keep ordinary comments separate from structured
   // discrepancies and explanations, including previously saved events.
  }else if(e.kind==='LABELS'){
   for(const id of e.ids){
    let label=[...labels.values()].find(x=>x.id===id);
    if(!label&&e.pending===true&&id.startsWith('STOCK:')){
     const m=modules.get(id.slice(6));
     if(m&&!labels.has(m.serial)){label=stockLabel(m);labels.set(m.serial,label);}
    }
    if(!label)throw Error('Moduł nie znajduje się w ewidencji etykiet.');
    label.pending=e.pending;
   }
  }else if(e.kind==='MODULE_REPAIR_BATCH'){
   // A repair is a change of state, not a receipt or issue. Preserve the
   // original serial, type and provenance; do not touch component stock.
   if(!Array.isArray(e.serials)||!e.serials.length||new Set(e.serials).size!==e.serials.length)throw Error('Nieprawidłowa lista napraw.');
   for(const serial of e.serials){
    const current=modules.get(serial);
    if(!current||current.status!=='NOK')throw Error('Moduł nie znajduje się na stanie NOK: '+serial);
    const repaired={...current,status:'OK',nokSince:null};
    modules.set(serial,repaired);moduleTouched.set(serial,row.seq);
    const label=labels.get(serial);
    if(label)labels.set(serial,{...label,...repaired,pending:true});
   }
  }else if(e.kind==='MODULE_CORRECTION'){
   const before=e.before,after=e.after;
   const current=before?modules.get(before.serial):null;
   if(before&&(!current||current.type!==before.type||current.status!==before.status||(current.typeId||null)!==(before.typeId||null)))throw Error('Moduł zmienił się od ostatniego odczytu.');
   if(after&&modules.has(after.serial)&&after.serial!==before?.serial)throw Error('Ten numer seryjny już istnieje na stanie.');
   const oldLabel=before?labels.get(before.serial):null;
   const receipt=documents.find(d=>d.id===current?.receiptDocumentId&&d.direction==='PZ');
   if(receipt){
    const description=after?[
     before.serial!==after.serial?'Zmieniono numer seryjny: '+before.serial+' → '+after.serial+'.':'',
     before.type!==after.type?'Zmieniono typ modułu '+after.serial+': '+before.type+' → '+after.type+'.':'',
     before.status!==after.status?'Zmieniono stan modułu '+after.serial+': '+before.status+' → '+after.status+'.':''
    ].filter(Boolean).join(' ')||'Korekta modułu: '+before.serial+'.':'Usunięto moduł ze stanu: '+before.serial+' ('+before.type+' / '+before.status+').';
    const comment=[description,e.comment?.trim(),[e.worker,e.date,e.time].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
    receipt.comment=[receipt.comment,comment].filter(Boolean).join('\n\n');
   }
   if(before){modules.delete(before.serial);labels.delete(before.serial);moduleTouched.set(before.serial,row.seq);}
   if(after){
    moduleTouched.set(after.serial,row.seq);
    modules.set(after.serial,{...after,receiptDate:current?.receiptDate||null,receiptRoute:current?.receiptRoute||null,receiptDocumentId:current?.receiptDocumentId||null,manuallyAdded:e.action==='ADD'||current?.manuallyAdded===true,nokSince:after.status==='NOK'?(current?.status==='NOK'&&before?.serial===after.serial?current.nokSince:nokBoundary):null});
    if(oldLabel)labels.set(after.serial,{...oldLabel,...after,id:oldLabel.id.startsWith('STOCK:')?'STOCK:'+after.serial:oldLabel.id,pending:true});
   }
  }else if(e.kind==='PART_CORRECTION'){
   const p=e.part,current=parts.get(p.key);
   const before=current?current.quantity:0;
   if(before!==e.before||!Number.isSafeInteger(e.after)||e.after<0)throw Error('Stan części zmienił się lub korekta jest nieprawidłowa.');
   parts.set(p.key,{...(current||p),quantity:e.after});partTouched.set(p.key,row.seq);
  }else if(e.kind==='PART_INVENTORY'){
   const differences=[];
   for(const p of e.rows){const before=parts.get(p.key)?.quantity||0;parts.set(p.key,{key:p.key,name:p.name,sap:p.sap,quantity:p.qty});partTouched.set(p.key,row.seq);differences.push({name:p.name,sap:p.sap,before,after:p.qty,difference:p.qty-before});}
   inventories.push({...meta,id:'INV-PART-'+no,kind:'PARTS',parts:differences});
  }else if(e.kind==='INVENTORY'){
   const before=new Map(modules);inventorySeq=row.seq;
   modules.clear();
   for(const m of e.rows){mod(m,'PZ',before.get(m.serial));moduleTouched.set(m.serial,row.seq);}
   for(const [serial,label] of labels){const m=modules.get(serial);if(!m)labels.delete(serial);else if(m.status!==label.status||!sameType(label,m))labels.set(serial,{...label,...m,pending:true});}
   inventories.push({...meta,id:'INV-'+no,kind:'MODULES',modules:e.rows,added:e.rows.filter(m=>!before.has(m.serial)||before.get(m.serial).status!==m.status||!sameType(before.get(m.serial),m)),removed:[...before.values()].filter(m=>!modules.has(m.serial)||modules.get(m.serial).status!==m.status||!sameType(m,modules.get(m.serial)))});
  }else throw Error('Nieznany rodzaj zapisu.');
  if(beforeStatus)for(const [serial,before] of beforeStatus){
   // A correction may also fix a mistyped serial on the same physical module.
   const correctedSerial=e.kind==='MODULE_CORRECTION'&&e.before?.serial===serial&&e.after?.serial?e.after.serial:serial;
   const after=modules.get(correctedSerial);
   if(after&&['OK','NOK'].includes(before.status)&&['OK','NOK'].includes(after.status)&&before.status!==after.status)
    statusChanges.push({id:row.seq+':'+correctedSerial,serial:correctedSerial,type:after.type,...(after.typeId?{typeId:after.typeId}:{}),from:before.status,to:after.status,date:changeDate,time:recorded?recorded.slice(11,16):e.time||'',worker:e.worker||''});
  }
 }
 // Every current module can be searched and manually queued, even if imported as opening stock.
 // Do not turn the unqueued stock candidates into pending print jobs.
 return {...(statusChangesDay?{statusChanges}:{}),documents:documents.reverse(),visits:visits.reverse(),inventories:inventories.reverse(),modules:[...modules.values()],parts:[...parts.values()],labels:[...modules.values()].map(m=>labels.get(m.serial)||stockLabel(m))};
}

// Verify the exact canonical document number against the production event, not a demo or an arbitrary client ID.
export async function bellevilleDocumentExists(db,id,direction){
 if(!['PZ','WZ'].includes(direction))return false;
 const match=new RegExp('^'+direction+'-(\\d{4,15})$').exec(id);
 if(!match)return false;
 const seq=Number(match[1]);
 if(!Number.isSafeInteger(seq)||seq<1||String(seq).padStart(4,'0')!==match[1])return false;
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='belleville_operations'").first();
 if(!table)return false;
 const row=await db.prepare('SELECT payload FROM belleville_operations WHERE seq=?').bind(seq).first();
 if(row){
  const e=JSON.parse(row.payload),op=e.operations?.[direction];
  if(e.kind==='VISIT'&&Boolean(op?.modules?.length||op?.parts?.length)){
   const canceled=await db.prepare('SELECT 1 FROM belleville_operations WHERE seq>? AND request_id=? LIMIT 1').bind(seq,'DOCUMENT_CANCEL:'+id).first();
   return !canceled;
  }
 }
 // History PZ occupies the reserved event at seq=64. The old document IDs are
 // independent of event IDs; future live numbers cannot collide with them.
 if(direction==='PZ'&&seq<=62){
  const archived=await db.prepare('SELECT payload FROM belleville_operations WHERE seq=64').first();
  if(archived){const e=JSON.parse(archived.payload);return e.kind==='HISTORY_PZ'&&e.documents.some(d=>d.id===id);}
 }
 if(direction==='WZ'&&seq<=60){
  const archived=await db.prepare('SELECT payload FROM belleville_operations WHERE request_id=?').bind('HISTORY_WZ:MagBelleville:2026-11-30').first();
  if(archived){const e=JSON.parse(archived.payload);return e.kind==='HISTORY_WZ'&&e.documents.some(d=>d.id===id);}
 }
 return false;
}

// The event ID remains immutable for CMR, comments and audit references.
// A WZ's public number is independent of corrections, labels and inventories.
export async function bellevilleWzNumber(db,id){
 if(!await bellevilleDocumentExists(db,id,'WZ'))return null;
 const seq=Number(id.slice(3));
 if(seq<=60)return id;
 const row=await db.prepare("SELECT COALESCE(MAX(CASE WHEN json_extract(payload,'$.kind')='HISTORY_WZ' THEN (SELECT MAX(CAST(substr(json_extract(j.value,'$.id'),4) AS INTEGER)) FROM json_each(payload,'$.documents') j) ELSE 0 END),0)+COALESCE(SUM(CASE WHEN json_extract(payload,'$.kind')='VISIT' AND (COALESCE(json_array_length(payload,'$.operations.WZ.modules'),0)>0 OR COALESCE(json_array_length(payload,'$.operations.WZ.parts'),0)>0) THEN 1 ELSE 0 END),0) AS n FROM belleville_operations WHERE seq<=?").bind(seq).first();
 return 'WZ-'+String(row?.n||0).padStart(4,'0');
}
