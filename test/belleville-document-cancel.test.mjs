import test from 'node:test';
import assert from 'node:assert/strict';
import {projectBelleville,bellevilleDocumentExists} from '../lib/belleville-ledger.js';
import {documentEditSnapshot} from '../lib/belleville-document-edit.js';
import {notifyServiceNok} from '../lib/belleville-service-status.js';
import {warehouseMovements} from '../lib/belleville-report-movements.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const base={date:'2026-12-17',time:'09:00',week:51,worker:'JJ',recordedAt:Date.parse('2026-12-17T08:00:00Z')};
const ev=(seq,payload)=>({seq,owner:'JJ',request_id:payload.kind==='DOCUMENT_CANCEL'?'DOCUMENT_CANCEL:'+payload.documentId:'test:'+seq,payload:JSON.stringify({...base,...payload})});
const m=(serial,status='OK')=>({serial,type:'LQ',typeId:'outdoor:lq',status});
const p=(key,qty)=>({key:'PART:'+key,name:'Część '+key,sap:String(key),qty});
const op=(modules=[],parts=[],comment='')=>({modules,parts,comment});
const visit=(seq,PZ=op(),WZ=op())=>ev(seq,{kind:'VISIT',route:'TEST',carrier:'Test',plate:'TEST-01',operations:{PZ,WZ}});
const cancel=(seq,id,baseRevision=0)=>ev(seq,{kind:'DOCUMENT_CANCEL',documentId:id,direction:id.slice(0,2),baseRevision});
const opening=()=>[ev(1,{kind:'OPENING_MODULES',rows:[m('26/100','NOK'),m('26/200')]}),ev(2,{kind:'OPENING_PARTS',rows:[p(1,5),p(2,null),p(3,10)]})];
const stock=(r)=>projectBelleville(r);
const qty=(r,key)=>stock(r).parts.find(x=>x.key==='PART:'+key)?.quantity;
const stockState=r=>{const s=stock(r);return {modules:s.modules,parts:s.parts,labels:s.labels};};
function edit(rows,seq,id,comment){
 const doc=stock(rows).documents.find(x=>x.id===id),before=documentEditSnapshot(doc);
 return ev(seq,{kind:'DOCUMENT_EDIT',documentId:id,direction:doc.direction,baseRevision:doc.editRevision||0,before,after:{...before,comment}});
}

test('mobile PZ and WZ comments reach separate documents; old visits without comments still load',()=>{
 const rows=[...opening(),visit(3,op([m('26/300')],[],'Przyjęcie – komentarz'),op([m('26/200')],[],'Wydanie – komentarz'))];
 const docs=stock(rows).documents;
 assert.equal(docs.find(d=>d.direction==='PZ').comment,'Przyjęcie – komentarz');
 assert.equal(docs.find(d=>d.direction==='WZ').comment,'Wydanie – komentarz');
 const legacy=ev(4,{kind:'VISIT',route:'LEGACY',operations:{PZ:{modules:[m('26/400')],parts:[]},WZ:{modules:[],parts:[]}}});
 assert.equal(stock([...rows,legacy]).documents[0].comment,'');
});

test('administrator edits or clears ordinary comment repeatedly; physical stock and discrepancy explanations unchanged',()=>{
 const rows=[...opening(),visit(3,op([m('26/300')],[],'Mobile'),op())];
 const state=stockState(rows);
 rows.push(edit(rows,4,'PZ-0003','Office 1'));
 assert.equal(stock(rows).documents[0].comment,'Office 1');
 rows.push(edit(rows,5,'PZ-0003','Office 2'));
 assert.equal(stock(rows).documents[0].comment,'Office 2');
 rows.push(edit(rows,6,'PZ-0003',''));
 assert.equal(stock(rows).documents[0].comment,'');
 assert.equal(stock(rows).documents[0].editRevision,3);
 assert.deepEqual(stockState(rows),state);
 assert.equal(stock(rows).documents[0].discrepancyComment,null);
});

test('cancel a PZ reverses only accepted modules, exact part balances and receipt labels; paired WZ remains',()=>{
 const rows=[...opening(),visit(3,op([m('26/300','NOK'),m('26/100','NOK')],[p(1,3),p(2,2),p(4,4)]),op([m('26/200')],[p(3,2)]))];
 const result=stock([...rows,cancel(4,'PZ-0003')]);
 assert.deepEqual(result.documents.map(d=>d.id),['WZ-0003']);
 assert.deepEqual(result.modules.map(m=>m.serial),['26/100']);
 assert.equal(result.labels.some(l=>l.serial==='26/300'),false);
 assert.equal(result.parts.find(x=>x.key==='PART:1').quantity,5);
 assert.equal(result.parts.find(x=>x.key==='PART:2').quantity,null);
 assert.equal(result.parts.find(x=>x.key==='PART:3').quantity,8);
 assert.equal(result.parts.some(x=>x.key==='PART:4'),false);
});

test('cancel a test WZ restores original module status, labels and actual part quantity (including shortage)',()=>{
 const receipt=visit(3,op([m('26/300','NOK')],[],'Receipt'));
 const rows=[...opening(),receipt];
 const before=stock(rows);
 rows.push(visit(4,op(),op([m('26/300','OK'),m('26/999','OK')],[p(1,99),p(4,3)],'Test issue')));
 assert.equal(qty(rows,1),0);
 const result=stock([...rows,cancel(5,'WZ-0004')]);
 assert.equal(result.documents.length,1);
 assert.equal(result.documents[0].id,'PZ-0003');
 assert.deepEqual(result.modules.slice().sort((a,b)=>a.serial.localeCompare(b.serial)),before.modules.slice().sort((a,b)=>a.serial.localeCompare(b.serial)));
 assert.deepEqual(result.parts,before.parts);
 assert.deepEqual(result.labels.slice().sort((a,b)=>a.serial.localeCompare(b.serial)),before.labels.slice().sort((a,b)=>a.serial.localeCompare(b.serial)));
 assert.equal(warehouseMovements(result.documents,base.date,base.date).length,1);
 // Public numbers are not reused.
 const next=stock([...rows,cancel(5,'WZ-0004'),visit(6,op(),op([m('26/200')]))]);
 assert.equal(next.documents[0].number,'WZ-0002');
});

test('reject cancellation after later movements, repairs, inventory, same-visit dependent issue or stale revision',()=>{
 const rows=[...opening(),visit(3,op([m('26/300','NOK')],[p(1,2)]))];
 assert.throws(()=>stock([...rows,visit(4,op(),op([m('26/300','NOK')])),cancel(5,'PZ-0003')]),/późniejsze operacje/);
 assert.throws(()=>stock([...rows,ev(4,{kind:'MODULE_REPAIR_BATCH',serials:['26/300']}),cancel(5,'PZ-0003')]),/późniejsze operacje/);
 assert.throws(()=>stock([...rows,ev(4,{kind:'PART_CORRECTION',part:p(1,2),before:7,after:9}),cancel(5,'PZ-0003')]),/późniejsze ruchy/);
 assert.throws(()=>stock([...rows,ev(4,{kind:'PART_INVENTORY',rows:[p(1,7)]}),cancel(5,'PZ-0003')]),/późniejsze ruchy/);
 assert.throws(()=>stock([...rows,ev(4,{kind:'INVENTORY',rows:stock(rows).modules}),cancel(5,'PZ-0003')]),/inwentaryzację/);
 assert.throws(()=>stock([...rows,edit(rows,4,'PZ-0003','Edited'),cancel(5,'PZ-0003')]),/Dokument został zmieniony/);
 assert.throws(()=>stock([...opening(),visit(3,op([m('26/300')]),op([m('26/300')])),cancel(4,'PZ-0003')]),/nie jest już na stanie/);
 assert.throws(()=>stock([...opening(),visit(3,op([],[p(1,2)]),op([],[p(1,1)])),cancel(4,'PZ-0003')]),/późniejsze ruchy/);
 const issued=[...opening(),visit(3,op(),op([m('26/200')]))];
 assert.throws(()=>stock([...issued,visit(4,op([m('26/200')])),cancel(5,'WZ-0003')]),/późniejsze operacje/);
});

test('safe unrelated later document does not block cancellation; historical and double cancellation are rejected',()=>{
 const rows=[...opening(),visit(3,op([m('26/300')],[p(1,2)])),visit(4,op([m('26/400')],[p(3,4)]))];
 const result=stock([...rows,cancel(5,'PZ-0003')]);
 assert.equal(result.documents[0].id,'PZ-0004');
 assert.equal(result.modules.some(m=>m.serial==='26/400'),true);
 assert.equal(result.parts.find(p=>p.key==='PART:3').quantity,14);
 assert.throws(()=>stock([...rows,cancel(5,'PZ-0003'),cancel(6,'PZ-0003')]),/bieżący dokument/);
 const historical=ev(3,{kind:'HISTORY_PZ',documents:[{id:'PZ-0001',direction:'PZ',modules:[],parts:[]}]});
 assert.throws(()=>stock([...opening(),historical,cancel(4,'PZ-0001')]),/bieżący dokument/);
});

test('cancellation of a document with NOK changes asks Service Locker to refresh',async()=>{
 let calls=0;const env={FSERWIS_STATUS:{syncNok:async()=>{calls++;return {state:'synced'};}}};
 assert.deepEqual(await notifyServiceNok(env,{kind:'DOCUMENT_CANCEL',syncNok:true}),{state:'synced'});
 assert.deepEqual(await notifyServiceNok(env,{kind:'DOCUMENT_CANCEL',syncNok:false}),{state:'not_needed'});
 assert.equal(calls,1);
});

test('canceled WZ cannot generate a new CMR or send via document API',async()=>{
 const row=visit(3,op(),op([m('26/200')]));
 const db={prepare:sql=>({first:async()=>({name:'belleville_operations'}),bind:(...args)=>({first:async()=>sql.includes('request_id=?')?{canceled:1}:args[0]===3?{payload:row.payload}:null})})};
 assert.equal(await bellevilleDocumentExists(db,'WZ-0003','WZ'),false);
});

test('Office puts pencil inside additional information and delete button only for JJ editable live documents',()=>{
 const window={};
 vm.runInNewContext(readFileSync(new URL('../office/belleville-docs-demo.js',import.meta.url),'utf8'),{window});
 const docs=stock([...opening(),visit(3,op([m('26/300')],[],'<test>'))]).documents;
 const ui=window.GPBSBellevilleDocsDemo;ui.setTestDocuments(docs);
 const admin=ui.render('pz','','PZ-0003',true).html;
 assert.match(admin,/belleville-doc-comment-head[^]*data-bel-document-comment="PZ-0003"/);
 assert.match(admin,/data-bel-document-cancel="PZ-0003"/);
 assert.match(admin,/&lt;test&gt;/);
 const other=ui.render('pz','','PZ-0003',false).html;
 assert.doesNotMatch(other,/data-bel-document-comment|data-bel-document-cancel/);
 ui.setTestDocuments([{...docs[0],historical:true}]);
 const historic=ui.render('pz','','PZ-0003',true).html;
 assert.match(historic,/data-bel-document-comment/);assert.doesNotMatch(historic,/data-bel-document-cancel/);
});

test('mobile comment dialog saves only the current direction and only for the owner',()=>{
 const source=readFileSync(new URL('../js/admin-ui.js',import.meta.url),'utf8');
 const block=source.slice(source.indexOf('let belCommentContext=null;'),source.indexOf('function renderBellevilleRows(){'));
 const values={belVisitCommentTitle:{},belVisitCommentText:{value:''},belVisitCommentDialog:{open:false,showModal(){this.open=true;},close(){this.open=false;}}};
 let draft={teamId:'JJ',startedAt:'2026-12-17T08:00:00.000Z',operations:{PZ:op(),WZ:op()}},saved=0;
 const ctx=vm.createContext({bellevilleView:'operation',belDirection:'PZ',belTestSaving:false,
   isInventoryOwner:()=>ctx.owner,canBellevilleOperation:()=>true,owner:true,
   getBellevilleSession:()=>structuredClone(draft),bel:id=>values[id],
   saveBellevilleSession:s=>{draft=s;saved++;return true;},renderBellevilleRows(){}});
 vm.runInContext(block,ctx);
 const open=()=>vm.runInContext('openBellevilleComment()',ctx);
 const save=()=>vm.runInContext('saveBellevilleComment({preventDefault(){}})',ctx);
 open();assert.equal(values.belVisitCommentTitle.textContent,'Komentarz do przyjęcia');
 values.belVisitCommentText.value='  test PZ\nlinia 2  ';save();
 assert.equal(draft.operations.PZ.comment,'test PZ\nlinia 2');
 ctx.belDirection='WZ';open();assert.equal(values.belVisitCommentText.value,'');
 values.belVisitCommentText.value='test WZ';save();assert.equal(draft.operations.WZ.comment,'test WZ');
 ctx.owner=false;open();assert.equal(values.belVisitCommentDialog.open,false);
 values.belVisitCommentText.value='niedozwolony';save();assert.equal(saved,2);
});

test('server visit normalizer accepts separate comments only for administrator JJ with items',async()=>{
 const source=readFileSync(new URL('../functions/api/fr-belleville-operations.js',import.meta.url),'utf8');
 const auth=source.slice(source.indexOf('const owner='),source.indexOf('async function allowed'));
 const validators=source.slice(source.indexOf('const str='),source.indexOf('const qty='));
 const normalizer=source.slice(source.indexOf('async function normalize('),source.indexOf('// Match only catalogue names'));
 const ctx=vm.createContext({meta:async()=>base,partResolver:async()=>x=>x,modules:v=>v,admin:{role:'ADMIN',nickname:'JJ',markets:{FR:true}},other:{role:'MAGAZYNIER',nickname:'Other',markets:{FR:true}},draft:{route:'R',plate:'P',operations:{PZ:op([m('26/300')],[],' Test '),WZ:op([m('26/200')],[],' WZ ')}}});
 vm.runInContext(auth+validators+normalizer,ctx);
 const normalized=await vm.runInContext("normalize(null,admin,'VISIT',draft,{})",ctx);
 assert.equal(normalized.operations.PZ.comment,'Test');
 assert.equal(normalized.operations.WZ.comment,'WZ');
 await assert.rejects(vm.runInContext("normalize(null,other,'VISIT',draft,{})",ctx),/Brak uprawnień/);
 ctx.draft.operations.PZ.modules=[];
 await assert.rejects(vm.runInContext("normalize(null,admin,'VISIT',draft,{})",ctx),/wymaga przynajmniej jednej pozycji/);
 // Explicit owner and Office gating on the mutation endpoint, including remembered sessions.
 const guard=source.slice(source.indexOf('const u=await verifyWorkerSession(request,env)||(['),source.indexOf('await ensure(env.DB);',source.indexOf('const u=await verifyWorkerSession(request,env)||([')));
 assert.equal((guard.match(/'DOCUMENT_CANCEL'/g)||[]).length,2);
 assert.match(guard,/owner\(u\)&&u.apps\?\.office/);
});
