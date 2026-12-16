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
    {type:'LQ',items:[]}
  ]}
];

test('SUMA contains one column per type, groups in requested order, exact counts and separate status sheets',()=>{
  const [sum,ok,nok]=json(api.stockSheets(groups,'sum'));
  assert.deepEqual(sum.rows,[
    ['Grupa','OUTDOOR',null,'INDOOR','BLOQ.IT','NEW GEN','BAP'],
    ['Typ','FM','LQ','CU','CU','DUO L','L'],
    ['OK',2,0,1,0,0,1],['NOK',1,0,1,1,0,0],['Razem',3,0,2,1,0,1]
  ]);
  assert.deepEqual(sum.merges,['B1:C1']);
  assert.deepEqual(ok.rows.slice(3),[
    ['Numery seryjne','26/100',null,'00017',null,null,'BAP-01'],
    [null,'26/101',null,null,null,null,null]
  ]);
  assert.deepEqual(nok.rows.slice(3),[['Numery seryjne','26/102',null,'=X&<','BQ-01',null,null]]);
});

test('selected group and zero-stock types retained; single status only',()=>{
  const [ok]=json(api.stockSheets([groups[4]],'ok'));
  assert.equal(ok.name,'OK');
  assert.deepEqual(ok.rows[1],['Typ','FM','LQ']);
  assert.deepEqual(ok.rows[2],['Ilość',2,0]);
  assert.equal(api.stockSheets([groups[4]],'nok').length,1);
  assert.throws(()=>api.stockSheets([],'sum'),/Nie wybrano/);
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
  assert.match(entries['xl/worksheets/sheet1.xml'],/<c r="B3" s="2"><v>2<\/v><\/c>/);
  assert.match(entries['xl/worksheets/sheet1.xml'],/mergeCell ref="B1:C1"/);
  assert.match(entries['xl/worksheets/sheet2.xml'],/t="inlineStr"><is><t xml:space="preserve">00017<\/t>/);
  assert.match(entries['xl/worksheets/sheet3.xml'],/t="inlineStr"><is><t xml:space="preserve">=X&amp;&lt;<\/t>/);
  assert.doesNotMatch(entries['xl/worksheets/sheet3.xml'],/<f[ >]/);
});
test('wide catalogue uses valid column references beyond Z',async()=>{
  const many=[{id:'other',name:'Inne',types:Array.from({length:30},(_,i)=>({type:'T'+i,items:[]}))}];
  const blob=api.workbookBlob(api.stockSheets(many,'ok'));
  const entries=zipEntries(Buffer.from(await blob.arrayBuffer()));
  assert.match(entries['xl/worksheets/sheet1.xml'],/mergeCell ref="B1:AE1"/);
  assert.match(entries['xl/worksheets/sheet1.xml'],/<c r="AE3" s="2"><v>0<\/v><\/c>/);
});
