// PL crew mobile workflow: scoped route list, pickup and final report.
// Stock is never adjusted. Route parts and Office use the same D1 records.
import {readCrewVehicle} from '../../../lib/pl-route-balance-read.js';
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../../lib/pl-worker-auth.js';
import {ensureRouteAuditSchema} from '../../../lib/pl-route-audit.js';
import {routePartsTableExists,routePartReadFields,readCheckedLocationPlan} from '../../../lib/pl-route-parts.js';
import {plRouteTableExists,ensurePlCrewRouteSchema,getPlRouteCrewNotes,normalizePlRouteComment,validateLocationUsage,readLocationUsage} from '../../../lib/pl-route-crew.js';

const send=(message,status=400,code)=>workerJson({ok:false,error:message,...(code?{code}:{})},status);
const validId=id=>/^PL-ROUTE-[a-f0-9-]{36}$/.test(String(id||''));
const maxLines=150, maxQuantity=999999;

async function authorize(request,env){
  if(!workerAuthReady(env))return {error:send('Brak konfiguracji aplikacji.',503)};
  const user=await verifyWorkerSession(request,env);
  if(!user)return {error:send('Zaloguj się ponownie.',401)};
  if(user.role!=='EKIPA'||!user.markets?.PL||!user.apps?.mobile)
    return {error:send('Brak dostępu do tras ekipy PL.',403)};
  const symbol=String(user.displayCode||user.nickname||'').trim().toUpperCase();
  if(!symbol||symbol.length>20)return {error:send('Nie rozpoznano symbolu ekipy.',403)};
  return {user,symbol};
}
const int=value=>Number.isSafeInteger(value)&&value>=0&&value<=maxQuantity;
// The route is a PL business date, independent of the handset clock.
function canFinishOnRouteDate(routeDate,now=new Date()){
  if(typeof routeDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(routeDate))return false;
  const parsed=new Date(routeDate+'T00:00:00Z');
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==routeDate)return false;
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const fields=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return routeDate<=fields.year+'-'+fields.month+'-'+fields.day;
}
const routeRow=row=>{
  const unconfirmedCount=Number(row.unconfirmedCount||0);
  const discrepancyCount=Number(row.discrepancyCount||0);
  const pendingPickup=row.status==='AWAITING_CONFIRMATION'&&unconfirmedCount>0;
  const pendingReport=!pendingPickup&&row.status!=='COMPLETED'&&unconfirmedCount===0;
  return {id:row.id,routeNumber:row.routeNumber,routeDate:row.routeDate,
    status:row.status,revision:Number(row.revision||0),
    unconfirmedCount,discrepancyCount,pendingPickup,pendingReport,
    requiresOfficeReview:pendingReport&&discrepancyCount>0,
    canFinishOnDate:canFinishOnRouteDate(row.routeDate)};
};
async function listQuery(db,{includePlan=false}={}){
  const cols=(await db.prepare('PRAGMA table_info(pl_routes)').all()).results||[];
  const revision=cols.some(x=>x.name==='edit_revision')
    ?'r.edit_revision':'0';
  return 'SELECT r.id,r.route_number AS routeNumber,r.route_date AS routeDate,'+
    'r.status,'+revision+' AS revision,'+
    (includePlan?(cols.some(x=>x.name==='location_plan_json')?'r.location_plan_json':'NULL')+' AS locationPlanJson,':'')+
    'COALESCE((SELECT COUNT(*) FROM pl_route_lines l '+
    'WHERE l.route_id=r.id AND l.confirmed_quantity IS NULL),0) AS unconfirmedCount,'+
    'COALESCE((SELECT COUNT(*) FROM pl_route_lines l '+
    'WHERE l.route_id=r.id AND l.confirmed_quantity IS NOT NULL '+
    'AND l.confirmed_quantity<>l.quantity AND l.verified_quantity IS NULL),0) AS discrepancyCount '+
    'FROM pl_routes r WHERE UPPER(TRIM(r.crew_symbol))=? ';
}
function routeLinesStatement(db,id,{canonical=false,hasCatalogId=false,symbol=null}={}){
  return db.prepare(
    'SELECT position,'+routePartReadFields(canonical)+'quantity,'+
    (hasCatalogId?'catalog_part_id':'NULL')+' AS catalogPartId,'+
    'confirmed_quantity AS confirmedQuantity,verified_quantity AS verifiedQuantity,'+
    'returned_quantity AS returnedQuantity,return_location AS returnLocation '+
    'FROM pl_route_lines WHERE route_id=? '+
    (symbol!==null?'AND EXISTS (SELECT 1 FROM pl_routes r WHERE r.id=pl_route_lines.route_id AND UPPER(TRIM(r.crew_symbol))=?) ':'')+
    'ORDER BY position'
  ).bind(id,...(symbol!==null?[symbol]:[]));
}
async function fetchLines(db,id){
  return (await routeLinesStatement(db,id).all()).results||[];
}
async function checkTables(db){
  return await plRouteTableExists(db,'pl_routes')&&
    await plRouteTableExists(db,'pl_route_lines');
}
async function ensurePickupTable(db){
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS pl_route_pickups ('+
    'route_id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,details_json TEXT NOT NULL,'+
    'confirmed_at TEXT NOT NULL DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\')),'+
    'FOREIGN KEY(route_id) REFERENCES pl_routes(id) ON DELETE CASCADE)'
  ).run();
}
const condition="SELECT 1 FROM pl_routes r WHERE r.id=? "+
  "AND UPPER(TRIM(r.crew_symbol))=? AND r.status=? "+
  "AND r.edit_revision=? AND r.edit_token=?";

export async function onRequestGet({request,env}){
  let auth;
  try{auth=await authorize(request,env);}catch{return send('Nie można potwierdzić sesji.',503);}
  if(auth.error)return auth.error;
  try{
    if(!await checkTables(env.DB))
      return workerJson({ok:true,routes:[],hasMore:false,route:null,lines:[]});
    const columns=(await env.DB.prepare('PRAGMA table_info(pl_route_lines)').all()).results||[];
    if(!['confirmed_quantity','verified_quantity','returned_quantity','return_location']
      .every(key=>columns.some(x=>x.name===key)))
      return send('Moduł tras wymaga aktualizacji schematu.',503);
    const url=new URL(request.url);
    const id=url.searchParams.get('id');
    const query=await listQuery(env.DB,{includePlan:id!==null});
    if(id!==null){
      if(!validId(id))return send('Nieprawidłowa trasa.',400);
      const canonical=columns.some(x=>x.name==='catalog_part_id')&&await routePartsTableExists(env.DB);
      // One D1 batch gives the route revision, allocation and lines from the same snapshot.
      const [routeResult,lineResult]=await env.DB.batch([
        env.DB.prepare(query+'AND r.id=?').bind(auth.symbol,id),
        routeLinesStatement(env.DB,id,{canonical,hasCatalogId:columns.some(x=>x.name==='catalog_part_id'),symbol:auth.symbol})
      ]);
      const route=routeResult.results?.[0];
      if(!route)return send('Nie znaleziono trasy przypisanej do tej ekipy.',404);
      const lines=lineResult.results||[];
      let locationPlan;
      try{locationPlan=readCheckedLocationPlan(route.locationPlanJson,lines);}
      catch{return send('Niezgodność danych trasy '+route.routeNumber+'. Nie można jej potwierdzić. Skontaktuj się z biurem.',409,'ROUTE_DATA_INCONSISTENT');}
      if(locationPlan?.pickups)locationPlan.pickups=locationPlan.pickups.map(
        ({position,received,at,comment,usage})=>({position,received,at,comment,
          usage:usage&&{at:usage.at,used:usage.used,vehicle:usage.vehicle}}));
      const crewComments=await getPlRouteCrewNotes(env.DB,id);
      const pickup=await plRouteTableExists(env.DB,'pl_route_pickups')
        ?await env.DB.prepare('SELECT confirmed_at AS confirmedAt FROM pl_route_pickups WHERE route_id=?')
          .bind(id).first():null;
      const report=await plRouteTableExists(env.DB,'pl_route_reports')
        ?await env.DB.prepare('SELECT submitted_at AS submittedAt,details_json AS detailsJson FROM pl_route_reports WHERE route_id=?')
          .bind(id).first():null;
      const info=routeRow(route);
      info.needsExplanation=info.requiresOfficeReview&&missingExplanation(locationPlan,crewComments);
      const vehicleParts=locationPlan&&route.status!=='COMPLETED'?
        (await readCrewVehicle(env.DB,auth.symbol)).parts:[];
      return workerJson({ok:true,route:info,lines,locationPlan,vehicleParts,usageStock:usageStock(locationPlan,lines),locationUsage:readLocationUsage(report?.detailsJson),crewComments,
        pickupAt:pickup?.confirmedAt||null,reportAt:report?.submittedAt||null});
    }
    const view=url.searchParams.get('view')||'active';
    if(view!=='active'&&view!=='history')return send('Nieprawidłowy widok tras.',400);
    const offset=Number(url.searchParams.get('offset')||0);
    if(!Number.isSafeInteger(offset)||offset<0||offset>100000)
      return send('Nieprawidłowa strona historii.',400);
    const limit=view==='active'?200:100;
    const search=String(url.searchParams.get('search')||'').trim();
    if(search.length>80)return send('Wpisz krótszy numer trasy.',400);
    const where=view==='active'?"AND r.status<>'COMPLETED' ":'';
    const filter=view==='history'&&search
      ?'AND r.route_number LIKE ? ESCAPE '+String.fromCharCode(39,92,39)+' ':'';
    const pattern='%'+search.replace(/[\\%_]/g,'\\$&')+'%';
    const rows=(await env.DB.prepare(query+where+filter+
      'ORDER BY r.route_date DESC,r.created_at DESC,r.id DESC LIMIT ? OFFSET ?'
    ).bind(auth.symbol,...(filter?[pattern]:[]),limit+1,offset).all()).results||[];
    return workerJson({ok:true,routes:rows.slice(0,limit).map(routeRow),
      hasMore:rows.length>limit,nextOffset:offset+limit});
  }catch(error){
    console.error('PL crew routes read failed',error?.name||'Error');
    return send('Nie udało się pobrać tras ekipy.',503);
  }
}
function readPayload(body,withReturns){
  const lines=body?.lines;
  if(!Array.isArray(lines)||!lines.length||lines.length>maxLines)return null;
  const values=new Map();
  for(const item of lines){
    const position=item?.position;
    const quantity=withReturns?item?.used:item?.quantity;
    const returned=withReturns?item?.returned:0;
    const location=withReturns?String(item?.returnLocation||'').trim():'';
    if(!Number.isSafeInteger(position)||position<1||
      !int(quantity)||!int(returned)||values.has(position)||
      location.length>90||(withReturns&&returned>0&&!location)||
      (withReturns&&returned===0&&location))
      return null;
    values.set(position,withReturns?{used:quantity,returned,returnLocation:location}:quantity);
  }
  return values;
}
// Older receipts may predate mandatory comments. Notes at unrelated stops do not count.
function missingExplanation(plan,notes){
  if(!plan?.pickups?.length)return !notes.some(n=>n.stage==='PICKUP'&&n.comment?.trim());
  return plan.pickups.some(r=>!r.comment?.trim()&&plan.locations.find(g=>g.position===r.position)
    ?.parts.some(p=>Number(p.quantity)!==r.received[p.linePosition]));
}
// Reserve each unaccounted stop's receipt. Only loose stock and confirmed
// leftovers can be shared. Office adjustments apply to the route total.
function usageStock(plan,lines){
  if(!plan?.pickups?.length)return;
  const spare={},reserved={};
  for(const receipt of plan.pickups){
    for(const [p,q] of Object.entries(receipt.received))spare[p]=(spare[p]||0)+q;
  }
  for(const line of lines)if(line.verifiedQuantity!=null)spare[line.position]=Number(line.verifiedQuantity);
  for(const receipt of plan.pickups){
    for(const [p,q] of Object.entries(receipt.usage?.used||{}))spare[p]-=q;
  }
  for(const receipt of plan.pickups){
    if(!receipt.position||receipt.usage)continue;
    const own=reserved[receipt.position]={};
    for(const [p,q] of Object.entries(receipt.received)){
      own[p]=Math.min(q,Math.max(0,spare[p]));
      spare[p]-=own[p];
    }
  }
  return {reserved,spare};
}
export async function onRequestPost({request,env}){
  if(request.headers.get('Origin')!==new URL(request.url).origin)
    return send('Niedozwolona domena.',403);
  if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
    return send('Wymagany format JSON.',415);
  let auth;
  try{auth=await authorize(request,env);}catch{return send('Nie można potwierdzić sesji.',503);}
  if(auth.error)return auth.error;
  let body;
  try{const raw=await request.text();
    if(raw.length>45000)return send('Zbyt dużo danych.',413);
    body=JSON.parse(raw);
  }catch{return send('Nieprawidłowy formularz.',400);}
  const reportAction=body?.action==='submitReport';
  const usageAction=body?.action==='confirmUsage';
  if(body?.action!=='confirmPickup'&&!reportAction&&!usageAction)
    return send('Nieznana operacja.',400);
  const id=String(body.id||'');
  const revision=body.revision;
  const operationId=body.operationId;
  if(operationId!==undefined&&(typeof operationId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationId)))
    return send('Nieprawidłowy identyfikator operacji.',400);
  const comment=normalizePlRouteComment(body.comment);
  const vehicle=body.vehicle===undefined?[]:body.vehicle;
  if(!Array.isArray(vehicle)||vehicle.length>maxLines||(!usageAction&&vehicle.length)||
     vehicle.some(x=>typeof x?.partId!=='string'||!x.partId||!int(x.quantity)||!x.quantity)||
     new Set(vehicle.map(x=>x.partId)).size!==vehicle.length)
    return send('Sprawdź wykorzystanie części z auta.',400);
  const values=readPayload(body,reportAction);
  if(!validId(id)||!Number.isSafeInteger(revision)||revision<0||
    !values||comment===null)return send('Sprawdź wprowadzone dane trasy.',400);
  try{
    if(!await checkTables(env.DB))return send('Nie znaleziono trasy.',404);
    await ensureRouteAuditSchema(env.DB);
    const sql=await listQuery(env.DB,{includePlan:true});
    const route=await env.DB.prepare(sql+'AND r.id=?').bind(auth.symbol,id).first();
    if(!route)return send('Nie znaleziono trasy przypisanej do tej ekipy.',404);
    const submission=operationId?{id:operationId,hash:Array.from(new Uint8Array(
      await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(body))))
      ).map(x=>x.toString(16).padStart(2,'0')).join('')}:null;
    if(Number(route.revision)!==revision){
      if(!reportAction&&submission&&route.locationPlanJson){
        const prior=JSON.parse(route.locationPlanJson).pickups?.map(p=>usageAction?p.usage:p).find(p=>
          p?.actorId===auth.user.id&&p.submission?.id===operationId&&p.submission.hash===submission.hash);
        if(prior)return workerJson({ok:true,id,status:route.status,operationId,
          partial:usageAction||route.status==='AWAITING_CONFIRMATION',discrepancy:Number(route.discrepancyCount)>0});
      }
      // A lost response must not turn a committed operation into an unsent one.
      // Receipts live in the existing immutable pickup/report snapshot; no extra writes.
      const table=reportAction?'pl_route_reports':'pl_route_pickups';
      if(submission&&await plRouteTableExists(env.DB,table)){
        const prior=await env.DB.prepare('SELECT actor_id,details_json FROM '+table+' WHERE route_id=?').bind(id).first();
        if(prior?.actor_id===auth.user.id){
          const parsed=JSON.parse(prior.details_json||'null');
          const rows=Array.isArray(parsed)?parsed:parsed?.lines;
          const receipt=rows?.[0]?._submission;
          if(receipt?.id===submission.id&&receipt.hash===submission.hash){
            if(reportAction)return workerJson({ok:true,id,status:'COMPLETED',completed:true,operationId});
            const discrepancy=rows.some(x=>x.received!==x.issued);
            return workerJson({ok:true,id,status:discrepancy?'REVIEW_REQUIRED':'CONFIRMED',discrepancy,operationId});
          }
        }
      }
      return send('Trasa została zmieniona w biurze. Otwórz ją ponownie.',409,'ROUTE_CHANGED');
    }
    if(reportAction&&!canFinishOnRouteDate(route.routeDate))
      return send('Nie można zakończyć trasy przed datą wydania części: '+route.routeDate+'.',409,'ROUTE_DATE_NOT_REACHED');
    const current=await fetchLines(env.DB,id);
    if(!current.length||((reportAction||!route.locationPlanJson)&&
      (current.length!==values.size||current.some(x=>!values.has(x.position)))))
      return send('Lista części została zmieniona. Otwórz ją ponownie.',409,'ROUTE_CHANGED');
    if(!reportAction){
      let plan;
      try{plan=readCheckedLocationPlan(route.locationPlanJson,current);}
      catch{return send('Niezgodność planu lokalizacji i listy części. Skontaktuj się z biurem.',409,'ROUTE_DATA_INCONSISTENT');}
      if(usageAction){
        const position=body.locationPosition;
        const receipt=plan?.pickups?.find(p=>p.position===position);
        if(!receipt||!position||receipt.usage||
          !['AWAITING_CONFIRMATION','CONFIRMED','REVIEW_EXPLAINED','REVIEW_REQUIRED','DISCREPANCY'].includes(route.status))
          return send('Sprawdź odbiór i stan rozliczenia lokalizacji.',409,'ROUTE_CHANGED');
        const {reserved,spare}=usageStock(plan,current),own=reserved[position];
        if(Object.keys(own).some(p=>!values.has(Number(p)))||
          [...values].some(([p,q])=>!(p in own||spare[p]>0)||q>(own[p]||0)+spare[p]))
          return send('Sprawdź ilości dostępne na tej lokalizacji i w samochodzie.',400);
        // Keep explicit zeroes for this stop, omit unused optional vehicle stock.
        const used=Object.fromEntries([...values].filter(([p,q])=>q>0||p in own)),at=new Date().toISOString();
        receipt.usage={at,used,actorId:auth.user.id,submission};
        let guard;
        if(vehicle.length){
          const snapshot=await readCrewVehicle(env.DB,auth.symbol,vehicle.map(x=>x.partId));
          guard=snapshot.guard;
          const available=new Map(snapshot.parts.map(x=>[x.partId,x]));
          if(!guard||vehicle.some(x=>x.quantity>(available.get(x.partId)?.quantity||0)))
            return send('Stan auta się zmienił. Otwórz ponownie trasę i sprawdź ilości.',409,'VEHICLE_CHANGED');
          receipt.usage.locationCode=plan.locations.find(g=>Number(g.position)===position).locationCode||'Lokalizacja '+position;
          receipt.usage.vehicle=vehicle.map(({partId,quantity})=>({...available.get(partId),quantity}));
        }
        const result=await env.DB.prepare(
          'UPDATE pl_routes SET location_plan_json=?,edit_revision=edit_revision+1,edit_token=? '+
          'WHERE id=? AND UPPER(TRIM(crew_symbol))=? AND status=? AND edit_revision=?'+
          (guard?' AND ('+guard.sql+')=?':'')
        ).bind(JSON.stringify(plan),crypto.randomUUID(),id,auth.symbol,route.status,revision,
          ...(guard?[...guard.args,guard.value]:[])).run();
        if(result.meta?.changes!==1)return send('Odśwież trasę.',409,'ROUTE_CHANGED');
        return workerJson({ok:true,id,operationId,partial:true,usage:{position,used,at,vehicle:receipt.usage.vehicle},usageStock:usageStock(plan,current)});
      }
      if(route.status!=='AWAITING_CONFIRMATION'||
        current.some(x=>x.confirmedQuantity!=null||x.returnedQuantity!=null))
        return send('Odbiór tej trasy został już potwierdzony.',409,'ROUTE_CHANGED');
      const token=crypto.randomUUID();
      let pickupComment=comment;
      if(plan){
        const groups=plan.locations.filter(g=>g.parts.length);
        const group=groups.find(g=>Number(g.position)===body.locationPosition);
        plan.pickups??=[];
        if(!group||plan.pickups.some(p=>p.position===body.locationPosition)||
          values.size!==group.parts.length||group.parts.some(p=>!values.has(Number(p.linePosition))))
          return send('Wybierz jedną niepotwierdzoną lokalizację i sprawdź jej części.',409,'ROUTE_CHANGED');
        if(!comment&&group.parts.some(p=>Number(p.quantity)!==values.get(Number(p.linePosition))))
          return send('Wyjaśnij różnicę w odbiorze w komentarzu.',400,'COMMENT_REQUIRED');
        plan.pickups.push({position:body.locationPosition,at:new Date().toISOString(),
          actorId:auth.user.id,actor:auth.symbol,submission,comment,received:Object.fromEntries(values)});
        // An aggregate part can occur at several stops. Leave settlement lines untouched until the last receipt.
        values.clear();
        const notes=[];
        for(const receipt of plan.pickups){
          const stop=groups.find(g=>Number(g.position)===receipt.position);
          if(receipt.comment)notes.push((receipt.position?stop.locationCode||'Lokalizacja '+receipt.position:'Części dodatkowe')+': '+receipt.comment);
          for(const part of stop.parts){
            const pos=Number(part.linePosition),total=(values.get(pos)||0)+receipt.received[pos];
            if(!int(total))return send('Suma odebranych części przekracza limit.',400);
            values.set(pos,total);
          }
        }
        pickupComment=notes.join('\n');
        if(plan.pickups.length<groups.length){
          const result=await env.DB.prepare(
            "UPDATE pl_routes SET location_plan_json=?,edit_revision=edit_revision+1,edit_token=? "+
            "WHERE id=? AND UPPER(TRIM(crew_symbol))=? AND status='AWAITING_CONFIRMATION' AND edit_revision=? "+
            "AND NOT EXISTS (SELECT 1 FROM pl_route_lines l WHERE l.route_id=pl_routes.id "+
            "AND (l.confirmed_quantity IS NOT NULL OR l.returned_quantity IS NOT NULL))"
          ).bind(JSON.stringify(plan),token,id,auth.symbol,revision).run();
          if(result.meta?.changes!==1)return send('Odśwież trasę.',409,'ROUTE_CHANGED');
          const receipt=plan.pickups.at(-1);
          return workerJson({ok:true,id,status:route.status,partial:true,operationId,
            usageStock:usageStock(plan,current),receipt:{position:receipt.position,at:receipt.at,received:receipt.received,comment}});
        }
      }else if(body.locationPosition!==undefined)return send('Zmieniono plan trasy.',409,'ROUTE_CHANGED');
      const discrepancy=current.some(x=>values.get(x.position)!==Number(x.quantity));
      if(!plan&&discrepancy&&!comment)return send('Wyjaśnij różnicę w odbiorze w komentarzu.',400,'COMMENT_REQUIRED');
      const status=discrepancy?'REVIEW_REQUIRED':'CONFIRMED';
      const snapshot=current.map(x=>({
        position:x.position,partName:x.partName,partCode:x.partCode,
        issued:Number(x.quantity),received:values.get(x.position)
      }));
      if(submission)snapshot[0]._submission=submission;
      await ensurePickupTable(env.DB);
      if(pickupComment)await ensurePlCrewRouteSchema(env.DB);
      const steps=[env.DB.prepare(
        'UPDATE pl_routes SET '+(plan?'location_plan_json=?,':'')+'status=?,edit_revision=edit_revision+1,edit_token=? '+
        'WHERE id=? AND UPPER(TRIM(crew_symbol))=? '+
        "AND status='AWAITING_CONFIRMATION' AND edit_revision=? "+
        'AND NOT EXISTS(SELECT 1 FROM pl_route_lines l WHERE l.route_id=pl_routes.id '+
        'AND (l.confirmed_quantity IS NOT NULL OR l.returned_quantity IS NOT NULL))'
      ).bind(...(plan?[JSON.stringify(plan)]:[]),status,token,id,auth.symbol,revision)];
      for(const x of snapshot){
        steps.push(env.DB.prepare(
          'UPDATE pl_route_lines SET confirmed_quantity=? WHERE route_id=? '+
          'AND position=? AND confirmed_quantity IS NULL AND EXISTS ('+condition+')'
        ).bind(x.received,id,x.position,id,auth.symbol,status,revision+1,token));
      }
      steps.push(env.DB.prepare(
        'INSERT INTO pl_route_pickups(route_id,actor_id,details_json) '+
        'SELECT ?,?,? WHERE EXISTS ('+condition+')'
      ).bind(id,auth.user.id,JSON.stringify(snapshot),id,auth.symbol,status,revision+1,token));
      if(pickupComment)steps.push(env.DB.prepare(
        "INSERT INTO pl_route_crew_notes(route_id,stage,actor_id,comment) "+
        "SELECT ?,'PICKUP',?,? WHERE EXISTS ("+condition+")"
      ).bind(id,auth.user.id,pickupComment,id,auth.symbol,status,revision+1,token));
      const result=await env.DB.batch(steps);
      if(Number(result[0]?.meta?.changes||0)!==1)
        return send('Trasa została zmieniona przed zapisem. Sprawdź aktualne dane.',409,'ROUTE_CHANGED');
      if(result.some(x=>Number(x?.meta?.changes||0)!==1))
        return send('Nie można potwierdzić trasy. Sprawdź jej stan przed ponownym zapisem.',409);
      const last=plan?.pickups.at(-1);
      return workerJson({ok:true,id,status,discrepancy,...(last?{
        needsExplanation:discrepancy&&missingExplanation(plan,[]),receipt:{position:last.position,received:last.received,at:last.at,comment},
        usageStock:usageStock(plan,current),confirmed:Object.fromEntries(values)
      }:{}),...(operationId?{operationId}:{})});
    }
    if(!['CONFIRMED','REVIEW_EXPLAINED','REVIEW_REQUIRED','DISCREPANCY']
      .includes(route.status)||current.some(x=>x.confirmedQuantity==null||
        x.returnedQuantity!=null))
      return send('Ta trasa nie jest gotowa do raportu lub została już rozliczona.',409);
    let locationUsage;
    try{
      const plan=readCheckedLocationPlan(route.locationPlanJson,current);
      if(!comment&&routeRow(route).requiresOfficeReview&&missingExplanation(plan,
          plan?.pickups?.length?[]:await getPlRouteCrewNotes(env.DB,id)))
        return send('Wyjaśnij rozbieżność w komentarzu końcowym.',400,'COMMENT_REQUIRED');
      let locations=body.locations;
      if(plan?.pickups?.length){
        const groups=plan.locations.filter(g=>Number(g.position)>0);
        const receipts=new Map(plan.pickups.map(r=>[r.position,r]));
        if(groups.some(g=>g.parts.length&&!receipts.get(Number(g.position))?.usage))
          return send('Potwierdź wykorzystanie części na każdej lokalizacji.',409,'ROUTE_CHANGED');
        // A final report cannot redistribute previously confirmed consumption.
        locations=groups.length?groups.map(g=>({
          position:Number(g.position),
          parts:Object.entries(receipts.get(Number(g.position))?.usage?.used||{})
            .map(([p,quantity])=>({linePosition:Number(p),quantity}))
        })):undefined;
        if(!groups.length&&[...values.values()].some(v=>v.used))return send('Rozlicz wszystkie części dodatkowe.',400);
        if([...values.values()].some(v=>v.returned&&!['Magazyn Tychy','InPost','Samochód'].includes(v.returnLocation)))
          return send('Wybierz miejsce zwrotu.',400);
      }
      locationUsage=validateLocationUsage(plan,locations,current,values);
    }catch{return send('Sprawdź rozliczenie wszystkich lokalizacji i zgodność sum zużycia.',400);}
    const snapshot=[];
    for(const x of current){
      const accepted=Number(x.verifiedQuantity??x.confirmedQuantity);
      const input=values.get(x.position);
      if(!int(accepted)||input.used+input.returned!==accepted)
        return send('Suma wykorzystanych i zwróconych części musi odpowiadać ilości odebranej.',400);
      snapshot.push({position:x.position,partName:x.partName,partCode:x.partCode,
        received:accepted,used:input.used,returned:input.returned,
        returnLocation:input.returnLocation});
    }
    if(submission)snapshot[0]._submission=submission;
    const status='COMPLETED',token=crypto.randomUUID();
    await ensurePlCrewRouteSchema(env.DB);
    const steps=[env.DB.prepare(
      "UPDATE pl_routes SET status='COMPLETED',edit_revision=edit_revision+1,edit_token=? "+
      'WHERE id=? AND UPPER(TRIM(crew_symbol))=? AND edit_revision=? '+
      "AND status IN ('CONFIRMED','REVIEW_EXPLAINED','REVIEW_REQUIRED','DISCREPANCY') "+
      'AND NOT EXISTS (SELECT 1 FROM pl_route_lines l WHERE l.route_id=pl_routes.id '+
      'AND (l.confirmed_quantity IS NULL OR l.returned_quantity IS NOT NULL))'
    ).bind(token,id,auth.symbol,revision)];
    for(const x of snapshot)steps.push(env.DB.prepare(
      'UPDATE pl_route_lines SET returned_quantity=?,return_location=? '+
      'WHERE route_id=? AND position=? AND returned_quantity IS NULL AND EXISTS ('+condition+')'
    ).bind(x.returned,x.returnLocation||null,id,x.position,
      id,auth.symbol,status,revision+1,token));
    steps.push(env.DB.prepare(
      'INSERT INTO pl_route_reports(route_id,actor_id,details_json) '+
      'SELECT ?,?,? WHERE EXISTS ('+condition+')'
    ).bind(id,auth.user.id,JSON.stringify(locationUsage?{version:2,lines:snapshot,locations:locationUsage}:snapshot),id,auth.symbol,status,revision+1,token));
    if(comment)steps.push(env.DB.prepare(
      "INSERT INTO pl_route_crew_notes(route_id,stage,actor_id,comment) "+
      "SELECT ?,'REPORT',?,? WHERE EXISTS ("+condition+")"
    ).bind(id,auth.user.id,comment,id,auth.symbol,status,revision+1,token));
    const result=await env.DB.batch(steps);
    if(result.some(x=>Number(x?.meta?.changes||0)!==1))
      return send('Raport wymaga ponownego sprawdzenia. Odśwież trasę.',409);
    return workerJson({ok:true,id,status,completed:true,...(operationId?{operationId}:{})});
  }catch(error){
    console.error('PL crew route write failed',error?.name||'Error');
    return send('Nie udało się zapisać danych trasy w D1.',503);
  }
}
