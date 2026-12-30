// GPBS Storage - independent office API (Poland): read-only views and guarded new-part creation.
// Existing /panel/ admin API and /pl/ warehouse operations are untouched.
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {createRememberToken,verifyRememberSession,officeRememberCookie} from '../../lib/pl-office-remember.js';
import {createUnverifiedPart} from '../../lib/pl-part-create.js';
import {createSharedCataloguePart} from '../../lib/shared-catalogue-create.js';
import {getVehicleCatalogue} from '../../lib/vehicle-catalogue-service.js';
import {readFrWeeklySettings,weeklyInventoryStatus} from '../../lib/fr-weekly-schedule.js';
import {frenchBoxDocuments,frenchBoxDocumentLines} from '../../lib/fr-office-movements.js';
import {readFrBoxOfficeParts,activeBoxCatalogItems} from '../../lib/fr-box-office-stock.js';
import {getPhotoObject,readPhotoResponse} from '../../lib/pl-r2-photos.js';
import {tychIssueType} from '../../lib/pl-wz.js';
import {hasTychyStockDisplayNames} from '../../lib/pl-route-parts.js';

const ALLOWED=new Set(['ADMIN','KIEROWNIK','KOORDYNATOR','MAGAZYNIER']);
const WAREHOUSE=/^[A-Z0-9-]{2,50}$/;
const PART=/^[A-Za-z0-9_-]{1,100}$/;
const SESSION=/^PL-SES-[a-f0-9-]{36}$/;
const INVENTORY=/^PL-INV-[a-f0-9-]{36}$/;
const error=(message,status=400)=>workerJson({ok:false,error:message},status);

async function selectRows(db,sql,values=[]){
  const query=db.prepare(sql).bind(...values);
  const response=await query.all();
  return response.results||[];
}
async function tableExists(db,name){
  const row=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(name).first();
  return Boolean(row);
}
// Office-only cross-market warehouse grants; mobile PL session remains limited to PL.
async function officeWarehouses(db,userId,markets,ownerFrenchBoxes=false){
  const rows=await selectRows(db,
    "SELECT w.id,w.name,w.country_code FROM user_warehouse_access a "+
    "JOIN warehouses w ON w.id=a.warehouse_id "+
    "WHERE a.user_id=? AND w.active=1 AND w.country_code IN ('PL','FR') "+
    "ORDER BY w.country_code,w.name",[userId]);
  const allowed=rows.filter(row=>Boolean(markets?.[row.country_code]));
  // The protected owner can inspect existing BOX records without needing a
  // fictitious staff assignment. Other Office users retain their D1 grants.
  if(ownerFrenchBoxes&&markets?.FR){
    const boxes=await selectRows(db,
      "SELECT id,name,country_code FROM warehouses "+
      "WHERE active=1 AND country_code='FR' AND id IN ('FR-TOULOUSE','FR-PARIS') "+
      "ORDER BY CASE id WHEN 'FR-TOULOUSE' THEN 0 ELSE 1 END");
    for(const box of boxes)if(!allowed.some(w=>w.id===box.id))allowed.push(box);
  }
  return allowed;
}
// The long-lived cookie is issued only after a successful normal PIN login.
// A different cookie name and audience keep it unusable in the warehouse app.
export async function onRequestPost({request,env}){
  if(!workerAuthReady(env))return error('Panel biurowy nie jest skonfigurowany.',503);
  const url=new URL(request.url);
  if(request.headers.get('Origin')!==url.origin)return error('Niedozwolona domena.',403);
  if((request.headers.get('Content-Type')||'').toLowerCase().startsWith('multipart/form-data;')){
    if(url.searchParams.get('action')!=='createFrenchCatalogPart')
      return error('Nieznana operacja.',400);
    if(Number(request.headers.get('Content-Length')||0)>22*1024*1024)
      return error('Zdjęcie przekracza 20 MB.',413);
    try{
      const user=await verifyWorkerSession(request,env)||
        await verifyRememberSession(request,env);
      if(!user)return error('Zaloguj się ponownie.',401);
      if(!user.apps?.office||!ALLOWED.has(user.role)||user.features?.stocks===false)
        return error('Brak uprawnień do katalogu.',403);
      const form=await request.formData();
      const key=String(form.get('warehouseKey')||'');
      const id=String(form.get('warehouseId')||'');
      if(!['belleville','toulouse','paris'].includes(key))
        return error('Nieprawidłowy magazyn.',400);
      const isOwner=user.role==='ADMIN'&&String(user.nickname||'').trim().toUpperCase()==='JJ';
      if(id){
        const grants=await officeWarehouses(env.DB,user.id,user.markets);
        const warehouse=grants.find(w=>w.id===id&&w.country_code==='FR');
        const norm=String(warehouse?.name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
          .toLowerCase().replace(/ł/g,'l').replace(/[^a-z0-9]/g,'').replace(/^magazyn/,'');
        const permitted={
          belleville:['belleville'],
          toulouse:['toulouse','toulosebox','toulousebox','boxtoulouse','tuluza','tuluzabox','boxtuluza'],
          paris:['paris','parisbox','boxparis','paryz','paryzbox','boxparyz']
        }[key];
        if(!warehouse||!permitted.includes(norm))
          return error('Brak dostępu do wybranego magazynu.',403);
      }else if(!isOwner)return error('Brak dostępu do wybranego magazynu.',403);
      const part=await createSharedCataloguePart(env,form);
      return workerJson({ok:true,part});
    }catch(err){
      console.error('French Office catalogue create failed',err?.name||'Error');
      return error(err?.status?err.message:'Nie udało się dodać części.',err?.status||503);
    }
  }
  if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
    return error('Wymagany format JSON.',415);
  let body;
  try{
    const raw=await request.text();
    if(raw.length>260000)return error('Zbyt duże żądanie.',413);
    body=JSON.parse(raw);
    if(!body||typeof body!=='object'||Array.isArray(body)||
       (!['newPart','appendPzComment'].includes(body.action)&&raw.length>200))
      return error('Nieprawidłowe dane.',400);
  }catch{return error('Nieprawidłowe dane.',400);}
  if(body.action==='appendPzComment'){
    const id=String(body.id||''),commentId=String(body.commentId||'');
    const comment=typeof body.comment==='string'?body.comment.trim():'';
    if(body.warehouseId!=='PL-TYCHY'||!SESSION.test(id)||
       !/^PL-PZC-[a-f0-9-]{36}$/.test(commentId)||!comment||comment.length>500)
      return error('Podaj poprawny komentarz (maks. 500 znaków).',400);
    try{
      const user=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
      if(!user)return error('Zaloguj się ponownie.',401);
      if(!user.apps?.office||!ALLOWED.has(user.role)||!user.markets?.PL||user.features?.pz===false)
        return error('Brak uprawnień do przyjęć.',403);
      const grants=await officeWarehouses(env.DB,user.id,user.markets);
      if(!grants.some(w=>w.id==='PL-TYCHY'&&w.country_code==='PL'))return error('Brak dostępu do Tychów.',403);
      const hasNok=await tableExists(env.DB,'pl_nok_session_lines');
      const exists=await env.DB.prepare(
        "SELECT s.id FROM pl_warehouse_sessions s WHERE s.id=? AND s.warehouse_id='PL-TYCHY' AND ("+
        "EXISTS(SELECT 1 FROM pl_warehouse_session_lines l WHERE l.session_id=s.id AND l.direction='PZ')"+
        (hasNok?" OR EXISTS(SELECT 1 FROM pl_nok_session_lines n WHERE n.session_id=s.id AND n.direction='PZ')":"")+")"
      ).bind(id).first();
      if(!exists)return error('Nie znaleziono przyjęcia.',404);
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS pl_pz_office_comments ('+
        'id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES pl_warehouse_sessions(id) ON DELETE CASCADE,'+
        'actor_id TEXT NOT NULL,comment TEXT NOT NULL CHECK(length(comment) BETWEEN 1 AND 500),'+
        'created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
      await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_pl_pz_office_comments_session ON pl_pz_office_comments(session_id,created_at)').run();
      await env.DB.prepare('INSERT INTO pl_pz_office_comments(id,session_id,actor_id,comment) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING')
        .bind(commentId,id,user.id,comment).run();
      const saved=await env.DB.prepare(
        "SELECT c.id,c.session_id AS sessionId,c.actor_id AS actorId,c.comment,c.created_at AS date,COALESCE(u.name,c.actor_id) AS worker "+
        'FROM pl_pz_office_comments c LEFT JOIN users u ON u.id=c.actor_id WHERE c.id=?'
      ).bind(commentId).first();
      if(!saved||saved.sessionId!==id||saved.actorId!==user.id||saved.comment!==comment)
        return error('Identyfikator komentarza już wykorzystany.',409);
      return workerJson({ok:true,comment:saved});
    }catch(ex){
      console.error('Office PZ comment append failed',ex?.name||'Error');
      return error('Nie udało się zapisać komentarza.',503);
    }
  }
  if(body.action==='newPart'){
    const warehouseId=String(body.warehouseId||'');
    if(!WAREHOUSE.test(warehouseId))return error('Nieprawidłowy magazyn.',400);
    try{
      const user=await verifyWorkerSession(request,env) ||
        await verifyRememberSession(request,env);
      if(!user)return error('Zaloguj się ponownie.',401);
      if(!user.apps?.office||!ALLOWED.has(user.role)||user.features?.stocks===false)
        return error('Brak uprawnień do katalogu.',403);
      if(!user.warehouses.some(w=>w.id===warehouseId))
        return error('Brak uprawnień do wybranego magazynu.',403);
      const warehouse=await env.DB.prepare(
        "SELECT id FROM warehouses WHERE id=? AND country_code='PL' AND active=1"
      ).bind(warehouseId).first();
      if(!warehouse)return error('Magazyn jest niedostępny.',404);
      if(!await tableExists(env.DB,'pl_part_verifications'))
        return error('Brak tabeli weryfikacji nowych części.',503);
      return await createUnverifiedPart(env.DB,warehouseId,user.id,body);
    }catch(ex){
      console.error('Office new-part creation failed',ex?.name||'Error');
      return error('Nie udało się dodać nowej części.',503);
    }
  }
  if(body.action==='forget'){
    return workerJson({ok:true},200,{'Set-Cookie':officeRememberCookie('',0)});
  }
  if(body?.action!=='remember')return error('Nieznana akcja.',400);
  try{
    const user=await verifyWorkerSession(request,env);
    if(!user||!user.apps?.office||!ALLOWED.has(user.role))return error('Zaloguj się ponownie.',401);
    const token=await createRememberToken(env,user.id);
    return workerJson({ok:true,rememberedForDays:30},200,
      {'Set-Cookie':officeRememberCookie(token)});
  }catch(err){
    console.error('Office remember login error',err?.name||'Error');
    return error('Nie udało się zapamiętać logowania.',503);
  }
}

// ISO week in Paris; Monday boundaries are converted to UTC for BOX sessions.
function frHomeWeek(now=new Date()){
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const monday=new Date(day+'T00:00:00Z');monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
  const next=new Date(monday);next.setUTCDate(next.getUTCDate()+7);
  const thursday=new Date(monday);thursday.setUTCDate(thursday.getUTCDate()+3);
  const week=Math.ceil(((thursday-Date.UTC(thursday.getUTCFullYear(),0,1))/86400000+1)/7);
  const midnight=d=>{
    const noon=new Date(d.getTime()+12*3600000);
    const zone=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',timeZoneName:'shortOffset'}).formatToParts(noon).find(x=>x.type==='timeZoneName').value;
    const match=zone.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
    const minutes=match?(match[1]==='-'?-1:1)*(Number(match[2])*60+Number(match[3]||0)):0;
    return new Date(d.getTime()-minutes*60000).toISOString();
  };
  return {week,year:thursday.getUTCFullYear(),start:monday.toISOString().slice(0,10),end:next.toISOString().slice(0,10),utcStart:midnight(monday),utcEnd:midnight(next)};
}
async function frHomeMovements(db,user,warehouses){
  const period=frHomeWeek(),counts={},permissions=user.features||{};
  const canPz=permissions.pz!==false,canWz=permissions.wz!==false;
  const result=(pz,wz)=>({pz:canPz?Number(pz||0):null,wz:canWz?Number(wz||0):null});
  const owner=user.role==='ADMIN'&&String(user.nickname||'').trim().toUpperCase()==='JJ';
  const bel=warehouses.filter(w=>w.country_code==='FR'&&(w.id==='FR-BELLEVILLE'||/belleville/i.test(w.name)));
  const boxes=warehouses.filter(w=>w.country_code==='FR'&&['FR-TOULOUSE','FR-PARIS'].includes(w.id));
  if(!canPz&&!canWz)return {ok:true,week:period.week,year:period.year,counts};
  const tables=await selectRows(db,"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('belleville_operations','fr_sessions','fr_session_lines')");
  const present=new Set(tables.map(t=>t.name));
  if((owner||bel.length)&&present.has('belleville_operations')){
    // Match production ledger document projection: imported PZ/WZ plus one
    // document per non-empty direction of a VISIT; never count ZE or inventory.
    const sql="WITH e AS (SELECT payload FROM belleville_operations), docs AS ("+
      "SELECT json_extract(payload,'$.date') AS day,'PZ' AS direction FROM e WHERE json_extract(payload,'$.kind')='VISIT' AND (COALESCE(json_array_length(payload,'$.operations.PZ.modules'),0)>0 OR COALESCE(json_array_length(payload,'$.operations.PZ.parts'),0)>0) UNION ALL "+
      "SELECT json_extract(payload,'$.date'),'WZ' FROM e WHERE json_extract(payload,'$.kind')='VISIT' AND (COALESCE(json_array_length(payload,'$.operations.WZ.modules'),0)>0 OR COALESCE(json_array_length(payload,'$.operations.WZ.parts'),0)>0) UNION ALL "+
      "SELECT json_extract(d.value,'$.date'),json_extract(d.value,'$.direction') FROM e,json_each(e.payload,'$.documents') d WHERE json_extract(e.payload,'$.kind') IN ('HISTORY_PZ','HISTORY_WZ')) "+
      "SELECT SUM(CASE WHEN direction='PZ' THEN 1 ELSE 0 END) AS pz,SUM(CASE WHEN direction='WZ' THEN 1 ELSE 0 END) AS wz FROM docs WHERE day>=? AND day<?";
    const row=await db.prepare(sql).bind(period.start,period.end).first();
    counts.belleville=result(row?.pz,row?.wz);
    for(const w of bel)counts[w.id]=counts.belleville;
  }
  if(boxes.length&&present.has('fr_sessions')&&present.has('fr_session_lines')){
    const ids=boxes.map(w=>w.id);
    const sql="SELECT s.warehouse_id,COUNT(DISTINCT CASE WHEN l.direction='ZWROT' THEN s.id END) AS pz,COUNT(DISTINCT CASE WHEN l.direction='POBRANIE' THEN s.id END) AS wz FROM fr_sessions s JOIN fr_session_lines l ON l.session_id=s.id WHERE s.warehouse_id IN ("+ids.map(()=>'?').join(',')+") AND julianday(s.saved_at)>=julianday(?) AND julianday(s.saved_at)<julianday(?) GROUP BY s.warehouse_id";
    const rows=await selectRows(db,sql,[...ids,period.utcStart,period.utcEnd]);
    for(const id of ids){const row=rows.find(x=>x.warehouse_id===id);counts[id]=result(row?.pz,row?.wz);}
  }
  return {ok:true,week:period.week,year:period.year,counts};
}

export async function onRequestGet({request,env}){
  if(!workerAuthReady(env))return error('Panel biurowy nie jest skonfigurowany.',503);
  let user;
  try{user=await verifyWorkerSession(request,env) || await verifyRememberSession(request,env);}
  catch{return error('Nie można potwierdzić sesji.',503);}
  if(!user)return error('Zaloguj się do panelu.',401);
  if(!user.apps?.office||!ALLOWED.has(user.role))return error('Brak dostępu do panelu biurowego.',403);
  const url=new URL(request.url);
  let authorizedWarehouses;
  try{
    const isOwner=user.role==='ADMIN'&&
      String(user.nickname||'').trim().toUpperCase()==='JJ';
    authorizedWarehouses=await officeWarehouses(env.DB,user.id,user.markets,isOwner);
  }catch(e){console.error('Office grants lookup failed',e?.name||'Error');return error('Brak dostępu do magazynów.',503);}
  const view=url.searchParams.get('view')||'warehouses';
  const permissions=user.features||{};
  const needed={
    stocks:'stocks',part:'stocks',partPhoto:'stocks',nokStock:'stocks',
    frMarketOverview:'stocks',frCatalog:'stocks',frBoxCatalog:'stocks',frCatalogPhoto:'stocks',bovisCatalog:'stocks',bovisCatalogPhoto:'stocks',frBoxVisits:'stocks',vehicleCatalog:'stocks',vehicleCrews:'stocks',vehicleInventories:'stocks',frStockDiscrepancies:'stocks',
    inventories:'inventory',inventoryLines:'inventory'
  }[view];
  if(needed&&permissions[needed]===false)return error('Brak uprawnień do tej funkcji.',403);
  if(view==='documents'||view==='document'){
    const direction=url.searchParams.get('direction');
    if(direction==='PZ'&&permissions.pz===false||
       direction==='WZ'&&permissions.wz===false)
      return error('Brak uprawnień do tej operacji.',403);
  }
  if(view==='warehouses'){
    // Only this authenticated employee's given name is needed for the greeting.
    // No surname, phone, or other private profile data leaves the server.
    let firstName='';
    try{
      if(await tableExists(env.DB,'user_private_profiles')){
        const profile=await env.DB.prepare(
          'SELECT first_name FROM user_private_profiles WHERE user_id=? LIMIT 1'
        ).bind(user.id).first();
        firstName=String(profile?.first_name||'').trim().slice(0,60);
      }
    }catch(err){
      console.error('Office greeting name unavailable',err?.name||'Error');
    }
    // Hide deliberately archived locations from the owner's operational menu.
    // The archive remains available through Admin; no historical records are deleted.
    let archivedFrenchWarehouses=[];
    if(user.role==='ADMIN'&&String(user.nickname||'').trim().toUpperCase()==='JJ'&&
       await tableExists(env.DB,'warehouse_admin_state')){
      const rows=await selectRows(env.DB,
        'SELECT w.id,w.name FROM warehouse_admin_state a JOIN warehouses w '+
        "ON w.id=a.warehouse_id WHERE a.archived_at IS NOT NULL AND w.country_code='FR'");
      archivedFrenchWarehouses=rows.map(row=>({id:row.id,name:row.name}));
    }
    if(user.role==='ADMIN'&&String(user.nickname||'').trim().toUpperCase()==='JJ'&&
       await tableExists(env.DB,'warehouse_layout_hides')){
      const hidden=await selectRows(env.DB,
        'SELECT label FROM warehouse_layout_hides');
      archivedFrenchWarehouses.push(...hidden.map(row=>({
        id:'HIDDEN_LAYOUT',name:row.label
      })));
    }
    return workerJson({ok:true,user:{...user,firstName},
      warehouses:authorizedWarehouses,archivedFrenchWarehouses});
  }
  if(view==='frHomeMovements'){
    if(!user.markets?.FR)return error('Brak dostępu do rynku Francja.',403);
    try{return workerJson(await frHomeMovements(env.DB,user,authorizedWarehouses));}
    catch(e){console.error('French home movements unavailable',e?.name||'Error');return error('Nie udało się odczytać ruchów magazynowych.',503);}
  }
  if(view==='frMarketOverview'){
    // This whole-market summary is reserved for the protected JJ owner;
    // regular Office accounts stay scoped to their existing warehouses.
    if(!user.markets?.FR||user.role!=='ADMIN'||
       String(user.nickname||'').trim().toUpperCase()!=='JJ')
      return error('Brak dostępu do podsumowania rynku Francja.',403);
    // Counts are based on real active D1 warehouses; never include layout-only
    // Bovis demonstration machines or guessed module balances.
    const allFr=await env.DB.prepare(
      "SELECT COUNT(*) AS amount FROM warehouses WHERE country_code='FR' AND active=1"
    ).first();
    let parts=null;
    if(await tableExists(env.DB,'warehouse_stock')){
      const stocked=await env.DB.prepare(
        "SELECT COALESCE(SUM(s.quantity),0) AS amount FROM warehouse_stock s "+
        "JOIN warehouses w ON w.id=s.warehouse_id "+
        "WHERE w.country_code='FR' AND w.active=1"
      ).first();
      parts=Number(stocked?.amount||0);
    }
    return workerJson({ok:true,warehouses:Number(allFr?.amount||0),parts,modules:null});
  }
  if(view==='frStockDiscrepancies'){
    // Show FR shortages only for warehouses this Office user can access.
    // No test data, stock changes or admin rights are needed.
    const fr=authorizedWarehouses.filter(w=>w.country_code==='FR');
    if(!user.markets?.FR||!fr.length)return workerJson({ok:true,rows:[]});
    try{
      if(!await tableExists(env.DB,'fr_stock_discrepancies'))
        return workerJson({ok:true,rows:[]});
      const ids=[...new Set(fr.map(w=>w.id))];
      const placeholders=ids.map(()=>'?').join(',');
      const rows=(await env.DB.prepare(
        'SELECT d.session_id AS sessionId,d.warehouse_id AS warehouseId,'+
        'w.name AS warehouseName,d.part_id AS partId,p.name AS partName,'+
        'p.sap_number AS sap,u.name AS team,v.registration_number AS plate,'+
        's.saved_at AS date,d.stock_before AS stockBefore,'+
        'd.picked_qty AS pickedQty,d.returned_qty AS returnedQty,'+
        'd.shortage_qty AS missingQty '+
        'FROM fr_stock_discrepancies d '+
        'JOIN fr_sessions s ON s.id=d.session_id '+
        'JOIN warehouses w ON w.id=d.warehouse_id '+
        'JOIN parts p ON p.id=d.part_id '+
        'JOIN users u ON u.id=s.user_id '+
        'JOIN vehicles v ON v.id=s.vehicle_id '+
        "WHERE d.status='PENDING' AND d.warehouse_id IN ("+placeholders+") "+
        'ORDER BY s.saved_at DESC,d.session_id DESC LIMIT 200'
      ).bind(...ids).all()).results||[];
      return workerJson({ok:true,rows});
    }catch(err){
      console.error('FR stock discrepancy lookup failed',err?.name||'Error');
      return error('Nie udało się pobrać niezgodności stanów FR.',503);
    }
  }
  // French BOX visit history: real confirmed sessions only, shared by
  // the warehouse and crew views. No fake visits or extra stock writes.
  if(view==='frBoxVisits'){
    const boxIds=authorizedWarehouses.filter(w=>w.country_code==='FR'&&
      ['FR-TOULOUSE','FR-PARIS'].includes(w.id)).map(w=>w.id);
    if(!boxIds.length)return error('Brak dostępu do magazynów BOX.',403);
    try{
      if(!await tableExists(env.DB,'fr_visits')||
         !await tableExists(env.DB,'fr_sessions')||
         !await tableExists(env.DB,'fr_session_lines'))
        return workerJson({ok:true,visits:[],limit:200});
      const placeholders=boxIds.map(()=>'?').join(',');
      const sql='WITH recent AS ('+
        'SELECT v.id FROM fr_visits v WHERE v.warehouse_id IN ('+placeholders+') '+
        'AND EXISTS(SELECT 1 FROM fr_sessions x WHERE x.visit_id=v.id) '+
        'ORDER BY v.started_at DESC,v.id DESC LIMIT 200) '+
        'SELECT v.id AS visitId,v.warehouse_id AS warehouseId,'+
        'v.started_at AS startedAt,v.ended_at AS endedAt,'+
        'v.user_id AS userId,COALESCE(u.name,v.user_id) AS team,'+
        "COALESCE(car.registration_number,'') AS plate,"+
        's.id AS sessionId,s.comment,s.saved_at AS sessionAt,'+
        'l.part_id AS partId,p.part_number AS partNumber,p.name AS partName,'+
        'l.direction,l.quantity '+
        'FROM recent r JOIN fr_visits v ON v.id=r.id '+
        'JOIN fr_sessions s ON s.visit_id=v.id '+
        'JOIN fr_session_lines l ON l.session_id=s.id '+
        'JOIN parts p ON p.id=l.part_id '+
        'LEFT JOIN users u ON u.id=v.user_id '+
        'LEFT JOIN vehicles car ON car.id=v.vehicle_id '+
        'ORDER BY v.started_at DESC,v.id DESC,s.saved_at,s.id,l.part_id';
      const records=(await env.DB.prepare(sql).bind(...boxIds).all()).results||[];
      const visits=new Map();
      for(const record of records){
        let visit=visits.get(record.visitId);
        if(!visit){
          visit={id:record.visitId,warehouseId:record.warehouseId,
            startedAt:record.startedAt,endedAt:record.endedAt,
            userId:record.userId,team:record.team,plate:record.plate,
            note:'',lines:[]};
          visits.set(record.visitId,visit);
        }
        const comment=String(record.comment||'').trim();
        if(comment&&!visit.note.split(' / ').includes(comment))
          visit.note+=(visit.note?' / ':'')+comment;
        let line=visit.lines.find(x=>x.partId===record.partId);
        if(!line){
          line={partId:record.partId,code:record.partNumber||record.partId,
            name:record.partName,pickup:0,returned:0};
          visit.lines.push(line);
        }
        if(record.direction==='POBRANIE')line.pickup+=Number(record.quantity)||0;
        else if(record.direction==='ZWROT')line.returned+=Number(record.quantity)||0;
      }
      return workerJson({ok:true,visits:[...visits.values()],limit:200});
    }catch(err){
      console.error('French BOX visit history',err?.name||'Error');
      return error('Nie udało się pobrać historii wizyt BOX z D1.',503);
    }
  }
  if(view==='vehicleInventories'){
    // In France, inventory and movement history belongs to the crew, not the plate.
    const privileged=user.role==='ADMIN'&&
      String(user.nickname||'').trim().toUpperCase()==='JJ';
    if(!privileged&&!authorizedWarehouses.some(w=>w.country_code==='FR'))
      return error('Brak dostępu do samochodów francuskich.',403);
    const crewId=String(url.searchParams.get('userId')||'');
    if(!/^[A-Za-z0-9_-]{8,120}$/.test(crewId))
      return error('Nieprawidłowa ekipa.',400);
    try{
      const hasSettings=await tableExists(env.DB,'user_access_settings');
      const accessClause=(hasSettings
        ?'EXISTS(SELECT 1 FROM user_access_settings s '+
          'WHERE s.user_id=u.id AND s.fr_enabled=1) OR ':'')+
        'EXISTS(SELECT 1 FROM user_warehouse_access a JOIN warehouses w '+
        "ON w.id=a.warehouse_id WHERE a.user_id=u.id AND w.country_code='FR')";
      const target=await env.DB.prepare(
        "SELECT 1 FROM users u WHERE u.id=? AND u.role_code='EKIPA' AND ("+
        accessClause+') LIMIT 1'
      ).bind(crewId).first();
      if(!target)return error('Nie znaleziono ekipy francuskiej.',404);
      if(!await tableExists(env.DB,'fr_vehicle_events')||
         !await tableExists(env.DB,'fr_vehicle_event_lines'))
        return workerJson({ok:true,inventories:[],movements:[]});
      const rows=(await env.DB.prepare(
        'SELECT e.id,e.user_id AS userId,e.vehicle_id AS vehicleId,'+
        'e.event_at AS date,l.part_id AS partId,'+
        'l.quantity_before AS qtyBefore,l.quantity_after AS qtyAfter '+
        'FROM fr_vehicle_events e '+
        'JOIN fr_vehicle_event_lines l ON l.event_id=e.id '+
        "WHERE e.user_id=? AND e.type='INWENTARYZACJA' "+
        'ORDER BY e.event_at DESC,e.id DESC,l.part_id'
      ).bind(crewId).all()).results||[];
      const map=new Map();
      for(const line of rows){
        if(!map.has(line.id))map.set(line.id,{
          id:line.id,userId:line.userId,vehicleId:line.vehicleId,
          date:line.date,lines:[]
        });
        map.get(line.id).lines.push({
          partId:line.partId,
          before:line.qtyBefore===null?null:Number(line.qtyBefore),
          counted:Number(line.qtyAfter)
        });
      }
      // Movements for these reports must be read by crew, without the
      // global 250-line limit of the simple crew overview.
      let movements=[];
      if(await tableExists(env.DB,'fr_sessions')&&
         await tableExists(env.DB,'fr_session_lines')){
        movements=(await env.DB.prepare(
          'SELECT s.id AS sessionId,s.user_id AS userId,'+
          's.vehicle_id AS vehicleId,s.saved_at AS date,'+
          's.warehouse_id AS warehouseId,w.name AS warehouseName,'+
          'l.direction,l.quantity,l.part_id AS partId,p.name AS partName '+
          'FROM fr_sessions s JOIN fr_session_lines l ON l.session_id=s.id '+
          'JOIN warehouses w ON w.id=s.warehouse_id '+
          'JOIN parts p ON p.id=l.part_id WHERE s.user_id=? '+
          'ORDER BY s.saved_at DESC,s.id DESC'
        ).bind(crewId).all()).results||[];
      }
      return workerJson({ok:true,inventories:[...map.values()],movements});
    }catch(err){
      console.error('FR vehicle inventory history lookup',err?.name||'Error');
      return error('Nie udało się pobrać historii inwentaryzacji.',503);
    }
  }
  if(view==='vehicleCrews'){
    // A crew belongs to a market, not permanently to an outsourced warehouse.
    const privileged=user.role==='ADMIN'&&
      String(user.nickname||'').trim().toUpperCase()==='JJ';
    const frAccess=authorizedWarehouses.filter(w=>w.country_code==='FR');
    if(!privileged&&!frAccess.length)
      return error('Brak dostępu do ekip francuskich.',403);
    try{
      const settingsExist=await tableExists(env.DB,'user_access_settings');
      const accessFilter=settingsExist
        ?("EXISTS(SELECT 1 FROM user_access_settings s "+
          "WHERE s.user_id=u.id AND s.fr_enabled=1) OR "+
          "(NOT EXISTS(SELECT 1 FROM user_access_settings s WHERE s.user_id=u.id) "+
          "AND EXISTS(SELECT 1 FROM user_warehouse_access a JOIN warehouses w "+
          "ON w.id=a.warehouse_id WHERE a.user_id=u.id AND w.country_code='FR'))")
        :("EXISTS(SELECT 1 FROM user_warehouse_access a JOIN warehouses w "+
          "ON w.id=a.warehouse_id WHERE a.user_id=u.id AND w.country_code='FR')");
      const rows=await env.DB.prepare(
        'SELECT u.id,u.name FROM users u '+
        "WHERE u.active=1 AND u.role_code='EKIPA' AND ("+accessFilter+") "+
        'ORDER BY u.name COLLATE NOCASE LIMIT 250'
      ).all();
      const crews=(rows.results||[]).map(x=>({
        id:x.id,team:x.name,plate:null,vehicleId:null,stock:{},
        inventory:false,lastInventory:null,missedWeeks:[],inventoryDue:false
      }));
      const hasUsage=await tableExists(env.DB,'fr_vehicle_usage');
      const hasEvents=await tableExists(env.DB,'fr_vehicle_events');
      const hasSessions=await tableExists(env.DB,'fr_sessions');
      if(hasUsage&&crews.length){
        const usage=(await env.DB.prepare(
          'SELECT a.user_id,a.vehicle_id,v.registration_number '+
          'FROM fr_vehicle_usage a JOIN vehicles v ON v.id=a.vehicle_id AND v.active=1'
        ).all()).results||[];
        const byUser=new Map(usage.map(x=>[x.user_id,x]));
        for(const crew of crews){
          const record=byUser.get(crew.id);
          if(record){crew.plate=record.registration_number;crew.vehicleId=record.vehicle_id;}
        }
        // Crew stock is independent even if several teams report the same plate.
        const hasCrewStock=await tableExists(env.DB,'fr_crew_stock');
        const balances=hasCrewStock?(await env.DB.prepare(
          'SELECT user_id,part_id,quantity FROM fr_crew_stock'
        ).all()).results||[]:[];
        const stocks=new Map();
        for(const item of balances){
          if(!stocks.has(item.user_id))stocks.set(item.user_id,{});
          stocks.get(item.user_id)[item.part_id]=Number(item.quantity);
        }
        for(const crew of crews)crew.stock=stocks.get(crew.id)||{};
        const hasFirst=await tableExists(env.DB,'fr_crew_first_inventory');
        const firstUsers=hasFirst?(await env.DB.prepare(
          'SELECT user_id FROM fr_crew_first_inventory'
        ).all()).results||[]:[];
        const finished=new Set(firstUsers.map(x=>x.user_id));
        for(const crew of crews)crew.inventory=finished.has(crew.id);
        if(hasEvents){
          const events=(await env.DB.prepare(
            "SELECT user_id,MAX(event_at) AS last_at FROM fr_vehicle_events "+
            "WHERE type='INWENTARYZACJA' GROUP BY user_id"
          ).all()).results||[];
          const last=new Map(events.map(x=>[x.user_id,x.last_at]));
          for(const crew of crews)if(crew.inventory)
            crew.lastInventory=last.get(crew.id)||null;
        }
      }
      // Weekly status belongs to the crew (user_id), not to a registration plate.
      // Tracking begins only when Admin enables the schedule; historical weeks are
      // never manufactured retroactively.
      const weekly=await readFrWeeklySettings(env.DB);
      if(weekly.enabled&&crews.length&&hasEvents){
        const recent=(await env.DB.prepare(
          "SELECT user_id,event_at FROM fr_vehicle_events "+
          "WHERE type='INWENTARYZACJA' AND event_at >= "+
          "datetime(?, '-8 days') ORDER BY event_at DESC"
        ).bind(weekly.startedAt||new Date().toISOString()).all()).results||[];
        if(await tableExists(env.DB,'fr_car_claims')){
          const pending=(await env.DB.prepare(
            "SELECT user_id,updated_at AS event_at FROM fr_car_claims "+
            "WHERE status='PENDING' AND inventory_json IS NOT NULL"
          ).all()).results||[];
          recent.push(...pending);
        }
        const byCrew=new Map();
        for(const e of recent) {
          if(!byCrew.has(e.user_id))byCrew.set(e.user_id,[]);
          byCrew.get(e.user_id).push(e);
        }
        for(const crew of crews){
          const status=weeklyInventoryStatus(weekly,byCrew.get(crew.id)||[]);
          crew.missedWeeks=status.missedWeeks;
          crew.inventoryDue=status.due;
        }
      }
      let history=[];
      if(hasSessions&&await tableExists(env.DB,'fr_session_lines')){
        history=(await env.DB.prepare(
          'SELECT s.id AS sessionId,s.user_id AS userId,s.vehicle_id AS vehicleId,'+
          's.warehouse_id AS warehouseId,w.name AS warehouseName,s.saved_at AS date,'+
          'l.direction,l.quantity,p.id AS partId,p.name AS partName '+
          'FROM fr_sessions s JOIN fr_session_lines l ON l.session_id=s.id '+
          'JOIN parts p ON p.id=l.part_id '+
          'JOIN warehouses w ON w.id=s.warehouse_id '+
          'ORDER BY s.saved_at DESC,s.id DESC LIMIT 250'
        ).all()).results||[];
      }
      const hasClaims=await tableExists(env.DB,'fr_car_claims');
      if(hasClaims&&crews.length){
        const pending=(await env.DB.prepare(
          "SELECT user_id,requested_plate,inventory_json FROM fr_car_claims "+
          "WHERE status='PENDING'"
        ).all()).results||[];
        const claims=new Map(pending.map(row=>[row.user_id,row]));
        for(const crew of crews){
          const claim=claims.get(crew.id);
          // Directly linked car wins over obsolete pre-approval requests.
          if(!claim||crew.vehicleId)continue;
          crew.carPending=true;
          crew.plate=claim.requested_plate;
          crew.vehicleId=null;
          crew.lastInventory=null;
          crew.inventory=Boolean(claim.inventory_json);
          crew.stock={};
          if(claim.inventory_json){
            try{
              const snapshot=JSON.parse(claim.inventory_json);
              if(Array.isArray(snapshot))
                for(const row of snapshot)crew.stock[row.id]=Number(row.qty);
            }catch{crew.inventory=false;}
          }
        }
      }
      return workerJson({ok:true,crews,history});
    }catch(err){
      console.error('French D1 crew stock lookup',err?.name||'Error');
      return error('Nie udało się pobrać ekip i stanów francuskich.',503);
    }
  }
  if(view==='vehicleCatalog'){
    // Exactly the same D1-backed equipment category that Admin uses.
    // This is not vehicle stock: no crew balances or test car records included.
    try{
      const catalogue=await getVehicleCatalogue(env.DB);
      return workerJson({ok:true,...catalogue});
    }catch(err){
      console.error('Vehicle Office catalogue read failed',err?.name||'Error');
      return error('Nie udało się pobrać katalogu części samochodowych.',503);
    }
  }
  // A BOX without an active D1 warehouse can still display its 78 catalogue
  // references in the owner's layout preview, but NEVER fabricated balances.
  if(view==='frBoxCatalog'){
    if(user.role!=='ADMIN'||String(user.nickname||'').trim().toUpperCase()!=='JJ')
      return error('Brak uprawnień do katalogu BOX.',403);
    const boxId=url.searchParams.get('warehouse')||'';
    if(!['FR-TOULOUSE','FR-PARIS'].includes(boxId))
      return error('Nieprawidłowy magazyn BOX.',400);
    try{
      return workerJson({ok:true,...await readFrBoxOfficeParts(env.DB,boxId)});
    }catch(err){
      console.error('Office FR BOX catalogue read failed',err?.name||'Error');
      return error('Nie udało się pobrać katalogu BOX.',503);
    }
  }
  // An authorized Office administrator can view the common parts catalogue in
  // French layout-only warehouses. No warehouse inventory is created or inferred.
  if(['frCatalog','frCatalogPhoto','bovisCatalog','bovisCatalogPhoto'].includes(view)){
    const owner=user.role==='ADMIN'&&String(user.nickname||'').trim().toUpperCase()==='JJ';
    const bovis=view==='bovisCatalog'||view==='bovisCatalogPhoto';
    if(!owner&&!(bovis&&user.markets?.FR&&permissions.bovis===true))
      return error('Brak uprawnień do katalogu.',403);
    const partId=url.searchParams.get('part')||'';
    if(partId&&!PART.test(partId))return error('Nieprawidłowa część.',400);
    try{
      if(view==='frCatalogPhoto'||view==='bovisCatalogPhoto'){
        if(!partId)return error('Nieprawidłowa część.',400);
        if(await tableExists(env.DB,'pl_part_photo_objects')){
          const ref=await getPhotoObject(env.DB,partId);
          if(ref){
            if(!env.PART_PHOTOS)return error('Zdjęcie jest niedostępne.',503);
            return await readPhotoResponse(env,ref)||
              error('Nie znaleziono zdjęcia.',404);
          }
        }
        if(!await tableExists(env.DB,'pl_part_photos'))
          return error('Nie znaleziono zdjęcia.',404);
        const photo=await env.DB.prepare(
          'SELECT ph.mime_type,ph.photo_base64 FROM pl_part_photos ph '+
          'JOIN parts p ON p.id=ph.part_id AND p.active=1 WHERE ph.part_id=?'
        ).bind(partId).first();
        if(!photo)return error('Nie znaleziono zdjęcia.',404);
        return new Response(Uint8Array.from(atob(photo.photo_base64),c=>c.charCodeAt(0)),{
          status:200,headers:{'Content-Type':photo.mime_type,
            'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
        });
      }
      const hasIndices=await tableExists(env.DB,'pl_part_index_migrations');
      const indexJoin=hasIndices
        ?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'';
      const indexColumn=hasIndices?'COALESCE(ix.new_index,p.part_number)':'p.part_number';
      if(partId){
        const hasPhotos=await tableExists(env.DB,'pl_part_photos');
        const hasR2=await tableExists(env.DB,'pl_part_photo_objects');
        const photoTest=[
          hasR2?'EXISTS(SELECT 1 FROM pl_part_photo_objects r2 WHERE r2.part_id=p.id)':null,
          hasPhotos?'EXISTS(SELECT 1 FROM pl_part_photos ph WHERE ph.part_id=p.id)':null
        ].filter(Boolean).join(' OR ');
        const part=await env.DB.prepare(
          'SELECT p.id,'+indexColumn+' AS part_number,p.name,p.sap_number,'+
          'NULL AS quantity,'+(photoTest?'('+photoTest+')':'0')+' AS has_photo '+
          'FROM parts p '+indexJoin+'WHERE p.id=? AND p.active=1'
        ).bind(partId).first();
        if(!part)return error('Nie znaleziono części.',404);
        return workerJson({ok:true,part,delivery:null,inventory:null});
      }
      const parts=await selectRows(env.DB,
        'SELECT p.id,'+indexColumn+' AS part_number,p.name,p.sap_number,'+
        'NULL AS quantity FROM parts p '+indexJoin+
        'WHERE p.active=1 ORDER BY p.name COLLATE NOCASE,p.id LIMIT 3000');
      return workerJson({ok:true,parts});
    }catch(ex){
      console.error('French shared catalogue read failed',ex?.name||'Error');
      return error('Nie można pobrać katalogu części.',503);
    }
  }
  const warehouseId=url.searchParams.get('warehouse')||'';
  if(!WAREHOUSE.test(warehouseId))return error('Nieprawidłowy magazyn.');
  const authorizedWarehouse=authorizedWarehouses.find(w=>w.id===warehouseId);
  if(!authorizedWarehouse)return error('Brak uprawnień do tego magazynu.',403);
  // In FR self-storage BOXes, recorded mobile sessions are real receipts
  // (ZWROT -> PZ) and issues (POBRANIE -> WZ). No Polish document tables used.
  if(authorizedWarehouse.country_code==='FR' &&
     (view==='documents'||view==='document')){
    if(!['FR-TOULOUSE','FR-PARIS'].includes(warehouseId))
      return error('Historia pobrań i zwrotów nie jest jeszcze dostępna dla tego magazynu.',409);
    const direction=url.searchParams.get('direction')||'';
    if(!['PZ','WZ'].includes(direction))return error('Nieprawidłowy typ operacji.');
    try{
      if(view==='documents'){
        const focus=(url.searchParams.get('focus')||'').trim();
        if(focus&&!/^[A-Za-z0-9_-]{8,120}$/.test(focus))
          return error('Nieprawidłowy numer operacji.');
        return workerJson(await frenchBoxDocuments(env.DB,warehouseId,direction,
          url.searchParams.get('term')||'',focus));
      }
      const id=(url.searchParams.get('id')||'').trim();
      if(!/^[A-Za-z0-9_-]{8,120}$/.test(id))
        return error('Nieprawidłowy numer operacji.');
      return workerJson(await frenchBoxDocumentLines(env.DB,warehouseId,direction,id));
    }catch(err){
      console.error('French BOX Office movements unavailable',err?.name||'Error');
      return error('Nie udało się pobrać ruchów magazynu BOX z D1.',503);
    }
  }
  // Do not mistake PL-specific PZ/WZ/NOK tables for French operational history.
  if(authorizedWarehouse.country_code==='FR' &&
     !['stocks','part','partPhoto'].includes(view))
    return error('Moduł francuski jest przygotowywany; obecnie dostępne są stany i karty części.',409);
  try{
    if(view==='partPhoto') {
      const partId=url.searchParams.get('part')||'';
      if(!PART.test(partId))return error('Nieprawidłowa część.',400);
      if(await tableExists(env.DB,'pl_part_photo_objects')){
        const ref=await getPhotoObject(env.DB,partId);
        if(ref){
          if(!env.PART_PHOTOS)return error('Magazyn zdjęć R2 niedostępny.',503);
          const reply=await readPhotoResponse(env,ref);
          return reply||error('Brak pliku zdjęcia w R2.',404);
        }
      }
      if(!await tableExists(env.DB,'pl_part_photos'))return error('Brak zdjęcia.',404);
      const photo=await env.DB.prepare(
        'SELECT ph.mime_type,ph.photo_base64 FROM pl_part_photos ph '+
        'JOIN parts p ON p.id=ph.part_id AND p.active=1 WHERE ph.part_id=?'
      ).bind(partId).first();
      if(!photo)return error('Brak zdjęcia.',404);
      const image=Uint8Array.from(atob(photo.photo_base64),c=>c.charCodeAt(0));
      return new Response(image,{status:200,headers:{
        'Content-Type':photo.mime_type,
        'Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff'
      }});
    }
    if(view==='stocks'){
      if(authorizedWarehouse.country_code==='FR'&&
         ['FR-TOULOUSE','FR-PARIS'].includes(warehouseId)){
        // Only the 78 BOX references; all amounts are read live from D1.
        return workerJson({ok:true,warehouseId,
          ...await readFrBoxOfficeParts(env.DB,warehouseId)});
      }
      const isNewFrBox=authorizedWarehouse.country_code==='FR'&&
        warehouseId.startsWith('FR-BOX-');
      const hasIndices=await tableExists(env.DB,'pl_part_index_migrations');
      const displayNames=warehouseId==='PL-TYCHY'&&await hasTychyStockDisplayNames(env.DB);
      const parts=await selectRows(env.DB,
        'SELECT p.id,'+
        (hasIndices?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+
        ' AS part_number,p.name,p.sap_number,s.quantity '+
        (displayNames?',dn.display_name AS stock_display_name ':'')+
        'FROM parts p LEFT JOIN warehouse_stock s ON s.part_id=p.id AND s.warehouse_id=? '+
        (hasIndices?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
        (displayNames?'LEFT JOIN pl_tychy_stock_display_names dn ON dn.part_id=p.id ':'')+
        'WHERE p.active=1 '+
        'ORDER BY p.name COLLATE NOCASE,p.id LIMIT 3000',
        [warehouseId]);
      const allowed=isNewFrBox
        ?new Set((await activeBoxCatalogItems(env.DB)).map(item=>item.part_id)):null;
      return workerJson({ok:true,warehouseId,
        parts:isNewFrBox?parts.filter(part=>allowed.has(part.id))
          .map(part=>({...part,quantity:Number(part.quantity??0)})):parts});
    }
    if(view==='nokStock'){
      if(!await tableExists(env.DB,'pl_nok_stock'))
        return workerJson({ok:true,parts:[]});
      const hasIndices=await tableExists(env.DB,'pl_part_index_migrations');
      const displayNames=warehouseId==='PL-TYCHY'&&await hasTychyStockDisplayNames(env.DB);
      const parts=await selectRows(env.DB,
        'SELECT p.id,p.name,p.sap_number,'+
        (hasIndices?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+
        ' AS part_number,n.quantity '+
        (displayNames?',dn.display_name AS stock_display_name ':'')+
        'FROM pl_nok_stock n JOIN parts p ON p.id=n.part_id '+
        (hasIndices?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
        (displayNames?'LEFT JOIN pl_tychy_stock_display_names dn ON dn.part_id=p.id ':'')+
        'WHERE n.warehouse_id=? AND n.quantity>0 ORDER BY p.name COLLATE NOCASE,p.id LIMIT 3000',
        [warehouseId]);
      return workerJson({ok:true,warehouseId,parts});
    }
    if(view==='part'){
      const partId=url.searchParams.get('part')||'';
      if(!PART.test(partId))return error('Nieprawidłowa część.');
      const hasIndices=await tableExists(env.DB,'pl_part_index_migrations');
      const hasPhotos=await tableExists(env.DB,'pl_part_photos');
      const hasR2Photos=await tableExists(env.DB,'pl_part_photo_objects');
      const photoFlags=[
        hasR2Photos?'EXISTS(SELECT 1 FROM pl_part_photo_objects r2 WHERE r2.part_id=p.id)':null,
        hasPhotos?'EXISTS(SELECT 1 FROM pl_part_photos ph WHERE ph.part_id=p.id)':null
      ].filter(Boolean).join(' OR ');
      const part=await env.DB.prepare(
        'SELECT p.id,p.name,p.sap_number,'+
        (hasIndices?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+
        ' AS part_number,s.quantity '+
        (photoFlags?' ,('+photoFlags+') AS has_photo ':
          ' ,0 AS has_photo ')+
        'FROM parts p LEFT JOIN warehouse_stock s ON s.part_id=p.id AND s.warehouse_id=? '+
        (hasIndices?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
        'WHERE p.id=? AND p.active=1'
      ).bind(warehouseId,partId).first();
      if(!part)return error('Nie znaleziono części.',404);
      let delivery=null,inventory=null;
      if(await tableExists(env.DB,'pl_warehouse_session_lines')){
        delivery=await env.DB.prepare(
          "SELECT s.committed_at AS date,l.quantity FROM pl_warehouse_sessions s "+
          "JOIN pl_warehouse_session_lines l ON l.session_id=s.id "+
          "WHERE s.warehouse_id=? AND l.part_id=? AND l.direction='PZ' "+
          'ORDER BY s.committed_at DESC,s.id DESC LIMIT 1'
        ).bind(warehouseId,partId).first();
      }
      if(await tableExists(env.DB,'pl_warehouse_inventory_changes')){
        inventory=await env.DB.prepare(
          'SELECT i.committed_at AS date FROM pl_warehouse_inventory_changes c '+
          'JOIN pl_warehouse_inventories i ON i.id=c.inventory_id '+
          'WHERE c.warehouse_id=? AND c.part_id=? '+
          'ORDER BY i.committed_at DESC,i.id DESC LIMIT 1'
        ).bind(warehouseId,partId).first();
      }
      return workerJson({ok:true,part,delivery,inventory});
    }
    if(view==='documents'){
      const direction=url.searchParams.get('direction')||'';
      if(!['PZ','WZ'].includes(direction))return error('Nieprawidłowy typ dokumentu.');
      if(!await tableExists(env.DB,'pl_warehouse_sessions'))
        return workerJson({ok:true,documents:[],total:0,matched:0});
      const term=(url.searchParams.get('term')||'').trim().slice(0,100);
      const focus=(url.searchParams.get('focus')||'').trim();
      const balancePart=(url.searchParams.get('balancePart')||'').trim();
      const balanceFrom=(url.searchParams.get('from')||'').trim();
      if(balancePart&&(warehouseId!=='PL-TYCHY'||!PART.test(balancePart)||permissions.stocks===false))return error('Brak dostępu do wyjaśnienia bilansu.',403);
      if(balanceFrom&&!/^\d{4}-\d{2}-\d{2}$/.test(balanceFrom))return error('Nieprawidłowa data.');
      if(focus&&!SESSION.test(focus))return error('Nieprawidłowy identyfikator dokumentu.');
      const relatedDirection=direction==='PZ'?'WZ':'PZ';
      // Read both legacy "NAZWA | REJ: TABLICA" rows and newer sessions
      // with a dedicated registration_plate column, without modifying D1.
      const columns=await env.DB.prepare('PRAGMA table_info(pl_warehouse_sessions)').all();
      const hasRegistrationPlate=(columns.results||[]).some(col=>col.name==='registration_plate');
      const hasComments=await tableExists(env.DB,'pl_warehouse_session_comments');
      const tychPz=warehouseId==='PL-TYCHY'&&direction==='PZ';
      const tychWz=warehouseId==='PL-TYCHY'&&direction==='WZ';
      const hasVehicle=(tychWz||tychPz)&&columns.results.some(c=>c.name==='route_vehicle_return');
      const hasReturnLinks=tychPz&&await tableExists(env.DB,'pl_route_tychy_receipts');
      const hasOfficeComments=tychPz&&await tableExists(env.DB,'pl_pz_office_comments');
      const hasNok=await tableExists(env.DB,'pl_nok_session_lines');
      const lineSource='(SELECT session_id,direction,part_id,quantity,shortage_quantity,0 AS nok '+
        'FROM pl_warehouse_session_lines'+
        (hasNok?' UNION ALL SELECT session_id,direction,part_id,quantity,shortage_quantity,'+
          '1 AS nok FROM pl_nok_session_lines':'')+')';
      const join='FROM pl_warehouse_sessions s '+
        'JOIN '+lineSource+' l ON l.session_id=s.id '+
        'LEFT JOIN users u ON u.id=s.actor_id '+
        (hasComments?'LEFT JOIN pl_warehouse_session_comments c '+
          'ON c.session_id=s.id AND c.direction=l.direction ':'');
      let matching="AND (?='' OR LOWER(s.counterparty) LIKE '%'||LOWER(?)||'%' "+
        (hasRegistrationPlate
          ?"OR LOWER(COALESCE(s.registration_plate,'')) LIKE '%'||LOWER(?)||'%' "
          :'')+
        "OR LOWER(COALESCE(u.name,'')) LIKE '%'||LOWER(?)||'%' "+
        "OR s.committed_at LIKE '%'||?||'%' "+
        'OR EXISTS (SELECT 1 FROM '+lineSource+' x '+
        "JOIN parts p ON p.id=x.part_id WHERE x.session_id=s.id AND x.direction=? "+
        "AND (LOWER(p.name) LIKE '%'||LOWER(?)||'%' "+
        "OR LOWER(COALESCE(p.sap_number,'')) LIKE '%'||LOWER(?)||'%' "+
        "OR LOWER(COALESCE(p.part_number,'')) LIKE '%'||LOWER(?)||'%')))";
      let params=[warehouseId,direction,term,term,
        ...(hasRegistrationPlate?[term]:[]),
        term,term,direction,term,term,term];
      if(balancePart){
        matching='AND EXISTS(SELECT 1 FROM '+lineSource+' x WHERE x.session_id=s.id AND x.direction=? AND x.part_id=?) ';
        params=[warehouseId,direction,direction,balancePart];
        if(balanceFrom){matching+='AND s.committed_at>=? ';params.push(balanceFrom);}
      }
      const where='WHERE s.warehouse_id=? AND l.direction=? ';
      const count=await env.DB.prepare(
        'SELECT COUNT(DISTINCT s.id) AS n '+join+where
      ).bind(warehouseId,direction).first();
      const matches=await env.DB.prepare(
        'SELECT COUNT(DISTINCT s.id) AS n '+join+where+matching
      ).bind(...params).first();
      const fields='SELECT s.id,s.committed_at AS date,s.counterparty,'+
        (hasVehicle&&tychPz?"json_extract(s.route_vehicle_return,'$.pzExcess') AS pzExcessJson,s.route_vehicle_return IS NOT NULL AS vehiclePz,":"")+
        (hasVehicle&&tychWz?"json_extract(s.route_vehicle_return,'$.symbol') AS vehicleSymbol,json_extract(s.route_vehicle_return,'$.pendingSymbol') AS pendingSymbol,json_extract(s.route_vehicle_return,'$.confirmedSymbol') AS confirmedSymbol,":"")+
        (hasRegistrationPlate?'s.registration_plate,':'NULL AS registration_plate,')+
        'COALESCE(u.name,s.actor_id) AS worker,COUNT(l.part_id) AS positions,'+
        'COALESCE(SUM(l.quantity),0) AS units,'+
        'COALESCE(SUM(l.shortage_quantity),0) AS shortage,'+
        (hasComments?"COALESCE(MAX(c.comment),'') AS comment,":"'' AS comment,")+
        (tychPz?(hasReturnLinks?"EXISTS(SELECT 1 FROM pl_route_tychy_receipts tr WHERE tr.session_id=s.id)":"0")+" AS is_route_return,":"")+
        (hasReturnLinks?"(SELECT r.route_number FROM pl_route_tychy_receipts tr JOIN pl_routes r ON r.id=tr.route_id WHERE tr.session_id=s.id LIMIT 1) AS route_number,"+
          "(SELECT r.crew_symbol FROM pl_route_tychy_receipts tr JOIN pl_routes r ON r.id=tr.route_id WHERE tr.session_id=s.id LIMIT 1) AS route_crew,":"")+
        (hasOfficeComments?"(SELECT json_group_array(json_object('id',oc.id,'comment',oc.comment,'date',oc.created_at,'worker',COALESCE(ou.name,oc.actor_id))) FROM pl_pz_office_comments oc LEFT JOIN users ou ON ou.id=oc.actor_id WHERE oc.session_id=s.id) AS office_comments_json,":"")+
        'EXISTS (SELECT 1 FROM '+lineSource+' related '+
        "WHERE related.session_id=s.id AND related.direction='"+relatedDirection+"') AS has_related ";
      const docs=await selectRows(env.DB,fields+join+where+matching+
        ' GROUP BY s.id ORDER BY s.committed_at DESC,s.id DESC'+(balancePart?'':' LIMIT 200'),params);
      // Fetch a linked session even if it falls outside the 200 newest documents.
      if(focus&&!balancePart&&!docs.some(doc=>doc.id===focus)){
        const focused=await selectRows(env.DB,fields+join+where+
          'AND s.id=? GROUP BY s.id LIMIT 1',[warehouseId,direction,focus]);
        if(focused.length)docs.unshift(focused[0]);
      }
      let bulkLines=null;
      if(balancePart){
        const indexed=await tableExists(env.DB,'pl_part_index_migrations');
        bulkLines=Object.create(null);
        for(let i=0;i<docs.length;i+=200){
          const ids=docs.slice(i,i+200).map(d=>d.id);
          const lines=await selectRows(env.DB,
            'SELECT l.session_id,p.id AS part_id,p.sap_number,'+
            (indexed?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+
            ' AS part_number,p.name,l.quantity,l.nok,COALESCE(l.shortage_quantity,0) AS shortage_quantity '+
            'FROM '+lineSource+' l JOIN parts p ON p.id=l.part_id JOIN pl_warehouse_sessions s ON s.id=l.session_id '+
            (indexed?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
            'WHERE s.warehouse_id=? AND l.direction=? AND l.session_id IN (SELECT value FROM json_each(?)) '+
            'ORDER BY l.session_id,p.name COLLATE NOCASE,l.nok',[warehouseId,direction,JSON.stringify(ids)]);
          for(const line of lines)(bulkLines[line.session_id]||=[]).push(line);
        }
      }
      return workerJson({
        ok:true,...(bulkLines?{bulkLines}:{}),documents:docs.map(d=>{
          if(tychWz){
            const {vehicleSymbol,...row}=d;
            const party=d.confirmedSymbol||d.counterparty;
            return {...row,issueType:d.pendingSymbol&&!vehicleSymbol?'PENDING':tychIssueType(party,vehicleSymbol)};
          }
          if(tychPz&&d.pzExcessJson){
            d.pzExcess=JSON.parse(d.pzExcessJson);
            delete d.pzExcessJson;
          }
          if(!hasOfficeComments)return d;
          const {office_comments_json,...row}=d;
          return {...row,office_comments:JSON.parse(office_comments_json||'[]').sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))};
        }),total:Number(count?.n||0),matched:Number(matches?.n||0)
      });
    }
    if(view==='document'){
      const id=url.searchParams.get('id')||'';
      const direction=url.searchParams.get('direction')||'';
      if(!SESSION.test(id)||!['PZ','WZ'].includes(direction))return error('Nieprawidłowy dokument.');
      const indexed=await tableExists(env.DB,'pl_part_index_migrations');
      const hasNok=await tableExists(env.DB,'pl_nok_session_lines');
      const lineSource='(SELECT session_id,direction,part_id,quantity,shortage_quantity,0 AS nok '+
        'FROM pl_warehouse_session_lines'+
        (hasNok?' UNION ALL SELECT session_id,direction,part_id,quantity,shortage_quantity,'+
          '1 AS nok FROM pl_nok_session_lines':'')+')';
      const rows=await selectRows(env.DB,
        'SELECT p.sap_number,'+
        (indexed?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+
        ' AS part_number,p.name,l.quantity,l.nok,'+
        'COALESCE(l.shortage_quantity,0) AS shortage_quantity '+
        'FROM pl_warehouse_sessions s JOIN '+lineSource+' l ON l.session_id=s.id '+
        'JOIN parts p ON p.id=l.part_id '+
        (indexed?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
        'WHERE s.id=? AND s.warehouse_id=? AND l.direction=? '+
        'ORDER BY p.name COLLATE NOCASE,l.nok',[id,warehouseId,direction]);
      return workerJson({ok:true,lines:rows});
    }
    if(view==='inventories'){
      if(!await tableExists(env.DB,'pl_warehouse_inventories'))return workerJson({ok:true,inventories:[]});
      const rows=await selectRows(env.DB,
        'SELECT i.id,i.committed_at AS date,COALESCE(u.name,i.actor_id) AS worker,'+
        'COUNT(l.part_id) AS positions FROM pl_warehouse_inventories i '+
        'LEFT JOIN pl_warehouse_inventory_lines l ON l.inventory_id=i.id '+
        'LEFT JOIN users u ON u.id=i.actor_id '+
        "WHERE i.warehouse_id=? AND i.status='COMMITTED' "+
        'GROUP BY i.id ORDER BY i.committed_at DESC,i.id DESC LIMIT 200',[warehouseId]);
      return workerJson({ok:true,inventories:rows});
    }
    if(view==='inventory'){
      const id=url.searchParams.get('id')||'';
      if(!INVENTORY.test(id))return error('Nieprawidłowa inwentaryzacja.');
      const indexed=await tableExists(env.DB,'pl_part_index_migrations');
      const rows=await selectRows(env.DB,
        'SELECT p.sap_number,'+
        (indexed?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+
        ' AS part_number,p.name,c.quantity_before,c.quantity_after '+
        'FROM pl_warehouse_inventory_changes c JOIN parts p ON p.id=c.part_id '+
        'JOIN pl_warehouse_inventories i ON i.id=c.inventory_id '+
        (indexed?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
        "WHERE c.inventory_id=? AND c.warehouse_id=? AND i.status='COMMITTED' "+
        'ORDER BY p.name COLLATE NOCASE',[id,warehouseId]);
      return workerJson({ok:true,lines:rows});
    }
    return error('Nieznany widok.',400);
  }catch(err){
    console.error('Office API read failed',err?.name||'Error');
    return error('Nie udało się pobrać danych z D1.',503);
  }
}
