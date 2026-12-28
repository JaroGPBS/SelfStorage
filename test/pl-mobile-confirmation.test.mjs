import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {validateLocationUsage} from '../lib/pl-route-crew.js';

const source=readFileSync(new URL('../pl/crew-routes.js',import.meta.url),'utf8');
const event={preventDefault(){}};
// Minimal event and element adapter for the mobile IIFE. No network or browser storage.
class Element {
  children=[]; dataset={}; value=''; selectors=new Map();
  classList={add(){},remove(){},toggle(){}};
  setAttribute(){} focus(){} before(){}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(){this.children=[];}
  addEventListener(name,fn){this[name+'Event']=fn;}
  querySelector(key){
    if(!this.selectors.has(key))this.selectors.set(key,new Element());
    return this.selectors.get(key);
  }
  querySelectorAll(){return this.children.flatMap(n=>n.dataset.field?[n]:n.querySelectorAll());}
  showModal(){this.open=true;}
  close(){this.open=false;this.closeEvent?.();}
}
async function fixture({pickup=false,positions=[1,2,0],amounts=[2,2,2],verified=null,blocked=false}={}){
  const nodes=new Map(),storage=new Map(),posts=[];
  const get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  const route={id:'r',routeNumber:'R1',routeDate:'2026-01-01',revision:3,pendingPickup:pickup,
    pendingReport:!pickup,requiresOfficeReview:blocked};
  const lines=[{position:1,quantity:positions.length*2,partName:'Uchwyt',
    confirmedQuantity:pickup?null:amounts.reduce((a,b)=>a+b,0),verifiedQuantity:verified}];
  const locationPlan={locations:positions.map(position=>({position,locationCode:'L'+position,parts:[{linePosition:1,quantity:2}]})),
    pickups:pickup?[]:positions.map((position,i)=>({position,received:{1:amounts[i]}}))};
  const window={};
  runInNewContext(source,{window,crypto,document:{getElementById:get,createElement:()=>new Element()},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k),
      get length(){return storage.size;},key:i=>[...storage.keys()][i]},
    fetch:async(url,opt)=>{
      if(opt.method==='GET')return Response.json({ok:true,routes:[route],route,lines,locationPlan});
      const body=JSON.parse(opt.body);posts.push(body);
      return Response.json({ok:true,id:route.id,operationId:body.operationId});
    }});
  const api=window.GPBSPlCrewRoutes,user={role:'EKIPA',markets:{PL:true},id:1};
  await api.refresh(user);
  await api.openAction(user,()=>{},()=>{},route.id);
  const submit=()=>get(pickup?'plCrewPickupForm':'plCrewReportForm').submitEvent(event);
  const yes=()=>get('plCrewReportConfirmApprove').clickEvent();
  const finish=async()=>{
    const wait=submit();yes();await wait;
    assert.equal(posts.length,1);
    const body=posts[0];
    validateLocationUsage(locationPlan,body.locations,lines,new Map(body.lines.map(x=>[x.position,x])));
    return body.lines[0];
  };
  return {get,storage,posts,submit,yes,finish,rows:get('plCrewReportLines').children};
}
for(const index of [1,3])test('Pickup dialog, cancel and double approval at stage '+index,async()=>{
  const {get,storage,posts,submit,yes}=await fixture({pickup:true});
  const list=get('plCrewPickupLines');
  list.children[index].children[0].onclick();
  list.children[2].children[1].children[0].clickEvent();
  get('plCrewPickupComment').value='Brakuje sztuki';
  const first=submit();
  assert.equal(get('plCrewReportConfirmApprove').textContent,'Tak');
  assert.equal(get('plCrewReportConfirmCancel').textContent,'Nie');
  get('plCrewReportConfirmCancel').clickEvent();await first;
  assert.equal(posts.length,0);assert.equal(storage.size,0);
  assert.equal(list.querySelectorAll()[0].value,'1');
  const second=submit();await submit();yes();yes();await second;
  assert.equal(posts.length,1);
  assert.equal(posts[0].comment,'Brakuje sztuki');
  assert.equal(posts[0].locationPosition,index===3?0:1);
});
test('No surplus, no second location confirmation',async()=>{
  const f=await fixture({positions:[1,2],amounts:[2,2]});
  assert.equal(f.get('plCrewSubmitReport').textContent,'Zakończ trasę');
  assert.equal((await f.finish()).returned,0);
});
test('Destination mandatory, excess at stop and extra stock counted once',async()=>{
  const f=await fixture({amounts:[3,1,2]});
  await f.submit();assert.equal(f.posts.length,0);assert(!f.get('plCrewReportConfirmDialog').open);
  f.rows[1].children[1].children[1].clickEvent();
  assert.deepEqual(await f.finish(),{position:1,used:3,returned:3,returnLocation:'Magazyn Tychy'});
});
test('Only additional stock, no fictitious location sent',async()=>{
  const f=await fixture({positions:[0],amounts:[2]});
  f.rows[1].children[1].children[0].clickEvent();
  assert.equal((await f.finish()).returned,2);
  assert.equal(f.posts[0].locations,undefined);
});
test('Verified total limits use',async()=>{
  const f=await fixture({verified:3});
  assert.equal((await f.finish()).used,3);
});
test('Unresolved Office discrepancy blocks settlement',async()=>{
  const f=await fixture({blocked:true});
  await f.submit();assert.equal(f.posts.length,0);assert(f.get('plCrewSubmitReport').disabled);
});
test('Optional correction consumes a spare without reconfirming locations',async()=>{
  const f=await fixture({amounts:[2,2,1]});
  f.rows[0].clickEvent();
  const panel=f.get('plCrewReportLines');
  panel.children[0].children[0].clickEvent();
  panel.children[0].children[1].children[0].children[1].children[2].clickEvent();
  await f.submit();
  assert.equal((await f.finish()).used,5);
});
