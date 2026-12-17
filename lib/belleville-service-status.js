import {validRepair} from "./belleville-repair-sync.js";
// Request only full serials physically present as NOK in Belleville.
// Status reads expose no service history or photos.
const known=new Set(["standby","decision","scrap","unmarked","unknown"]);
export async function readBellevilleServiceStatuses(env,modules){
 const unavailable={available:false,statuses:[],checkedAt:null};
 try{
  if(!env.FSERWIS_STATUS)return unavailable;
  const serials=[...new Set(modules.filter(m=>m.status==="NOK").map(m=>String(m.serial).toUpperCase()))];
  const valid=serials.filter(s=>/^[A-Z0-9._/-]{3,100}$/.test(s)),map=new Map(serials.map(s=>[s,{status:"unknown"}]));
  for(let offset=0;offset<valid.length;offset+=1000){
   const batch=valid.slice(offset,offset+1000),allowed=new Set(batch);
   const result=await env.FSERWIS_STATUS.getStatuses(batch);
   if(!Array.isArray(result))return unavailable;
   for(const row of result){
    if(!row||!allowed.has(row.serial)||!known.has(row.status))return unavailable;
    const ref={serial:row.serial,...row.repair};
    map.set(row.serial,{status:row.status,...(row.repair&&validRepair(ref)?{repair:{id:ref.id,closedAt:ref.closedAt}}:{})});
   }
  }
  return {available:true,statuses:[...map].map(([serial,state])=>({serial,...state})),checkedAt:Date.now()};
 }catch{return unavailable;}
}

export function needsServiceNokSync(e){
 return e?.kind==="VISIT"?e.operations?.PZ?.modules?.some(m=>m.status==="NOK"):
  e?.kind==="INVENTORY"?e.rows?.some(m=>m.status==="NOK"):
  e?.kind==="MODULE_CORRECTION"?e.after?.status==="NOK":
  e?.kind==="DOCUMENT_CANCEL"?e.syncNok===true:
  e?.kind==="DOCUMENT_EDIT"?e.after?.modules?.some((m,i)=>m.serial!==e.before?.modules?.[i]?.serial||(e.direction==="PZ"&&m.status==="NOK"&&m.status!==e.before?.modules?.[i]?.status)):false;
}
// Called only after the warehouse append commits. The private Service Locker
// RPC pulls authoritative current stock; failure must not undo the PZ.
export async function notifyServiceNok(env,e){
 if(!needsServiceNokSync(e))return {state:"not_needed"};
 try{
  if(!env.FSERWIS_STATUS)return {state:"pending"};
  const result=await env.FSERWIS_STATUS.syncNok();
  return result?.state==="synced"?{state:"synced"}:{state:"pending"};
 }catch{return {state:"pending"};}
}
