import {bindConfirmedCrew} from '../lib/pl-wz.js';
import {DatabaseSync} from 'node:sqlite';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import {routeEditablePredicate} from '../lib/pl-route-editability.js';
// The PZ list does not invoke catalogue creation or French Office modules.
const hooks=registerHooks({resolve(spec,ctx,next){
  if(ctx.parentURL?.endsWith('/api/office.js')&&/\/(pl-part-create|shared-catalogue-create|vehicle-catalogue-service|fr-weekly-schedule|fr-office-movements|fr-box-office-stock|pl-r2-photos)\.js$/.test(spec))
    return {shortCircuit:true,url:'data:text/javascript,export const createUnverifiedPart=0,createSharedCataloguePart=0,getVehicleCatalogue=0,readFrWeeklySettings=0,weeklyInventoryStatus=0,frenchBoxDocuments=0,frenchBoxDocumentLines=0,readFrBoxOfficeParts=0,activeBoxCatalogItems=0,getPhotoObject=0,readPhotoResponse=0'};
  return next(spec,ctx);
},load(url,ctx,next){
  if(url.endsWith('/pl-worker-auth.js'))return {format:'module',shortCircuit:true,source:`
    export const workerAuthReady=()=>true,loadActiveWorker=()=>null,
      verifyWorkerSession=(_,env)=>env.user,workerJson=(data,status=200)=>Response.json(data,{status});`};
  return next(url,ctx);
}});
const crew=await import('../functions/api/pl/route.js');
const office=await import('../functions/api/pl-routes.js');
const session=await import('../functions/api/pl/session.js');
const {readCurrentRouteBalance}=await import('../lib/pl-route-balance-read.js');
const {groupRouteBalanceParts}=await import('../lib/pl-route-balance.js');
const balanceApi=await import('../functions/api/pl-route-balance.js');
const documentsApi=await import('../functions/api/office.js');
hooks.deregister();
function setup(plan){
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE pl_routes(id TEXT PRIMARY KEY,route_number,route_date,crew_symbol,status,
    created_by,created_at,edit_revision INTEGER DEFAULT 0,edit_token,location_plan_json);
    CREATE TABLE pl_route_lines(route_id,position,part_code,part_name,quantity,confirmed_quantity,
      verified_quantity,returned_quantity,return_location);
    CREATE TABLE users(id,name);
    CREATE TABLE user_private_profiles(user_id,display_code,first_name,last_name);`);
  const id='PL-ROUTE-'+crypto.randomUUID();
  db.prepare("INSERT INTO pl_routes(id,route_number,route_date,crew_symbol,status,location_plan_json) VALUES(?,'R1','2024-01-03','AAA','AWAITING_CONFIRMATION',?)")
    .run(id,plan?JSON.stringify(plan):null);
  db.prepare("INSERT INTO pl_route_lines VALUES(?,1,'A','Part',6,NULL,NULL,NULL,NULL)").run(id);
  const DB={prepare(sql){
    // D1 prepares batch statements at execution, including indexes following CREATE TABLE.
    if(sql.startsWith('CREATE INDEX '))return {exec:()=>db.exec(sql)};
    const s=db.prepare(sql);let params=[];
    return {bind(...args){params=args;return this;},first:()=>s.get(...params),
      all:()=>({results:s.all(...params)}),run:()=>({meta:s.run(...params)}),
      exec(){return s.columns().length?this.all():this.run();}};
  },batch(list){
    db.exec('BEGIN');
    try{const res=list.map(s=>s.exec());db.exec('COMMIT');return res;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }};
  async function call(api,body,query='',symbol='AAA',rights={}){
    const user={role:api===crew?'EKIPA':'ADMIN',markets:{PL:true},apps:{mobile:true,office:true},displayCode:symbol,id:'u1',warehouses:[{id:'PL-TYCHY'}],...rights};
    const request=new Request('https://localhost/'+query,body?{method:'POST',headers:{Origin:'https://localhost','Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    const response=await api[body?'onRequestPost':'onRequestGet']({request,env:{DB,user}});
    return {...await response.json(),http:response.status};
  }
  const pickup=(revision,locationPosition,quantity)=>({action:'confirmPickup',id,revision,operationId:crypto.randomUUID(),
    locationPosition,lines:[{position:1,quantity}],comment:'test'});
  return {id,call,pickup,DB,db};
}
const locations=[1,2,0].map(position=>({position,locationCode:'L'+position,parts:[{linePosition:1,quantity:2}]}));
const plan={version:1,locations};
test('Independent stops, retry, Office, edit lock and final report',async()=>{
  const {id,call,pickup,DB,db}=setup(plan);
  const first=pickup(0,2,1);
  assert.equal((await call(crew,first,'','ZZZ')).http,404);
  assert.equal((await call(crew,pickup(0,undefined,6))).http,409);
  assert.equal((await call(crew,pickup(0,4,2))).http,409);
  assert.equal((await call(crew,first)).partial,true);
  assert.equal((await call(crew,first)).partial,true);
  assert.equal((await call(crew,pickup(1,2,1))).http,409);
  assert.equal((await call(crew,pickup(0,1,2))).http,409);
  assert.equal(db.prepare('SELECT * FROM pl_routes r WHERE '+await routeEditablePredicate(DB)).get(),undefined);
  const info=await call(crew,null,'?id='+id);
  assert.equal(info.route.pendingPickup,true);
  assert.equal(info.lines[0].confirmedQuantity,null);
  assert.equal(info.locationPlan.pickups[0].received[1],1);
  const list=await call(office);
  assert.equal(list.routes[0].pickupCount,1);
  assert.equal(list.routes[0].groupCount,3);
  assert.equal(list.routes[0].canEdit,0);
  const detail=await call(office,null,'?id='+id);
  assert.equal(detail.route.canEdit,false);
  assert.equal(detail.locationPlan.pickups[0].comment,'test');
  const report={action:'submitReport',id,revision:1,lines:[{position:1,used:6,returned:0}],locations:locations.slice(0,2).map(g=>({...g,parts:[{linePosition:1,quantity:3}]}))};
  assert.equal((await call(crew,report)).http,409);
  assert.equal((await call(crew,pickup(1,1,3))).partial,true);
  const last=pickup(2,0,2);
  assert.equal((await call(crew,last)).status,'CONFIRMED');
  assert.equal((await call(crew,last)).ok,true);
  assert.equal((await call(crew,null,'?id='+id)).lines[0].confirmedQuantity,6);
  assert.equal((await call(crew,{...report,revision:3})).http,409);
  const use={...pickup(3,2,3),action:'confirmUsage'};
  assert.equal((await call(crew,{...pickup(3,2,4),action:'confirmUsage'})).http,400);
  assert.equal((await call(crew,use)).usageStock.spare[1],0);
  assert.equal((await call(crew,use)).ok,true);
  assert.equal((await call(crew,{...pickup(4,1,3),action:'confirmUsage'})).ok,true);
  assert.equal((await call(crew,{...report,revision:5,lines:[{position:1,used:5,returned:1,returnLocation:'InPost'}]})).http,400);
  assert.equal((await call(crew,{...report,revision:5,locations:[]})).status,'COMPLETED');
  const history=await call(crew,null,'?id='+id);
  assert.deepEqual(history.locationUsage.map(g=>g.parts[0].quantity),[3,3]);
  db.close();
});
test('Additional parts first and net shortage require Office review',async()=>{
  const {call,pickup}=setup(plan);
  assert.equal((await call(crew,pickup(0,0,0))).partial,true);
  await call(crew,pickup(1,1,2));
  assert.equal((await call(crew,pickup(2,2,2))).status,'REVIEW_REQUIRED');
});
test('Legacy route without allocation',async()=>{
  const {call,pickup}=setup(null);
  assert.equal((await call(crew,pickup(0,undefined,6))).status,'CONFIRMED');
});

test('5 received, 3 used, 2 carried to the next stop before final receipt',async()=>{
  const {id,call,pickup,db}=setup({version:1,locations:[5,1].map((quantity,i)=>({
    position:i+1,locationCode:'L'+i,parts:[{linePosition:1,quantity}]}))});
  const use=(...args)=>({...pickup(...args),action:'confirmUsage'});
  await call(crew,pickup(0,1,5));
  assert.equal((await call(crew,use(1,2,1))).http,409);
  assert.equal((await call(crew,use(1,1,3))).usageStock.spare[1],2);
  assert.equal((await call(crew,use(2,1,1))).http,409);
  const last=await call(crew,pickup(2,2,1));
  assert.deepEqual(last.usageStock,{reserved:{2:{1:1}},spare:{1:2}});
  assert.equal((await call(crew,use(3,2,4))).http,400);
  assert.equal((await call(crew,use(3,2,2))).usageStock.spare[1],1);
  const report={action:'submitReport',id,revision:4,lines:[{position:1,used:5,returned:1,returnLocation:'InPost'}]};
  assert.equal((await call(crew,report)).status,'COMPLETED');
  const history=await call(crew,null,'?id='+id);
  assert.equal(history.lines[0].returnLocation,'InPost');
  assert.deepEqual(history.locationUsage.map(g=>g.parts[0].quantity),[3,2]);
  db.close();
});
test('A different part carried from a previous stop can be used off its original list',async()=>{
  const {id,call,pickup,db}=setup({version:1,locations:[1,2].map(position=>({
    position,locationCode:'L'+position,parts:[{linePosition:position,quantity:6}]}))});
  db.prepare("INSERT INTO pl_route_lines VALUES(?,2,'B','Other',6,NULL,NULL,NULL,NULL)").run(id);
  await call(crew,pickup(0,1,6));
  const first={...pickup(1,1,4),action:'confirmUsage'};
  const other={position:2,quantity:6};
  assert.equal((await call(crew,{...first,lines:[...first.lines,other]})).http,400);
  assert.equal((await call(crew,first)).ok,true);
  await call(crew,{...pickup(2,2,6),lines:[other]});
  const detail=await call(crew,null,'?id='+id);
  assert.equal(detail.usageStock.spare[1],2);
  assert.equal(detail.locationPlan.pickups[0].usage.actorId,undefined);
  const second={...pickup(3,2,2),action:'confirmUsage'};
  second.lines.push(other);
  assert.equal((await call(crew,second)).ok,true);
  assert.equal((await call(crew,{action:'submitReport',id,revision:4,
    lines:[1,2].map(position=>({position,used:6,returned:0}))})).status,'COMPLETED');
  db.close();
});
test('Office correction cannot undercut usage across two stops, equality allows settlement',async()=>{
  const {db,id,call,pickup}=setup(plan);
  await call(crew,pickup(0,1,2));
  await call(crew,{...pickup(1,1,1),action:'confirmUsage'});
  await call(crew,pickup(2,2,2));
  await call(crew,pickup(3,0,1));
  const correct=(baseRevision,quantity)=>call(office,{id,action:'explainDiscrepancy',baseRevision,
    corrections:[{position:1,quantity}],comment:'Weryfikacja'});
  await call(crew,{...pickup(4,2,3),action:'confirmUsage'});
  assert.equal((await correct(4,3)).http,409);
  const blocked=await correct(5,3);
  assert.equal(blocked.http,409);
  assert.match(blocked.error,/Minimum: 4/);
  const detail=await call(office,null,'?id='+id);
  assert.equal(detail.lines[0].verifiedQuantity,null);
  assert.equal(detail.lines[0].usedAtStops,4);
  assert.equal((await correct(5,4)).http,200);
  assert.equal((await call(crew,{action:'submitReport',id,revision:6,lines:[{position:1,used:4,returned:0}]})).status,'COMPLETED');
  db.close();
});
function warehouseFixture(){
  const {db,DB,call}=setup(null);
  db.exec(`
    DROP TABLE pl_routes; DROP TABLE users;
    CREATE TABLE users(id,name,role_code,active);
    INSERT INTO users VALUES('u1','Store','ADMIN',1),('c','AAA','EKIPA',1),('f','BBB','EKIPA',1);
    CREATE TABLE user_archives(user_id);
    CREATE TABLE warehouses(id,name,active,country_code);
    INSERT INTO warehouses VALUES('PL-TYCHY','Tychy',1,'PL'),('FR','FR',1,'FR');
    CREATE TABLE user_warehouse_access(user_id,warehouse_id);
    INSERT INTO user_warehouse_access VALUES('u1','PL-TYCHY'),('c','PL-TYCHY'),('f','FR');
    CREATE TABLE parts(id,part_number,name,active);
    INSERT INTO parts VALUES('p','MG-000-001','Słupek',1);
    CREATE TABLE warehouse_stock(warehouse_id,part_id,quantity,updated_at,PRIMARY KEY(warehouse_id,part_id));
    CREATE TABLE pl_warehouse_sessions(id PRIMARY KEY,warehouse_id,actor_id,counterparty,committed_at DEFAULT CURRENT_TIMESTAMP,commit_guard CHECK(commit_guard=1));
    CREATE TABLE pl_warehouse_session_lines(session_id,direction,part_id,quantity,quantity_before,quantity_after,before_unknown,shortage_quantity DEFAULT 0);
  `);
  const line=quantity=>({partId:'p',quantity});
  const body=(counterparty,stock,pz,wz,recipient=counterparty.toUpperCase()==='INPOST'?'INPOST':'CREW')=>({recipient,id:'PL-SES-'+crypto.randomUUID(),counterparty,warehouseId:'PL-TYCHY',
    registrationPlate:'ST123',stockSnapshot:[line(stock)],pz:pz?[line(pz)]:[],wz:wz?[line(wz)]:[]});
  const save=async req=>{const r=await call(session,req);assert.equal(r.http,200,r.error);return r;};
  return {db,DB,call,body,save};
}
test('Tychy WZ only, duplicate retry, mixed PZ/WZ, InPost and unknown recipient',async()=>{
  const {db,DB,body,save}=warehouseFixture();
  await save(body('INPOST',null,20,0));
  const first=body('AAA',20,0,5);
  await save(first);
  assert.equal((await save(first)).alreadySaved,true);
  db.exec("UPDATE pl_warehouse_sessions SET route_vehicle_return=json_set(route_vehicle_return,'$.at','2024-01-01T10:00:00Z') WHERE route_vehicle_return IS NOT NULL");
  await save(body('AAA',15,2,1));
  await save(body('InPost',16,0,3));
  await save(body('BBB',13,0,1,'PENDING'));
  // An old WZ without a verified marker must stay unknown.
  db.exec("UPDATE pl_warehouse_sessions SET route_vehicle_return=NULL WHERE counterparty LIKE 'BBB%'");
  const balance=await readCurrentRouteBalance(DB,'2026-12-29');
  const p=balance.parts[0];
  assert.equal(p.issuedToCrews,6);
  const detail=await readCurrentRouteBalance(DB,'2026-12-29',true,'',p.reportKey);
  const documents=detail.report.documents;
  assert.equal(documents.filter(d=>d.label==='Zwrot do InPost')[0].quantity,3);
  assert.equal(documents.filter(d=>d.direction==='PZ').length,1);
  assert.equal(detail.parts[0].companyStock,p.companyStock);
  assert.equal(p.receivedInpost,0);
  assert.equal(p.companyStock,17); // An unknown WZ is not a confirmed external return.
  assert.equal(p.returnedInpost,3);
  assert.equal(p.returnedInpostWz,3);
  assert.equal(p.unclassifiedWz,1);
  assert.equal(p.onVehicles,4);
  assert.equal(balance.vehicleCrews[0].parts[0].quantity,4);
  assert.equal(p.expected,12);
  assert.equal(p.difference,-1); // Unknown WZ is outside the confirmed company stock.
  const log=await history14(DB);
  assert.equal(log.complete,true);
  assert.deepEqual(log.events.map(e=>[e.kind,e.delta]),[['WZ',-1]]);
  db.close();
});
test('WZ and route credits share a vehicle without duplicating PZ',()=>{
  const w={id:'p',name:'A',mg:'MG-000-001',issues:5,opening:10,deliveries:4,stockOk:9};
  const move={sessionId:'a',partId:'p',crewSymbol:'AAA',counterparty:'AAA',receivedAt:'2026-01-01',direction:'WZ',quantity:5};
  const row={routeDate:'2026-01-01',quantity:3,confirmedQuantity:3,returnedQuantity:2,routeStatus:'COMPLETED',
    partCode:w.mg,partName:w.name,crewSymbol:'AAA',returnLocation:'Samochód',completedAt:'2026-01-02'};
  const pz={...move,sessionId:'b',direction:'PZ',quantity:4,receivedAt:'2026-01-03'};
  const result=groupRouteBalanceParts([row],'2026-01-04',[w],[move,move,pz,pz]);
  assert.equal(result.parts[0].difference,0);
  assert.equal(result.vehicleCrews[0].parts[0].quantity,3);
});
test('Balance PL counts only picked units and usage, then moves surplus exactly once',async()=>{
  const {db,DB,id,call,pickup}=setup({version:1,locations:[5,1].map((quantity,i)=>({
    position:i+1,locationCode:'L'+i,parts:[{linePosition:1,quantity}]}))});
  db.exec(`CREATE TABLE parts(id,part_number,name);
    INSERT INTO parts VALUES('p','MG-000-001','Słupek');
    UPDATE pl_route_lines SET part_code='MG-000-001';`);
  async function check(values){
    const p=(await readCurrentRouteBalance(DB,'2026-12-29')).parts[0];
    assert.deepEqual([p.receivedInpost,p.used,p.unconfirmed,p.inRoute,p.onVehicles,p.companyStock,p.difference],values);
  }
  await check([0,0,6,0,0,0,0]);
  await call(crew,pickup(0,1,5));
  await call(crew,{...pickup(1,1,3),action:'confirmUsage'});
  await check([5,3,1,2,0,2,0]);
  await call(crew,pickup(2,2,1));
  await call(crew,{...pickup(3,2,2),action:'confirmUsage'});
  await check([6,5,0,1,0,1,0]);
  await call(crew,{action:'submitReport',id,revision:4,lines:[{position:1,used:5,returned:1,returnLocation:'Samochód'}]});
  await check([6,5,0,0,1,1,0]);
  assert.equal((await readCurrentRouteBalance(DB,'2026-12-29',false)).parts[0].companyStock,null);
  db.close();
});
test('Balance PL first inventory absorbs prior documents and later counts show variance',async()=>{
  const {db,DB}=setup(null);
  db.exec(`DELETE FROM pl_route_lines;
    CREATE TABLE parts(id,part_number,name);
    INSERT INTO parts VALUES('p','MG-000-001','Słupek');
    CREATE TABLE pl_warehouse_sessions(id,warehouse_id,committed_at,counterparty);
    INSERT INTO pl_warehouse_sessions VALUES('1','PL-TYCHY','2026-01-01','INPOST'),
      ('2','PL-TYCHY','2026-01-03','InPost / TEST'),('3','PL-TYCHY','2026-01-04','INPOST');
    CREATE TABLE pl_warehouse_session_lines(session_id,part_id,direction,quantity);
    INSERT INTO pl_warehouse_session_lines VALUES('1','p','PZ',9),('2','p','PZ',4),('3','p','WZ',2);
    CREATE TABLE pl_warehouse_inventories(id,status,committed_at);
    INSERT INTO pl_warehouse_inventories VALUES('i','COMMITTED','2026-01-02'),('j','COMMITTED','2026-01-05');
    CREATE TABLE pl_warehouse_inventory_changes(inventory_id,warehouse_id,part_id,quantity_before,quantity_after);
    INSERT INTO pl_warehouse_inventory_changes VALUES('i','PL-TYCHY','p',9,10),('j','PL-TYCHY','p',12,11);
    CREATE TABLE warehouse_stock(warehouse_id,part_id,quantity);
    INSERT INTO warehouse_stock VALUES('PL-TYCHY','p',11);`);
  const p=(await readCurrentRouteBalance(DB,'2026-12-29')).parts[0];
  assert.deepEqual([p.initialCount,p.expected,p.difference,p.companyStock,p.receivedInpost,p.deliveries,p.returnedInpost],[10,12,-1,12,0,13,2]);
  db.close();
});
test('Part report reconciles active and completed stops, pending and accepted InPost returns',async()=>{
  const {db,DB,id,call,pickup}=setup({version:1,locations:[5,1].map((quantity,i)=>({
    position:i+1,locationCode:'LOC'+i,parts:[{linePosition:1,quantity}]}))});
  db.exec(`CREATE TABLE parts(id,part_number,name);
    INSERT INTO parts VALUES('p','MG-000-001','Słupek');
    UPDATE pl_route_lines SET part_code='MG-000-001';`);
  const query='?view=report&key=warehouse%3Ap';
  const fetchReport=()=>call(balanceApi,null,query);
  const forbidden=await balanceApi.onRequestGet({request:new Request('https://localhost/'+query),env:{DB,
    user:{apps:{office:true},markets:{PL:true},warehouses:[]}}});
  assert.equal(forbidden.status,403);
  assert.equal((await call(balanceApi,null,query+'&month=2026-12')).http,400);
  assert.equal((await call(balanceApi,null,query+'zzz')).http,404);
  await call(crew,pickup(0,1,5));
  await call(crew,{...pickup(1,1,3),action:'confirmUsage'});
  const open=await fetchReport();
  assert.equal(open.http,200);
  assert.deepEqual(open.report.routes[0].locations,[{code:'LOC0',quantity:3}]);
  await call(crew,pickup(2,2,1));
  await call(crew,{...pickup(3,2,2),action:'confirmUsage'});
  await call(crew,{action:'submitReport',id,revision:4,lines:[{position:1,used:5,returned:1,returnLocation:'InPost'}]});
  const pending=await fetchReport();
  assert.equal(pending.parts[0].returnedInpost,0);
  assert.equal(pending.report.routes[0].awaitingInpost,1);
  db.exec('CREATE TABLE pl_route_return_approvals(route_id,position,quantity,location)');
  db.prepare("INSERT INTO pl_route_return_approvals VALUES(?,1,1,'InPost')").run(id);
  const final=await fetchReport(),route=final.report.routes[0];
  assert.deepEqual(route.locations,[{code:'LOC0',quantity:3},{code:'LOC1',quantity:2}]);
  assert.deepEqual([route.issued,route.used,route.inpost,route.awaitingInpost,final.parts[0].returnedInpost],[6,5,1,0,1]);
  db.exec("UPDATE pl_route_reports SET details_json='[]'");
  assert.equal((await fetchReport()).report.routes[0].locations[0].code,'Brak rozbicia na lokalizacje');
  db.close();
});
test('Balance export includes locations, safe labels, historic and restricted columns',async()=>{
  const {readFileSync}=await import('node:fs');
  const {runInNewContext}=await import('node:vm');
  const window={};
  runInNewContext(readFileSync(new URL('../office/pl-routes-export.js',import.meta.url),'utf8'),{window,TextEncoder,Blob});
  const api=window.PlRouteExport;
  const data={parts:[{companyStock:4,pzExcess:1,unassignedWz:2,name:'A & B',mg:'MG-001-123',used:3,returnedInpost:2}],
    report:{routes:[{crew:'ABC',route:'R1',locations:[{code:'L<1>',quantity:3}]}],documents:[]}};
  const html=api.balanceCard(data);
  assert.match(html,/L&lt;1&gt;/);
  assert.match(html,/Pozostało w firmie/);
  assert.match(html,/Nieprzypisane WZ/);
  assert.match(html,/Nadwyżka PZ/);
  const bytes=Buffer.from(await api.balanceXlsxBlob(data).arrayBuffer());
  assert.equal(bytes.subarray(0,2).toString(),'PK');
  assert.match(bytes.toString(),/L&lt;1&gt;/);
  assert.match(bytes.toString(),/Nieprzypisane WZ/);
  assert.match(bytes.toString(),/Nadwyżka PZ/);
  assert.doesNotMatch(api.balanceCard({...data,stockAccess:false}),/Magazyn Tychy|L&lt;1&gt;/);
  assert.doesNotMatch(api.balanceCard({parts:[{issued:2}]}),/Pozostało w firmie/);
});
test('Long staged route can close after more than 1000 confirmed uses',async()=>{
  // 50 positions on the extras list + 21 stops with one planned unit each.
  const stops=Array.from({length:21},(_,i)=>({position:i+1,locationCode:'L'+i,parts:[{linePosition:1,quantity:1}]}));
  const parts=Array.from({length:50},(_,i)=>({linePosition:i+1,quantity:21}));
  const {db,id,call,pickup}=setup({version:1,locations:[...stops,{position:0,locationCode:'',parts}]});
  db.exec('UPDATE pl_route_lines SET quantity=42');
  for(let i=2;i<=50;i++)db.prepare('INSERT INTO pl_route_lines VALUES(?,?,?,?,21,NULL,NULL,NULL,NULL)').run(id,i,'A'+i,'Part'+i);
  const lines=parts.map(p=>({position:p.linePosition,quantity:21}));
  let revision=0;
  assert.equal((await call(crew,{...pickup(revision++,0,21),lines})).http,200);
  for(const stop of stops){
    assert.equal((await call(crew,pickup(revision++,stop.position,1))).http,200);
    const usage=lines.map(l=>({position:l.position,quantity:l.position===1?2:1}));
    const saved=await call(crew,{...pickup(revision++,stop.position,1),action:'confirmUsage',lines:usage});
    assert.equal(saved.http,200);
  }
  const totals=lines.map(l=>({position:l.position,used:l.position===1?42:21,returned:0}));
  const result=await call(crew,{id,action:'submitReport',revision,lines:totals});
  assert.equal(result.status,'COMPLETED',result.error);
  db.close();
});

test('PL balance: early pickup counts immediately, once, without rescheduling the route',async()=>{
  for(const staged of [true,false]){
    const {db,DB,id,call,pickup}=setup(staged?plan:null);
    db.exec(`CREATE TABLE parts(id,part_number,name);
      INSERT INTO parts VALUES('p','MG-000-001','Słupek');
      UPDATE pl_route_lines SET part_code='MG-000-001';
      UPDATE pl_routes SET route_date='2099-01-05';`);
    const balance=(today='2099-01-02')=>readCurrentRouteBalance(DB,today);
    assert.equal((await balance()).parts.length,0);
    if(staged){
      const first=pickup(0,1,2);
      assert.equal((await call(crew,first)).partial,true);
      assert.equal((await call(crew,first)).ok,true);
      assert.equal((await balance()).parts[0]?.inRoute,2);
      assert.equal((await call(crew,{...pickup(1,1,1),action:'confirmUsage'})).ok,true);
      assert.equal((await balance()).parts[0].inRoute,1);
      await call(crew,pickup(2,2,2));
      assert.equal((await call(crew,pickup(3,0,2))).status,'CONFIRMED');
    }else assert.equal((await call(crew,pickup(0,undefined,6))).status,'CONFIRMED');
    for(const date of ['2099-01-02','2099-01-04','2099-01-05']){
      const {parts:[p]}=await balance(date);
      assert.deepEqual([p.receivedInpost,p.inRoute,p.onVehicles,p.companyStock],[6,staged?5:6,0,staged?5:6]);
    }
    const detail=await readCurrentRouteBalance(DB,'2099-01-02',true,'','warehouse:p');
    assert.equal(detail.report.routes[0].date,'2099-01-05');
    assert.equal((await call(crew,null,'?id='+id)).route.canFinishOnDate,false);
    db.close();
  }
});

test('PL closed route stays visible for Office review and correction preserves usage',async()=>{
  const {db,DB,id,call,pickup}=setup(plan);
  db.exec("CREATE TABLE parts(id,part_number,name); INSERT INTO parts VALUES('p','MG-000-001','Słupek'); UPDATE pl_route_lines SET part_code='MG-000-001'");
  assert.equal((await call(crew,{...pickup(0,1,1),comment:' '})).http,400);
  await call(crew,{...pickup(0,1,1),comment:'Brak jednej sztuki'});
  await call(crew,{...pickup(1,1,1),action:'confirmUsage'});
  await call(crew,{...pickup(2,2,2),comment:''});
  await call(crew,{...pickup(3,2,2),action:'confirmUsage'});
  assert.equal((await call(crew,{...pickup(4,0,2),comment:''})).status,'REVIEW_REQUIRED');
  const report={action:'submitReport',id,revision:5,operationId:crypto.randomUUID(),
    lines:[{position:1,used:3,returned:2,returnLocation:'Samochód'}]};
  assert.equal((await call(crew,report)).status,'COMPLETED');
  assert.equal((await call(crew,report)).status,'COMPLETED');
  assert.equal((await call(crew)).routes.length,0);
  const list=await call(office);
  assert.equal(list.routes[0].discrepancyCount,1);
  assert.equal(list.routes[0].status,'COMPLETED');
  const detail=await call(office,null,'?id='+id);
  assert.match(detail.crewComments[0].comment,/Brak jednej/);
  assert.equal(detail.route.canApproveReturns,false);
  const check=async expected=>{
    const p=(await readCurrentRouteBalance(DB,'2026-12-29')).parts[0];
    assert.deepEqual([p.issued,p.used,p.onVehicles,p.inRoute],expected);
  };
  await check([5,3,2,0]);
  const correct=quantity=>call(office,{id,action:'explainDiscrepancy',baseRevision:6,
    corrections:[{position:1,quantity}],comment:'Sprawdzono odbiór'});
  assert.equal((await correct(2)).http,409);
  assert.equal((await correct(4)).status,'COMPLETED');
  assert.equal((await correct(4)).http,409);
  await check([4,3,1,0]);
  assert.equal((await call(office)).routes[0].discrepancyCount,0);
  assert.equal(db.prepare("SELECT count(*) n FROM pl_route_audit WHERE action='EXPLAIN'").get().n,1);
  assert.equal(JSON.parse(db.prepare('SELECT details_json FROM pl_route_reports').get().details_json).lines[0].returned,2);
  db.close();
});
test('Legacy discrepancy with missing note and new surplus needs explanation and explicit destination',async()=>{
  const {db,id,call,pickup}=setup(null);
  assert.equal((await call(crew,{...pickup(0,undefined,5),comment:''})).http,400);
  await call(crew,pickup(0,undefined,5));
  db.exec('DELETE FROM pl_route_crew_notes');
  assert.equal((await call(crew,null,'?id='+id)).route.needsExplanation,true);
  const report={action:'submitReport',id,revision:1,lines:[{position:1,used:5,returned:0}]};
  assert.equal((await call(crew,report)).http,400);
  assert.equal((await call(crew,{...report,comment:'Brak sztuki'})).status,'COMPLETED');
  const correct=(quantity,returnLocation)=>call(office,{id,action:'explainDiscrepancy',baseRevision:2,
    corrections:[{position:1,quantity,returnLocation}],comment:'Zweryfikowano'});
  assert.equal((await correct(4)).http,409);
  assert.equal((await correct(6)).http,400);
  assert.equal((await correct(6,'Magazyn Tychy')).status,'COMPLETED');
  assert.equal(db.prepare('SELECT returned_quantity AS n FROM pl_route_lines').get().n,1);
  db.close();
});
test('Office correction cannot erase received Tychy stock or reopen a completed route',async()=>{
  const {db,id,call,pickup}=setup(null);
  await call(crew,pickup(0,undefined,5));
  const report={action:'submitReport',id,revision:1,lines:[{position:1,used:3,returned:2,returnLocation:'Magazyn Tychy'}]};
  assert.equal((await call(crew,report)).status,'COMPLETED');
  db.exec(`CREATE TABLE pl_route_tychy_receipts(route_id,position,part_id,session_id,ok_quantity,nok_quantity);
    CREATE TABLE pl_warehouse_sessions(id,warehouse_id,actor_id,committed_at);
    CREATE TABLE warehouses(id,name);
    INSERT INTO pl_warehouse_sessions VALUES('s','PL-TYCHY','u1','2026-01-02');`);
  db.prepare("INSERT INTO pl_route_tychy_receipts VALUES(?,1,'p','s',1,1)").run(id);
  const verify=quantity=>call(office,{id,action:'explainDiscrepancy',baseRevision:2,
    corrections:[{position:1,quantity}],comment:'Sprawdzono PZ'});
  assert.equal((await verify(4)).http,409);
  assert.equal((await verify(5)).status,'COMPLETED');
  assert.equal((await call(office)).routes.length,0);
  db.close();
});

for(const adminFirst of [true,false])test('WZ pending, corrected symbol, admin first='+adminFirst,async()=>{
  const {db,DB,call,body,save}=warehouseFixture();
  const balance=()=>readCurrentRouteBalance(DB,'2026-12-30');
  await save(body('INPOST',null,10,0));
  const pending=body('  xyz ',10,0,4,'PENDING');
  await save(pending);
  const confirm={action:'confirmWzCrew',id:pending.id,symbol:'  abc ',previous:''};
  const approve=(rights={})=>call(balanceApi,confirm,'','AAA',{role:'KOORDYNATOR',...rights});
  for(const rights of [{role:'MAGAZYNIER'},{role:'EKIPA'},{features:{wz:false}},{warehouses:[]},{markets:{PL:false}},{apps:{office:false}}]){
    assert.equal((await approve(rights)).http,403);
  }
  const checkWaiting=async()=>{
    const b=await balance(),p=b.parts[0];
    assert.deepEqual([p.companyStock,p.warehouse,p.onVehicles,p.unassignedWz,p.unclassifiedWz,p.difference,b.vehicleCrews.length],[10,6,0,4,0,0,0]);
    const d=await readCurrentRouteBalance(DB,'2026-12-30',true,'',p.reportKey);
    assert.match(d.report.documents.find(x=>x.direction==='WZ').label,/niezarejestrowana/);
  };
  await checkWaiting();
  db.exec("CREATE TABLE user_access_settings(user_id,pl_enabled);");
  const register=async()=>DB.batch([
    DB.prepare("INSERT INTO users VALUES('new','Other name','EKIPA',1)"),
    DB.prepare("INSERT INTO user_private_profiles(user_id,display_code) VALUES('new','ABC')"),
    DB.prepare("INSERT INTO user_access_settings VALUES('new',1)"),
    ...await bindConfirmedCrew(DB,'ABC')
  ]);
  if(adminFirst)await register();
  else assert.equal((await approve()).http,200);
  await checkWaiting();
  if(adminFirst)assert.equal((await approve()).http,200);
  else await register();
  assert.equal((await approve()).http,409);
  assert.equal((await save(pending)).alreadySaved,true);
  db.exec("UPDATE users SET active=0 WHERE id='new'");
  const b=await balance(),p=b.parts[0];
  assert.deepEqual([p.companyStock,p.warehouse,p.onVehicles,p.unassignedWz,p.difference,p.issuedToCrews],[10,6,4,0,0,4]);
  assert.equal(b.vehicleCrews[0].crewSymbol,'ABC');
  assert.equal(b.vehicleCrews[0].parts[0].quantity,4);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM pl_warehouse_sessions').get().n,2);
  db.close();
});
test('PL crew list, forced recipient type, manual match and legacy isolation',async()=>{
  const {db,call,body,save,DB}=warehouseFixture();
  await save(body('INPOST',null,10,0));
  assert.deepEqual((await call(session,null,'?warehouse=PL-TYCHY')).crews,['AAA']);
  for(const [name,type] of [['BBB','CREW'],['AAA','SUPPLIER'],['AAA','INPOST'],['INPOST','PENDING'],['CCC',''],['XX | REJ: ZZ','PENDING']]){
    for(const action of ['preview','commit'])assert.ok([400,409].includes((await call(session,{...body(name,10,0,1,type),action})).http));
  }
  const req=body(' aaa ',10,0,2,'PENDING');
  await save(req);
  assert.equal((await call(balanceApi,{action:'confirmWzCrew',id:req.id,symbol:'OTHER',previous:''})).http,409);
  const b=await readCurrentRouteBalance(DB,'2026-12-30');
  assert.equal(b.vehicleCrews[0].crewSymbol,'AAA');
  assert.equal(b.parts[0].companyStock,10);
  db.close();
});

test('Tychy PZ 7 from car 5: required note, Office alert, report and retry',async()=>{
  const {db,DB,call,body,save}=warehouseFixture();
  await save(body('INPOST',null,10,0));
  await save(body('AAA',10,0,5));
  db.exec("UPDATE pl_warehouse_sessions SET route_vehicle_return=json_set(route_vehicle_return,'$.at','2024-01-01T10:00:00Z') WHERE route_vehicle_return IS NOT NULL");
  const req=body('AAA',5,7,0);
  const review=await call(session,{...req,action:'preview'});
  assert.deepEqual(review.pzExcess,[{partId:'p',available:5,quantity:7,excess:2,name:'Słupek'}]);
  for(const pzComment of ['','   ']){
    const rejected=await call(session,{...req,pzComment,wzComment:'WZ'});
    assert.equal(rejected.http,400);
    assert.match(rejected.error,/komentarz/);
    assert.equal(db.prepare('SELECT quantity FROM warehouse_stock').get().quantity,5);
  }
  req.pzComment='Dwie sztuki z poprzedniego auta';
  await save(req);
  assert.equal((await save(req)).alreadySaved,true);
  const res=await readCurrentRouteBalance(DB,'2026-12-30');
  const p=res.parts[0];
  assert.deepEqual([p.warehouse,p.onVehicles,p.returnedTychy,p.deliveries,p.receivedInpost,p.companyStock,p.pzExcess,p.expected,p.difference],
    [12,0,5,10,0,10,2,10,2]);
  const detail=await readCurrentRouteBalance(DB,'2026-12-30',true,'',p.reportKey);
  assert.equal(detail.report.documents.find(d=>d.id===req.id).quantity,2);
  db.exec('ALTER TABLE parts ADD COLUMN sap_number TEXT');
  const officePz=await call(documentsApi,null,'?view=documents&warehouse=PL-TYCHY&direction=PZ','AAA',{role:'KOORDYNATOR'});
  assert.equal(officePz.http,200,officePz.error);
  const doc=officePz.documents.find(d=>d.id===req.id);
  assert.deepEqual(doc.pzExcess,review.pzExcess);
  assert.equal(doc.comment,req.pzComment);
  assert.equal(doc.vehiclePz,1);
  db.close();
});
test('PZ without vehicle stock, mixed visit and supplier remain separate',async()=>{
  const {db,DB,call,body,save}=warehouseFixture();
  await save(body('Firma',null,10,0,'SUPPLIER'));
  const mixed=body('AAA',10,2,5);
  assert.equal((await call(session,mixed)).http,400);
  await save({...mixed,pzComment:'Brak wcześniejszego WZ'});
  const p=(await readCurrentRouteBalance(DB,'2026-12-30')).parts[0];
  assert.deepEqual([p.warehouse,p.onVehicles,p.deliveries,p.pzExcess,p.difference],[7,5,10,2,2]);
  db.close();
});
test('First inventory absorbs only older OK excess, not subsequent discrepancies',()=>{
  const w={id:'p',name:'A',initialCount:10,countedAt:'2026-01-02',beforeCountNet:2,afterCount:3,stockOk:13,deliveries:5};
  const receipts=[2,3].map((quantity,i)=>({sessionId:String(i),partId:'p',direction:'PZ',
    crewSymbol:'AAA',counterparty:'AAA',receivedAt:i?'2026-01-03':'2026-01-01',quantity}));
  const p=groupRouteBalanceParts([],'2026-01-04',[w],receipts).parts[0];
  assert.deepEqual([p.pzExcess,p.deliveries,p.expected,p.difference,p.companyStock],[5,0,10,3,10]);
});
test('Crew return compares combined OK and NOK with completed route stock only once',async()=>{
  const {db,DB,call,body,save}=warehouseFixture();
  db.exec(`CREATE UNIQUE INDEX wh_id ON warehouses(id); CREATE UNIQUE INDEX parts_id ON parts(id); CREATE TABLE pl_routes(id,route_number,crew_symbol,route_date,status);
    INSERT INTO pl_routes VALUES('r','R1','AAA','2024-01-01','COMPLETED');
    UPDATE pl_route_lines SET route_id='r',part_code='MG-000-001',confirmed_quantity=6,returned_quantity=5,return_location='Samochód';
    CREATE TABLE pl_route_reports(route_id,submitted_at);
    INSERT INTO pl_route_reports VALUES('r','2024-01-01 10:00:00');`);
  await save(body('INPOST',null,10,0));
  const req=body('AAA',10,4,0);
  req.pz.push({partId:'p',quantity:3,nok:true});
  req.stockSnapshot.push({partId:'p',quantity:null,nok:true});
  const preview=await call(session,{...req,action:'preview'});
  assert.equal(preview.pzExcess[0].excess,2);
  await save({...req,pzComment:'Dodatkowe NOK'});
  const p=(await readCurrentRouteBalance(DB,'2026-12-30')).parts[0];
  assert.deepEqual([p.stockOk,p.stockNok,p.onVehicles,p.pzExcess,p.difference,p.deliveries],[14,3,0,2,-1,10]);
  assert.deepEqual((await history14(DB)).events.map(e=>[e.kind,e.delta,e.balance]),[['PZ',-1,-1]]);
  db.close();
});
test('Unregistered crew PZ with no available vehicle is not a supplier delivery',async()=>{
  const {db,DB,call,body,save}=warehouseFixture();
  const req=body('XX',null,3,0,'PENDING');
  assert.equal((await call(session,req)).http,400);
  await save({...req,pzComment:'Nie ma jeszcze ekipy w systemie'});
  const p=(await readCurrentRouteBalance(DB,'2026-12-30')).parts[0];
  assert.deepEqual([p.deliveries,p.warehouse,p.pzExcess,p.difference],[0,3,3,3]);
  db.close();
});

function pendingReturnFixture(){
  const fixture=warehouseFixture(),{db}=fixture;
  db.exec(`ALTER TABLE parts ADD COLUMN sap_number TEXT;
    CREATE UNIQUE INDEX wh_id ON warehouses(id);
    CREATE UNIQUE INDEX parts_id ON parts(id);
    CREATE UNIQUE INDEX line_id ON pl_route_lines(route_id,position);
    CREATE TABLE pl_routes(id TEXT PRIMARY KEY,route_number,crew_symbol,route_date,status,edit_revision INTEGER DEFAULT 0,edit_token);
    DELETE FROM pl_route_lines;`);
  const add=(number='R1',crew='AAA')=>{
    const id='PL-ROUTE-'+crypto.randomUUID();
    db.prepare("INSERT INTO pl_routes(id,route_number,crew_symbol,route_date,status) VALUES(?,?,?,'2026-01-03','COMPLETED')").run(id,number,crew);
    db.prepare("INSERT INTO pl_route_lines VALUES(?,1,'MG-000-001','Słupek',10,10,NULL,3,'Magazyn Tychy')").run(id);
    return id;
  };
  return {...fixture,route:add(),add};
}
test('Regular PZ settles 3 of 10 picked, 7 used, once across both return screens',async()=>{
  const {db,DB,call,body,save,route}=pendingReturnFixture();
  const part=async()=>(await readCurrentRouteBalance(DB,'2026-12-30')).parts[0];
  const req=body('AAA',null,3,0);
  assert.equal((await part()).inRoute,3);
  const review=await call(session,{...req,action:'preview'});
  assert.equal(review.http,200,review.error);
  assert.deepEqual(review.returnChoices,[{id:route,revision:0,routeNumber:'R1',routeDate:'2026-01-03',needsComment:false,fits:true}]);
  assert.equal((await call(session,{...req,pzComment:'Nie omijaj wyboru'})).http,409);
  assert.equal((await call(session,{...req,recipient:'SUPPLIER'})).http,409);
  req.returnSource={id:route,revision:0};
  await save(req);
  assert.equal((await save(req)).alreadySaved,true);
  const p=await part();
  assert.deepEqual([p.receivedInpost,p.used,p.inRoute,p.warehouse,p.companyStock,p.returnedTychy,p.deliveries,p.pzExcess,p.difference],
    [10,7,0,3,3,3,0,0,0]);
  const docs=await call(documentsApi,null,'?view=documents&warehouse=PL-TYCHY&direction=PZ');
  assert.equal(docs.documents[0].route_number,'R1');
  assert.equal(docs.documents[0].is_route_return,1);
  const again=await call(session,{...body('AAA',3,3,0),returnSource:req.returnSource});
  assert.equal(again.http,409);
  const separate=await call(session,{action:'routeReturn',warehouseId:'PL-TYCHY',id:'PL-SES-'+crypto.randomUUID(),
    routeId:route,revision:1,lines:[{position:1,ok:3,nok:0}]});
  assert.ok([400,409].includes(separate.http));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM pl_route_tychy_receipts').get().n,1);
  assert.equal((await part()).warehouse,3);
  db.close();
});
test('Two routes, another crew, partial NOK, stale selection and concurrent WZ',async()=>{
  const {db,DB,call,body,save,route,add}=pendingReturnFixture();
  const second=add('R2'),other=add('R3','BBB');
  const req=body('AAA',null,1,1);
  req.pz.push({partId:'p',quantity:1,nok:true});
  req.stockSnapshot.push({partId:'p',quantity:null,nok:true});
  const review=await call(session,{...req,action:'preview'});
  assert.deepEqual(review.returnChoices.map(c=>c.id).sort(),[route,second].sort());
  assert.equal((await call(session,{...req,returnSource:{id:other,revision:0}})).http,409);
  req.returnSource={id:second,revision:0};
  assert.equal((await call(session,req)).http,400);
  req.pzComment='Jedna NOK, reszta jutro';
  await save(req);
  const res=await readCurrentRouteBalance(DB,'2026-12-30'),p=res.parts[0];
  assert.deepEqual([p.onVehicles,p.stockOk,p.stockNok,p.inRoute,p.companyStock,p.difference],[1,0,1,7,9,-1]);
  assert.deepEqual((await history14(DB)).events.map(e=>[e.kind,e.delta,e.balance]),[['PZ',-1,-1]]);
  const linked=db.prepare('SELECT route_id,ok_quantity,nok_quantity FROM pl_route_tychy_receipts').get();
  assert.deepEqual([linked.route_id,linked.ok_quantity,linked.nok_quantity],[second,1,1]);
  const stale=body('AAA',0,1,0);
  assert.equal((await call(session,{...stale,returnSource:req.returnSource})).http,409);
  await save({...stale,returnSource:{id:second,revision:1}});
  assert.equal(db.prepare('SELECT SUM(ok_quantity+nok_quantity) n FROM pl_route_tychy_receipts').get().n,3);
  db.close();
});
test('A genuine car return leaves the outstanding route alone, oversized route allocation rejected',async()=>{
  const {db,DB,call,body,save,route}=pendingReturnFixture();
  await save(body('INPOST',null,5,0));
  await save(body('AAA',5,0,4));
  db.exec("UPDATE pl_warehouse_sessions SET route_vehicle_return=json_set(route_vehicle_return,'$.at','2025-01-01T10:00:00Z') WHERE route_vehicle_return IS NOT NULL");
  const req=body('AAA',1,4,0);
  const preview=await call(session,{...req,action:'preview'});
  assert.equal(preview.returnChoices[0].fits,false);
  assert.equal((await call(session,{...req,returnSource:{id:route,revision:0}})).http,409);
  await save({...req,returnSource:{kind:'vehicle'}});
  const p=(await readCurrentRouteBalance(DB,'2026-12-30')).parts[0];
  assert.deepEqual([p.inRoute,p.onVehicles,p.warehouse,p.companyStock,p.difference],[3,0,5,8,0]);
  db.close();
});
test('Stock changed after preview: route receipt, revision and PZ all roll back',async()=>{
  const {db,call,body,route}=pendingReturnFixture();
  const req=body('AAA',null,3,0);
  const review=await call(session,{...req,action:'preview'});
  assert.equal(review.returnChoices[0].id,route);
  db.exec("INSERT INTO warehouse_stock VALUES('PL-TYCHY','p',1,CURRENT_TIMESTAMP)");
  assert.equal((await call(session,{...req,returnSource:{id:route,revision:0}})).http,409);
  assert.equal(db.prepare('SELECT edit_revision n FROM pl_routes').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM pl_route_tychy_receipts').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM pl_warehouse_sessions').get().n,0);
  db.close();
});

function vehicleFixture(){
  const f=setup({version:1,locations:[{position:1,locationCode:'KAT01',parts:[{linePosition:1,quantity:3}]}]});
  f.db.exec(`UPDATE pl_route_lines SET quantity=3,part_code='MG-000-001',part_name='Zamek';
    DROP TABLE users;
    CREATE TABLE users(id,name,role_code,active);
    INSERT INTO users VALUES('u1','Store','ADMIN',1),('c','AAA','EKIPA',1);
    CREATE TABLE user_archives(user_id);
    CREATE TABLE warehouses(id PRIMARY KEY,name,active,country_code);
    INSERT INTO warehouses VALUES('PL-TYCHY','Tychy',1,'PL');
    CREATE TABLE user_warehouse_access(user_id,warehouse_id);
    INSERT INTO user_warehouse_access VALUES('u1','PL-TYCHY'),('c','PL-TYCHY');
    CREATE TABLE parts(id PRIMARY KEY,part_number,name,active,sap_number);
    INSERT INTO parts VALUES('p','MG-000-001','Zamek',1,NULL),('q','MG-000-002','Śruba',1,NULL);
    CREATE TABLE warehouse_stock(warehouse_id,part_id,quantity,updated_at,PRIMARY KEY(warehouse_id,part_id));
    CREATE TABLE pl_warehouse_sessions(id PRIMARY KEY,warehouse_id,actor_id,counterparty,route_vehicle_return,committed_at DEFAULT CURRENT_TIMESTAMP,commit_guard CHECK(commit_guard=1));
    CREATE TABLE pl_warehouse_session_lines(session_id,direction,part_id,quantity,quantity_before,quantity_after,before_unknown,shortage_quantity DEFAULT 0);
    INSERT INTO pl_warehouse_sessions(id,warehouse_id,actor_id,counterparty,route_vehicle_return) VALUES
      ('s','PL-TYCHY','u1','INPOST',NULL),
      ('w','PL-TYCHY','u1','AAA','{"symbol":"AAA","at":"2023-01-03T10:00:00Z"}'),
      ('b','PL-TYCHY','u1','BBB','{"symbol":"BBB","at":"2023-01-03T10:00:00Z"}');
    INSERT INTO pl_warehouse_session_lines(session_id,direction,part_id,quantity) VALUES
      ('s','PZ','p',5),('w','WZ','p',5),('s','PZ','q',10),('b','WZ','q',10);`);
  return f;
}
test('Earlier WZ 5 + current 3, consume 6 at KAT01, keep 2, retry and PZ',async()=>{
  const {db,DB,id,call,pickup}=vehicleFixture();
  const detail=()=>call(crew,null,'?id='+id);
  const balance=()=>readCurrentRouteBalance(DB,'2026-12-30');
  assert.deepEqual((await detail()).vehicleParts,[{partId:'p',name:'Zamek',mg:'MG-000-001',quantity:5}]);
  assert.equal((await call(crew,pickup(0,1,3))).status,'CONFIRMED');
  const use={...pickup(1,1,3),action:'confirmUsage',vehicle:[{partId:'p',quantity:3,name:'fake'}]};
  for(const [partId,quantity] of [['q',1],['p',6],['p',-1],['p',1.5]]){
    assert.ok([400,409].includes((await call(crew,{...use,vehicle:[{partId,quantity}]})).http));
  }
  assert.equal((await call(crew,{...use,vehicle:[...use.vehicle,...use.vehicle]})).http,400);
  const saved=await call(crew,use);
  assert.equal(saved.http,200,saved.error);
  assert.equal(saved.usage.vehicle[0].name,'Zamek');
  assert.equal((await call(crew,use)).ok,true);
  assert.equal((await detail()).vehicleParts[0].quantity,2);
  const check=async()=>{
    const b=await balance(),p=b.parts.find(x=>x.partId==='p');
    assert.deepEqual([p.receivedInpost,p.used,p.usedFromVehicle,p.onVehicles,p.companyStock,p.inRoute,p.difference,p.returnedTychy],[3,6,3,2,2,0,0,0]);
    const d=await readCurrentRouteBalance(DB,'2026-12-30',true,'',p.reportKey);
    assert.equal(d.report.routes.flatMap(r=>r.locations).filter(x=>x.code.startsWith('KAT01')).reduce((n,x)=>n+x.quantity,0),6);
  };
  await check();
  const final={action:'submitReport',id,revision:2,lines:[{position:1,used:3,returned:0}]};
  assert.equal((await call(crew,final)).status,'COMPLETED');
  await check();
  const doc=await call(office,null,'?id='+id);
  assert.equal(doc.locationPlan.pickups[0].usage.vehicle[0].quantity,3);
  const pz={id:'PL-SES-'+crypto.randomUUID(),warehouseId:'PL-TYCHY',recipient:'CREW',counterparty:'AAA',
    registrationPlate:'ST123',pz:[{partId:'p',quantity:2}],wz:[],stockSnapshot:[{partId:'p',quantity:null}]};
  const preview=await call(session,{...pz,action:'preview',pz:[{partId:'p',quantity:3}]});
  assert.equal(preview.pzExcess[0].excess,1);
  const receipt=await call(session,pz);
  assert.equal(receipt.http,200,receipt.error);
  const p=(await balance()).parts.find(x=>x.partId==='p');
  assert.deepEqual([p.onVehicles,p.companyStock,p.used,p.warehouse,p.difference],[0,2,6,2,0]);
  db.close();
});

test('Earlier completed route supplies a different part, including Office print and XLSX',async()=>{
  const {db,DB,id,call,pickup}=vehicleFixture();
  db.exec(`INSERT INTO pl_routes(id,route_number,route_date,crew_symbol,status)
    VALUES ('old','OLD','2023-02-01','AAA','COMPLETED');
    INSERT INTO pl_route_lines VALUES ('old',1,'MG-000-002','Śruba',4,4,NULL,4,'Samochód');`);
  await call(crew,pickup(0,1,3));
  const {readFileSync}=await import('node:fs');
  const {runInNewContext}=await import('node:vm');
  db.exec("INSERT INTO pl_route_reports(route_id,actor_id,submitted_at,details_json) VALUES('old','c','2023-02-01T10:00:00Z','[]')");
  const use={...pickup(1,1,3),action:'confirmUsage',vehicle:[{partId:'q',quantity:2}]};
  const first=await call(crew,use);
  assert.equal(first.http,200,first.error);
  const balance=await readCurrentRouteBalance(DB,'2026-12-30');
  assert.equal(balance.vehicleCrews.find(c=>c.crewSymbol==='AAA').parts.find(p=>p.partId==='q').quantity,2);
  assert.equal(balance.vehicleCrews.find(c=>c.crewSymbol==='BBB').parts[0].quantity,10);
  const p=balance.parts.find(x=>x.partId==='q');
  assert.deepEqual([p.used,p.companyStock,p.difference],[2,12,0]);
  const detail=await call(office,null,'?id='+id);
  const window={};
  runInNewContext(readFileSync(new URL('../office/pl-routes-export.js',import.meta.url),'utf8'),
    {window,TextEncoder,Blob,fetch:async()=>Response.json(detail)});
  const api=window.PlRouteExport;
  const route=await api.getRoute(id);
  assert.equal(route.vehicle[0].location,'KAT01');
  assert.match(api.reportCard(route),/Wykorzystano z auta.*KAT01.*Śruba/);
  assert.match(Buffer.from(await api.xlsxBlob([route]).arrayBuffer()).toString(),/Wykorzystano z auta.*KAT01.*Śruba/);
  db.close();
});
test('Concurrent usage by another route invalidates a stale crew stock snapshot',async()=>{
  const {db,DB,id,call,pickup}=vehicleFixture();
  await call(crew,pickup(0,1,3));
  const second='PL-ROUTE-'+crypto.randomUUID();
  db.prepare("INSERT INTO pl_routes SELECT ?,'R2',route_date,crew_symbol,status,created_by,created_at,edit_revision,edit_token,location_plan_json FROM pl_routes WHERE id=?").run(second,id);
  db.prepare("INSERT INTO pl_route_lines SELECT ?,position,part_code,part_name,quantity,confirmed_quantity,verified_quantity,returned_quantity,return_location FROM pl_route_lines WHERE route_id=?").run(second,id);
  const use={...pickup(1,1,3),action:'confirmUsage',vehicle:[{partId:'p',quantity:4}]};
  const prepare=DB.prepare;
  let injected=false;
  DB.prepare=sql=>{
    if(!injected&&sql.includes('UPDATE pl_routes SET location_plan_json=')&&sql.includes('SUM(edit_revision')){
      injected=true;
      db.prepare("UPDATE pl_routes SET location_plan_json=json_set(location_plan_json,'$.pickups[0].usage',json(?)),edit_revision=edit_revision+1 WHERE id=?")
        .run(JSON.stringify({at:'2025-01-01',locationCode:'KAT01',used:{1:3},vehicle:use.vehicle}),second);
    }
    return prepare(sql);
  };
  assert.equal((await call(crew,use)).http,409);
  assert.equal(injected,true);
  assert.equal((await call(crew,use)).code,'VEHICLE_CHANGED');
  assert.equal((await call(crew,null,'?id='+id)).vehicleParts.find(x=>x.partId==='p').quantity,1);
  db.close();
});

test('PL 9: route collection 100 and InPost PZ 50 are disjoint in balance, detail and exports',async()=>{
  const {db,DB,save,body}=warehouseFixture();
  db.exec(`CREATE TABLE pl_routes(id,route_number,crew_symbol,route_date,status);
    INSERT INTO pl_routes VALUES('r','R1','AAA','2026-01-02','CONFIRMED');
    UPDATE pl_route_lines SET route_id='r',part_code='MG-000-001',quantity=100,confirmed_quantity=100;`);
  const req=body('INPOST',null,50,0);
  await save(req);
  assert.equal((await save(req)).alreadySaved,true);
  const balance=await readCurrentRouteBalance(DB,'2026-12-30');
  const detail=await readCurrentRouteBalance(DB,'2026-12-30',true,'',balance.parts[0].reportKey);
  for(const {parts:[p]} of [balance,detail]){
    assert.deepEqual([p.receivedInpost,p.deliveries,p.receivedInpost+p.deliveries,p.companyStock,p.warehouse,p.difference],[100,50,150,150,50,0]);
  }
  assert.equal(detail.report.documents.filter(d=>d.label==='Dostawa z InPost'&&d.quantity===50).length,1);
  const {readFileSync}=await import('node:fs');
  const {runInNewContext}=await import('node:vm');
  const window={};
  runInNewContext(readFileSync(new URL('../office/pl-routes-export.js',import.meta.url),'utf8'),{window,TextEncoder,Blob});
  const api=window.PlRouteExport;
  const html=api.balanceCard(balance);
  assert.match(html,/Pobrano z InPost.*<td>100<\/td>.*Dostawy PZ.*<td>50<\/td>/);
  const xlsx=Buffer.from(await api.balanceXlsxBlob(balance).arrayBuffer()).toString();
  assert.match(xlsx,/Pobrano z InPost[\s\S]*<v>100<\/v>[\s\S]*Dostawy PZ[\s\S]*<v>50<\/v>/);
  const archive={...balance,archive:{month:'2026-01'},parts:[{...balance.parts[0],receivedInpost:150}]};
  assert.match(api.balanceCard(archive),/InPost łącznie z PZ/);
  assert.equal(archive.parts[0].receivedInpost,150);
  db.close();
});

test('PL 11: opening 100 + pickups 500 + PZ 200 - use 400 - InPost 50 = 350 independent of stock counts',async()=>{
  const {db,DB,body,save}=warehouseFixture();
  db.exec(`CREATE TABLE pl_routes(id,route_number,crew_symbol,route_date,status);
    INSERT INTO pl_routes VALUES('r','R1','AAA','2025-01-03','COMPLETED');
    UPDATE pl_route_lines SET route_id='r',part_code='MG-000-001',quantity=500,confirmed_quantity=500,
      returned_quantity=100,return_location='Samochód';
    CREATE TABLE pl_route_reports(route_id,submitted_at,details_json);
    INSERT INTO pl_route_reports VALUES('r','2025-01-03T10:00:00Z','[]');
    CREATE TABLE pl_warehouse_inventories(id,status,committed_at);
    INSERT INTO pl_warehouse_inventories VALUES('i','COMMITTED','2025-01-01');
    CREATE TABLE pl_warehouse_inventory_changes(inventory_id,warehouse_id,part_id,quantity_after);
    INSERT INTO pl_warehouse_inventory_changes VALUES('i','PL-TYCHY','p',100);
    INSERT INTO warehouse_stock VALUES('PL-TYCHY','p',100,CURRENT_TIMESTAMP);`);
  await save(body('INPOST',100,200,0));
  await save(body('INPOST',300,0,50));
  const read=async()=>readCurrentRouteBalance(DB,'2026-12-30');
  const [p]=(await read()).parts;
  assert.deepEqual([p.initialCount,p.receivedInpost,p.deliveries,p.used,p.returnedInpost,p.companyStock],[100,500,200,400,50,350]);
  await save(body('AAA',250,0,20));
  assert.equal((await read()).parts[0].companyStock,350);
  await save(body('AAA',230,10,0));
  db.exec("UPDATE warehouse_stock SET quantity=239");
  const b=await read();
  assert.deepEqual([b.parts[0].warehouse,b.parts[0].companyStock,b.parts[0].difference],[239,350,-1]);
  const detail=await readCurrentRouteBalance(DB,'2026-12-30',true,'',p.reportKey);
  assert.equal(detail.parts[0].companyStock,350);
  const {readFileSync}=await import('node:fs');
  const {runInNewContext}=await import('node:vm');
  const window={};
  runInNewContext(readFileSync(new URL('../office/pl-routes-export.js',import.meta.url),'utf8'),{window,TextEncoder,Blob});
  const api=window.PlRouteExport;
  assert.match(api.balanceCard(b),/Pozostało w firmie.*<td>350<\/td>/);
  assert.match(Buffer.from(await api.balanceXlsxBlob(b).arrayBuffer()).toString(),/Pozostało w firmie[\s\S]*<v>350<\/v>/);
  assert.match(api.balanceCard({...b,archive:{month:'2026-12'}}),/Pozostało w firmie/);
  const old={...p,companyStock:349};
  delete old.beforeCountNet;
  assert.match(api.balanceCard({archive:{month:'2025-12'},parts:[old]}),/Stan ewidencyjny firmy.*<td>349<\/td>/);
  db.close();
});

test('PL 12: Tychy OK/NOK are separate in balance, part report and exports',async()=>{
  const {db,DB,body,save}=warehouseFixture();
  db.exec('CREATE UNIQUE INDEX wh_id ON warehouses(id); CREATE UNIQUE INDEX parts_id ON parts(id)');
  const req=body('INPOST',null,80,0);
  req.pz.push({partId:'p',quantity:20,nok:true});
  req.stockSnapshot.push({partId:'p',quantity:null,nok:true});
  await save(req);
  const balance=await readCurrentRouteBalance(DB,'2026-12-30');
  const detail=await readCurrentRouteBalance(DB,'2026-12-30',true,'',balance.parts[0].reportKey);
  const {readFileSync}=await import('node:fs');
  const {runInNewContext}=await import('node:vm');
  const window={};
  runInNewContext(readFileSync(new URL('../office/pl-routes-export.js',import.meta.url),'utf8'),{window,TextEncoder,Blob});
  const api=window.PlRouteExport;
  for(const data of [balance,detail]){
    const p=data.parts[0];
    assert.deepEqual([p.stockOk,p.stockNok,p.warehouse,p.companyStock,p.expected,p.difference],[80,20,100,100,100,-20]);
    const html=api.balanceCard(data);
    assert.equal(p.companyOk,80);
    assert.match(html,/<th>Stan łączny OK<\/th><th>Różnica<\/th>/);
    assert.match(html,/<th>Tychy OK<\/th><th>Tychy NOK<\/th>/);
    assert.match(html,/<td>80<\/td><td>-20<\/td>/);
    assert.doesNotMatch(html,/Stan Tychy/);
    const xlsx=Buffer.from(await api.balanceXlsxBlob(data).arrayBuffer()).toString();
    assert.match(xlsx,/Stan łączny OK[\s\S]*Różnica[\s\S]*<v>80<\/v><\/c><c><v>-20<\/v>/);
    assert.match(xlsx,/Tychy OK[\s\S]*Tychy NOK[\s\S]*<v>80<\/v><\/c><c><v>20<\/v>/);
  }
  assert.doesNotMatch(api.balanceCard({...balance,stockAccess:false}),/Tychy OK|Tychy NOK|Stan łączny OK/);
  const legacy={parts:[{companyStock:100,warehouse:100}],archive:{month:'2026-01'}};
  assert.match(api.balanceCard(legacy),/Stan Tychy/);
  assert.doesNotMatch(api.balanceCard(legacy),/Tychy OK|Tychy NOK|Stan łączny OK/);
  db.close();
});

test('PL 13: company OK counts each location once and excludes NOK and planned pickups',()=>{
  const w={id:'p',name:'A',mg:'MG-000-001',stockOk:85,stockNok:12,issues:45};
  const row={routeDate:'2026-01-01',partName:w.name,partCode:w.mg,quantity:24,picked:20,crewSymbol:'AAA'};
  const wz={sessionId:'a',partId:'p',crewSymbol:'AAA',counterparty:'AAA',receivedAt:'2026-01-01',direction:'WZ',quantity:45};
  const read=(moves,stock=w)=>groupRouteBalanceParts([row],'2026-01-04',[stock],moves).parts[0];
  const p=read([wz]);
  assert.deepEqual([p.inRoute,p.onVehicles,p.stockOk,p.companyOk],[20,45,85,150]);
  assert.equal(read([{...wz,pending:true}]).companyOk,150);
  const mixed={...wz,nokQty:5};
  assert.equal(read([{...mixed,pending:true}]).companyOk,145);
  const pz={...wz,sessionId:'b',direction:'PZ',quantity:7,nokQty:3,receivedAt:'2026-01-02'};
  assert.equal(read([mixed,mixed,pz],{...w,stockOk:89,stockNok:15}).companyOk,145);
  assert.equal(read([mixed,{...pz,direction:'USE',nokQty:0}]).companyOk,138);
  assert.equal(read([wz,pz],{...w,stockOk:89,stockNok:15}).companyOk,147);
  assert.equal(groupRouteBalanceParts([row],'2026-01-04').parts[0].companyOk,null);
  assert.equal(groupRouteBalanceParts([row],'2026-01-04',[w],[],false).parts[0].companyOk,null);
});

function history14(DB){
  return readCurrentRouteBalance(DB,'2026-12-30',true,'','',null,'p');
}
test('PL 14: first inventory, shortage, partial correction, closure and a new surplus',async()=>{
  const {db,DB}=setup(null);
  db.exec(`DELETE FROM pl_route_lines;
    CREATE TABLE parts(id,part_number,name);
    INSERT INTO parts VALUES('p','MG-000-001','Słupek');
    CREATE TABLE pl_warehouse_inventories(id,status,committed_at);
    CREATE TABLE pl_warehouse_inventory_changes(inventory_id,warehouse_id,part_id,quantity_before,quantity_after);
    CREATE TABLE warehouse_stock(warehouse_id,part_id,quantity);
    INSERT INTO warehouse_stock VALUES('PL-TYCHY','p',150);`);
  function count(i,before,after){
    db.prepare("INSERT INTO pl_warehouse_inventories VALUES(?,'COMMITTED',?)").run(i,'2026-01-0'+i+' 12:00:00');
    db.prepare("INSERT INTO pl_warehouse_inventory_changes VALUES(?,'PL-TYCHY','p',?,?)").run(i,before,after);
    db.prepare("UPDATE warehouse_stock SET quantity=?").run(after);
  }
  count(1,0,150);
  count(2,150,145);
  count(3,145,147);
  const a=await history14(DB);
  assert.equal(a.since,Date.parse('2026-01-02T12:00:00Z'));
  assert.equal(a.difference,-3);
  count(4,147,150);
  const b=await history14(DB);
  assert.equal(b.since,null);
  assert.deepEqual(b.events.map(e=>e.balance),[-5,-3,0]);
  count(5,150,152);
  const c=await history14(DB);
  assert.equal(c.difference,2);
  assert.equal(c.since,Date.parse('2026-01-05T12:00:00Z'));
  db.exec('UPDATE warehouse_stock SET quantity=151');
  const d=await history14(DB);
  assert.equal(d.complete,false);
  assert.equal(d.since,null);
  assert.ok(d.events.every(e=>e.balance===undefined));
  db.close();
});

test('PL 14: Office opens history even at zero, respects archive/access and links a selected PZ',async()=>{
  const {readFileSync}=await import('node:fs');
  const {runInNewContext}=await import('node:vm');
  const src=readFileSync(new URL('../office/pl-routes.js',import.meta.url),'utf8');
  let click,selected;
  const dialog={setAttribute(){},addEventListener(k,f){if(k==='click')click=f;},showModal(){},close(){}};
  const context={html:String,balanceArchiveMonth:'',lastBalance:{},document:{createElement:()=>dialog,body:{append(){}}},
    window:{openBalanceExplanation:(p,period,doc)=>{selected=doc;}}};
  const {balanceTable,showDifferenceLog}=runInNewContext(src.slice(src.indexOf('  function balanceAmount('),src.indexOf('  function balanceDate('))+
    src.slice(src.indexOf('  function signedBalance('),src.indexOf('  function legacyBalanceTable('))+';({balanceTable,showDifferenceLog})',context);
  const p={partId:'p',companyStock:80,companyOk:80,difference:0,stockOk:80,stockNok:0};
  assert.match(balanceTable([p],true),/data-diff-log="p">0</);
  assert.doesNotMatch(balanceTable([p],false),/data-diff-log|companyOk/);
  context.balanceArchiveMonth='2026-01';
  assert.match(balanceTable([p],true),/Różnica Tychy/);
  assert.doesNotMatch(balanceTable([p],true,'companyOk'),/data-diff-log|Różnica Tychy/);
  const doc={time:Date.parse('2026-01-02T12:00:00Z'),id:'abc',kind:'PZ',delta:-2,balance:-2};
  showDifferenceLog(p,{events:[doc],complete:true,since:doc.time,difference:-2});
  assert.match(dialog.innerHTML,/13:00:00/);
  assert.match(dialog.innerHTML,/Odśwież bilans/);
  click({target:{closest:()=>({dataset:{docIndex:'0'}})}});
  assert.equal(selected,doc);
});
