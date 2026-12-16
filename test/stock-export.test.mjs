import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const window={};
vm.runInNewContext(readFileSync(new URL('../office/stock-export.js',import.meta.url),'utf8'),
  {window,TextEncoder,Blob,DataView,Uint8Array});
const api=window.GPBSStockExport;
const json=v=>JSON.parse(JSON.stringify(v));
const item=(serial,status)=>({serial,status});
const groups=[
  {id:'bap',name:'BAP',types:[{type:'L',items:[item('BAP-01','OK')]}]},
  {id:'newgen',name:'NEW GEN',types:[{type:'DUO L',items:[]}]},
  {id:'bq',name:'BLOQ.IT',types:[{type:'CU',items:[item('BQ-01','NOK')]}]},
  {id:'indoor',name:'INDOOR',types:[{type:'CU',items:[item('00017','OK'),item('=X&<','NOK')]}]},
  {id:'outdoor',name:'OUTDOOR',types:[
    {type:'FM',items:[item('26/100','OK'),item('26/101','OK'),item('26/102','NOK')]},
    {type:'LQ',items:[]},
    {type:'RQ',items:[item('RQ-01','OK')]}
  ]}
];

test('SUMA drops zero totals; OK and NOK drop zero quantities per sheet',()=>{
  const [sum,ok,nok]=json(api.stockSheets(groups,'sum'));
  assert.deepEqual(sum.rows,[
    ['Grupa','OUTDOOR',null,'INDOOR','BLOQ.IT','BAP'],
    ['Typ','FM','RQ','CU','CU','L'],
    ['OK',2,1,1,0,1],['NOK',1,0,1,1,0],['Razem',3,1,2,1,1]
  ]);
  assert.deepEqual(sum.merges,['B1:C1']);
  assert.deepEqual(sum.groupEnds,[2,3,4]);
  assert.deepEqual(ok.rows.slice(3),[
    ['Numery seryjne','26/100','RQ-01','00017','BAP-01'],
    [null,'26/101',null,null,null]
  ]);
  assert.deepEqual(ok.groupEnds,[2,3]);
  assert.deepEqual(nok.rows.slice(3),[['Numery seryjne','26/102','=X&<','BQ-01']]);
  assert.deepEqual(nok.groupEnds,[1,2]);
});

test('one group only, zero-stock types excluded, no separator after the last group',()=>{
  const [ok]=json(api.stockSheets([groups[4]],'ok'));
  assert.equal(ok.name,'OK');
  assert.deepEqual(ok.rows[1],['Typ','FM','RQ']);
  assert.deepEqual(ok.rows[2],['Ilość',2,1]);
  assert.deepEqual(ok.groupEnds,[]);
  assert.equal(api.stockSheets([groups[4]],'nok').length,1);
});

test('empty status sheets are skipped; all-empty selection rejected',()=>{
  const onlyOk=json(api.stockSheets([groups[0]],'sum'));
  assert.deepEqual(onlyOk.map(s=>s.name),['Suma','OK']);
  assert.throws(()=>api.stockSheets([groups[0]],'nok'),/Brak modułów/);
  assert.throws(()=>api.stockSheets([groups[1]],'sum'),/Brak modułów/);
  assert.throws(()=>api.stockSheets([],'sum'),/Brak modułów/);
});

test('optional serial field can be omitted from example export',()=>{
  const sheets=api.stockSheets(groups,'all',{includeSerials:false});
  assert.equal(sheets[1].rows.length,3);
  assert.equal(sheets[2].rows.length,3);
});

function zipEntries(buffer){
  const files={};
  let pos=0;
  while(buffer.readUInt32LE(pos)===0x04034b50){
    const len=buffer.readUInt32LE(pos+18),nameLen=buffer.readUInt16LE(pos+26),extra=buffer.readUInt16LE(pos+28);
    assert.equal(buffer.readUInt16LE(pos+8),0);
    const name=buffer.toString('utf8',pos+30,pos+30+nameLen);
    const start=pos+30+nameLen+extra;
    files[name]=buffer.toString('utf8',start,start+len);
    pos=start+len;
  }
  assert.equal(buffer.readUInt32LE(pos),0x02014b50);
  return files;
}
test('real XLSX workbook with numeric counts, inline text serials, merges and no formulas',async()=>{
  const blob=api.workbookBlob(api.stockSheets(groups,'sum'));
  assert.equal(blob.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const entries=zipEntries(Buffer.from(await blob.arrayBuffer()));
  assert.ok(entries['[Content_Types].xml']);
  assert.ok(entries['xl/styles.xml']);
  assert.match(entries['xl/workbook.xml'],/name="Suma".*name="OK".*name="NOK"/);
  assert.match(entries['xl/worksheets/sheet1.xml'],/<c r="B3" s="12"><v>2<\/v><\/c>/);
  assert.match(entries['xl/worksheets/sheet1.xml'],/mergeCell ref="B1:C1"/);
  // Center numeric quantities only, including the group-edge variant.
  assert.match(entries['xl/worksheets/sheet1.xml'],/<c r="C3" s="13"><v>1<\/v><\/c>/);
  assert.match(entries['xl/worksheets/sheet1.xml'],/<c r="A3" s="5" t="inlineStr">/);
  assert.match(entries['xl/worksheets/sheet2.xml'],/<c r="B4" s="0" t="inlineStr">/);
  assert.match(entries['xl/styles.xml'],/<cellXfs count="14">/);
  assert.match(entries['xl/styles.xml'],/<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"\/><\/xf>/);
  // Group border on the blank merged edge and blank serial positions.
  assert.match(entries['xl/worksheets/sheet1.xml'],/<c r="C1" s="9"\/>/);
  assert.match(entries['xl/worksheets/sheet2.xml'],/<c r="C5" s="6"\/>/);
  assert.match(entries['xl/worksheets/sheet2.xml'],/<c r="D5" s="6"\/>/);
  assert.doesNotMatch(entries['xl/worksheets/sheet1.xml'],/>LQ<|>NEW GEN</);
  assert.match(entries['xl/styles.xml'],/<sz val="16"\/>.*<sz val="14"\/>.*<sz val="12"\/>/);
  assert.match(entries['xl/styles.xml'],/<right style="medium"><color rgb="FF000000"\/>/);
  assert.match(entries['xl/worksheets/sheet2.xml'],/t="inlineStr"><is><t xml:space="preserve">00017<\/t>/);
  assert.match(entries['xl/worksheets/sheet3.xml'],/t="inlineStr"><is><t xml:space="preserve">=X&amp;&lt;<\/t>/);
  assert.doesNotMatch(entries['xl/worksheets/sheet3.xml'],/<f[ >]/);
});
test('wide catalogue uses valid column references beyond Z',async()=>{
  const many=[{id:'other',name:'Inne',types:Array.from({length:30},(_,i)=>({type:'T'+i,items:[item('SN'+i,'OK')]}))}];
  const blob=api.workbookBlob(api.stockSheets(many,'ok'));
  const entries=zipEntries(Buffer.from(await blob.arrayBuffer()));
  assert.match(entries['xl/worksheets/sheet1.xml'],/mergeCell ref="B1:AE1"/);
  assert.match(entries['xl/worksheets/sheet1.xml'],/<c r="AE3" s="12"><v>1<\/v><\/c>/);
});

test('explicit OK + NOK export contains exactly two independently filtered status sheets',async()=>{
  const sheets=api.stockSheets(groups,'both');
  assert.deepEqual(json(sheets.map(s=>s.name)),['OK','NOK']);
  assert.deepEqual(json(sheets[0].rows[1]),['Typ','FM','RQ','CU','L']);
  assert.deepEqual(json(sheets[1].rows[1]),['Typ','FM','CU','CU']);
  const entries=zipEntries(Buffer.from(await api.workbookBlob(sheets).arrayBuffer()));
  assert.match(entries['xl/workbook.xml'],/name="OK".*name="NOK"/);
  assert.doesNotMatch(entries['xl/workbook.xml'],/name="Suma"/);
  assert.match(entries['xl/worksheets/sheet1.xml'],/<c r="B3" s="12"><v>2<\/v><\/c>/);
});

test('both requested retains empty status tab without adding zero-stock columns',()=>{
  const sheets=json(api.stockSheets([groups[0]],'both'));
  assert.deepEqual(sheets.map(s=>s.name),['OK','NOK']);
  assert.deepEqual(sheets[1].rows,[['Brak modułów NOK w wybranym zakresie.']]);
  assert.throws(()=>api.stockSheets([groups[1]],'both'),/Brak modułów/);
});

test('Belleville status controls choose both from OK tab and retain group/type selection',()=>{
  const source=readFileSync(new URL('../office/office.js',import.meta.url),'utf8');
  const section=source.slice(source.indexOf('let belleExportSelection=null;'),source.indexOf('let belleReceiptTimer=null'));
  const listeners={};
  const body={innerHTML:''};
  const modal={classList:{contains:()=>false,remove(){}},querySelector:()=>({classList:{add(){}}})};
  const downloads=[];
  const ctx=vm.createContext({
    state:{bellevilleModuleStatus:'ok',stockTab:'modules'},
    belTestData:{modules:[],moduleCatalogue:{}},belleModuleGroups:()=>groups,
    hideBelleReceiptTip(){},isBellevilleStock:()=>true,errorBanner:()=>{throw Error('unexpected error')},
    escapeHtml:String,$:id=>id==='modal'?modal:body,
    document:{addEventListener:(event,fn)=>{listeners[event]=fn}},
    closeModal(){},window:{GPBSStockExport:{stockSheets:api.stockSheets,download:(sheets,name)=>downloads.push({sheets,name})}}
  });
  vm.runInContext(section,ctx);
  const open=()=>vm.runInContext('openBellevilleModuleExport()',ctx);
  const change=(selector,dataset,checked)=>listeners.change({target:{matches:s=>s===selector,dataset,checked}});
  const click=selector=>listeners.click({target:{closest:s=>s===selector?{}:null}});
  open();
  assert.match(body.innerHTML,/data-belle-export-status="OK" checked/);
  assert.match(body.innerHTML,/data-belle-export-status="NOK" >/);
  change('[data-belle-export-status]',{belleExportStatus:'NOK'},true);
  change('[data-belle-export-group]',{belleExportGroup:'outdoor'},true);
  click('[data-belle-export-next]');
  assert.match(body.innerHTML,/FM – 3 szt\./);
  assert.match(body.innerHTML,/Wybrano 4 modułów/);
  change('[data-belle-export-type]',{belleExportType:'outdoor:2'},false);
  click('[data-belle-export-download]');
  assert.deepEqual(json(downloads[0].sheets.map(s=>s.name)),['OK','NOK']);
  assert.match(downloads[0].name,/OK_NOK/);
  assert.deepEqual(json(downloads[0].sheets[0].rows[1]),['Typ','FM']);
  click('[data-belle-export-back]');
  change('[data-belle-export-status]',{belleExportStatus:'OK'},false);
  click('[data-belle-export-next]');
  assert.match(body.innerHTML,/FM – 1 szt\./);
  assert.match(body.innerHTML,/Wybrano 1 modułów/);
  click('[data-belle-export-download]');
  assert.deepEqual(json(downloads[1].sheets.map(s=>s.name)),['NOK']);
  click('[data-belle-export-back]');
  change('[data-belle-export-status]',{belleExportStatus:'NOK'},false);
  assert.match(body.innerHTML,/data-belle-export-next disabled/);
});
