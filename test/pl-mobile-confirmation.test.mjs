import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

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
async function fixture({vehicleParts=[],usage=false,pickup=false,positions=[1,2,0],amounts=[2,2,2],verified=null,needsExplanation=false,blocked=false}={}){
  const nodes=new Map(),storage=new Map(),posts=[];
  const get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  const route={id:'r',routeNumber:'R1',routeDate:'2026-01-01',revision:3,pendingPickup:pickup,
    pendingReport:!pickup,requiresOfficeReview:blocked,needsExplanation};
  const lines=[{position:1,quantity:positions.length*2,partName:'Uchwyt',
    confirmedQuantity:pickup?null:amounts.reduce((a,b)=>a+b,0),verifiedQuantity:verified}];
  let left=verified??Infinity;
  const locationPlan={locations:positions.map(position=>({position,locationCode:'L'+position,parts:[{linePosition:1,quantity:2}]})),
    pickups:pickup?[]:positions.map((position,i)=>{
      const q=Math.min(left,2,amounts[i]);left-=q;
      return {position,received:{1:amounts[i]},usage:position&&!(usage&&position===2)?{used:{1:q}}:undefined};
    })};
  const window={};
  runInNewContext(source,{window,crypto,document:{getElementById:get,createElement:()=>new Element()},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k),
      get length(){return storage.size;},key:i=>[...storage.keys()][i]},
    fetch:async(url,opt)=>{
      if(opt.method==='GET')return Response.json({ok:true,routes:[route],route,lines,locationPlan,vehicleParts,usageStock:{reserved:{2:{1:2}},spare:{1:1}}});
      const body=JSON.parse(opt.body);posts.push(body);
      return Response.json({ok:true,id:route.id,operationId:body.operationId,...(usage?{
        partial:true,usage:{position:2,used:{1:body.lines[0].quantity}},usageStock:{reserved:{},spare:{1:0}}
      }:{})});
    }});
  const api=window.GPBSPlCrewRoutes,user={role:'EKIPA',markets:{PL:true},id:1};
  await api.refresh(user);
  await api.openAction(user,()=>{},()=>{},route.id);
  const submit=()=>get(pickup||usage?'plCrewPickupForm':'plCrewReportForm').submitEvent(event);
  const yes=()=>get('plCrewReportConfirmApprove').clickEvent();
  const finish=async()=>{
    const wait=submit();yes();await wait;
    assert.equal(posts.length,1);
    const body=posts[0];
    assert.equal(body.locations,undefined);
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
  f.rows[0].children[1].children[1].clickEvent();
  assert.deepEqual(await f.finish(),{position:1,used:3,returned:3,returnLocation:'Magazyn Tychy'});
});
test('Only additional stock, no fictitious location sent',async()=>{
  const f=await fixture({positions:[0],amounts:[2]});
  f.rows[0].children[1].children[0].clickEvent();
  assert.equal((await f.finish()).returned,2);
  assert.equal(f.posts[0].locations,undefined);
});
test('Verified total limits use',async()=>{
  const f=await fixture({verified:3});
  assert.equal((await f.finish()).used,3);
});
test('Crew can finish during review without repeating a pickup explanation',async()=>{
  const f=await fixture({blocked:true,positions:[1,2],amounts:[1,2]});
  assert.equal((await f.finish()).used,3);
  assert.equal(f.posts[0].comment,'');
});
test('Older unexplained mismatch needs one final comment',async()=>{
  const f=await fixture({blocked:true,needsExplanation:true,positions:[1,2],amounts:[1,2]});
  await f.submit();assert.equal(f.posts.length,0);assert(!f.get('plCrewReportConfirmDialog').open);
  f.get('plCrewReportComment').value='Brak jednej sztuki';
  assert.equal((await f.finish()).used,3);
});
test('Changed pickup quantity needs a comment before confirmation',async()=>{
  const f=await fixture({pickup:true});
  const list=f.get('plCrewPickupLines');
  list.children[1].children[0].onclick();
  list.children[2].children[1].children[0].clickEvent();
  await f.submit();assert.equal(f.posts.length,0);assert(!f.get('plCrewReportConfirmDialog').open);
});
test('Usage defaults to own receipt, spare is optional and summed once',async()=>{
  const f=await fixture({usage:true,amounts:[2,2,1]});
  const list=f.get('plCrewPickupLines');
  list.children[2].children[0].onclick();
  assert.deepEqual(list.querySelectorAll().map(x=>x.value),['2','0']);
  const plus=list.children.at(-1).children[1].children[2];
  plus.clickEvent();plus.clickEvent();
  assert.equal(f.posts.length,0);
  const cancel=f.submit();f.get('plCrewReportConfirmCancel').clickEvent();await cancel;
  assert.equal(f.posts.length,0);
  const wait=f.submit();f.yes();await wait;
  assert.equal(f.get('plCrewReportForm').hidden,false);
  assert.equal(f.get('plCrewReportLines').children.length,0);
  assert.equal(f.posts[0].action,'confirmUsage');
  assert.equal(f.posts[0].locationPosition,2);
  assert.deepEqual(f.posts[0].lines,[{position:1,quantity:3}]);
});

async function mobileWarehouse(draft=null,preview={}){
  const template=readFileSync(new URL('../pl/workspace.txt',import.meta.url),'utf8');
  class Control extends Element {
    blur(){}
    setCustomValidity(message){this.message=message;}
    reportValidity(){return !this.message;}
    add(o){this.children.push(o);}
    replaceChildren(...nodes){this.children=nodes;}
    get options(){return this.children;}
    style={removeProperty(){}};
  }
  const nodes=new Map(),window={addEventListener(){}};
  const get=id=>{
    if(!nodes.has(id)){
      assert.ok(template.includes('id="'+id+'"'),id);
      nodes.set(id,new Control());
    }
    return nodes.get(id);
  };
  const posted=[];
  runInNewContext(readFileSync(new URL('../pl/warehouse-operations.js',import.meta.url),'utf8'),{
    document:{getElementById:get,createElement:()=>new Control(),body:new Control(),addEventListener(){},dispatchEvent(){}},
    crypto,Event,sessionStorage:{getItem:()=>JSON.stringify(draft),setItem(){}},
    window,Option:class{constructor(text,value){this.value=value;}},
    fetch:async(_,opts)=>{
      if(!opts.body)return Response.json({ok:true,ready:true,crews:['AAA','BB2']});
      const data=JSON.parse(opts.body);
      if(data.action==='preview')return Response.json({ok:true,stockSnapshot:[],pzExcess:[{name:'Zamek',available:5,quantity:7,excess:2}],...preview});
      posted.push(data);
      return Response.json({ok:true,id:data.id,pzItems:1,wzItems:0});
    }
  });
  window.GPBSPlOperations.open({id:'PL-TYCHY',name:'Tychy'},'1');
  await new Promise(resolve=>setImmediate(resolve));
  return {get,posted};
}
test('Tychy visit selects a crew, matches manual input and restricts suppliers to PZ',async()=>{
  const {get}=await mobileWarehouse();
  const select=get('operationRecipient'),crew=get('operationCrew'),party=get('operationCounterparty');
  assert.equal(crew.options.length,3);
  for(const [kind,input,expected] of [['CREW','BB2','BB2'],['PENDING',' abc ','ABC'],['PENDING',' aaa ','AAA'],['INPOST','','INPOST'],['SUPPLIER','Firma','FIRMA']]){
    select.value=kind;select.changeEvent();
    if(kind==='CREW'){crew.value=input;crew.changeEvent();}
    else if(kind!=='INPOST')party.value=input;
    get('operationPlate').value='ST123';
    get('operationVisitForm').submitEvent(event);
    assert.equal(get('operationVisitCounterparty').textContent,expected);
    assert.equal(get('operationTabWZ').disabled,kind==='SUPPLIER');
    assert.equal(select.value,expected==='AAA'?'CREW':kind);
    get('operationEditVisit').clickEvent();
  }
});

for(const note of ['','Zwrot z drugiego auta'])test('PZ excess review, existing note='+Boolean(note),async()=>{
  const {get,posted}=await mobileWarehouse({stage:'PZ',recipient:'CREW',counterparty:'AAA',
    registrationPlate:'ST123',pz:[{id:'p',quantity:7}],comments:{PZ:note}});
  get('operationFinishStage').clickEvent();
  get('operationStageFinishSend').clickEvent();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(get('operationConfirmDialog').open,true);
  assert.match(get('operationConfirmWarning').textContent,/Zamek.*5.*7.*\+2/);
  const field=get('operationExcessComment');
  assert.equal(field.value,note);
  if(!note){
    field.value='   ';
    get('operationConfirmApprove').clickEvent();
    assert.equal(posted.length,0);
    field.value='Dodatkowe sztuki';
  }
  get('operationConfirmApprove').clickEvent();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(posted.length,1);
  assert.equal(posted[0].pzComment,note||'Dodatkowe sztuki');
});

for(const scenario of ['single','two','vehicle'])test('Mobile PZ route choice: '+scenario,async()=>{
  const choices=[{id:'one',revision:4,routeNumber:'T1',routeDate:'2026-01-03',fits:true}];
  if(scenario==='two')choices.push({...choices[0],id:'two',routeNumber:'T2',revision:7});
  const {get,posted}=await mobileWarehouse({stage:'PZ',recipient:'CREW',counterparty:'AAA',
    registrationPlate:'ST123',pz:[{id:'p',quantity:3}]},{returnChoices:choices,
    pzExcess:scenario==='vehicle'?[]:[{partId:'p',available:0,name:'Zamek',quantity:3,excess:3}]});
  get('operationFinishStage').clickEvent();
  get('operationStageFinishSend').clickEvent();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(get('operationConfirmDialog').open,true);
  const source=get('operationReturnSource');
  assert.equal(get('operationReturnLabel').hidden,false);
  if(scenario==='single')assert.equal(source.value,'one');
  else{
    assert.equal(source.value,'');
    get('operationConfirmApprove').clickEvent();
    assert.equal(posted.length,0);
    source.value=scenario==='vehicle'?'vehicle':'two';
    source.onchange();
  }
  assert.equal(get('operationExcessLabel').hidden,true);
  get('operationConfirmApprove').clickEvent();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(posted.length,1);
  assert.deepEqual(posted[0].returnSource,scenario==='vehicle'?{kind:'vehicle'}:
    scenario==='single'?{id:'one',revision:4}:{id:'two',revision:7});
});

test('Previous car stock starts at zero and is submitted separately from current pickups',async()=>{
  const f=await fixture({usage:true,amounts:[2,2,1],vehicleParts:[{partId:'old',name:'Uchwyt',quantity:2}]});
  const list=f.get('plCrewPickupLines');
  list.children[2].children[0].onclick();
  assert.deepEqual(list.querySelectorAll().map(x=>x.value),['2','0','0']);
  const plus=list.children.at(-1).children[1].children[2];
  plus.clickEvent();plus.clickEvent();plus.clickEvent();
  const wait=f.submit();f.yes();await wait;
  assert.deepEqual(f.posts[0].lines,[{position:1,quantity:2}]);
  assert.deepEqual(f.posts[0].vehicle,[{partId:'old',name:'Uchwyt',quantity:2}]);
  assert.equal(f.posts[0].locationPosition,2);
});
