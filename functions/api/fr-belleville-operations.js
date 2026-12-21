// Production Belleville operations. Never reads or deletes acceptance-test records.
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';
import {projectBelleville,ledgerKey,eventWarnings,documentSap} from '../../lib/belleville-ledger.js';
import {documentEditSnapshot,normalizeDocumentEdit} from '../../lib/belleville-document-edit.js';
import {listModuleCatalog,resolveCatalogueModule,officeCatalogueView,catalogueModuleView,priorModuleTypeIds} from '../../lib/module-catalog.js';
import {checkBellevilleSerial} from '../../js/belleville-serial-match.js';
import {readBellevilleServiceStatuses,notifyServiceNok} from '../../lib/belleville-service-status.js';
import {reconcileServiceRepairs} from '../../lib/belleville-repair-sync.js';
import {dailyReport} from '../../lib/belleville-daily-report.js';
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
 const {scanned}=catalogueModuleView(catalogue);
 const list=array(v).map(raw=>scanned(mod(raw,autoStatus)));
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
function receiptWeek(date){
 const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
 return Math.ceil(((d-Date.UTC(d.getUTCFullYear(),0,1))/86400000+1)/7);
}
async function meta(db,user){
 const profile=await db.prepare('SELECT first_name,last_name FROM user_private_profiles WHERE user_id=?').bind(user.id).first();
 const name=fullWorkerName(profile);
 const now=new Date(),date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
 return {date,time,week:receiptWeek(date),recordedAt:now.getTime(),worker:name||user.nickname||'—',workerNameRecorded:Boolean(name)};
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
   const comment=str(op?.comment,10000);
   if(comment&&!owner(user))throw Error('Brak uprawnień do komentarza PZ/WZ.');
   if(comment&&!ms.length&&!ps.length)throw Error('Komentarz '+dir+' wymaga przynajmniej jednej pozycji.');
   operations[dir]={modules:ms,parts:ps,comment};
   if(op?.receiptDate!==undefined){
    if(dir!=='PZ'||user.role!=='ADMIN')throw Error('Tylko administrator może zmienić datę PZ.');
    const date=op.receiptDate;
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<'1970-01-01'||date>m.date||
       !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)
     throw Error('Nieprawidłowa lub przyszła data przyjęcia.');
    if(date<m.date&&(ms.length||ps.length))Object.assign(operations.PZ,{receiptDate:date,receiptWeek:receiptWeek(date)});
   }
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
// Match only catalogue names/registered aliases, with explicit family disambiguation.
// Never infer an opening-stock type from a serial prefix.
const openingCompact=v=>String(v??'').trim().toUpperCase().replace(/[\s._-]/g,'');
const openingHash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
function openingType(sourceType,catalogue){
 const key=openingCompact(sourceType),groups=new Map(catalogue.groups.map(g=>[g.id,g.name]));
 const group=t=>openingCompact(t.groupName||groups.get(t.groupId)||t.groupId);
 const family=key==='CU'||key==='DUO'?'INDOOR':['NGCU','NGL','NGR'].includes(key)?'NEWGEN':null;
 const types=catalogue.types.filter(t=>Number(t.active)&&(!family||group(t)===family||openingCompact(t.groupId)===family));
 const aliases=new Map();
 for(const a of catalogue.aliases||[]){const labels=aliases.get(a.typeId)||[];labels.push(a.label);aliases.set(a.typeId,labels);}
 const names=t=>[t.name,t.scannerLabel,...(aliases.get(t.id)||[])].map(openingCompact);
 const exact=types.filter(t=>names(t).includes(key));
 if(exact.length===1)return exact[0];
 if(exact.length>1)return null;
 // NewGen source labels have explicit CU/left/right equivalents in the catalogue seed.
 // Only use the equivalence in the NewGen family; other types need an exact label/alias.
 const equivalents={NGCU:['CU','NEWGENCU'],NGL:['DUOL','NEWGENDUOL'],NGR:['DUOR','NEWGENDUOR']};
 const alternatives=equivalents[key];
 if(!alternatives)return null;
 const matches=types.filter(t=>names(t).some(n=>alternatives.includes(n)));
 return matches.length===1?matches[0]:null;
}
async function prepareOpeningModules(raw,catalogue){
 const source=array(raw,1000),seen=new Set(),mapped=new Map();
 const excluded=new Set(['22/5027251PL','25/LSX35052980EU']);
 const original=source.map(row=>{
  const sourceType=str(row?.sourceType,60,true),m=mod({serial:row?.serial,type:sourceType,status:row?.status});
  if(row.serial!==m.serial||row.sourceType!==sourceType||excluded.has(m.serial)||seen.has(m.serial))throw Error('Nieprawidłowy, powtórzony lub wykluczony numer seryjny.');
  seen.add(m.serial);
  return {...m,sourceType};
 });
 if(original.length!==443||original.filter(m=>m.status==='OK').length!==183||original.filter(m=>m.status==='NOK').length!==260)throw Error('Niezgodna liczba modułów: oczekiwano 183 OK i 260 NOK.');
 const canonical=JSON.stringify(original.map(m=>[m.status,m.sourceType,m.serial]).sort((a,b)=>a.join('\t')<b.join('\t')?-1:a.join('\t')>b.join('\t')?1:0));
 const digest=await openingHash(canonical);
 if(digest!=='963a4240ecd23bda035c2aff01e2ae7482ebafa686fd4800aac55c5f26a8bb0c')return {error:'Numery seryjne, typy lub statusy różnią się od sprawdzonego arkusza MagBelleville. Import nie został wykonany.'};
 const sourceTypes=[...new Set(original.map(m=>m.sourceType))].sort();
 const missing=[];
 for(const name of sourceTypes){
  const t=openingType(name,catalogue);if(!t)missing.push(name);else mapped.set(name,t);
 }
 if(missing.length)return {error:'Brak jednoznacznego przypisania aktywnych typów w katalogu: '+missing.join(', ')+'. Import nie został wykonany.'};
 if(new Set([...mapped.values()].map(t=>t.id)).size!==mapped.size)return {error:'Różne typy źródłowe wskazują ten sam typ katalogowy. Import nie został wykonany.'};
 const groups=new Map(catalogue.groups.map(g=>[g.id,g.name]));
 const mapping=sourceTypes.map(sourceType=>{
  const t=mapped.get(sourceType),items=original.filter(m=>m.sourceType===sourceType);
  return {sourceType,typeId:t.id,type:t.scannerLabel,group:groups.get(t.groupId)||t.groupName||t.groupId,name:t.name,ok:items.filter(m=>m.status==='OK').length,nok:items.filter(m=>m.status==='NOK').length};
 });
 const opening=original.map(m=>({...m,type:mapped.get(m.sourceType).scannerLabel,typeId:mapped.get(m.sourceType).id}));
 const mappingDigest=await openingHash(JSON.stringify(mapping));
 return {opening,digest,mapping,mappingDigest};
}
function openingPartsAllowed(rows){
 const kinds=rows.map(r=>(typeof r.payload==='string'?JSON.parse(r.payload):r.payload).kind);
 return kinds[0]==='OPENING_MODULES'&&kinds.slice(1).every(k=>k==='MODULE_CORRECTION');
}
async function prepareOpeningParts(db,raw){
 const seen=new Set(),source=array(raw,1000).map(r=>{
  const index=str(r?.sourceIndex,120,true),sap=str(r?.sourceSap,120),qty=r?.sourceQty;
  if(index!==r.sourceIndex||sap!==r.sourceSap||seen.has(index)||!(qty===null||Number.isSafeInteger(qty)&&Math.abs(qty)<=100000))throw Error('Nieprawidłowy lub powtórzony indeks części.');
  seen.add(index);return [index,qty,sap];
 }).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 const digest=await openingHash(JSON.stringify(source));
 if(digest!=='bcea92ae51bbc70f7ff845e6531b2d6643711798b4309e3e34313d013f01a6ae')return {error:'Dane różnią się od sprawdzonego arkusza MagBelleville. Import nie został wykonany.'};
 const catalogue=(await db.prepare('SELECT id,name,part_number,sap_number,active FROM parts').all()).results||[];
 const indices=new Map();
 for(const p of catalogue){const k=String(p.part_number??'').trim();if(k){const list=indices.get(k)||[];list.push(p);indices.set(k,list);}}
 const opening=[],mapping=[],errors=[],used=new Set();
 for(const [index,sourceQty,sourceSap] of source){
  const found=indices.get(index)||[];
  if(found.length!==1||!Number(found[0].active)){errors.push(index+' (brak jednoznacznej aktywnej części)');continue;}
  const p=found[0],sap=String(p.sap_number??'').trim();
  if(sourceSap&&sap&&sourceSap!==sap){errors.push(index+' (różny SAP: '+sourceSap+' / '+sap+')');continue;}
  if(used.has(p.id)){errors.push(index+' (powtórzony identyfikator)');continue;}
  used.add(p.id);
  const qty=sourceQty===null?null:Math.max(0,sourceQty);
  opening.push({key:'PART:'+p.id,name:p.name,sap,qty,sourceIndex:index,sourceQty,sourceSap});
  mapping.push({sourceIndex:index,partId:p.id,name:p.name,sap,sourceQty,qty});
 }
 if(errors.length)return {error:'Niezgodność katalogu: '+errors.join('; ')+'. Nic nie zapisano.'};
 const summary={positions:opening.length,positive:opening.filter(p=>p.qty>0).length,zero:opening.filter(p=>p.qty===0).length,unknown:opening.filter(p=>p.qty===null).length,corrected:opening.filter(p=>p.sourceQty<0).length,total:opening.reduce((n,p)=>n+(p.qty??0),0)};
 if(summary.positions!==198||summary.positive!==114||summary.zero!==74||summary.unknown!==10||summary.corrected!==9||summary.total!==12428)throw Error('Niezgodne podsumowanie importu.');
 return {opening,digest,mapping,mappingDigest:await openingHash(JSON.stringify(mapping)),summary};
}
function historyPzAllowed(rows){
 const kinds=rows.map(r=>(typeof r.payload==='string'?JSON.parse(r.payload):r.payload).kind);
 return kinds[0]==='OPENING_MODULES'&&kinds.includes('OPENING_PARTS')&&kinds.filter(k=>k==='OPENING_PARTS').length===1&&kinds.slice(1).every(k=>k==='OPENING_PARTS'||k==='MODULE_CORRECTION')&&(rows.at(-1)?.seq||0)<64;
}
async function prepareHistoryPz(raw){
 const source=array(raw,1000).map(row=>{
  if(!Array.isArray(row)||row.length>110||row.some(v=>typeof v!=='string'||v.length>10000)||row.slice(109).some(Boolean))throw Error('Nieprawidłowy wiersz PZ.');
  return Array.from({length:109},(_,i)=>row[i]??'');
 });
 if(source.length!==62)throw Error('Oczekiwano 62 dokumentów PZ.');
 const digest=await openingHash(JSON.stringify(source));
 if(digest!=='6027e2e58447304aac73d97d5d4c45b5ef0e077e4afec0b85ab2429e6132b971')return {error:'Plik PZ różni się od sprawdzonego arkusza MagBelleville. Nic nie zapisano.'};
 const documents=source.map((r,i)=>{
  const id='PZ-'+String(i+1).padStart(4,'0');
  if(r[0]!=='PZ - '+id.slice(3))throw Error('Niezgodna numeracja PZ.');
  let date='',time='';
  const iso=/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2})?)$/.exec(r[2]);
  const pl=/^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}(?::\d{2})?)$/.exec(r[2]);
  if(iso){date=iso[1];time=iso[2];}else if(pl){date=pl[3]+'-'+pl[2]+'-'+pl[1];time=pl[4];}else if(r[2]!=='?')throw Error('Nierozpoznana data '+id);
  const modules=r.slice(7,107).filter(Boolean).map(value=>{
   const pieces=value.split(' - ');
   if(pieces.length!==2&&!(pieces.length===3&&pieces[2]==='NOK'))throw Error('Nierozpoznana pozycja '+id);
   return {type:pieces[0],serial:pieces[1],status:pieces.length===3?'NOK':'OK'};
  });
  const parts=[],marker='CZĘŚCI:\n',at=r[6].indexOf(marker);
  if(at>=0)for(const line of r[6].slice(at+marker.length).split('\n').filter(Boolean)){
   const match=/^(.+): (\d+)$/.exec(line);if(!match)throw Error('Nieprawidłowa pozycja części '+id);
   parts.push({name:match[1],qty:Number(match[2]),sap:''});
  }
  const routeLines=r[4].split('\n'),vehicles=r[5].split(' / ');
  return {id,direction:'PZ',week:r[1],date,time,worker:r[3],route:routeLines[0],carrier:routeLines.slice(1).join('\n'),driver:'',truck:vehicles[0],trailer:vehicles.slice(1).join(' / '),comment:r[6],visit:r[107]?'LEGACY:'+r[107]:'',sourceNumber:r[0],sourceDate:r[2],sourceRoute:r[4],sourceVehicle:r[5],sourceSessionId:r[107],sourceShipmentId:r[108],sourceRow:r,modules,parts,discrepancies:[],discrepancyComment:null};
 });
 const summary={positions:documents.length,modules:documents.reduce((n,d)=>n+d.modules.length,0),okCount:documents.reduce((n,d)=>n+d.modules.filter(m=>m.status==='OK').length,0),nokCount:documents.reduce((n,d)=>n+d.modules.filter(m=>m.status==='NOK').length,0),parts:documents.reduce((n,d)=>n+d.parts.length,0),partQty:documents.reduce((n,d)=>n+d.parts.reduce((a,p)=>a+p.qty,0),0)};
 if(summary.positions!==62||summary.modules!==524||summary.okCount!==365||summary.nokCount!==159||summary.parts!==15||summary.partQty!==77)throw Error('Niezgodna suma PZ.');
 return {documents,digest,summary,mapping:documents.map(d=>({id:d.id,date:d.sourceDate,modules:d.modules.length,parts:d.parts.length})),mappingDigest:digest};
}
function historyWzAllowed(rows){
 const kinds=rows.map(r=>(typeof r.payload==='string'?JSON.parse(r.payload):r.payload).kind);
 return kinds[0]==='OPENING_MODULES'&&kinds.includes('OPENING_PARTS')&&kinds.filter(k=>k==='HISTORY_PZ').length===1&&!kinds.includes('HISTORY_WZ')&&(rows.at(-1)?.seq||0)>=64;
}
async function prepareHistoryWz(raw){
 const source=array(raw,1000).map(row=>{
  if(!Array.isArray(row)||row.length>110||row.some(v=>typeof v!=='string'||v.length>10000))throw Error('Nieprawidłowy wiersz WZ.');
  return Array.from({length:110},(_,i)=>row[i]??'');
 });
 if(source.length!==60)throw Error('Oczekiwano 60 dokumentów WZ.');
 const digest=await openingHash(JSON.stringify(source));
 if(digest!=='5831e3e4637fa6ef0fb4d8430948b149dc5bda0dd24ec44b3f46b8d0f0926ee0')return {error:'Plik WZ różni się od sprawdzonego arkusza MagBelleville. Nic nie zapisano.'};
 const documents=source.map((r,i)=>{
  const id='WZ-'+String(i+1).padStart(4,'0');
  if(r[0]!=='WZ - '+id.slice(3))throw Error('Niezgodna numeracja WZ.');
  const iso=/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2})?)$/.exec(r[2]);
  if(!iso)throw Error('Nierozpoznana data '+id);
  const modules=r.slice(8,108).filter(Boolean).map(value=>{
   const pieces=value.split(' - ');
   if(pieces.length!==2&&!(pieces.length===3&&pieces[2]==='NOK'))throw Error('Nierozpoznana pozycja '+id);
   return {type:pieces[0],serial:pieces[1],status:pieces.length===3?'NOK':'OK'};
  });
  const parts=[],marker='CZĘŚCI:\n',at=r[7].indexOf(marker);
  if(at>=0)for(const line of r[7].slice(at+marker.length).split('\n').filter(Boolean)){
   const match=/^(.+): (\d+)$/.exec(line);if(!match)throw Error('Nieprawidłowa pozycja części '+id);
   parts.push({name:match[1],qty:Number(match[2]),sap:''});
  }
  const vehicles=r[5].split(' / ');
  return {id,direction:'WZ',week:r[1],date:iso[1],time:iso[2],worker:r[3],route:r[4],carrier:r[6],driver:'',truck:vehicles[0],trailer:vehicles.slice(1).join(' / '),comment:r[7],visit:r[108]?'LEGACY:'+r[108]:'',sourceNumber:r[0],sourceDate:r[2],sourceRoute:r[4],sourceVehicle:r[5],sourceSessionId:r[108],sourceShipmentId:r[109],sourceRow:r,modules,parts,discrepancies:[],discrepancyComment:null};
 });
 const summary={positions:documents.length,modules:documents.reduce((n,d)=>n+d.modules.length,0),okCount:documents.reduce((n,d)=>n+d.modules.filter(m=>m.status==='OK').length,0),nokCount:documents.reduce((n,d)=>n+d.modules.filter(m=>m.status==='NOK').length,0),parts:documents.reduce((n,d)=>n+d.parts.length,0),partQty:documents.reduce((n,d)=>n+d.parts.reduce((a,p)=>a+p.qty,0),0)};
 if(summary.positions!==60||summary.modules!==433||summary.okCount!==433||summary.nokCount!==0||summary.parts!==106||summary.partQty!==491)throw Error('Niezgodna suma WZ.');
 return {documents,digest,summary,mapping:documents.map(d=>({id:d.id,date:d.sourceDate,modules:d.modules.length,parts:d.parts.length})),mappingDigest:digest};
}
function historyZeAllowed(rows){
 const kinds=rows.map(r=>(typeof r.payload==='string'?JSON.parse(r.payload):r.payload).kind);
 return kinds[0]==='OPENING_MODULES'&&kinds.includes('OPENING_PARTS')&&kinds.filter(k=>k==='HISTORY_PZ').length===1&&kinds.filter(k=>k==='HISTORY_WZ').length===1&&!kinds.includes('HISTORY_ZE')&&(rows.at(-1)?.seq||0)>=65;
}
async function prepareHistoryZe(raw,ledger){
 const source=array(raw,1000).map(row=>{
  if(!Array.isArray(row)||row.length>47||row.some(v=>typeof v!=='string'||v.length>10000))throw Error('Nieprawidłowy wiersz Serwisy.');
  return Array.from({length:47},(_,i)=>row[i]??'');
 });
 if(source.length!==209)throw Error('Oczekiwano 209 wierszy zakładki Serwisy.');
 const digest=await openingHash(JSON.stringify(source));
 if(digest!=='459e4e4677e4503b67c76f655f8b0089ee2463b6c29bf6bb730f4aefad29cc49')return {error:'Plik Serwisy różni się od sprawdzonego arkusza MagBelleville. Nic nie zapisano.'};
 const opening=ledger.map(r=>typeof r.payload==='string'?JSON.parse(r.payload):r.payload).find(e=>e.kind==='OPENING_PARTS');
 const indexMap=new Map((opening?.rows||[]).map(p=>[p.sourceIndex,p]));
 const visits=[];
 for(let col=2;col<47;col++){
  const date=source[0][col],crew=source[1][col];
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!crew)throw Error('Nieprawidłowe dane wizyty.');
  const lines=[],sourceLines=[];
  for(let i=3;i<source.length;i++){
   const r=source[i],v=r[col];if(v==='')continue;
   if(!r[0]||!r[1]||!/^[-+]?\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)===0)throw Error('Nieprawidłowa pozycja w kolumnie '+(col+1));
   const n=Number(v),part=indexMap.get(r[0]);
   lines.push({sourceIndex:r[0],name:r[1],sap:documentSap(part?.sap),received:n>0?n:0,issued:n<0?-n:0});
   sourceLines.push([i+1,r[0],r[1],v]);
  }
  if(!lines.length)continue;
  const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
  const week=Math.ceil(((d-Date.UTC(d.getUTCFullYear(),0,1))/86400000+1)/7);
  const id='ZE-'+String(visits.length+1).padStart(4,'0');
  visits.push({id,date,week,time:'',worker:'',crew,warehouse:'Belleville',note:'',sourceColumn:col+1,sourceLines,lines,discrepancies:[],discrepancyComment:null});
 }
 const all=visits.flatMap(v=>v.lines),summary={positions:visits.length,issuedRows:all.filter(l=>l.issued>0).length,receivedRows:all.filter(l=>l.received>0).length,issuedQty:all.reduce((n,l)=>n+l.issued,0),receivedQty:all.reduce((n,l)=>n+l.received,0)};
 if(summary.positions!==44||summary.issuedRows!==290||summary.receivedRows!==19||summary.issuedQty!==2391||summary.receivedQty!==103)throw Error('Niezgodna suma ZE.');
 const mapping=visits.map(v=>({id:v.id,date:v.date,crew:v.crew,sourceColumn:v.sourceColumn,received:v.lines.reduce((n,l)=>n+l.received,0),issued:v.lines.reduce((n,l)=>n+l.issued,0)}));
 return {visits,digest,summary,mapping,mappingDigest:await openingHash(JSON.stringify([digest,visits]))};
}
// Opportunistic recovery of previously saved service repairs, only on an
// authorized module read or before issuing an affected serial, never polling.
async function reconcileServiceStock(env,rows,scope=null){
 const projection=projectBelleville(rows);
 const info=await readBellevilleServiceStatuses(env,scope?projection.modules.filter(m=>scope.has(m.serial)):projection.modules);
 const refs=info.statuses.filter(r=>r.repair).map(r=>({serial:r.serial,id:r.repair.id,closedAt:r.repair.closedAt}));
 if(!refs.length)return {rows,projection,info};
 try{
  const result=await reconcileServiceRepairs(env.DB,rows,refs,()=>read(env.DB));
  const pending=refs.filter(r=>['pending','older_repair'].includes(result.states.get(r.id))).length;
  return {rows:result.rows,projection:result.projection,info:{...info,repairSyncPending:pending}};
 }catch{
  // Warehouse remains readable if the optional bridge is unavailable.
  return {rows,projection,info:{...info,repairSyncPending:refs.length}};
 }
}
export async function onRequestGet({request,env}){
 try{
  if(!workerAuthReady(env)||!env.DB)return fail('D1 niedostępne.',503);
  const u=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
  const mobile=new URL(request.url).searchParams.get('mobile')==='1';
  if(!await allowed(env.DB,u)||!(mobile?u.apps?.mobile:u.apps?.office))return fail('Brak dostępu do danych Belleville.',403);
  const daily=new URL(request.url).searchParams.get('dailyMovements')==='1';
  if(daily&&(mobile||!owner(u)))return fail('Brak dostępu do raportu dziennego.',403);
  await ensure(env.DB);
  if(mobile){
   if(new URL(request.url).searchParams.get('wzSerials')!=='1')return workerJson({ok:true,production:true});
   if(u.features?.wz===false)return fail('Brak uprawnień do wydania Belleville.',403);
   const stock=projectBelleville(await read(env.DB)).modules;
   return workerJson({ok:true,production:true,serials:stock.map(m=>m.serial),modules:stock.map(m=>({serial:m.serial,type:m.type,typeId:m.typeId||null}))});
  }
  let rows=await read(env.DB,u);
  if(daily){
   const synced=await reconcileServiceStock(env,rows);
   return workerJson({ok:true,...dailyReport(synced.rows,undefined,await listModuleCatalog(env.DB)),repairSyncPending:synced.info?.repairSyncPending||0,repairSyncAvailable:synced.info?.available!==false});
  }
  const catalogue=await listModuleCatalog(env.DB);
  let projection,serviceStatuses;
  if(new URL(request.url).searchParams.get('serviceStatuses')==='1'){
   const synced=await reconcileServiceStock(env,rows);rows=synced.rows;projection=synced.projection;serviceStatuses=synced.info;
  }else projection=projectBelleville(rows);
  return workerJson({ok:true,production:true,serviceStatuses,openingModulesAvailable:owner(u)&&rows.length===0,openingPartsAvailable:owner(u)&&openingPartsAllowed(rows),historyPzAvailable:owner(u)&&historyPzAllowed(rows),historyWzAvailable:owner(u)&&historyWzAllowed(rows),historyZeAvailable:owner(u)&&historyZeAllowed(rows),...officeCatalogueView(projection,catalogue)});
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
  const u=await verifyWorkerSession(request,env)||(['DOCUMENT_EDIT','DOCUMENT_CANCEL','COMMENT','LABELS','MODULE_CORRECTION','PART_CORRECTION','OPENING_MODULES','OPENING_MODULES_PREVIEW','OPENING_PARTS','OPENING_PARTS_PREVIEW','HISTORY_PZ','HISTORY_PZ_PREVIEW','HISTORY_WZ','HISTORY_WZ_PREVIEW','HISTORY_ZE','HISTORY_ZE_PREVIEW'].includes(b.kind)?await verifyRememberSession(request,env):null);
  if(!await allowed(env.DB,u)||!(['DOCUMENT_EDIT','DOCUMENT_CANCEL','COMMENT','MODULE_CORRECTION','PART_CORRECTION','OPENING_MODULES','OPENING_MODULES_PREVIEW','OPENING_PARTS','OPENING_PARTS_PREVIEW','HISTORY_PZ','HISTORY_PZ_PREVIEW','HISTORY_WZ','HISTORY_WZ_PREVIEW','HISTORY_ZE','HISTORY_ZE_PREVIEW'].includes(b.kind)?owner(u)&&u.apps?.office:b.kind==='LABELS'?u.apps?.office:u.apps?.mobile))return fail('Brak uprawnień do operacji Belleville.',403);
  await ensure(env.DB);
  if(['HISTORY_ZE_PREVIEW','HISTORY_ZE'].includes(b.kind)){
   const rows=await read(env.DB);
   if(!historyZeAllowed(rows))return fail('Import ZE wymaga zakończenia importu PZ i WZ oraz braku wcześniejszego importu ZE.',409);
   const p=await prepareHistoryZe(b.rows,rows);
   if(p.error)return fail(p.error,409);
   const {visits,digest,summary,mapping,mappingDigest}=p;
   const before=projectBelleville(rows);
   if(visits.some(v=>before.visits.some(x=>x.id===v.id)))return fail('Kolizja numeru ZE. Nic nie zapisano.',409);
   if(b.kind==='HISTORY_ZE_PREVIEW')return workerJson({ok:true,...summary,mapping,mappingDigest});
   if(b.mappingDigest!==mappingDigest)return fail('Plik lub mapowanie zmieniły się od weryfikacji.',409);
   const last=rows.at(-1)?.seq||0,e={...await meta(env.DB,u),kind:'HISTORY_ZE',source:'MagBelleville/Serwisy',sourceDigest:digest,visits};
   const after=projectBelleville([...rows,{seq:last+1,payload:e}]);
   for(const key of ['modules','parts','labels','inventories','documents'])if(JSON.stringify(before[key])!==JSON.stringify(after[key]))throw Error('Historia ZE nie może zmieniać stanów lub dokumentów.');
   if(JSON.stringify(before.visits)!==JSON.stringify(after.visits.filter(v=>!visits.some(x=>x.id===v.id))))throw Error('Historia ZE nie może zmieniać istniejących wizyt.');
   const result=await env.DB.prepare("INSERT OR IGNORE INTO belleville_operations(seq,owner,request_id,payload) SELECT ?,?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?").bind(last+1,u.id,'HISTORY_ZE:MagBelleville:2026-11-30',JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('W międzyczasie zapisano dane. Import nie został wykonany.',409);
   return workerJson({ok:true,...summary,mapping,mappingDigest});
  }
  if(['HISTORY_WZ_PREVIEW','HISTORY_WZ'].includes(b.kind)){
   const rows=await read(env.DB);
   if(!historyWzAllowed(rows))return fail('Import WZ wymaga zakończenia importu PZ i braku wcześniejszego importu WZ.',409);
   const p=await prepareHistoryWz(b.rows);
   if(p.error)return fail(p.error,409);
   const {documents,digest,summary,mapping,mappingDigest}=p;
   const before=projectBelleville(rows);
   if(documents.some(d=>before.documents.some(x=>x.id===d.id)))return fail('Kolizja numeru WZ. Nic nie zapisano.',409);
   if(b.kind==='HISTORY_WZ_PREVIEW')return workerJson({ok:true,...summary,mapping,mappingDigest});
   if(b.mappingDigest!==mappingDigest)return fail('Plik zmienił się od weryfikacji.',409);
   const last=rows.at(-1)?.seq||0,e={...await meta(env.DB,u),kind:'HISTORY_WZ',source:'MagBelleville',sourceDigest:digest,documents};
   const after=projectBelleville([...rows,{seq:last+1,payload:e}]);
   for(const key of ['modules','parts','labels','inventories','visits'])if(JSON.stringify(before[key])!==JSON.stringify(after[key]))throw Error('Historia nie może zmieniać stanów.');
   if(JSON.stringify(before.documents)!==JSON.stringify(after.documents.filter(d=>!documents.some(x=>x.id===d.id))))throw Error('Historia nie może zmieniać istniejących dokumentów.');
   const result=await env.DB.prepare("INSERT OR IGNORE INTO belleville_operations(seq,owner,request_id,payload) SELECT ?,?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?").bind(last+1,u.id,'HISTORY_WZ:MagBelleville:2026-11-30',JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('W międzyczasie zapisano dane. Import nie został wykonany.',409);
   return workerJson({ok:true,...summary,mapping,mappingDigest});
  }
  if(['HISTORY_PZ_PREVIEW','HISTORY_PZ'].includes(b.kind)){
   const rows=await read(env.DB);
   if(!historyPzAllowed(rows))return fail('Import PZ wymaga zakończenia importu stanów i braku kolidujących operacji.',409);
   const p=await prepareHistoryPz(b.rows);
   if(p.error)return fail(p.error,409);
   const {documents,digest,summary,mapping,mappingDigest}=p;
   if(b.kind==='HISTORY_PZ_PREVIEW')return workerJson({ok:true,...summary,mapping,mappingDigest});
   if(b.mappingDigest!==mappingDigest)return fail('Plik zmienił się od weryfikacji.',409);
   const last=rows.at(-1)?.seq||0,e={...await meta(env.DB,u),kind:'HISTORY_PZ',source:'MagBelleville',sourceDigest:digest,documents};
   const before=projectBelleville(rows),after=projectBelleville([...rows,{seq:64,payload:e}]);
   for(const key of ['modules','parts','labels','inventories','visits'])if(JSON.stringify(before[key])!==JSON.stringify(after[key]))throw Error('Historia nie może zmieniać stanów.');
   // Reserve all original PZ and WZ numbers up to 0064; normal events continue above this range.
   const result=await env.DB.prepare("INSERT OR IGNORE INTO belleville_operations(seq,owner,request_id,payload) SELECT 64,?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?").bind(u.id,'HISTORY_PZ:MagBelleville:2026-11-30',JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('W międzyczasie zapisano dane. Import nie został wykonany.',409);
   return workerJson({ok:true,...summary,mapping,mappingDigest});
  }
  if(['OPENING_PARTS_PREVIEW','OPENING_PARTS'].includes(b.kind)){
   const rows=await read(env.DB);
   if(!openingPartsAllowed(rows))return fail('Import części wymaga zakończonego importu modułów i braku późniejszych operacji magazynowych.',409);
   const prepared=await prepareOpeningParts(env.DB,b.rows);
   if(prepared.error)return fail(prepared.error,409);
   const {opening,digest,mapping,mappingDigest,summary}=prepared;
   if(b.kind==='OPENING_PARTS_PREVIEW')return workerJson({ok:true,mapping,mappingDigest,...summary});
   if(b.mappingDigest!==mappingDigest)return fail('Katalog części zmienił się. Wczytaj plik ponownie.',409);
   const last=rows.at(-1)?.seq||0,e={...await meta(env.DB,u),kind:'OPENING_PARTS',source:'MagBelleville',sourceDigest:digest,rows:opening};
   projectBelleville([...rows,{seq:last+1,payload:e}]);
   const result=await env.DB.prepare("INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?").bind(u.id,'OPENING_PARTS:MagBelleville:2026-11-30',JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('W międzyczasie zapisano dane. Import nie został wykonany.',409);
   return workerJson({ok:true,mapping,mappingDigest,...summary});
  }
  if(['OPENING_MODULES_PREVIEW','OPENING_MODULES'].includes(b.kind)){
   // Preflight and commit share the same validation, with no user-controlled catalogue overrides.
   const rows=await read(env.DB);
   if(rows.length)return fail('Ewidencja Belleville nie jest pusta. Import stanu początkowego zablokowany.',409);
   const catalogue=await listModuleCatalog(env.DB);
   const prepared=await prepareOpeningModules(b.rows,catalogue);
   if(prepared.error)return fail(prepared.error,409);
   const {opening,digest,mapping,mappingDigest}=prepared;
   if(b.kind==='OPENING_MODULES_PREVIEW')return workerJson({ok:true,modules:opening.length,okCount:183,nokCount:260,mapping,mappingDigest});
   if(b.mappingDigest!==mappingDigest)return fail('Katalog modułów zmienił się od sprawdzenia. Wczytaj plik ponownie.',409);
   const e={...await meta(env.DB,u),kind:'OPENING_MODULES',source:'MagBelleville',sourceDigest:digest,rows:opening};
   projectBelleville([{seq:1,payload:e}]);
   const result=await env.DB.prepare("INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM belleville_operations)").bind(u.id,'OPENING_MODULES:MagBelleville:2026-11-30',JSON.stringify(e)).run();
   if(!result.meta?.changes)return fail('W międzyczasie zapisano dane. Import nie został wykonany.',409);
   return workerJson({ok:true,modules:opening.length,okCount:183,nokCount:260,mapping,mappingDigest});
  }
  if(b.kind==='DOCUMENT_EDIT'){
   const documentId=str(b.documentId,80,true),requestId=str(b.requestId,80,true);
   if(!/^(?:PZ|WZ)-\d{4,}$/.test(documentId)||!/^[-a-zA-Z0-9]{16,80}$/.test(requestId)||!Number.isSafeInteger(b.baseRevision)||b.baseRevision<0)return fail('Nieprawidłowa korekta dokumentu.');
   const rows=await read(env.DB),last=rows.at(-1)?.seq||0,stock=projectBelleville(rows),id='DOCUMENT_EDIT:'+requestId;
   const fingerprint=JSON.stringify([documentId,b.baseRevision,b.before,b.after]);
   const catalogue=await listModuleCatalog(env.DB);
   const output=(projection,serviceNokSync)=>workerJson({ok:true,production:true,...officeCatalogueView(projection,catalogue),serviceNokSync});
   const replay=rows.find(r=>r.owner===u.id&&r.request_id===id);
   if(replay){
    const e=JSON.parse(replay.payload);
    return e.fingerprint===fingerprint?output(stock,await notifyServiceNok(env,e)):fail('Ten identyfikator korekty został już użyty.',409);
   }
   const doc=stock.documents.find(d=>d.id===documentId);
   if(!doc||doc.test)return fail('Nie znaleziono dokumentu.',404);
   const includeRoute=Object.hasOwn(b.before||{},'route');
   if(includeRoute!==Object.hasOwn(b.after||{},'route'))return fail('Nieprawidłowa korekta trasy.');
   const before=documentEditSnapshot(doc,includeRoute);
   if((doc.editRevision||0)!==b.baseRevision||JSON.stringify(before)!==JSON.stringify(b.before))return fail('Dokument został zmieniony. Odśwież Office i ponów korektę.',409);
   const after=normalizeDocumentEdit(doc,b.after);
   if(JSON.stringify(before)===JSON.stringify(after))return output(stock,{state:'not_needed'});
   const e={...await meta(env.DB,u),kind:'DOCUMENT_EDIT',documentId,direction:doc.direction,baseRevision:b.baseRevision,before,after,fingerprint};
   let projection;try{projection=projectBelleville([...rows,{seq:last+1,payload:e}]);}catch(error){return fail(error.message||'Korekta jest niezgodna ze stanem magazynowym.',409);}
   const result=await env.DB.prepare('INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(u.id,id,JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('Ewidencja zmieniła się. Odśwież Office i ponów korektę.',409);
   return output(projection,await notifyServiceNok(env,e));
  }
  if(b.kind==='DOCUMENT_CANCEL'){
   const documentId=str(b.documentId,80,true);
   if(!/^(?:PZ|WZ)-\d{4,}$/.test(documentId)||!Number.isSafeInteger(b.baseRevision)||b.baseRevision<0)return fail('Nieprawidłowe usunięcie dokumentu.');
   const rows=await read(env.DB),last=rows.at(-1)?.seq||0,stock=projectBelleville(rows),id='DOCUMENT_CANCEL:'+documentId;
   const catalogue=await listModuleCatalog(env.DB);
   const reply=async(projection,e)=>workerJson({ok:true,production:true,...officeCatalogueView(projection,catalogue),serviceNokSync:await notifyServiceNok(env,e)});
   const replay=rows.find(r=>r.owner===u.id&&r.request_id===id);
   if(replay){
    const e=JSON.parse(replay.payload);
    return e.baseRevision===b.baseRevision?reply(stock,e):fail('Dokument został już usunięty.',409);
   }
   const doc=stock.documents.find(d=>d.id===documentId);
   if(!doc||doc.test)return fail('Nie znaleziono dokumentu.',404);
   if(doc.historical)return fail('Nie można usunąć dokumentu historycznego.',409);
   if((doc.editRevision||0)!==b.baseRevision)return fail('Dokument został zmieniony. Odśwież Office i ponów usunięcie.',409);
   const e={...await meta(env.DB,u),kind:'DOCUMENT_CANCEL',documentId,direction:doc.direction,baseRevision:b.baseRevision};
   let projection;try{projection=projectBelleville([...rows,{seq:last+1,payload:e}]);}catch(error){return fail(error.message||'Nie można bezpiecznie cofnąć dokumentu.',409);}
   const oldNok=new Set(stock.modules.filter(m=>m.status==='NOK').map(m=>m.serial)),newNok=new Set(projection.modules.filter(m=>m.status==='NOK').map(m=>m.serial));
   e.syncNok=oldNok.size!==newNok.size||[...oldNok].some(serial=>!newNok.has(serial));
   const result=await env.DB.prepare('INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(u.id,id,JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('Ewidencja zmieniła się. Odśwież Office i ponów usunięcie.',409);
   return reply(projection,e);
  }
  if(b.kind==='PART_CORRECTION'){
   const partId=str(b.partId,120,true),requestId=str(b.requestId,80,true),comment=str(b.comment,2000);
   if(!/^[-a-zA-Z0-9]{16,80}$/.test(requestId)||!(b.before===null||Number.isSafeInteger(b.before)&&b.before>=0)||!Number.isSafeInteger(b.after)||b.after<0||b.after>100000000)return fail('Nieprawidłowa korekta stanu części.');
   const rows=await read(env.DB),last=rows.at(-1)?.seq||0,stock=projectBelleville(rows),id='PART_CORRECTION:'+requestId;
   const fingerprint=JSON.stringify([partId,b.before,b.after,comment]);
   const output=projection=>workerJson({ok:true,production:true,parts:projection.parts});
   const replay=rows.find(r=>r.owner===u.id&&r.request_id===id);
   if(replay)return JSON.parse(replay.payload).fingerprint===fingerprint?output(stock):fail('Ten identyfikator korekty został już użyty.',409);
   if(!rows.some(r=>(typeof r.payload==='string'?JSON.parse(r.payload):r.payload).kind==='HISTORY_PZ'))return fail('Najpierw zakończ import stanów i historii PZ.',409);
   const key='PART:'+partId,current=stock.parts.find(p=>p.key===key),before=current?current.quantity:0;
   if(before!==b.before)return fail('Stan części zmienił się. Odśwież stany i ponów korektę.',409);
   if(before===b.after)return output(stock);
   const cataloguePart=await env.DB.prepare('SELECT id,name,sap_number FROM parts WHERE id=?').bind(partId).first();
   if(!cataloguePart)return fail('Nie znaleziono części w katalogu.',404);
   const part={key,name:cataloguePart.name,sap:String(cataloguePart.sap_number??'').trim()};
   const e={...await meta(env.DB,u),kind:'PART_CORRECTION',part,before,after:b.after,comment,fingerprint};
   const projection=projectBelleville([...rows,{seq:last+1,payload:e}]);
   const result=await env.DB.prepare('INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(u.id,id,JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('Stan magazynu zmienił się. Odśwież stany i ponów korektę.',409);
   return output(projection);
  }
  if(b.kind==='MODULE_CORRECTION'){
   const action=str(b.action,10,true),requestId=str(b.requestId,80,true);
   if(!['ADD','EDIT','DELETE'].includes(action)||!/^[-a-zA-Z0-9]{16,80}$/.test(requestId))return fail('Nieprawidłowa korekta.');
   const rows=await read(env.DB),last=rows.at(-1)?.seq||0,stock=projectBelleville(rows),catalogue=await listModuleCatalog(env.DB);
   const id='MODULE_CORRECTION:'+requestId;
   const comment=action==='ADD'?'':str(b.comment,2000);
   const fingerprint=JSON.stringify([action,b.before??null,b.after??null,...(comment?[comment]:[])]);
   const output=async (projection,e)=>workerJson({ok:true,production:true,...officeCatalogueView(projection,catalogue),serviceNokSync:await notifyServiceNok(env,e),serviceStatuses:await readBellevilleServiceStatuses(env,projection.modules)});
   const replay=rows.find(r=>r.owner===u.id&&r.request_id===id);
   if(replay)return JSON.parse(replay.payload).fingerprint===fingerprint?output(stock,JSON.parse(replay.payload)):fail('Ten identyfikator korekty został już użyty.',409);
   let before=null,after=null;
   if(action!=='ADD'){
    const serial=str(b.before?.serial,100,true),current=stock.modules.find(m=>m.serial===serial);
    if(!current||current.type!==b.before.type||current.status!==b.before.status||(current.typeId||null)!==(b.before.typeId||null)||current.receiptDate!==(b.before.receiptDate??null)||current.receiptRoute!==(b.before.receiptRoute??null))return fail('Moduł zmienił się. Odśwież stany i ponów korektę.',409);
    before={serial:current.serial,type:current.type,status:current.status,typeId:current.typeId||null};
   }
   if(action!=='DELETE'){
    const typeId=str(b.after?.typeId,120,true),type=catalogue.types.find(t=>t.id===typeId);
    if(!type||(!Number(type.active)&&resolveCatalogueModule(catalogue,before||{})?.id!==typeId))return fail('Wybierz aktywny typ modułu.');
    after={...mod({serial:b.after?.serial,type:type.name,status:b.after?.status}),typeId};
    if(stock.modules.some(m=>m.serial===after.serial&&m.serial!==before?.serial))return fail('Ten numer seryjny już istnieje na stanie.',409);
   }
   const e={...await meta(env.DB,u),kind:'MODULE_CORRECTION',action,before,after,comment,fingerprint};
   const projection=projectBelleville([...rows,{seq:last+1,payload:e}]);
   const result=await env.DB.prepare('INSERT OR IGNORE INTO belleville_operations(owner,request_id,payload) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(seq),0) FROM belleville_operations)=?').bind(u.id,id,JSON.stringify(e),last).run();
   if(!result.meta?.changes)return fail('Stan magazynu zmienił się. Odśwież stany i ponów korektę.',409);
   return output(projection,e);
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
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(b.draft)));
  const fingerprint=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
  let rows=await read(env.DB,u);
  const old=rows.find(r=>r.owner===u.id&&r.request_id===id);
  if(old)return JSON.parse(old.payload).fingerprint===fingerprint?workerJson({ok:true,replayed:true,serviceNokSync:await notifyServiceNok(env,JSON.parse(old.payload)),warnings:eventWarnings(projectBelleville(rows),old.seq)}):fail('Ten zapis już istnieje, lecz dane robocze się różnią. Sprawdź Office.',409);
  const e={...await normalize(env.DB,u,b.kind,b.draft,catalogue),fingerprint};
  if(e.kind==='VISIT'&&e.operations.WZ.modules.length){
   const scope=new Set(e.operations.WZ.modules.map(m=>m.serial));
   const synced=await reconcileServiceStock(env,rows,scope);rows=synced.rows;
  }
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
    const issued=e.operations.WZ.modules.map(m=>m.serial),serialStock=[...available.keys()];
    e.wzSerialSuggestions=[];
    for(const m of e.operations.WZ.modules){
     const existing=available.get(m.serial);
     m.status=['OK','NOK'].includes(existing?.status)?existing.status:'NIEUSTALONY';
     if(!existing){
      const match=checkBellevilleSerial(m.serial,serialStock,issued);
      e.wzSerialSuggestions.push({serial:m.serial,candidates:match.candidates.slice(0,6),more:match.candidates.length>6});
     }
    }
   }
   e.priorTypeIds=priorModuleTypeIds(catalogue,stock,relevant);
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
   if(existing)return JSON.parse(existing.payload).fingerprint===fingerprint?workerJson({ok:true,replayed:true,serviceNokSync:await notifyServiceNok(env,JSON.parse(existing.payload)),warnings:eventWarnings(projectBelleville(await read(env.DB)),existing.seq)}):fail('Ten zapis już istnieje, lecz dane robocze się różnią. Sprawdź Office.',409);
   return fail('Stan magazynu zmienił się. Ponów zapis.',409);
  }
  const actualSeq=Number(result.meta?.last_row_id||last+1);
  return workerJson({ok:true,serviceNokSync:await notifyServiceNok(env,e),warnings:actualSeq===last+1?warnings:eventWarnings(projectBelleville([...rows,{seq:actualSeq,payload:e}]),actualSeq)});
 }catch(e){return fail(e?.message||'Nie zapisano danych Belleville.');}
}
