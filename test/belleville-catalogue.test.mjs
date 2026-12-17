import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {catalogueModuleView,officeCatalogueView,priorModuleTypeIds} from '../lib/module-catalog.js';
import {projectBelleville} from '../lib/belleville-ledger.js';
import {dailyReport} from '../lib/belleville-daily-report.js';
import {warehouseMovements,warehouseNokStock,warehouseFullStock} from '../lib/belleville-report-movements.js';
import {matchBellevillePrefixes} from '../js/belleville-serial-match.js';

const date='2026-12-17';
const types=['CUIND','CU','DUO','HICU','EXTIND'].map(name=>({
 id:'id-'+name,groupId:'indoor',groupName:'INDOOR',active:1,name,
 scannerLabel:['CU','DUO'].includes(name)?'INDOOR '+name:name
}));
const prefixes=['CDJ','CDD1','LDI','CDD','DDJ'].map((prefix,i)=>({
 prefix,typeId:types[i].id,typeName:types[i].name,moduleType:types[i].scannerLabel
}));
const catalogue={types,prefixes,groups:[{id:'indoor',name:'INDOOR'}],aliases:[{typeId:'id-CU',label:'OLD CU'}]};
const rows=['25/CDJ00001','23/CDD10002','26/LDI00003','26/LDI00004','22/CDD60005','26/DDJ00006'].map((serial,i)=>{
 const p=matchBellevillePrefixes(serial,prefixes)[0];
 return {serial,type:p.moduleType,status:'OK',...(i===1?{}:{typeId:p.typeId})};
});
const expected=['CUIND','CU','DUO','DUO','HICU','EXTIND'];
const event=(seq,payload)=>({seq,payload:{date,recordedAt:Date.parse(date+'T09:00Z'),...payload}});
const doc=(modules=[])=>({modules,parts:[]});
const ledger=[event(1,{kind:'VISIT',operations:{PZ:doc(rows),WZ:doc()}}),
 event(65,{kind:'VISIT',operations:{PZ:doc(),WZ:doc(rows.slice(0,4))}})];
const names=items=>items.map(m=>m.type);

test('Admin names for new scans, persistent ids and legacy WZ from mixed stock',()=>{
 const {scanned}=catalogueModuleView(catalogue);
 const saved=rows.map(scanned);
 assert.deepEqual(names(saved),expected);
 assert.deepEqual(saved.map(m=>m.typeId),expected.map(n=>'id-'+n));
 const mixed=structuredClone(ledger);
 mixed[1].payload.operations.WZ.modules=saved.slice(0,4);
 const stock=projectBelleville(mixed.slice(0,1)).modules;
 mixed[1].payload.priorTypeIds=priorModuleTypeIds(catalogue,stock,new Set(saved.slice(0,4).map(m=>m.serial)));
 assert.equal(mixed[1].payload.priorTypeIds[rows[1].serial],'id-CU');
 assert.deepEqual(projectBelleville(mixed).documents[0].discrepancies,[]);
});
test('existing WZ/PZ, Office, daily and service movements use the same names without mutating history',()=>{
 const before=structuredClone(ledger),p=projectBelleville(ledger),original=structuredClone(p);
 const office=officeCatalogueView(p,catalogue);
 assert.deepEqual(names(office.documents[0].modules),expected.slice(0,4));
 assert.deepEqual(names(office.documents[1].modules),expected);
 const moves=warehouseMovements(p.documents,date,date,catalogue).filter(m=>m.direction==='WZ');
 assert.deepEqual(names(moves),expected.slice(0,4));
 assert.deepEqual(moves.map(m=>[m.serial,m.status,m.line]),rows.slice(0,4).map((m,i)=>[m.serial,m.status,i]));
 assert.deepEqual(names(dailyReport(ledger,date,catalogue).documents.find(d=>d.direction==='WZ').modules),expected.slice(0,4));
 assert.deepEqual(p,original);
 assert.deepEqual(ledger,before);
});
test('renamed and archived keys, aliases, conflicting prefixes and unrecognized history',()=>{
 const cat=structuredClone(catalogue);
 Object.assign(cat.types[1],{active:0,name:'NEW NAME',scannerLabel:'NEW NAME'});
 cat.aliases.push({typeId:'id-CU',label:'INDOOR CU'});
 const {display}=catalogueModuleView(cat);
 assert.equal(display({typeId:'id-CU',type:'anything'}).type,'NEW NAME');
 assert.equal(display({type:'OLD CU'}).type,'NEW NAME');
 assert.equal(display(rows[1]).type,'NEW NAME');
 assert.equal(display({...rows[1],type:'CUIND'}).type,'CUIND');
 assert.equal(display({...rows[1],type:'UNKNOWN'}).type,'UNKNOWN');
 assert.equal(display({...rows[1],typeId:'missing'}).type,rows[1].type);
 cat.aliases.push({typeId:'id-DUO',label:'OLD CU'});
 const ambiguous=catalogueModuleView(cat).display;
 assert.equal(ambiguous({type:'OLD CU'}).type,'OLD CU');
 assert.equal(ambiguous({...rows[1],type:'OLD CU'}).type,'NEW NAME');
});
test('stock, inventory, labels and NOK service feed use Admin types',()=>{
 const modules=rows.map(m=>({...m,status:'NOK'}));
 const p=projectBelleville([event(1,{kind:'INVENTORY',rows:modules})]);
 const office=officeCatalogueView(p,catalogue);
 for(const list of [office.inventories[0].modules,office.inventories[0].added,office.labels,
  warehouseNokStock(p,catalogue),warehouseFullStock(p,catalogue,123).modules])assert.deepEqual(names(list),expected);
});
test('mobile WZ and PZ options show only catalogue names while keeping unique values',()=>{
 const js=readFileSync(new URL('../js/admin-ui.js',import.meta.url),'utf8');
 const code=js.slice(js.indexOf('function moduleDisplayName('),js.indexOf('function openTransportModule('));
 for(const direction of ['PZ','WZ']){
  const select={value:'',options:[],replaceChildren(...args){this.options=args;},append(item){this.options.push(item);}};
  const fields={belModuleType:select,belModuleSerial:{value:rows[1].serial},belModuleTypeHint:{}};
  const context={bel:k=>fields[k],moduleInvSerial:s=>s,fillTransportSerial(){},loadState:()=>({startData:{moduleCatalogTypes:types}}),
   moduleInvPrefixes:()=>prefixes,moduleInvMatches:s=>matchBellevillePrefixes(s,prefixes),
   getBellevilleSession:()=>({operations:{PZ:{modules:[]}}}),currentWzSnapshot:()=>({types:new Map([[rows[1].serial,{typeId:'id-DUO'}]])}),
   transportModuleEdit:{direction},Option:class{constructor(text,value){Object.assign(this,{text,value});}}};
  vm.runInNewContext(code+'\nrefreshTransportModuleTypes();',context);
  assert.equal(select.options.find(o=>o.value===select.value).text,direction==='PZ'?'CU':'DUO');
  assert.ok(select.options.every(o=>!o.text.includes('INDOOR')));
 }
});

test('duplicate active names never start an automatic service cycle for the wrong type',()=>{
 const cat=structuredClone(catalogue);
 cat.types.push({...cat.types[1],id:'different',scannerLabel:'OTHER CU'});
 const p={modules:[{...rows[1],typeId:'id-CU',status:'NOK'}]};
 assert.equal(warehouseNokStock(p,cat)[0].type,null);
 assert.equal(warehouseNokStock(p,catalogue)[0].type,'CU');
});
