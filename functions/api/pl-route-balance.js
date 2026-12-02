// Authenticated read-only balance for Polish routes. Does not change inventory.
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';
import {readCurrentRouteBalance} from '../../lib/pl-route-balance-read.js';

const send=(message,status)=>workerJson({ok:false,error:message},status);
const tableExists=async(db,name)=>Boolean(await db.prepare(
  "SELECT name FROM sqlite_master WHERE type='table' AND name=?"
).bind(name).first());
const polishToday=()=>{
  const parts=new Intl.DateTimeFormat('en-US',{
    timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(new Date());
  const date=Object.fromEntries(parts.filter(x=>
    ['year','month','day'].includes(x.type)).map(x=>[x.type,x.value]));
  return date.year+'-'+date.month+'-'+date.day;
};

export async function onRequestGet({request,env}){
  if(!workerAuthReady(env)||!env.DB)return send('Panel biurowy nie jest skonfigurowany.',503);
  let user;
  try{
    user=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
  }catch{
    return send('Nie można potwierdzić sesji.',503);
  }
  if(!user)return send('Zaloguj się ponownie.',401);
  if(!user.apps?.office||!user.markets?.PL)
    return send('Brak dostępu do tras w Polsce.',403);
  try{
    const today=polishToday();
    const stockAccess=Boolean(user.warehouses?.some(w=>w.id==='PL-TYCHY'))&&user.features?.stocks!==false;
    return workerJson({ok:true,...await readCurrentRouteBalance(env.DB,today,stockAccess)});
  }catch(error){
    console.error('PL route balance unavailable',error?.name||'Error');
    return send('Nie udało się obliczyć bilansu części z tras.',503);
  }
}
