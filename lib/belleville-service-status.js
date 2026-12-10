// Request only full serials physically present as NOK in Belleville.
// The named Worker binding exposes no service history, photos or writes.
const known=new Set(["standby","decision","scrap","unmarked","unknown"]);
export async function readBellevilleServiceStatuses(env,modules){
 const unavailable={available:false,statuses:[],checkedAt:null};
 try{
  if(!env.FSERWIS_STATUS)return unavailable;
  const serials=[...new Set(modules.filter(m=>m.status==="NOK").map(m=>String(m.serial).toUpperCase()))];
  const valid=serials.filter(s=>/^[A-Z0-9._/-]{3,100}$/.test(s)),map=new Map(serials.map(s=>[s,"unknown"]));
  for(let offset=0;offset<valid.length;offset+=1000){
   const batch=valid.slice(offset,offset+1000),allowed=new Set(batch);
   const result=await env.FSERWIS_STATUS.getStatuses(batch);
   if(!Array.isArray(result))return unavailable;
   for(const row of result){
    if(!row||!allowed.has(row.serial)||!known.has(row.status))return unavailable;
    map.set(row.serial,row.status);
   }
  }
  return {available:true,statuses:[...map].map(([serial,status])=>({serial,status})),checkedAt:Date.now()};
 }catch{return unavailable;}
}
