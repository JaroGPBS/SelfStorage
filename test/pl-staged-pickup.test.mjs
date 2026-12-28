import {DatabaseSync} from 'node:sqlite';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import {routeEditablePredicate} from '../lib/pl-route-editability.js';
const hooks=registerHooks({load(url,ctx,next){
  if(url.endsWith('/pl-worker-auth.js'))return {format:'module',shortCircuit:true,source:`
    export const workerAuthReady=()=>true,loadActiveWorker=()=>null,
      verifyWorkerSession=(_,env)=>env.user,workerJson=(data,status=200)=>Response.json(data,{status});`};
  return next(url,ctx);
}});
const crew=await import('../functions/api/pl/route.js');
const office=await import('../functions/api/pl-routes.js');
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
    const s=db.prepare(sql);let params=[];
    return {bind(...args){params=args;return this;},first:()=>s.get(...params),
      all:()=>({results:s.all(...params)}),run:()=>({meta:s.run(...params)}),
      exec(){return s.columns().length?this.all():this.run();}};
  },batch(list){
    db.exec('BEGIN');
    try{const res=list.map(s=>s.exec());db.exec('COMMIT');return res;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }};
  async function call(api,body,query='',symbol='AAA'){
    const user={role:api===crew?'EKIPA':'ADMIN',markets:{PL:true},apps:{mobile:true,office:true},displayCode:symbol,id:'u1'};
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
