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
