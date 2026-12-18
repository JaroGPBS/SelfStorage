import test from 'node:test';
import assert from 'node:assert/strict';
import {projectBelleville} from '../lib/belleville-ledger.js';
import {dailyReport,dailyReportDate} from '../lib/belleville-daily-report.js';
import {documentEditSnapshot} from '../lib/belleville-document-edit.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const date='2026-12-17',stamp=Date.parse(date+'T08:00:00Z');
const m=(serial,status='OK')=>({serial,type:'LQ',typeId:'outdoor:lq',status});
const ev=(seq,payload)=>({seq,payload:{date,time:'09:00',worker:'Jan Żółć',recordedAt:stamp,...payload}});
const op=(modules=[],parts=[],comment='')=>({modules,parts,comment});
const visit=(seq,PZ=op(),WZ=op(),extra={})=>ev(seq,{kind:'VISIT',route:'FR-123',driver:'Adam Kowalski',carrier:'Transport',plate:'AB123',trailer:'CD456',operations:{PZ,WZ},...extra});
const rows=()=>[ev(1,{kind:'OPENING_MODULES',rows:[m('26/100','NOK'),m('26/200')]}),ev(2,{kind:'OPENING_PARTS',rows:[{key:'P',name:'POMIŃ CZĘŚĆ',sap:'999',qty:5}]})];
test('day report includes documents, preserves module data, strips all parts and ignores other days',()=>{
 const r=[...rows(),visit(3,op([m('26/300','NOK')],[{key:'P',name:'POMIŃ CZĘŚĆ',sap:'999',qty:1}],'Komentarz'),op([m('26/200')])),visit(4,op([m('26/400')]),op(),{date:'2026-12-16'}),ev(5,{kind:'DOCUMENT_CANCEL',documentId:'PZ-0004',direction:'PZ',baseRevision:0})];
 const result=dailyReport(r,date);
 assert.deepEqual(result.documents.map(d=>d.direction),['PZ','WZ']);
 assert.equal(result.documents[0].number,'PZ-0001');
 assert.equal(result.documents[0].route,'FR-123');assert.equal(result.documents[0].driver,'Adam Kowalski');assert.equal(result.documents[0].comment,'Komentarz');
 assert.deepEqual(result.documents[0].modules,[{serial:'26/300',type:'LQ',status:'NOK'}]);
 assert.ok(!JSON.stringify(result).includes('POMIŃ CZĘŚĆ'));assert.deepEqual(result.statusChanges,[]);
});
test('records each real stock transition, not receipts or issues, not other days or additions',()=>{
 const r=[...rows(),ev(3,{kind:'MODULE_REPAIR_BATCH',serials:['26/100']}),
 ev(4,{kind:'MODULE_CORRECTION',action:'EDIT',before:m('26/100'),after:m('26/100','NOK')}),
 ev(5,{kind:'MODULE_CORRECTION',action:'ADD',before:null,after:m('26/500','NOK')}),
 ev(6,{kind:'INVENTORY',rows:[m('26/100','OK'),m('26/200'),m('26/500','NOK')]}),
 ev(7,{kind:'MODULE_CORRECTION',action:'EDIT',before:m('26/500','NOK'),after:m('26/500'),recordedAt:stamp-86400000}),
 visit(8,op([m('26/300','NOK')]),op([m('26/200','NOK')]))];
 const result=dailyReport(r,date);
 assert.deepEqual(result.statusChanges.map(c=>[c.serial,c.from,c.to]),[['26/100','NOK','OK'],['26/100','OK','NOK'],['26/100','NOK','OK']]);
 assert.equal(result.statusChanges[0].time,'09:00');
 assert.ok(!('statusChanges' in projectBelleville(r)));
});
test('date boundary uses Paris timezone rather than UTC',()=>{
 assert.equal(dailyReportDate(Date.parse('2026-12-16T23:15:00Z')),date);
 assert.equal(dailyReportDate(Date.parse('2026-07-12T22:15:00Z')),'2026-07-13');
});
test('PZ status correction is a stock change; WZ description edit is not',()=>{
 const r=[...rows(),visit(3,op([m('26/300','NOK')]),op([m('26/200')]))];
 for(const [seq,id] of [[4,'PZ-0003'],[5,'WZ-0003']]){
  const d=projectBelleville(r).documents.find(x=>x.id===id),before=documentEditSnapshot(d);
  r.push(ev(seq,{kind:'DOCUMENT_EDIT',documentId:id,direction:d.direction,baseRevision:0,before,after:{...before,modules:before.modules.map(x=>({...x,status:x.status==='OK'?'NOK':'OK'}))}}));
 }
 assert.deepEqual(dailyReport(r,date).statusChanges.map(x=>x.serial),['26/300']);
});
test('PDF generator includes only selected groups; paginates without drawing outside the page',async()=>{
 const drawn=[],pages=[];
 const font={widthOfTextAtSize:(s,size)=>s.length*size*.48};
 const page=()=>({drawText:(s,o)=>{assert.ok(o.x>=0&&o.y>=20&&o.y<=842);assert.ok(o.x+font.widthOfTextAtSize(s,o.size)<=596);drawn.push(s);},drawLine:()=>{},drawRectangle:o=>{assert.ok(o.y>=0&&o.x+o.width<=596);}});
 const lib={rgb:()=>({}),PDFDocument:{create:async()=>({registerFontkit(){},embedFont:async()=>font,addPage:()=>{const p=page();pages.push(p);return p;},getPages:()=>pages,getPageCount:()=>pages.length,save:async()=>new Uint8Array([37,80,68,70])})}};
 const context={window:{GPBSBellevilleCmrPdfDemo:{pdfResources:async()=>({lib,fontkit:{},fontBytes:[[],[]]})}}};
 vm.runInNewContext(readFileSync(new URL('../office/belleville-daily-report.js',import.meta.url),'utf8'),context);
 const report=dailyReport([...rows(),visit(3,op([m('26/300')],[],'Zażółć gęślą jaźń'),op([m('26/200')]))],date);
 const d=report.documents[0];d.modules=Array.from({length:130},(_,i)=>m('26/TEST'+i));
 await context.window.GPBSBellevilleDaily.pdf({date,documents:[d],statusChanges:[]});
 assert.ok(pages.length>1);assert.ok(drawn.includes('PRZYJĘCIE ZEWNĘTRZNE — PZ-0001 (cd.)'));assert.ok(drawn.includes('26/TEST129'));assert.ok(drawn.includes('Komentarz: Zażółć gęślą jaźń'));
 assert.ok(drawn.includes('Adam Kowalski'));assert.ok(!drawn.some(x=>x.includes('WYDANIE')||x.includes('Części')||x.includes('ZMIANY STATUSU')));
});

test('compact daily PDF: both document metadata rows, left-aligned serial table and no hour or week',async()=>{
 const drawn=[],pages=[];
 const font={widthOfTextAtSize:(s,size)=>s.length*size*.48};
 const page=()=>({drawText:(s,o)=>{drawn.push({s,...o});assert.ok(o.x>=0&&o.y>=20&&o.y<=842&&o.x+font.widthOfTextAtSize(s,o.size)<=596);},drawLine:()=>{},drawRectangle:o=>{assert.ok(o.y>=0&&o.x+o.width<=596);}});
 const lib={rgb:()=>({}),PDFDocument:{create:async()=>({registerFontkit(){},embedFont:async()=>font,addPage:()=>{const p=page();pages.push(p);return p;},getPages:()=>pages,getPageCount:()=>pages.length,save:async()=>new Uint8Array([37,80,68,70])})}};
 const context={window:{GPBSBellevilleCmrPdfDemo:{pdfResources:async()=>({lib,fontkit:{},fontBytes:[[],[]]})}}};
 vm.runInNewContext(readFileSync(new URL('../office/belleville-daily-report.js',import.meta.url),'utf8'),context);
 const report=dailyReport([...rows(),visit(3,op([m('26/300','NOK')],[],'Zażółć'),op([m('26/200')])),ev(4,{kind:'MODULE_REPAIR_BATCH',serials:['26/100']})],date);
 await context.window.GPBSBellevilleDaily.pdf(report);
 assert.equal(pages.length,1);
 const txt=drawn.map(v=>v.s);
 assert.ok(txt.includes('PRZYJĘCIE ZEWNĘTRZNE — PZ-0001'));assert.ok(txt.includes('WYDANIE ZEWNĘTRZNE — WZ-0001'));
 assert.ok(txt.includes('NOK → OK'));assert.ok(txt.includes('17.12.2026'));
 assert.ok(!txt.some(v=>/godzina|tydzień|09:00/i.test(v)));
 const firstAt=s=>drawn.find(v=>v.s===s);
 const meta=['Transport','Adam Kowalski','AB123','CD456','Jan Żółć','FR-123'].map(firstAt);
 assert.ok(meta.every(v=>v&&v.y===meta[0].y),'metadata values share one row');
 const serial=firstAt('26/300'),type=firstAt('LQ'),status=drawn.find(v=>v.s==='NOK'&&v.y===serial.y);
 assert.ok(type.x===35&&type.y===serial.y&&status.y===serial.y);
 assert.ok(serial.x-type.x<=150&&status.x-serial.x<=170&&status.x<350,'module columns are compact, anchored left');
 assert.ok(txt.includes('Komentarz: Zażółć'));
});

test('PDF joins each document title, transport data, serial rows and comment in one continuous table',async()=>{
 const drawn=[],rects=[],pages=[];
 const font={widthOfTextAtSize:(s,size)=>s.length*size*.48};
 const page=()=>({drawText:(s,o)=>drawn.push({s,...o}),drawLine:()=>{},drawRectangle:o=>rects.push(o)});
 const lib={rgb:(...values)=>({values}),PDFDocument:{create:async()=>({registerFontkit(){},embedFont:async()=>font,addPage:()=>{const p=page();pages.push(p);return p;},getPages:()=>pages,getPageCount:()=>pages.length,save:async()=>new Uint8Array([37,80,68,70])})}};
 const context={window:{GPBSBellevilleCmrPdfDemo:{pdfResources:async()=>({lib,fontkit:{},fontBytes:[[],[]]})}}};
 vm.runInNewContext(readFileSync(new URL('../office/belleville-daily-report.js',import.meta.url),'utf8'),context);
 const report=dailyReport([...rows(),visit(3,op([m('26/300','NOK')],[],'Zażółć'),op([m('26/200')])),ev(4,{kind:'MODULE_REPAIR_BATCH',serials:['26/100']})],date);
 await context.window.GPBSBellevilleDaily.pdf(report);
 assert.equal(pages.length,1);
 assert.ok(!drawn.some(x=>/^PZ:|^WZ:/.test(x.s)),'no count summary below main title');
 const cell=s=>{
  const t=drawn.find(v=>v.s===s);
  assert.ok(t,'missing '+s);
  const r=rects.find(r=>t.x>r.x&&t.x<r.x+r.width&&t.y>r.y&&t.y<r.y+r.height);
  assert.ok(r,'text must be contained in a bordered cell: '+s);
  return r;
 };
 const before=cell('PRZYJĘCIE ZEWNĘTRZNE — PZ-0001'),metaHeader=cell('Przewoźnik'),meta=cell('Transport'),modulesHeader=cell('Typ maszyny'),modules=cell('26/300'),comment=cell('Komentarz: Zażółć');
 assert.equal(before.width,535);
 assert.equal(before.y,metaHeader.y+metaHeader.height);
 assert.equal(metaHeader.y,meta.y+meta.height);
 assert.equal(meta.y,modulesHeader.y+modulesHeader.height);
 assert.equal(modulesHeader.y,modules.y+modules.height);
 assert.equal(modules.y,comment.y+comment.height);
 assert.equal(comment.width,535);
 const statusCol=rects.find(r=>r.y===modules.y&&r.x>modules.x);
 assert.equal(statusCol.x+statusCol.width,before.x+before.width);
 const wz=cell('WYDANIE ZEWNĘTRZNE — WZ-0001');
 assert.ok(comment.y>wz.y+wz.height,'separate document tables have a gap');
 const statusTitle=cell('ZMIANY STATUSU: NOK → OK — 1'),statusHeader=cell('Zmiana statusu');
 assert.equal(statusTitle.y,statusHeader.y+statusHeader.height);
 assert.equal(statusTitle.x+statusTitle.width,statusHeader.x+statusHeader.width);
});
