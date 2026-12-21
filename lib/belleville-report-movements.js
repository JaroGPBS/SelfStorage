import {projectBelleville,receiptDayEnd} from "./belleville-ledger.js";
import {resolveCatalogueModule,catalogueModuleView} from "./module-catalog.js";
// Weekly report reads document movements, not current stock or repair events.
export function validMovementRange(from,to){
 const valid=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;
 return valid(from)&&valid(to)&&from<=to&&Date.parse(to)-Date.parse(from)<366*86400000;
}
export function warehouseMovements(documents,from,to,catalogue=null){
 const display=catalogue?catalogueModuleView(catalogue).display:m=>m;
 if(!validMovementRange(from,to))throw Error("Invalid movement range");
 const result=[],seen=new Set();
 for(const d of documents){
  if(d.test||!["PZ","WZ"].includes(d.direction)||typeof d.date!=="string"||d.date<from||d.date>to)continue;
  if(!Array.isArray(d.modules)||typeof d.id!=="string")throw Error("Invalid warehouse document");
  for(let i=0;i<d.modules.length;i++){
   const m=d.modules[i],key=d.id+":"+i;
   if(seen.has(key))throw Error("Duplicate document line");
   seen.add(key);
   if(!m||typeof m.serial!=="string"||!m.serial.trim()||typeof m.type!=="string"||!m.type.trim()||!["OK","NOK"].includes(m.status))throw Error("Unresolved module condition in warehouse document");
   result.push({documentId:d.id,line:i,direction:d.direction,date:d.date,serial:m.serial,type:display(m).type,status:m.status});
   if(result.length>10000)throw Error("Movement range too large");
  }
 }
 return result.sort((a,b)=>a.date.localeCompare(b.date)||a.documentId.localeCompare(b.documentId)||a.line-b.line);
}

// Physical stock, not open service cycles. Include only ledger events effective
// through the requested Paris-local calendar day; archive imports do not move stock.
export function warehouseNokTotal(rows,to,projection){
 return stockThrough(rows,to,projection).modules.filter(m=>m.status==="NOK").length;
}
export function stockThrough(rows,to,projection){
 if(!validMovementRange(to,to))throw Error("Invalid stock cutoff");
 const paris=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"});
 if(to>=paris.format(Date.now()))return projection||projectBelleville(rows);
 const cutoffRows=[];
 for(const row of rows){
  const e=typeof row.payload==="string"?JSON.parse(row.payload):row.payload;
  if(e.kind.startsWith("HISTORY_")){cutoffRows.push(row);continue;}
  if(row.request_id==="OPENING_MODULES:MagBelleville:2026-11-30"){if(to>="2026-11-30")cutoffRows.push(row);continue;}
  const date=Number.isSafeInteger(e.recordedAt)&&e.recordedAt>0?paris.format(e.recordedAt):e.date;
  if(!date&&e.kind==="OPENING_PARTS"){cutoffRows.push(row);continue;}
  if(!validMovementRange(date,date))throw Error("Unknown stock event date");
  if(date<=to)cutoffRows.push(row);
  else if(e.kind==="VISIT"&&e.operations.PZ.receiptDate<=to){
   // Replay only the receipt before the actual visit. Keep seq for document IDs.
   cutoffRows.push({...row,payload:{...e,operations:{PZ:e.operations.PZ,WZ:{modules:[],parts:[]}}}});
  }
 }
 return projectBelleville(cutoffRows);
}
// End of a completed Paris day. At the following midnight the offset is
// the same as at UTC midnight, including both DST change Sundays.
export function closingTime(to,now=Date.now()){
 if(!validMovementRange(to,to))throw Error("Invalid stock cutoff");
 const next=Date.parse(to+"T00:00:00Z")+86400000;
 const hour=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Paris",hour:"2-digit",hourCycle:"h23"}).format(next);
 const end=next-Number(hour)*3600000-1;
 if(!Number.isSafeInteger(end)||end>=now)throw Error("Stock date not closed");
 return end;
}
export function warehouseNokStock(projection,catalogue=null){
 // The service opens cycles by type name. A duplicate active name has no
 // unique service identity, so let its existing validation defer that row.
 const view=catalogue&&catalogueModuleView(catalogue);
 const counts=new Map();
 for(const t of catalogue?.types||[])if(Number(t.active))counts.set(t.name,(counts.get(t.name)||0)+1);
 const receipts=new Map((projection.documents||[]).filter(d=>d.direction==="PZ"&&d.recordedAt).map(d=>[d.id,d]));
 return projection.modules.filter(m=>m.status==="NOK").map(m=>{
  const {serial,nokSince,receiptDocumentId}=m;
  const t=view?.resolve(m);
  const type=view?((t&&Number(t.active)&&counts.get(t.name)===1)?t.name:null):m.type;
  const receipt=receipts.get(receiptDocumentId);
  const since=receipt&&receipt.recordedAt===nokSince?receiptDayEnd(receipt.date):nokSince;
  return {serial,type,nokSince:since,receiptDocumentId};
 });
}

// Same catalogue identity and ordering as the Belleville office stock view.
// Only physical stock is returned; no documents, actors, prices or parts.
export function warehouseFullStock(projection,catalogue,asOf){
 return {asOf,
  groups:catalogue.groups.map(({id,name})=>({id,name})),
  types:catalogue.types.map(({id,groupId,name,active})=>({id,groupId,name,active})),
  modules:projection.modules.map(m=>{
   const t=resolveCatalogueModule(catalogue,m);
   return {serial:m.serial,type:t?.name||m.type,status:m.status,
    typeId:t?.id||null,nokSince:m.nokSince??null};
  })};
}
