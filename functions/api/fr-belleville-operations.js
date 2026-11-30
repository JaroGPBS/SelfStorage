// Production Belleville operations. Never reads or deletes acceptance-test records.
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';
import {projectBelleville,ledgerKey,eventWarnings} from '../../lib/belleville-ledger.js';
import {listModuleCatalog,resolveCatalogueModule} from '../../lib/module-catalog.js';
const fail=(message,status=400)=>workerJson({ok:false,error:message},status);
const owner=u=>u?.role==='ADMIN'&&String(u.nickname||'').trim().toUpperCase()==='JJ'&&u.markets?.FR===true;
async function allowed(db,u){
 if(!u||u.markets?.FR!==true||!['ADMIN','MAGAZYNIER','KOORDYNATOR','KIEROWNIK'].includes(u.role))return false;
 if(owner(u))return true;
 return !!await db.prepare("SELECT 1 FROM user_warehouse_access a JOIN warehouses w ON w.id=a.warehouse_id WHERE a.user_id=? AND w.active=1 AND w.country_code='FR' AND (w.id='FR-BELLEVILLE' OR LOWER(w.name) LIKE '%belleville%') LIMIT 1").bind(u.id).first();
}
const str=(v,max=150,required=false)=>{
 if(v==null)v='';
 if(typeof v!=='string'||v.length>max||required&&!v.trim())throw Error('Nieprawidłowe pole.');
 return v.trim();
};
const array=(v,max=1000)=>{if(!Array.isArray(v)||v.length>max)throw Error('Nieprawidłowa lista.');return v;};
const qty=v=>{if(!Number.isSafeInteger(v)||v<1||v>100000)throw Error('Nieprawidłowa ilość.');return v;};
function mod(m,autoStatus=false){
 const serial=str(m?.serial,100,true).replace(/\s+/g,'').toUpperCase(),type=ledgerKey(str(m?.type,60,true)),status=m?.status;
 if(!/^[A-Z0-9][A-Z0-9._/-]*$/.test(serial)||!/\d/.test(serial)||(!autoStatus&&!['OK','NOK'].includes(status)))throw Error('Nieprawidłowy moduł.');
 return {serial,type,status:autoStatus?null:status};
}
function modules(v,catalogue,autoStatus=false){
 const list=array(v).map(raw=>{const m=mod(raw,autoStatus),t=resolveCatalogueModule(catalogue,m);return t?{...m,typeId:t.id}:m;});
 if(new Set(list.map(m=>m.serial)).size!==list.length)throw Error('Powtórzony numer seryjny.');
 return list;
}
// Production is append-only. Within an isolate reuse immutable events and read only the indexed tail.
const initialized=new WeakMap(),ledgerCache=new WeakMap();
async function ensure(db){
 let pending=initialized.get(db);
 if(!pending){
  pending=db.prepare('CREATE TABLE IF NOT EXISTS belleville_operations (seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, request_id TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE(owner,request_id))').run();
  initialized.set(db,pending);
 }
 try{await pending;}catch(e){if(initialized.get(db)===pending)initialized.delete(db);throw e;}
}
async function read(db){
 const cached=ledgerCache.get(db);
 const tail=(cached?await db.prepare('SELECT seq,owner,request_id,payload FROM belleville_operations WHERE seq>? ORDER BY seq').bind(cached.last).all():
  await db.prepare('SELECT seq,owner,request_id,payload FROM belleville_operations ORDER BY seq').all()).results||[];
 if(cached&&!tail.length)return cached.rows;
 const rows=cached?[...cached.rows,...tail]:tail;
 const last=rows.at(-1)?.seq||0;
 const chars=(cached?.chars||0)+tail.reduce((n,r)=>n+String(r.payload).length,0);
 // Keep a bounded, best-effort per-isolate cache; never truncate persisted history.
 if(last>=(ledgerCache.get(db)?.last||0)){
  if(chars<=4000000&&rows.length<=10000)ledgerCache.set(db,{rows,last,chars});
  else ledgerCache.delete(db);
 }
 return rows;
}
function fullWorkerName(profile){
 return [profile?.first_name,profile?.last_name].map(v=>String(v||'').trim()).filter(Boolean).join(' ');
}
async function meta(db,user){
 const profile=await db.prepare('SELECT first_name,last_name FROM user_private_profiles WHERE user_id=?').bind(user.id).first();
 const name=fullWorkerName(profile);
 const now=new Date(),date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
 const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
 const week=Math.ceil(((d-Date.UTC(d.getUTCFullYear(),0,1))/86400000+1)/7);
 return {date,time,week,worker:name||user.nickname||'—',workerNameRecorded:Boolean(name)};
}
async function partResolver(db,allowZero=false){
 const rows=(await db.prepare('SELECT id,name,part_number,sap_number FROM parts').all()).results||[];
 const byId=new Map(rows.map(p=>[String(p.id),p])),byAlias=new Map();
 for(const p of rows)for(const v of [p.id,p.name,p.part_number,p.sap_number]){
  const k=ledgerKey(v);if(!k)continue;
  const found=byAlias.get(k)||new Map();found.set(p.id,p);byAlias.set(k,found);
 }
 return p=>{
  const id=str(p?.partId,120),name=str(p?.name,250,true),amount=allowZero&&p?.qty===0?0:qty(p?.qty);
  let row=id?byId.get(id):null;
  if(id&&!row)throw Error('Brak części w katalogu: '+name);
  if(!id){const found=byAlias.get(ledgerKey(name));if(found?.size>1)throw Error('Niejednoznaczna część: '+name+'. Podaj indeks SAP.');if(found?.size===1)row=[...found.values()][0];}
  if(!row)throw Error('Brak części w katalogu: '+name+'. Dodaj część do katalogu przed operacją.');
  return {key:'PART:'+row.id,name:row.name,sap:String(row.sap_number??'').trim(),qty:amount};
 };
}
async function normalize(db,user,kind,d,catalogue){
 if(!d||typeof d!=='object')throw Error('Brak danych Belleville.');
 const m=await meta(db,user),features=user.features||{};
 if(kind==='VISIT'){
  const resolve=await partResolver(db),operations={};
  for(const dir of ['PZ','WZ']){
   const op=d.operations?.[dir],ms=modules(op?.modules,catalogue,dir==='WZ'),ps=array(op?.parts).map(resolve);
   if((ms.length||ps.length)&&features[dir.toLowerCase()]===false)throw Error('Brak uprawnień '+dir);
   operations[dir]={modules:ms,parts:ps};
  }
  if(!Object.values(operations).some(x=>x.modules.length||x.parts.length))throw Error('Brak pozycji do zapisania.');
  return {...m,kind,route:str(d.route,100,true),plate:str(d.plate,80,true),carrier:str(d.carrier,200),driver:str(d.driver,150),trailer:str(d.trailer,80),loadingPlanId:str(d.loadingPlanId,100),operations};
 }
 if(kind==='SUPPLY'){
  const resolve=await partResolver(db),lines=array(d.lines).map(p=>{
   if(!['PZ','WZ'].includes(p?.direction)||features[p.direction.toLowerCase()]===false)throw Error('Brak uprawnień do operacji.');
   return {...resolve(p),direction:p.direction};
  });
  if(!lines.length)throw Error('Brak pozycji do zapisania.');
  return {...m,kind,team:str(d.team,100,true),lines};
 }
 if(kind==='PART_INVENTORY'){
  if(features.inventory===false)throw Error('Brak uprawnień do inwentaryzacji.');
  const resolve=await partResolver(db,true),rows=array(d.rows).map(p=>{if(!p?.partId)throw Error('Wybierz część z katalogu.');return resolve(p);});
  if(!rows.length||new Set(rows.map(p=>p.key)).size!==rows.length)throw Error('Brak pozycji lub powtórzona część.');
  return {...m,kind,rows};
 }
 if(kind==='INVENTORY'){
  if(features.inventory===false)throw Error('Brak uprawnień do inwentaryzacji.');
  return {...m,kind,rows:modules(d.rows,catalogue)};
 }
 throw Error('Nieznana operacja.');
}
export async function onRequestGet({request,env}){
 try{
  if(!workerAuthReady(env)||!env.DB)return fail('D1 niedostępne.',503);
  const u=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
  const mobile=new URL(request.url).searchParams.get('mobile')==='1';
  if(!await allowed(env.DB,u)||!(mobile?u.apps?.mobile:u.apps?.office))return fail('Brak dostępu do danych Belleville.',403);
  await ensure(env.DB);
  if(mobile)return workerJson({ok:true,production:true});
  const rows=await read(env.DB,u);
  const catalogue=await listModuleCatalog(env.DB);
  const projection=projectBelleville(rows);
  return workerJson({ok:true,production:true,openingModulesAvailable:owner(u)&&rows.length===0,...projection,moduleCatalogue:{groups:catalogue.groups,types:catalogue.types},modules:projection.modules.map(m=>{const t=resolveCatalogueModule(catalogue,m);return {...m,catalogueTypeId:t?.id||null};})});
 }catch(e){return fail('Nie udało się odczytać danych Belleville.',503);}
}
export async function onRequestPost({request,env}){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return fail('Niedozwolona domena.',403);
 if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))return fail('Wymagany JSON.',415);
 try{
  if(!workerAuthReady(env)||!env.DB)return fail('D1 niedostępne.',503);
  const raw=await request.text();if(raw.length>220000)return fail('Za duża operacja.',413);
  const b=JSON.parse(raw);
  if(!b||typeof b!=='object')return fail('Nieprawidłowe dane.');
  if(b.kind==='RESET')return fail('Czyszczenie danych produkcyjnych jest niedozwolone.',403);
  const u=await verifyWorkerSession(request,env)||(['COMMENT','LABELS','MODULE_CORRECTION','OPENING_MODULES'].includes(b.kind)?await verifyRememberSession(request,env):null);
  if(!await allowed(env.DB,u)||!(['COMMENT','MODULE_CORRECTION','OPENING_MODULES'].includes(b.kind)?owner(u)&&u.apps?.office:b.kind==='LABELS'?u.apps?.office:u.apps?.mobile))return fail('Brak uprawnień do operacji Belleville.',403);
  await ensure(env.DB);
  if(b.kind==='OPENING_MODULES'){
   // An owner-approved, single atomic event. Do not manufacture receipt or inventory records.
   const rows=await read(env.DB);
   if(rows.length)return fail('Ewidencja Belleville nie jest pusta. Import stanu początkowego zablokowany.',409);
   const catalogue=await listModuleCatalog(env.DB),byId=new Map(catalogue.types.map(t=>[t.id,t]));
   const source=array(b.rows,1000),seen=new Set(),mapped=new Map();
   const excluded=new Set(['22/5027251PL','25/LSX35052980EU']);
   const opening=source.map(raw=>{
    const m=mod(raw),t=byId.get(raw.typeId);
    if(raw.serial!==m.serial||!t||!Number(t.active)||excluded.has(m.serial)||seen.has(m.serial))throw Error('Nieprawidłowy, powtórzony lub wykluczony moduł: '+m.serial);
    const sourceType=str(raw.sourceType,60,true);
    if(mapped.has(sourceType)&&mapped.get(sourceType)!==t.id)throw Error('Niejednolite przypisanie typu '+sourceType);
    mapped.set(sourceType,t.id);seen.add(m.serial);
    return {...m,type:t.scannerLabel,typeId:t.id,sourceType};
   });
   if(new Set(mapped.values()).size!==mapped.size)throw Error('Różne typy źródłowe nie mogą wskazywać tego samego typu katalogowego.');
   if(opening.length!==443||opening.filter(m=>m.status==='OK').length!==183||opening.filter(m=>m.status==='NOK').length!==260)throw Error('Niezgodna liczba modułów: oczekiwano 183 OK i 260 NOK.');
   const canonical=JSON.stringify(opening.map(m=>[m.status,m.sourceType,m.serial]).sort((a,b)=>a.join('\t')<b.join('\t')?-1:a.join('\t')>b.join('\t')?1:0));
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical))),x=>x.toString(16).padStart(2,'0')).join('');
   if(digest!=='963a4240ecd23bda035c2aff01e2ae7482ebafa686fd4800aac55c5f26a8bb0c')return fail('Numery seryjne, typy lub statusy różnią się od sprawdzonego arkusza MagBelleville. Import nie został wykonany.',409);
   const e={...await meta(env.DB,u),kind:'OPENING_MODULES',source:'MagBelleville',sourceDigest:digest,rows:opening};
   projectBelleville([{seq:1,payload:e}]);
   const result=await env.DB.prepare("INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM belleville_operations)").bind(u.id,'OPENING_MODULES:MagBelleville:2026-11-30',JSON.stringify(e)).run();
   if(!result.meta?.changes)return fail('W międzyczasie zapisano dane. Import nie został wykonany.',409);
   return workerJson({ok:true,modules:opening.length,okCount:183,nokCount:260});
  }
  if(b.kind==='MODULE_CORRECTION'){
   const action=str(b.action,10,true),requestId=str(b.requestId,80,true);
   if(!['ADD','EDIT','DELETE'].includes(action)||!/^[-a-zA-Z0-9]{16,80}$/.test(requestId))return fail('Nieprawidłowa korekta.');
   const rows=await read(env.DB),last=rows.at(-1)?.seq||0,stock=projectBelleville(rows),catalogue=await listModuleCatalog(env.DB);
   const id='MODULE_CORRECTION:'+requestId;
   const comment=action==='ADD'?'':str(b.comment,2000);
   const fingerprint=JSON.stringify([action,b.before??null,b.after??null,...(comment?[comment]:[])]);
   const output=projection=>workerJson({ok:true,production:true,...projection,moduleCatalogue:{groups:catalogue.groups,types:catalogue.types},modules:projection.modules.map(m=>({...m,catalogueTypeId:resolveCatalogueModule(catalogue,m)?.id||null}))});
   const replay=rows.find(r=>r.owner===u.id&&r.request_id===id);
   if(replay)return JSON.parse(replay.payload).fingerprint===fingerprint?output(stock):fail('Ten identyfikator korekty został już użyty.',409);
   let before=null,after=null;
   if(action!=='ADD'){
    const serial=str(b.before?.serial,100,true),current=stock.modules.find(m=>m.serial===serial);
    if(!current||current.type!==b.before.type||current.status!==b.before.status||(current.typeId||null)!==(b.before.typeId||null)||current.receiptDate!==(b.before.receiptDate??null)||current.receiptRoute!==(b.before.receiptRoute??null))return fail('Moduł zmienił się. Odśwież stany i ponów korektę.',409);
    before={serial:current.serial,type:current.type,status:current.status,typeId:current.typeId||null};
   }
   if(action!=='DELETE'){
    const typeId=str(b.after?.typeId,120,true),type=catalogue.types.find(t=>t.id===typeId);
    if(!type||(!Number(type.active)&&resolveCatalogueModule(catalogue,before||{})?.id!==typeId))return fail('Wybierz aktywny typ modułu.');
    after={...mod({serial:b.after?.serial,type:type.scannerLabel,status:b.after?.status}),typeId};
    if(stock.modules.some(m=>m.serial===after.serial&&m.serial!==before?.serial))return fail('Ten numer seryjny już istnieje na stanie.',409);
   }
   const e={...await meta(env.DB,u),kind:'MODULE_CORRECTION',action,before,after,comment,fingerprint};
   const projection=projectBelleville([...rows,{seq:last+1,payload:e}]);
   const result=await env.DB.prepare('INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(u.id,id,JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('Stan magazynu zmienił się. Odśwież stany i ponów korektę.',409);
   return output(projection);
  }
  if(b.kind==='LABELS'){
   const ids=[...new Set(array(b.ids,1000).map(id=>str(id,240,true)))];
   if(!ids.length||typeof b.pending!=='boolean')return fail('Nieprawidłowa lista etykiet.');
   const rows=await read(env.DB),last=rows.at(-1)?.seq||0;
   const e={...await meta(env.DB,u),kind:'LABELS',ids,pending:b.pending};
   projectBelleville([...rows,{seq:last+1,payload:e}]);
   const result=await env.DB.prepare('INSERT INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(u.id,'LABELS:'+crypto.randomUUID(),JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('Stan magazynu zmienił się. Odśwież etykiety.',409);
   return workerJson({ok:true});
  }
  if(b.kind==='COMMENT'){
   const documentId=str(b.documentId,80,true),comment=str(b.text,2000,true);
   const rows=await read(env.DB),last=rows.at(-1)?.seq||0;
   const e={...await meta(env.DB,u),kind:'COMMENT',documentId,text:comment};
   projectBelleville([...rows,{seq:last+1,payload:e}]);
   const result=await env.DB.prepare('INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(u.id,'COMMENT:'+documentId,JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('Stan magazynu zmienił się. Odśwież i spróbuj ponownie.',409);
   return workerJson({ok:true});
  }
  const stamp=str(b.draft?.startedAt,40,true);
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(stamp))return fail('Brak identyfikatora wersji roboczej.');
  const id=b.kind+':'+stamp;
  const catalogue=await listModuleCatalog(env.DB);
  const resolveModule=m=>resolveCatalogueModule(catalogue,m);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(b.draft)));
  const fingerprint=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
  const rows=await read(env.DB,u);
  const old=rows.find(r=>r.owner===u.id&&r.request_id===id);
  if(old)return JSON.parse(old.payload).fingerprint===fingerprint?workerJson({ok:true,replayed:true,warnings:eventWarnings(projectBelleville(rows),old.seq)}):fail('Ten zapis już istnieje, lecz dane robocze się różnią. Sprawdź Office.',409);
  const e={...await normalize(env.DB,u,b.kind,b.draft,catalogue),fingerprint};
  // Freeze legacy type identity at write time. Future catalogue renames
  // must not change previously recorded discrepancies or invalidate comments.
  if(e.kind==='VISIT'||e.kind==='INVENTORY'){
   const relevant=e.kind==='VISIT'?new Set(e.operations.WZ.modules.map(m=>m.serial)):null;
   const stock=projectBelleville(rows).modules;
   if(e.kind==='VISIT'){
    // Same order as ledger projection: existing stock, then accepted PZ, then WZ.
    // A duplicate PZ never replaces an existing module or its condition.
    const available=new Map(stock.map(m=>[m.serial,m]));
    for(const m of e.operations.PZ.modules)if(!available.has(m.serial))available.set(m.serial,m);
    for(const m of e.operations.WZ.modules){
     const existing=available.get(m.serial);
     m.status=['OK','NOK'].includes(existing?.status)?existing.status:'NIEUSTALONY';
    }
   }
   e.priorTypeIds=Object.fromEntries(stock.filter(m=>!m.typeId&&(!relevant||relevant.has(m.serial))).flatMap(m=>{const t=resolveModule(m);return t?[[m.serial,t.id]]:[];}));
  }
  // Validate the entire event against the current isolated snapshot before a single atomic append.
  const last=rows.at(-1)?.seq||0;
  const preview=projectBelleville([...rows,{seq:last+1,payload:e}]);
  const warnings=eventWarnings(preview,last+1);
  const append=env.DB.prepare('INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(u.id,id,JSON.stringify(e),last);
  let result;
  const hasWz=e.kind==='VISIT'&&(e.operations.WZ.modules.length||e.operations.WZ.parts.length);
  if(hasWz&&e.loadingPlanId){
   const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='fr_belleville_loading_plans'").first();
   if(table){
    const plan=e.loadingPlanId,route=e.route.replace(/\s+/g,'').toUpperCase();
    const guard=' AND EXISTS(SELECT 1 FROM belleville_operations WHERE owner=? AND request_id=?)';
    const statements=[append,
     env.DB.prepare('DELETE FROM fr_belleville_loading_plan_lines WHERE plan_id IN (SELECT id FROM fr_belleville_loading_plans WHERE id=? AND route_code=? COLLATE NOCASE)'+guard).bind(plan,route,u.id,id),
     env.DB.prepare('DELETE FROM fr_belleville_loading_plans WHERE id=? AND route_code=? COLLATE NOCASE'+guard).bind(plan,route,u.id,id)];
    [result]=await env.DB.batch(statements);
   }else result=await append.run();
  }else result=await append.run();
  if(!result.meta?.changes){
   const existing=await env.DB.prepare('SELECT seq,payload FROM belleville_operations WHERE owner=? AND request_id=?').bind(u.id,id).first();
   if(existing)return JSON.parse(existing.payload).fingerprint===fingerprint?workerJson({ok:true,replayed:true,warnings:eventWarnings(projectBelleville(await read(env.DB)),existing.seq)}):fail('Ten zapis już istnieje, lecz dane robocze się różnią. Sprawdź Office.',409);
   return fail('Stan magazynu zmienił się. Ponów zapis.',409);
  }
  const actualSeq=Number(result.meta?.last_row_id||last+1);
  return workerJson({ok:true,warnings:actualSeq===last+1?warnings:eventWarnings(projectBelleville([...rows,{seq:actualSeq,payload:e}]),actualSeq)});
 }catch(e){return fail(e?.message||'Nie zapisano danych Belleville.');}
}
