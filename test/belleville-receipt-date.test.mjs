import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {projectBelleville,receiptDayEnd} from '../lib/belleville-ledger.js';
import {stockThrough,warehouseMovements,warehouseNokStock} from '../lib/belleville-report-movements.js';
import {dailyReport} from '../lib/belleville-daily-report.js';
const source=readFileSync(new URL('../functions/api/fr-belleville-operations.js',import.meta.url),'utf8');
const block=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b));
const recordedAt=Date.parse('2026-12-21T09:00:00Z');
const normalize=vm.runInNewContext(block('const str=','const qty=')+block('function receiptWeek','async function meta')+block('async function normalize(','// Match only catalogue names')+';normalize',{
 meta:async()=>({date:'2026-12-21',time:'10:00',week:52,recordedAt}),partResolver:async()=>x=>x,modules:v=>v
});
const item={serial:'26/AAA111',type:'LQ',status:'NOK'};
const part={key:'PART:1',name:'Test',sap:'1',qty:3};
const visit=(date,role='ADMIN',direction='PZ')=>{
 const operations={PZ:{modules:[item],parts:[part]},WZ:{modules:[item],parts:[]}};
 if(date!==undefined)operations[direction].receiptDate=date;
 return normalize(null,{role},'VISIT',{route:'R',plate:'P',operations},{});
};
test('only admin can date PZ, including server-side calendar and ISO week validation',async()=>{
 for(const bad of ['2026-12-22','2026-02-29','2026-13-01','19.12.2026','',null,123])await assert.rejects(visit(bad),/data przyjęcia/);
 for(const role of ['MAGAZYNIER','KOORDYNATOR','KIEROWNIK'])await assert.rejects(visit('2026-12-19',role),/administrator/);
 await assert.rejects(visit('2026-12-19','ADMIN','WZ'),/administrator/);
 assert.equal((await visit('2025-12-31')).operations.PZ.receiptWeek,1);
 for(const e of [await visit('2026-12-21'),await visit(undefined,'MAGAZYNIER')]){
  assert.equal(e.operations.PZ.receiptDate,undefined);
  assert.equal(projectBelleville([{seq:1,payload:e}]).documents[0].time,'10:00');
 }
});
test('Saturday PZ and Monday WZ in one visit with separate stock, NOK and reports',async t=>{
 t.mock.method(Date,'now',()=>recordedAt);
 const e=await visit('2026-12-19'),rows=[{seq:1,payload:JSON.stringify(e)}];
 const live=projectBelleville(rows),[wz,pz]=live.documents;
 assert.deepEqual([pz.date,pz.week,pz.time,pz.recordedAt],['2026-12-19',51,'',recordedAt]);
 assert.deepEqual([wz.date,wz.week,wz.time],['2026-12-21',52,'10:00']);
 assert.equal(live.modules.length,0);
 assert.equal(dailyReport(rows,'2026-12-19').documents[0].id,pz.id);
 assert.deepEqual(warehouseMovements(live.documents,'2026-12-14','2026-12-20').map(d=>d.direction),['PZ']);
 assert.deepEqual(warehouseMovements(live.documents,'2026-12-21','2026-12-27').map(d=>d.direction),['WZ']);
 assert.equal(stockThrough(rows,'2026-12-18').modules.length,0);
 const sun=stockThrough(rows,'2026-12-20');
 assert.equal(sun.parts[0].quantity,3);
 assert.equal(sun.modules[0].receiptDate,'2026-12-19');
 assert.equal(sun.modules[0].nokSince,recordedAt);
 assert.equal(warehouseNokStock(sun)[0].nokSince,Date.parse('2026-12-19T22:59:59.999Z'));
 assert.equal(receiptDayEnd('2026-03-29'),Date.parse('2026-03-29T21:59:59.999Z'));
 assert.equal(receiptDayEnd('2026-10-25'),Date.parse('2026-10-25T22:59:59.999Z'));
});
test('mobile date stays in PZ draft and is hidden on WZ and for warehouse staff',()=>{
 const js=readFileSync(new URL('../js/admin-ui.js',import.meta.url),'utf8');
 const input={checkValidity:()=>true},field={classList:{toggle:(key,flag)=>field.hidden=flag}};
 let draft={operations:{PZ:{modules:[item],parts:[]},WZ:{}}},role='ADMIN';
 const ctx=vm.createContext({belDirection:'PZ',belTestSaving:false,bel:id=>id==='belReceiptField'?field:input,
  loadState:()=>({team:{rola:role}}),getBellevilleSession:()=>structuredClone(draft),
  saveBellevilleSession:s=>{draft=s;return true;},canBellevilleOperation:()=>true});
 vm.runInContext(js.slice(js.indexOf('function normalizeRoleLabel'),js.indexOf('function ensureVehiclePartsButton'))+
 js.slice(js.indexOf('const receiptToday='),js.indexOf('function renderBellevilleRows')),ctx);
 ctx.renderReceiptDate(draft);
 assert.equal(input.value,input.max);
 assert.equal(field.hidden,false);
 input.value='2026-12-19';ctx.changeReceiptDate();
 ctx.belDirection='WZ';ctx.renderReceiptDate(draft);
 assert.ok(field.hidden&&input.disabled);
 assert.equal(draft.operations.WZ.receiptDate,undefined);
 ctx.belDirection='PZ';role='MAGAZYNIER';ctx.renderReceiptDate(draft);
 assert.ok(field.hidden&&input.disabled);
 role='ADMIN';input.value='';ctx.renderReceiptDate(draft);
 assert.equal(input.value,'2026-12-19');
 assert.equal(ctx.receiptSummary(draft),'Data przyjęcia: 19.12.2026');
});
