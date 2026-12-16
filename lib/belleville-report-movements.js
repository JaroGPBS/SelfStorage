import {projectBelleville} from "./belleville-ledger.js";
import {resolveCatalogueModule} from "./module-catalog.js";
// Weekly report reads document movements, not current stock or repair events.
export function validMovementRange(from,to){
 const valid=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;
 return valid(from)&&valid(to)&&from<=to&&Date.parse(to)-Date.parse(from)<366*86400000;
}
export function warehouseMovements(documents,from,to){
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
   result.push({documentId:d.id,line:i,direction:d.direction,date:d.date,serial:m.serial,type:m.type,status:m.status});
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
 const cutoffRows=rows.filter(row=>{
  const e=typeof row.payload==="string"?JSON.parse(row.payload):row.payload;
  if(e.kind.startsWith("HISTORY_"))return true;
  if(row.request_id==="OPENING_MODULES:MagBelleville:2026-11-30")return to>="2026-11-30";
  const date=Number.isSafeInteger(e.recordedAt)&&e.recordedAt>0?paris.format(e.recordedAt):e.date;
  if(!date&&e.kind==="OPENING_PARTS")return true;
  if(!validMovementRange(date,date))throw Error("Unknown stock event date");
  return date<=to;
 });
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
export function warehouseNokStock(projection){
 return projection.modules.filter(m=>m.status==="NOK").map(({serial,type,nokSince,receiptDocumentId})=>({serial,type,nokSince,receiptDocumentId}));
}

// Same catalogue identity and ordering as the Belleville office stock view.
// Only physical stock is returned; no documents, actors, prices or parts.
export function warehouseFullStock(projection,catalogue,asOf){
 return {asOf,
  groups:catalogue.groups.map(({id,name})=>({id,name})),
  types:catalogue.types.map(({id,groupId,name,active})=>({id,groupId,name,active})),
  modules:projection.modules.map(m=>({serial:m.serial,type:m.type,status:m.status,
   typeId:resolveCatalogueModule(catalogue,m)?.id||null,nokSince:m.nokSince??null}))};
}
