import {projectBelleville} from './belleville-ledger.js';
const serialPattern=/^[A-Z0-9._/-]{3,100}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validRepair(ref){
 return !!ref&&typeof ref.serial==='string'&&serialPattern.test(ref.serial)&&typeof ref.id==='string'&&uuid.test(ref.id)&&Number.isSafeInteger(ref.closedAt)&&ref.closedAt>0&&ref.closedAt<=Date.now();
}
const event=row=>typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
function appliedIds(rows){
 return new Set(rows.flatMap(row=>{const e=event(row);return e.kind==='MODULE_REPAIR_BATCH'&&Array.isArray(e.repairRefs)?e.repairRefs.map(r=>r.id):[];}));
}
function readyForSync(rows){
 // Do not interfere with reserved historical-document import sequence numbers.
 const kinds=rows.map(row=>event(row).kind);
 const legacy=rows.some(row=>row.request_id==='OPENING_MODULES:MagBelleville:2026-11-30');
 return !legacy||['HISTORY_PZ','HISTORY_WZ','HISTORY_ZE'].every(k=>kinds.includes(k));
}
export function planServiceRepairs(rows,projection,refs){
 const seen=appliedIds(rows),stock=new Map(projection.modules.map(m=>[m.serial,m])),planned=[],states=new Map();
 for(const ref of refs){
  if(!validRepair(ref)||states.has(ref.id))continue;
  const m=stock.get(ref.serial);
  if(!m){states.set(ref.id,'not_stocked');continue;}
  if(m.status==='OK'){states.set(ref.id,'already_ok');continue;}
  if(m.status!=='NOK'||!Number.isSafeInteger(m.nokSince)||m.nokSince>ref.closedAt||seen.has(ref.id)){states.set(ref.id,'older_repair');continue;}
  if(!readyForSync(rows)){states.set(ref.id,'pending');continue;}
  planned.push(ref);states.set(ref.id,'pending');seen.add(ref.id);stock.set(ref.serial,{...m,status:'OK'});
 }
 return {planned,states};
}
function repairEvent(refs,now){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
 const date=parts.year+'-'+parts.month+'-'+parts.day,d=new Date(date+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
 const week=Math.ceil(((d-Date.UTC(d.getUTCFullYear(),0,1))/86400000+1)/7);
 return {kind:'MODULE_REPAIR_BATCH',source:'Service Locker',worker:'Service Locker',date,time:parts.hour+':'+parts.minute,week,recordedAt:now,serials:refs.map(r=>r.serial),repairRefs:refs.map(({id,serial,closedAt})=>({id,serial,closedAt}))};
}
// Atomic append against the exact ledger tail. If inventory changed during the
// RPC, reproject and check again; never overwrite a later warehouse movement.
export async function reconcileServiceRepairs(db,initialRows,refs,reload){
 let rows=initialRows;
 for(let attempt=0;attempt<2;attempt++){
  const projection=projectBelleville(rows),{planned,states}=planServiceRepairs(rows,projection,refs);
  if(!planned.length)return {rows,projection,states};
  const e=repairEvent(planned,Date.now()),last=rows.at(-1)?.seq||0;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(planned.map(r=>r.id).sort().join(',')))),b=>b.toString(16).padStart(2,'0')).join('');
  const owner='service-locker',requestId='SERVICE_REPAIR_BATCH:'+hash;
  // Validate the event before touching D1.
  projectBelleville([...rows,{seq:last+1,owner,request_id:requestId,payload:e}]);
  const result=await db.prepare('INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(owner,requestId,JSON.stringify(e),last).run();
  if(result.meta?.changes){
   const next=[...rows,{seq:Number(result.meta.last_row_id||last+1),owner,request_id:requestId,payload:JSON.stringify(e)}];
   for(const r of planned)states.set(r.id,'applied');
   return {rows:next,projection:projectBelleville(next),states};
  }
  rows=await reload();
 }
 const projection=projectBelleville(rows),{states}=planServiceRepairs(rows,projection,refs);
 return {rows,projection,states};
}
