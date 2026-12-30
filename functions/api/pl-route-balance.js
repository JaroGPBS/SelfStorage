// Confirmation only updates the recipient marker. Inventory is unchanged.
import {bindConfirmedCrew,cleanCrew,validCrew} from '../../lib/pl-wz.js';
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';
import {readCurrentRouteBalance} from '../../lib/pl-route-balance-read.js';
import {balanceDemoMode,balanceArchiveList,balanceArchiveRead,captureBalanceArchive,balanceLastGoodDate} from '../../lib/pl-route-balance-archive.js';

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
    const url=new URL(request.url);
    const month=url.searchParams.get('month')||'';
    const partId=url.searchParams.get('part')||'';
    const view=url.searchParams.get('view')||'';
    if(view==='report'){
      if(!stockAccess)return send('Brak dostępu do danych Tychów.',403);
      const key=url.searchParams.get('key')||'';
      if(month||key.length>500||!/^(warehouse|route):.+$/.test(key))return send('Wybierz część z bieżącego bilansu.',400);
      const data=await readCurrentRouteBalance(env.DB,today,true,'',key);
      if(!data)return send('Nie znaleziono części. Odśwież bilans.',404);
      return workerJson({ok:true,...data});
    }

    if(month&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return send('Nieprawidłowy miesiąc.',400);
    if(partId&&!/^[A-Za-z0-9_-]{1,100}$/.test(partId))return send('Nieprawidłowy indeks części.',400);
    if((month||view)&&!stockAccess)return send('Brak dostępu do danych Tychów.',403);
    if(view==='history'){
      if(!partId||month)return send('Wybierz część z bieżącego bilansu.',400);
      const log=await readCurrentRouteBalance(env.DB,today,true,'','',null,partId);
      if(!log)return send('Brak części w aktualnym bilansie.',404);
      for(const e of log.events){
        if(!['PZ','WZ'].includes(e.kind)||user.features?.[e.kind.toLowerCase()]===false)delete e.id;
      }
      return workerJson({ok:true,...log});
    }
    const demo=await balanceDemoMode(env.DB);
    if(view==='explain'&&partId){
      return workerJson({ok:true,from:await balanceLastGoodDate(env.DB,demo,partId,month||today.slice(0,7))});
    }
    if(view==='routes'&&partId){
      const data=await readCurrentRouteBalance(env.DB,today,true,partId);
      const from=url.searchParams.get('from')||'';
      if(from&&!/^\d{4}-\d{2}-\d{2}$/.test(from))return send('Nieprawidłowa data.',400);
      return workerJson({ok:true,trace:data.trace.filter(row=>!from||row.routeDate>=from)});
    }
    const archives=stockAccess?await balanceArchiveList(env.DB,demo):[];
    if(month){
      const snapshot=await balanceArchiveRead(env.DB,demo,month);
      if(!snapshot)return send('Nie znaleziono zapisanego bilansu.',404);
      return workerJson({ok:true,...snapshot,archives,demo});
    }
    return workerJson({ok:true,...await readCurrentRouteBalance(env.DB,today,stockAccess),archives,demo});
  }catch(error){
    console.error('PL route balance unavailable',error?.name||'Error');
    return send('Nie udało się obliczyć bilansu części z tras.',503);
  }
}

export async function onRequestPost({request,env}){
  if(!workerAuthReady(env)||!env.DB)return send('Panel biurowy nie jest skonfigurowany.',503);
  if(request.headers.get('Origin')!==new URL(request.url).origin)return send('Niedozwolona domena.',403);
  try{
    const user=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
    const body=await request.json();
    if(body?.action==='confirmWzCrew'){
      if(!user?.apps?.office||!user.markets?.PL||!['KOORDYNATOR','ADMIN'].includes(user.role)||
         user.features?.wz===false||!user.warehouses?.some(w=>w.id==='PL-TYCHY'))return send('Brak uprawnień.',403);
      const code=cleanCrew(body.symbol);
      if(typeof body.symbol!=='string'||!validCrew(code)||typeof body.id!=='string'||typeof body.previous!=='string')
        return send('Podaj symbol ekipy (2–12 liter A–Z lub cyfr).',400);
      const bind=await bindConfirmedCrew(env.DB,code,body.id);
      if(!bind.length)return send('Brak oczekującego wydania.',409);
      const update=env.DB.prepare("UPDATE pl_warehouse_sessions SET route_vehicle_return=json_set(route_vehicle_return,"+
        "'$.confirmedSymbol',?,'$.confirmedBy',?,'$.confirmedAt',CURRENT_TIMESTAMP) "+
        "WHERE id=? AND warehouse_id='PL-TYCHY' AND json_extract(route_vehicle_return,'$.pendingSymbol') IS NOT NULL "+
        "AND json_extract(route_vehicle_return,'$.symbol') IS NULL "+
        "AND COALESCE(json_extract(route_vehicle_return,'$.confirmedSymbol'),'')=?")
        .bind(code,user.id,body.id,body.previous);
      const [result]=await env.DB.batch([update,...bind]);
      if(!result.meta.changes)return send('Wydanie zostało już zmienione. Odśwież listę WZ.',409);
      return workerJson({ok:true});
    }
    if(!user?.apps?.office||!user.markets?.PL||user.role!=='ADMIN'||user.features?.stocks===false||!user.warehouses?.some(w=>w.id==='PL-TYCHY'))return send('Brak uprawnień.',403);
    if(body?.action!=='captureDemo'||!await balanceDemoMode(env.DB))return send('Ręczny zapis próbny dostępny wyłącznie w trybie prezentacji.',403);
    return workerJson({ok:true,...await captureBalanceArchive(env.DB,true)});
  }catch(error){console.error('PL balance action unavailable',error?.name||'Error');return send('Nie udało się zapisać zmian.',503);}
}
