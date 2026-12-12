import {warehouseMovements} from "../lib/belleville-report-movements.js";
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {projectBelleville} from '../lib/belleville-ledger.js';
import {reconcileServiceRepairs,planServiceRepairs} from '../lib/belleville-repair-sync.js';
import {readBellevilleServiceStatuses} from '../lib/belleville-service-status.js';
const serial='26/AAA111',other='26/BBB222',id='11111111-2222-4333-8444-555555555555',second='22222222-3333-4444-8555-666666666666';
const base=Date.parse('2026-12-01T10:00:00Z'),closedAt=base+120000;
const mod=(serial,status='NOK')=>({serial,type:'LQ',status,typeId:'outdoor:lq'});
const ev=(seq,payload,request_id='test:'+seq)=>({seq,owner:'test',request_id,payload:JSON.stringify(payload)});
const opening=()=>[ev(1,{kind:'OPENING_MODULES',recordedAt:base,rows:[mod(serial),mod(other,'OK')]}),ev(2,{kind:'OPENING_PARTS',rows:[{key:'PART:1',name:'Test',sap:'1',qty:7}]})];
const repair=(s=serial,i=id,t=closedAt)=>({serial:s,id:i,closedAt:t});
const fakeDb=initial=>{
 let rows=[...initial],writes=0,conflict=null;
 const db={prepare:()=>({bind:(owner,request_id,payload,last)=>({run:async()=>{
  if(conflict){rows.push(conflict);conflict=null;return {meta:{changes:0}};}
  if(rows.at(-1)?.seq!==last||rows.some(r=>r.owner===owner&&r.request_id===request_id))return {meta:{changes:0}};
  rows.push({seq:last+1,owner,request_id,payload});writes++;
  return {meta:{changes:1,last_row_id:last+1}};
 }})})};
 return {db,read:async()=>[...rows],writes:()=>writes,conflict:r=>{conflict=r;}};
};
test('exact NOK-to-OK changes only module condition; atomic and idempotent',async()=>{
 const initial=opening(),f=fakeDb(initial);
 const a=await reconcileServiceRepairs(f.db,initial,[repair()],f.read);
 assert.equal(a.states.get(id),'applied');assert.equal(a.projection.modules.length,2);
 assert.equal(a.projection.modules.find(m=>m.serial===serial).status,'OK');
 assert.deepEqual(a.projection.parts,projectBelleville(initial).parts);
 assert.deepEqual(a.projection.documents,[]);assert.equal(f.writes(),1);
 const e=JSON.parse(a.rows.at(-1).payload);
 assert.equal(e.kind,'MODULE_REPAIR_BATCH');assert.deepEqual(e.repairRefs,[repair()]);
 const b=await reconcileServiceRepairs(f.db,a.rows,[repair()],f.read);
 assert.equal(b.states.get(id),'already_ok');assert.equal(f.writes(),1);
});
test('never create a missing serial or repair a newer NOK episode',()=>{
 const rows=opening(),p=projectBelleville(rows);
 assert.equal(planServiceRepairs(rows,p,[repair('26/UNKNOWN')]).states.get(id),'not_stocked');
 assert.equal(planServiceRepairs(rows,p,[repair(serial,id,base-1)]).states.get(id),'older_repair');
 assert.equal(planServiceRepairs(rows,p,[repair(other)]).states.get(id),'already_ok');
 const after=[...rows,ev(3,{kind:'MODULE_REPAIR_BATCH',serials:[serial],repairRefs:[repair()]}),
  ev(4,{kind:'MODULE_CORRECTION',action:'EDIT',recordedAt:closedAt+1,before:mod(serial,'OK'),after:mod(serial)})];
 const projection=projectBelleville(after);
 assert.equal(projection.modules.find(m=>m.serial===serial).nokSince,closedAt+1);
 assert.equal(planServiceRepairs(after,projection,[repair()]).states.get(id),'older_repair');
 assert.equal(planServiceRepairs(after,projection,[repair(serial,second,closedAt+2)]).planned.length,1);
});
test('concurrent warehouse issue wins; no write for removed stock',async()=>{
 const rows=opening(),f=fakeDb(rows);
 f.conflict(ev(3,{kind:'MODULE_CORRECTION',action:'DELETE',recordedAt:closedAt,before:mod(serial),after:null}));
 const a=await reconcileServiceRepairs(f.db,rows,[repair()],f.read);
 assert.equal(a.states.get(id),'not_stocked');assert.equal(f.writes(),0);
 assert.equal(a.projection.modules.some(m=>m.serial===serial),false);
});
test('opening snapshot and legacy date are conservative; preserve historical import guard',()=>{
 const rows=[ev(1,{kind:'OPENING_MODULES',rows:[mod(serial)]},'OPENING_MODULES:MagBelleville:2026-11-30')];
 assert.equal(projectBelleville(rows).modules[0].nokSince,Date.parse('2026-11-30T23:00:00Z'));
 assert.equal(planServiceRepairs(rows,projectBelleville(rows),[repair()]).states.get(id),'pending');
 const done=[...rows,ev(64,{kind:'HISTORY_PZ',documents:[]}),ev(65,{kind:'HISTORY_WZ',documents:[]}),ev(66,{kind:'HISTORY_ZE',visits:[]})];
 assert.equal(planServiceRepairs(done,projectBelleville(done),[repair()]).planned.length,1);
 const legacy=[ev(1,{kind:'OPENING_MODULES',date:'2026-12-01',time:'11:00',rows:[mod(serial)]})];
 assert.equal(projectBelleville(legacy).modules[0].nokSince,base+60000);
});
test('only validated live repair metadata survives service read',async()=>{
 const env={FSERWIS_STATUS:{getStatuses:async()=>[{serial,status:'unknown',repair:{id,closedAt}},{serial:other,status:'unknown',repair:{id:'invalid',closedAt}}]}};
 const info=await readBellevilleServiceStatuses(env,[mod(serial),mod(other)]);
 assert.deepEqual(info.statuses,[{serial,status:'unknown',repair:{id,closedAt}},{serial:other,status:'unknown'}]);
});

test("warehouse report counts both OK and NOK from documents, not stock, and excludes other dates",()=>{
 const documents=[
 {id:"PZ-0100",date:"2026-12-07",direction:"PZ",modules:[mod(serial,"OK"),mod(other,"NOK")]},
 {id:"WZ-0101",date:"2026-12-11",direction:"WZ",modules:[mod(serial,"NOK"),mod(other,"OK")]},
 {id:"PZ-0102",date:"2026-12-11",direction:"PZ",modules:[mod(serial,"NOK")]},
 {id:"PZ-0099",date:"2026-12-06",direction:"PZ",modules:[mod(serial)]},
 {id:"PZ-TEST",date:"2026-12-07",direction:"PZ",test:true,modules:[mod(other)]},
 {id:"ZE-1",date:"2026-12-10",direction:"ZE",modules:[mod(other)]}];
 const rows=warehouseMovements(documents,"2026-12-07","2026-12-13");
 assert.deepEqual(rows.map(m=>[m.documentId,m.direction,m.serial,m.status]),[
 ["PZ-0100","PZ",serial,"OK"],["PZ-0100","PZ",other,"NOK"],
 ["PZ-0102","PZ",serial,"NOK"],["WZ-0101","WZ",serial,"NOK"],["WZ-0101","WZ",other,"OK"]]);
 assert.equal(warehouseMovements(documents,"2026-12-12","2026-12-13").length,0);
 assert.throws(()=>warehouseMovements(documents,"2026-02-30","2026-12-13"));
 assert.throws(()=>warehouseMovements([documents[0],documents[0]],"2026-12-07","2026-12-13"));
});
