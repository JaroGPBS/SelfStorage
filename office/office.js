// GPBS Storage - independent office UI. Demo warehouses never write to D1.
(()=>{'use strict';
const $=id=>document.getElementById(id);
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Self-contained presentation-only module registry; no connection to D1.
const MODULE_GROUPS=[
  {id:'outdoor',name:'OUTDOOR',types:['FM','LQ','RQ','XS','ODL','ODR']},
  {id:'indoor',name:'INDOOR',types:['CU','DUO','HICU','HIDUO','HIUno','CU RJ45','HICU RJ45']},
  {id:'bq',name:'BQ',types:['CU','DUO','CU OUT','DUO OUT']},
  {id:'newgen',name:'NEW GEN',types:['CU','DUO L','DUO R']}
];
const MODULE_CATEGORIES=[{id:'all',name:'SUMA'},...MODULE_GROUPS.map(g=>({id:g.id,name:g.name}))];
// Isolated example quantities for evaluating the French Bovis Paryż module screen.
// Never saved, never treated as confirmed balances and never merged into Bovis totals.
const BOVIS_PARIS_MODULE_EXAMPLES=[
  // Only Bovis Paryż: deliberately expanded fictional registry for visual review.
  // Counts and the S/N list share the same source and never write to D1.
  {group:'outdoor',type:'FM',ok:15,nok:2},
  {group:'outdoor',type:'LQ',ok:12,nok:2},
  {group:'outdoor',type:'RQ',ok:9,nok:1},
  {group:'outdoor',type:'XS',ok:7,nok:1},
  {group:'outdoor',type:'ODL',ok:7,nok:1},
  {group:'outdoor',type:'ODR',ok:6,nok:1},
  {group:'indoor',type:'CU',ok:8,nok:1},
  {group:'indoor',type:'DUO',ok:5,nok:1},
  {group:'indoor',type:'HICU',ok:5,nok:1},
  {group:'indoor',type:'HIDUO',ok:3,nok:1},
  {group:'indoor',type:'HIUno',ok:4,nok:1},
  {group:'indoor',type:'CU RJ45',ok:3,nok:1},
  {group:'indoor',type:'HICU RJ45',ok:2,nok:1},
  {group:'bq',type:'CU',ok:3,nok:1},
  {group:'bq',type:'DUO',ok:3,nok:1},
  {group:'bq',type:'CU OUT',ok:3,nok:1},
  {group:'bq',type:'DUO OUT',ok:2,nok:1},
  {group:'newgen',type:'CU',ok:3,nok:1},
  {group:'newgen',type:'DUO L',ok:3,nok:1},
  {group:'newgen',type:'DUO R',ok:3,nok:1}
];

// Sample Bovis dashboard figures, local to this screen only. No writes and no
// guesses about actual storage capacity. All quantities and sizes are fictional.
const BOVIS_OVERVIEW_PREVIEW={
  squareMetersPerMachine:2,
  warehouses:[
    {key:'bovis-paris',name:'Paryż',area:300,stock:{
      'outdoor:FM':22,'outdoor:LQ':16,'outdoor:RQ':9,'outdoor:ODL':6,
      'outdoor:ODR':5,'indoor:CU':4,'indoor:HICU':3,'indoor:DUO':2,'bq:CU':1}},
    {key:'bovis-lille',name:'Lille',area:220,stock:{
      'outdoor:FM':12,'outdoor:LQ':10,'outdoor:RQ':7,'outdoor:ODL':4,
      'outdoor:ODR':3,'indoor:CU':3,'indoor:HICU':2,'bq:DUO':1}},
    {key:'bovis-nantes',name:'Nantes',area:180,stock:{
      'outdoor:FM':15,'outdoor:LQ':8,'outdoor:RQ':11,'outdoor:ODL':5,
      'outdoor:ODR':4,'indoor:CU':3,'indoor:DUO':2,'bq:CU OUT':1,
      'newgen:CU':1}},
    {key:'bovis-nancy',name:'Nancy',area:150,stock:{
      'outdoor:FM':11,'outdoor:LQ':7,'outdoor:RQ':6,'outdoor:ODL':3,
      'outdoor:ODR':3,'indoor:HICU':2,'indoor:CU RJ45':1,
      'newgen:DUO L':1}},
    {key:'bovis-marseille',name:'Marsylia',area:240,stock:{
      'outdoor:FM':26,'outdoor:LQ':17,'outdoor:RQ':12,'outdoor:ODL':6,
      'outdoor:ODR':5,'outdoor:XS':3,'indoor:CU':2,
      'indoor:HICU RJ45':1,'newgen:DUO R':1}},
    {key:'bovis-toulouse',name:'Tuluza',area:210,stock:{
      'outdoor:FM':14,'outdoor:LQ':11,'outdoor:RQ':8,'outdoor:ODL':3,
      'outdoor:ODR':3,'indoor:CU':2,'indoor:HIDUO':1,'bq:DUO OUT':1}}
  ]
};

// Office presentation only. These locations are NOT created in D1 and no fake stock is loaded.
const FR_LAYOUT_WAREHOUSES=[
  {key:'belleville',name:'Belleville'},
  {key:'toulouse',name:'Box Toulouse',matchName:'Tuluza',
    aliases:['Toulouse','Toulouse Box','Tuluza BOX','Box Tuluza']},
  {key:'paris',name:'Box Paryż',matchName:'Paryż',
    aliases:['Paris','Paris Box','Paryż BOX','Box Paris']},
  {key:'bovis-paris',name:'Bovis Paryż',aliases:['Bovis Paris']},
  {key:'bovis-lille',name:'Bovis Lille'},
  {key:'bovis-nantes',name:'Bovis Nantes'},
  {key:'bovis-nancy',name:'Bovis Nancy'},
  {key:'bovis-marseille',name:'Bovis Marsylia',aliases:['Bovis Marseille']},
  {key:'bovis-toulouse',name:'Bovis Tuluza',aliases:['Bovis Toulouse']}
];
// Real French BOX visit presentation. No bundled fake visits or teams.
// The existing table, filters and full-visit matrix are kept unchanged.
function frPreviewVisitSort(a,b){
  const stamp=v=>{
    const [day='',month='',year='']=String(v.date||'').split('.');
    return year+month+day+'T'+String(v.time||'');
  };
  return stamp(b).localeCompare(stamp(a));
}
function frBoxWeek(dateTextValue){
  const match=String(dateTextValue||'').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if(!match)return {week:0,year:0};
  const day=Number(match[1]),month=Number(match[2]),year=Number(match[3]);
  const date=new Date(Date.UTC(year,month-1,day));
  if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||
     date.getUTCDate()!==day)return {week:0,year:0};
  date.setUTCDate(date.getUTCDate()+4-(date.getUTCDay()||7));
  const isoYear=date.getUTCFullYear();
  const start=new Date(Date.UTC(isoYear,0,1));
  return {week:Math.ceil((((date-start)/86400000)+1)/7),year:isoYear};
}

function frPreviewWarehouseName(key){
  return key==='toulouse'?'Box Toulouse':'Box Paryż';
}
function frBoxRealVisits(key){
  return (state.frBoxVisits||[]).filter(visit=>visit.warehouseKey===key)
    .sort(frPreviewVisitSort);
}
function frCrewRealVisits(team){
  return (state.frBoxVisits||[]).filter(visit=>visit.team===team)
    .sort(frPreviewVisitSort);
}
function normalizeFrBoxVisits(records){
  return (Array.isArray(records)?records:[]).map(record=>{
    const key=record.warehouseId==='FR-TOULOUSE'?'toulouse':
      record.warehouseId==='FR-PARIS'?'paris':null;
    if(!key)return null;
    const raw=String(record.startedAt||'');
    const parsed=new Date(raw.includes('T')?raw:raw.replace(' ','T')+'Z');
    let date='—',time='—';
    if(!Number.isNaN(parsed.getTime())){
      const parts=Object.fromEntries(
        new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',
          day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',
          minute:'2-digit',hourCycle:'h23'}).formatToParts(parsed)
          .filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
      date=parts.day+'.'+parts.month+'.'+parts.year;
      time=parts.hour+':'+parts.minute;
    }
    return {id:record.id,warehouseKey:key,date,time,team:record.team||'—',
      plate:record.plate||'',note:record.note||'',lines:Array.isArray(record.lines)?
        record.lines.map(line=>({code:line.code||line.partId||'',
          name:line.name||'Część',pickup:Number(line.pickup)||0,
          returned:Number(line.returned)||0})) :[]};
  }).filter(Boolean).sort(frPreviewVisitSort);
}
const BELLEVILLE_SERVICE={key:'service',name:'Zaopatrzenie ekipy',icon:'⚙'};
const BELLEVILLE_ORDER_LIST={key:'orders',name:'Do zamówienia',icon:'≡'};
// TEMPORARY POLISH OFFICE PREVIEW ONLY. These two imaginary crews and all
// quantities exist only in client-side JavaScript. Never write them into D1.
// Delete this block and drawPolishVehiclePreview when the layout is approved.
const PL_VEHICLE_TEST_PREVIEW={
  crews:[
    {id:'demo-a',team:'TEST-A',plate:'TEST 001',inventory:'05.11.2026',frequency:'Co 7 dni'},
    {id:'demo-b',team:'TEST-B',plate:'TEST 002',inventory:'07.11.2026',frequency:'Co 7 dni'},
    {id:'demo-tw',team:'TW',plate:'ST 7486W',inventory:'07.11.2026',frequency:'W każdy piątek'}
  ],
  parts:[
    {index:'MG-999-901',name:'Adapter oświetlenia LED',external:'10-51-000596',required:4,
      stock:{'demo-a':{previous:3,current:4},'demo-b':{previous:2,current:2}}},
    {index:'MG-999-902',name:'Antena outdoor',external:'10-21-000623',required:1,
      stock:{'demo-a':{previous:1,current:1},'demo-b':{previous:1,current:0}}},
    {index:'MG-999-903',name:'Daszek LED',external:'11-50-000240',required:1,
      stock:{'demo-a':{previous:0,current:1},'demo-b':{previous:1,current:1}}},
    {index:'MG-999-904',name:'Ekspander standard',external:'10-21-000056',required:2,
      stock:{'demo-a':{previous:3,current:2},'demo-b':{previous:2,current:3}}},
    {index:'MG-999-905',name:'Ceownik dachu długi (Hokejka)',external:'11-50-000077',required:4,
      stock:{'demo-a':{previous:4,current:3},'demo-b':{previous:4,current:4}}},
    // The longest 36-character name from the source fleet list: layout test.
    {index:'MG-999-906',name:'Przewód zasilający kamery prawej 6W8',external:'10-22-000177',required:1,
      stock:{'demo-a':{previous:1,current:1},'demo-b':{previous:0,current:1}}}
  ]
};
// Only the aggregate comparison needs 14 fictional crews.
// Ekipy shows nine demo teams; aggregate has eighteen.
let PL_VEHICLE_SUMMARY_CREWS=[
  ...PL_VEHICLE_TEST_PREVIEW.crews,
  ...Array.from({length:15},(_,i)=>{
    const n=String(i+4).padStart(2,'0');
    return {id:'demo-'+n,team:'TEST-'+n,
      plate:'DEMO '+String(i+4).padStart(3,'0'),
      inventory:String(4+i%7).padStart(2,'0')+'.11.2026',
      frequency:'Co 7 dni'};
  })
];
function vehicleSummaryStock(part,partIndex,crew,crewIndex){
  // Retain familiar demo-team numbers. Additional crews only exist here.
  if(crewIndex<PL_VEHICLE_TEST_PREVIEW.crews.length)
    return vehicleDemoStockFor(part,partIndex,crew.id).current;
  return Math.max(0,part.required+((crewIndex*3+partIndex*2)%7)-3);
}
// Presentation-only quantities, history and teams. Never persisted to D1.
// The real vehicle part catalogue is fetched separately from /api/office.
// The third imaginary crew is for testing the width of "ST 7486W" only.
for(const p of PL_VEHICLE_TEST_PREVIEW.parts){
  p.stock['demo-tw']={...p.stock['demo-b']};
}
// Invented dated snapshots for the temporary Office preview, not actual audits.
// Temporary, wholly invented inventory snapshots for visual approval.
// 'before' records the stock in the vehicle ledger immediately before counting;
// 'counts' records what the crew counted. They are not consecutive snapshots
// of stock movements, and MUST NOT be migrated to D1.
const PL_VEHICLE_TEST_HISTORY={
  'demo-a':[
    {date:'05.11.2026',time:'10:35',by:'TEST-A',before:[3,1,0,3,4,1],counts:[4,1,1,2,3,1]},
    {date:'29.10.2026',time:'16:10',by:'TEST-A',before:[3,1,0,3,4,1],counts:[3,1,0,3,4,1]},
    {date:'22.10.2026',time:'11:20',by:'TEST-A',before:[3,0,0,3,4,1],counts:[3,0,0,3,4,1]},
    {date:'15.10.2026',time:'09:05',by:'TEST-A',before:[4,1,1,2,4,0],counts:[4,1,1,2,4,0]},
    {date:'08.10.2026',time:'14:20',by:'TEST-A',before:[4,1,0,2,3,1],counts:[4,1,0,2,3,1]},
    {date:'01.10.2026',time:'12:10',by:'TEST-A',before:[3,1,0,2,3,0],counts:[4,1,0,2,3,1]},
    {date:'24.09.2026',time:'09:50',by:'TEST-A',before:[3,0,0,2,3,0],counts:[3,1,0,2,3,0]}
  ],
  'demo-b':[
    {date:'07.11.2026',time:'17:15',by:'TEST-B',before:[2,1,1,2,4,0],counts:[2,0,1,3,4,1]},
    {date:'02.11.2026',time:'11:50',by:'TEST-B',before:[2,1,1,2,4,0],counts:[2,1,1,2,4,0]},
    {date:'25.10.2026',time:'16:30',by:'TEST-B',before:[1,1,0,2,4,0],counts:[1,1,0,2,4,0]},
    {date:'18.10.2026',time:'13:40',by:'TEST-B',before:[3,1,0,2,3,0],counts:[3,1,0,2,3,0]},
    {date:'11.10.2026',time:'10:05',by:'TEST-B',before:[3,1,1,2,4,1],counts:[3,1,1,2,4,1]},
    {date:'04.10.2026',time:'15:30',by:'TEST-B',before:[2,1,1,2,4,0],counts:[3,1,1,2,4,1]},
    {date:'27.09.2026',time:'08:55',by:'TEST-B',before:[2,1,0,2,4,0],counts:[2,1,1,2,4,0]}
  ]
};
PL_VEHICLE_TEST_HISTORY['demo-tw']=
  PL_VEHICLE_TEST_HISTORY['demo-b'].map(h=>({...h,by:'TW'}));
// More fake weekly snapshots to exercise the narrow scrolling history UI.
// They exist ONLY in the Polish Office preview, never in the D1 database.
for(const [crewId,history] of Object.entries(PL_VEHICLE_TEST_HISTORY)){
  const oldest=history[history.length-1];
  const [day,month,year]=oldest.date.split('.').map(Number);
  const base=Date.UTC(year,month-1,day);
  for(let n=1;n<=14;n++){
    const date=new Date(base-n*7*86400000);
    const stamp=[String(date.getUTCDate()).padStart(2,'0'),
      String(date.getUTCMonth()+1).padStart(2,'0'),
      String(date.getUTCFullYear())].join('.');
    const counts=oldest.counts.map((v,i)=>Math.max(0,
      v+((n+i+(crewId==='demo-b'?1:0))%4===0?1:0)-
      ((n+i)%5===0?1:0)));
    const before=counts.map((v,i)=>Math.max(0,v+(i===n%counts.length?1:0)));
    history.push({date:stamp,time:(9+n%8)+':20',
      by:crewId==='demo-a'?'TEST-A':'TEST-B',before,counts});
  }
}
// Fleet workflow demonstration. All examples stay inside the Office browser.
// Never send these examples to D1 or mix them with real warehouse sessions.
const PL_VEHICLE_DEMO_MOVEMENTS=[
  {id:'DEMO-R01',kind:'usage',date:'04.11.2026',time:'11:40',crew:'demo-a',
    machine:'FR-0819',actor:'TEST-A',items:[{i:0,qty:2},{i:4,qty:1}]},
  {id:'DEMO-R02',kind:'warehouse_in',date:'01.11.2026',time:'09:10',crew:'demo-a',
    warehouse:'Belleville',actor:'Magazyn Belleville',items:[{i:1,qty:2}]},
  {id:'DEMO-R03',kind:'usage',date:'06.11.2026',time:'10:25',crew:'demo-b',
    machine:'FR-1234',actor:'TEST-B',items:[{i:1,qty:1},{i:3,qty:1}]},
  {id:'DEMO-R04',kind:'warehouse_in',date:'03.11.2026',time:'08:45',crew:'demo-b',
    warehouse:'Box Toulouse',actor:'Ekipa TEST-B',items:[{i:0,qty:2},{i:1,qty:3}]},
  {id:'DEMO-R05',kind:'transfer',date:'05.11.2026',time:'15:30',
    crew:'demo-b',peer:'demo-a',actor:'TEST-B',items:[{i:0,qty:1}],
    status:'pending'},
  {id:'DEMO-R06',kind:'transfer',date:'04.11.2026',time:'13:05',
    crew:'demo-b',peer:'demo-tw',actor:'TEST-B',items:[{i:3,qty:1}],
    status:'approved',approvedBy:'TW',approvalRole:'Ekipa'},
  {id:'DEMO-R07',kind:'usage',date:'06.11.2026',time:'12:20',crew:'demo-tw',
    machine:'FR-0453',actor:'TW',items:[{i:2,qty:1},{i:3,qty:1}]},
  {id:'DEMO-R08',kind:'warehouse_in',date:'05.11.2026',time:'08:40',crew:'demo-tw',
    warehouse:'Box Paris',actor:'Ekipa TW',items:[{i:2,qty:2}]},
  {id:'DEMO-R09',kind:'transfer',date:'02.11.2026',time:'16:55',
    crew:'demo-a',peer:'demo-tw',actor:'TEST-A',items:[{i:2,qty:1}],
    status:'approved',approvedBy:'JK',approvalRole:'Koordynator'}
];
const vehicleDemoApprovals=new Map();
function vehicleDemoTransferApproval(movement){
  return vehicleDemoApprovals.get(movement.id)||null;
}
function vehicleDemoTransferStatus(movement){
  return vehicleDemoTransferApproval(movement)?.status||movement.status||'recorded';
}
function vehicleDemoStockFor(part,partIndex,crewId){
  const base=part.stock[crewId]||{current:0};
  let current=Number(base.current)||0;
  for(const movement of PL_VEHICLE_DEMO_MOVEMENTS){
    // Only approvals made now in the preview affect example balances.
    if(movement.kind!=='transfer'||movement.status!=='pending'||
       vehicleDemoTransferStatus(movement)!=='approved')continue;
    const units=vehicleDemoItems(movement).find(item=>item.i===partIndex)?.qty||0;
    if(movement.crew===crewId)current-=units;
    if(movement.peer===crewId)current+=units;
  }
  return {...base,current};
}
function vehicleDemoCrewName(id){
  return PL_VEHICLE_TEST_PREVIEW.crews.find(c=>c.id===id)?.team||'—';
}
function vehicleDemoDateKey(date){
  const match=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(date||''));
  return match?match[3]+'-'+match[2]+'-'+match[1]:'';
}
function vehicleDemoMovementsFor(crewId,until,after){
  const to=vehicleDemoDateKey(until),from=vehicleDemoDateKey(after);
  return PL_VEHICLE_DEMO_MOVEMENTS.filter(move=>
    (move.crew===crewId||move.peer===crewId)&&
    vehicleDemoDateKey(move.date)<=to&&
    (!from||vehicleDemoDateKey(move.date)>from))
    .sort((a,b)=>vehicleDemoDateKey(b.date).localeCompare(vehicleDemoDateKey(a.date))||
      String(b.time).localeCompare(String(a.time)));
}
function vehicleDemoMoveLabel(move,crewId){
  if(move.kind==='usage')return 'Zużycie · maszyna '+(move.machine||'—');
  if(move.kind==='warehouse_in')return 'Pobrano z magazynu '+(move.warehouse||'');
  if(move.kind==='warehouse_out')return 'Zwrot do magazynu '+(move.warehouse||'');
  if(move.kind==='transfer')
    return move.crew===crewId
      ?'Przekazanie ekipie '+vehicleDemoCrewName(move.peer)
      :'Odebranie od ekipy '+vehicleDemoCrewName(move.crew);
  return 'Ruch części';
}
function vehicleDemoMoveIcon(move){
  return move.kind==='usage'?'⚒':move.kind==='transfer'?'⇄':move.kind==='warehouse_in'?'↓':'↑';
}
function vehicleDemoStatusText(move){
  const status=vehicleDemoTransferStatus(move);
  if(move.kind!=='transfer')return 'Zapisano';
  const approval=vehicleDemoTransferApproval(move);
  if(status==='pending')return 'Oczekuje na potwierdzenie';
  if(status==='rejected')return 'Odrzucono';
  const by=approval?.by||move.approvedBy;
  const role=approval?.role||move.approvalRole;
  return 'Potwierdzono'+(by?' przez '+(role?role+' · ':'')+by:'');
}
function vehicleDemoStatusClass(move){
  const status=vehicleDemoTransferStatus(move);
  return status==='pending'?' is-pending':status==='rejected'?' is-rejected':' is-complete';
}

// One historical comment to demonstrate the compact report indicator.
PL_VEHICLE_TEST_HISTORY['demo-b'][0].note=
  'Przegląd wyposażenia po serwisie. Zweryfikować brakującą antenę.';
PL_VEHICLE_TEST_HISTORY['demo-tw'][0].note=
  'Sprawdzono kompletność wyposażenia samochodu.';
// All invented Office activity lives in this section, not in D1.
// Turning this off later removes fake balances, crews, audits and transfers
// without deleting the shared catalogue (or any real warehouse records).
const OFFICE_VEHICLE_DEMO_ENABLED=false;
const PL_VEHICLE_BASE_PARTS=PL_VEHICLE_TEST_PREVIEW.parts.map(p=>({...p}));
const PL_VEHICLE_BASE_HISTORIES=Object.fromEntries(
  Object.entries(PL_VEHICLE_TEST_HISTORY).map(([id,hist])=>[
    id,hist.map(h=>({...h,before:[...h.before],counts:[...h.counts]}))
  ])
);
// Six extra presentation crews only in Office.
for(let n=4;n<=9;n++){
  const digits=String(n).padStart(2,'0');
  const id='demo-'+digits,team='TEST-'+digits;
  const demoHistory=PL_VEHICLE_BASE_HISTORIES['demo-b'].map((h,i)=>({
    ...h,by:team,
    before:h.before.map((v,j)=>Math.max(0,v+((n+i+j)%3)-1)),
    counts:h.counts.map((v,j)=>Math.max(0,v+((n*2+i+j)%3)-1))
  }));
  PL_VEHICLE_TEST_PREVIEW.crews.push({
    id,team,plate:'DEMO '+String(n).padStart(3,'0'),
    inventory:'07.11.2026',frequency:'Co 7 dni'
  });
  PL_VEHICLE_BASE_HISTORIES[id]=demoHistory;
}
PL_VEHICLE_SUMMARY_CREWS=[
  ...PL_VEHICLE_TEST_PREVIEW.crews,
  ...Array.from({length:9},(_,i)=>{
    const n=i+10;
    return {id:'demo-'+n,team:'TEST-'+n,
      plate:'DEMO '+String(n).padStart(3,'0'),
      inventory:String(3+i%7).padStart(2,'0')+'.11.2026',
      frequency:'Co 7 dni'};
  })
];
// Resolve the old sample movement references against the REAL catalogue.
// This prevents an Admin reordering or removing a part from shifting movements
// onto a different part merely because its row number changed.
const DEMO_SOURCE_ROWS=[4,7,10,12,8,34];
function vehicleDemoItems(movement){
  return movement.items.flatMap(line=>{
    const row=DEMO_SOURCE_ROWS[line.i];
    const index=PL_VEHICLE_TEST_PREVIEW.parts.findIndex(p=>p.sourceRow===row);
    return index<0?[]:[{i:index,qty:line.qty}];
  });
}
function useVehicleCatalogueInDemo(catalogue){
  if(!OFFICE_VEHICLE_DEMO_ENABLED)return;
  const rows=Array.isArray(catalogue)?catalogue:[];
  const primary=DEMO_SOURCE_ROWS.map(id=>rows.find(p=>p.source_row===id))
    .filter(Boolean);
  const seen=new Set(primary.map(p=>p.source_row));
  const ordered=[...primary,...rows.filter(p=>!seen.has(p.source_row))];
  const crews=PL_VEHICLE_TEST_PREVIEW.crews;
  const originalByRow=new Map(DEMO_SOURCE_ROWS.map((id,i)=>[id,i]));
  PL_VEHICLE_TEST_PREVIEW.parts=ordered.map((p,index)=>{
    const originalIndex=originalByRow.get(p.source_row);
    const old=originalIndex===undefined?null:PL_VEHICLE_BASE_PARTS[originalIndex];
    const required=p.required_quantity==null?null:Number(p.required_quantity);
    const stock={};
    for(const [crewNo,crew] of crews.entries()){
      if(old?.stock[crew.id]){
        stock[crew.id]={...old.stock[crew.id]};
      }else{
        const baseline=required==null?2:required;
        const current=Math.max(0,baseline+((p.source_row+crewNo*3)%5)-2);
        stock[crew.id]={previous:Math.max(0,current+((index+crewNo)%3)-1),current};
      }
    }
    return {
      sourceRow:p.source_row,index:p.part_number||'—',
      external:p.sap_number||p.source_sap||'',
      name:p.name,required,stock
    };
  });
  for(const [crewNo,crew] of crews.entries()){
    PL_VEHICLE_TEST_HISTORY[crew.id]=(PL_VEHICLE_BASE_HISTORIES[crew.id]||[])
      .map((h,week)=>({
        ...h,by:crew.team,
        before:ordered.map((p,index)=>{
          const old=originalByRow.get(p.source_row);
          if(old!==undefined)return h.before[old]??0;
          const baseline=p.required_quantity==null?2:Number(p.required_quantity);
          return Math.max(0,baseline+((p.source_row+crewNo+week*2)%5)-2);
        }),
        counts:ordered.map((p,index)=>{
          const old=originalByRow.get(p.source_row);
          if(old!==undefined)return h.counts[old]??0;
          const baseline=p.required_quantity==null?2:Number(p.required_quantity);
          return Math.max(0,baseline+((p.source_row+crewNo*2+week)%6)-3);
        })
      }));
  }
}
const OFFICE_OPERATION_PREVIEWS={
  pz:'Przyjęcia',wz:'Wydania',nok:'Części niekompletne / uszkodzone',
  inventories:'Inwentaryzacje',vehicles:'Stany samochodowe',
  labels:'Drukowanie etykiet',aggregate:'Zestawienie zbiorcze'
};
const OFFICE_MARKET_OPERATIONS=[
  {view:'pz',label:'Przyjęcia',icon:'↓'},
  {view:'wz',label:'Wydania',icon:'↑'},
  {view:'nok',label:'Części niekompletne / uszkodzone',icon:'!'},
  {view:'inventories',label:'Inwentaryzacje',icon:'☷'},
  {view:'vehicles',label:'Stany samochodowe',icon:'▤'},
  {view:'labels',label:'Drukowanie etykiet',icon:'▦'}
];
const normalizeWarehouseName=value=>String(value||'').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pl')
  .replace(/ł/g,'l').replace(/[^a-z0-9]/g,'');
const matchesFrenchWarehouse=(warehouse,location)=>{
  const name=normalizeWarehouseName(warehouse?.name).replace(/^magazyn/,'');
  return [location.name,location.matchName,...(location.aliases||[])]
    .filter(Boolean).some(alias=>name===normalizeWarehouseName(alias));
};
const isBovisWarehouse=name=>normalizeWarehouseName(name).replace(/^magazyn/,'').startsWith('bovis');
// Only Bovis warehouses open on Moduły. Self-service boxes contain parts only.
// Belleville and other warehouses retain their previous default (Części).
function frenchStockKind(warehouseId,preview=null){
  if(preview?.type==='warehouse'){
    if(preview.key==='toulouse'||preview.key==='paris')return 'box';
    if(String(preview.key||'').startsWith('bovis-'))return 'bovis';
    return 'other';
  }
  const warehouse=realWarehouse(warehouseId);
  if(warehouse?.country_code!=='FR')return 'other';
  if(isBovisWarehouse(warehouse.name))return 'bovis';
  if(['FR-TOULOUSE','FR-PARIS'].includes(warehouse.id)||warehouse.id.startsWith('FR-BOX-'))return 'box';
  const location=FR_LAYOUT_WAREHOUSES.find(item=>matchesFrenchWarehouse(warehouse,item));
  return ['toulouse','paris'].includes(location?.key)?'box':'other';
}

const state={bellevilleModuleStatus:'ok',user:null,warehouses:[],warehouse:'',preview:null,aggregateMarket:'FR',aggregateTab:'parts',frAggregateSets:null,warehouseMenus:{PL:false,FR:false},plExpanded:null,plRoutesExpanded:false,plRoutesTab:'list',archivedFrenchWarehouses:[],frExpanded:null,boxesExpanded:false,bovisExpanded:false,view:'stocks',stockTab:'parts',moduleCategory:'all',bovisParisProcess:null,vehicleTab:'detail',vehiclePreviewCrew:'demo-a',frVehicleCrew:null,frVehicleData:null,frVehicleDetailView:'stock',frVehicleHistorySearch:'',frMovementCrew:null,frBoxVisits:null,frCrewWarehouseFilter:'all',frCrewMatrixScroll:0,labelPart:null,search:'',sortReverse:false,partsCache:new Map(),docs:[],docsTotal:0,docsMatched:0,nokParts:[],inventories:[],detailCache:new Map(),expanded:null,focusDocument:null,positive:false,negative:false,requestId:0,lastSync:null,rememberWarning:''};
// Read-only route-screen context for the separate PL routes script.
// The Office state remains private; the API independently enforces permissions.
window.getPlRoutesContext=()=>({
  view:state.view,tab:state.plRoutesTab,role:state.user?.role||''
});
window.GPBSOfficeSortScope=()=>JSON.stringify([state.user?.id||'',officeHelpViewKey(),state.moduleCategory,state.vehiclePreviewCrew,state.frVehicleCrew,state.frVehicleDetailView,state.frMovementCrew,state.frCrewWarehouseFilter,state.bovisParisSnStatus]);
function realWarehouse(id){return state.warehouses.find(w=>w.id===id);}
window.GPBSOfficeStickyContext=()=>{
 const user=state.user;
 if(!user?.id||state.view==='home')return {userId:user?.id||'',market:''};
 const market=['plMarketHome','plRoutes'].includes(state.view)?'PL':state.view==='aggregate'?state.aggregateMarket:state.view==='frMarketHome'||state.view==='frDailyMovements'||state.view==='bovisOverview'||state.preview?'FR':realWarehouse(state.warehouse)?.country_code;
 return {userId:user.id,market:user.markets?.[market]?market:''};
};
window.openLinkedRoutePz=(warehouseId,sessionId)=>{
  const warehouse=realWarehouse(warehouseId);
  if(!state.user?.markets?.PL||state.user?.features?.pz===false||warehouse?.country_code!=='PL'){
    errorBanner('Brak dostępu do przyjęć w tym magazynie.');return;
  }
  if(!/^PL-SES-[a-f0-9-]{36}$/.test(sessionId))return;
  state.warehouseMenus.PL=true;state.plExpanded=warehouse.id;
  $('search').value='';selectView('pz',warehouse.id,sessionId);
};
function isBellevilleWarehouse(warehouseId){
  const warehouse=realWarehouse(warehouseId);
  const belle=FR_LAYOUT_WAREHOUSES.find(entry=>entry.key==='belleville');
  return Boolean(warehouse?.country_code==='FR'&&belle&&matchesFrenchWarehouse(warehouse,belle));
}
function isBellevilleStock(){
  if(state.view!=='stocks')return false;
  if(state.preview?.type==='warehouse')return state.preview.key==='belleville';
  return !state.preview&&isBellevilleWarehouse(state.warehouse);
}

function partCreationTarget(){
  if(state.view!=='stocks'||state.stockTab!=='parts')return null;
  if(state.preview?.type==='warehouse'){
    const location=FR_LAYOUT_WAREHOUSES.slice(0,3).find(x=>x.key===state.preview.key);
    return location?{fr:true,warehouseKey:location.key,warehouseId:'',label:location.name}:null;
  }
  if(state.preview)return null;
  const real=realWarehouse(state.warehouse);
  if(!real)return null;
  if(real.country_code==='PL')
    return {fr:false,warehouseKey:'',warehouseId:real.id,label:real.name};
  if(real.country_code==='FR'){
    const location=FR_LAYOUT_WAREHOUSES.slice(0,3).find(x=>matchesFrenchWarehouse(real,x));
    return location?{fr:true,warehouseKey:location.key,warehouseId:real.id,label:location.name}:null;
  }
  return null;
}
function dateText(raw){if(!raw)return '—';const dt=new Date(String(raw).replace(' ','T').replace(/Z?$/,'Z'));return isNaN(dt.getTime())?String(raw).slice(0,10):new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'}).format(dt);}
function isoWeek(raw){
  const date=new Date(String(raw||'').replace(' ','T').replace(/Z?$/,'Z'));
  if(isNaN(date.getTime()))return '—';
  const values=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(p=>[p.type,p.value]));
  const y=Number(values.year),m=Number(values.month),d=Number(values.day);
  const utc=new Date(Date.UTC(y,m-1,d));utc.setUTCDate(utc.getUTCDate()+4-(utc.getUTCDay()||7));
  const yearStart=new Date(Date.UTC(utc.getUTCFullYear(),0,1));
  return Math.ceil((((utc-yearStart)/86400000)+1)/7);
}
// Five-minute per-dataset TTL cache. Only navigation triggers reads; no polling.
const OFFICE_CACHE_TTL_MS=5*60*1000;
const officeReadCache=new Map();
const officeInFlight=new Map();
const partsCacheTimes=new Map();
const detailCacheTimes=new Map();
let officeCacheGeneration=0;
function freshCacheEntry(entry){
  return entry&&Date.now()-entry.at<OFFICE_CACHE_TTL_MS;
}
async function cachedOfficeRead(key,loader){
  if(!state.user)return loader();
  const scopedKey=String(state.user.id||state.user.nickname||'office')+':'+key;
  const saved=officeReadCache.get(scopedKey);
  if(freshCacheEntry(saved))return saved.data;
  const pending=officeInFlight.get(scopedKey);
  if(pending)return pending;
  const generation=officeCacheGeneration;
  const task=(async()=>{
    const data=await loader();
    if(generation===officeCacheGeneration)
      officeReadCache.set(scopedKey,{at:Date.now(),data});
    return data;
  })();
  officeInFlight.set(scopedKey,task);
  try{return await task;}
  finally{if(officeInFlight.get(scopedKey)===task)officeInFlight.delete(scopedKey);}
}
function invalidateOfficeReadCache(){
  ++officeCacheGeneration;
  officeReadCache.clear();officeInFlight.clear();
  state.partsCache.clear();partsCacheTimes.clear();
  state.detailCache.clear();detailCacheTimes.clear();
  state.frAggregateSets=null;
}
function freshPartsCache(key){
  return state.partsCache.has(key)&&freshCacheEntry({at:partsCacheTimes.get(key)||0});
}
function putPartsCache(key,value){
  state.partsCache.set(key,value);
  partsCacheTimes.set(key,Date.now());
}
function freshDetailCache(key){
  return state.detailCache.has(key)&&freshCacheEntry({at:detailCacheTimes.get(key)||0});
}
function putDetailCache(key,value){
  state.detailCache.set(key,value);
  detailCacheTimes.set(key,Date.now());
}
window.GPBSOfficeCache={
  read:cachedOfficeRead,
  invalidate:invalidateOfficeReadCache,
  markRead:()=>{if(state.user)markSynced();},
  ttlMs:OFFICE_CACHE_TTL_MS
};
async function api(view,params={}){
  const url=new URL('/api/office',location.origin);url.searchParams.set('view',view);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  return cachedOfficeRead('office:'+url.pathname+url.search,async()=>{
    const response=await fetch(url,{credentials:'same-origin',cache:'no-store'});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok||!payload.ok){
      const ex=new Error(payload.error||'Nie udało się pobrać danych.');
      ex.status=response.status;
      throw ex;
    }
    if(state.user)markSynced();
    return payload;
  });
}
// Office adds parts to the same central PL catalogue as the mobile warehouse.
// New-part photos go directly to private R2 with server-side type and quota checks.
let newPartBusy=false;
let newPartPreviewUrl=null;
function newPartError(text=''){
  $('officeNewPartError').textContent=text;
  $('officeNewPartError').hidden=!text;
}
function clearNewPartPreview(){
  if(newPartPreviewUrl)URL.revokeObjectURL(newPartPreviewUrl);
  newPartPreviewUrl=null;
  $('officeNewPartPreview').removeAttribute('src');
  $('officeNewPartPreview').hidden=true;
}
function openOfficeNewPart(){
  const target=partCreationTarget();
  if(!target||newPartBusy)return;
  $('officeNewPartForm').reset();
  newPartError('');
  clearNewPartPreview();
  $('officeNewPartWarehouse').textContent='Magazyn: '+target.label;
  $('officeNewPartDialog').showModal();
  $('officeNewPartName').focus();
}
function closeOfficeNewPart(){
  if(newPartBusy)return;
  $('officeNewPartDialog').close();
}
// A browser file picker is only a hint: inspect actual bytes before any upload.
// Camera images and files from disk follow the same rules.
async function validatePartPhotoFile(file){
  if(!file)return;
  if(file.size<16||file.size>20*1024*1024)
    throw Error('Zdjęcie musi mieć od 16 B do 20 MB.');
  const filename=String(file.name||'');
const ext=filename.includes('.')?filename.split('.').pop().toLowerCase():'';
  const extensions={jpg:'jpeg',jpeg:'jpeg',jpe:'jpeg',png:'png',bmp:'bmp',
    webp:'webp',heic:'heic',heif:'heic',avif:'avif'};
  const mimeTypes={'image/jpeg':'jpeg','image/pjpeg':'jpeg','image/png':'png',
    'image/bmp':'bmp','image/x-ms-bmp':'bmp','image/webp':'webp',
    'image/heic':'heic','image/heif':'heic','image/avif':'avif'};
  const expected=extensions[ext]||'';
  const declared=mimeTypes[String(file.type||'').toLowerCase()]||'';
  if(!expected&&ext)throw Error('Dozwolone są tylko zdjęcia: JPG, PNG, BMP, WEBP, HEIC lub AVIF.');
  if(file.type&&!declared)throw Error('To nie jest obsługiwany format zdjęcia. Wybierz JPG, PNG, BMP lub WEBP.');
  const bytes=new Uint8Array(await file.slice(0,40).arrayBuffer());
  const is=(offset,arr)=>arr.every((v,i)=>bytes[offset+i]===v);
  const word=(start,end)=>String.fromCharCode(...bytes.slice(start,end));
  let actual='';
  if(is(0,[255,216,255]))actual='jpeg';
  else if(is(0,[137,80,78,71,13,10,26,10]))actual='png';
  else if(word(0,4)==='RIFF'&&word(8,12)==='WEBP')actual='webp';
  else if(word(0,2)==='BM')actual='bmp';
  else if(word(4,8)==='ftyp'){
    const brand=word(8,12);
    if(['heic','heix','hevc','hevx','heif','heis','hevm','mif1'].includes(brand))
      actual='heic';
    else if(['avif','avis'].includes(brand))actual='avif';
  }
  if(!actual||expected&&expected!==actual||declared&&declared!==actual)
    throw Error('Plik nie jest poprawnym zdjęciem. Filmy, ZIP i inne dokumenty są zablokowane.');
}

async function saveOfficeNewPart(event){
  event.preventDefault();
  const target=partCreationTarget();
  if(newPartBusy||!target)return;
  const name=$('officeNewPartName').value.trim().replace(/\s+/g,' ');
  const sap=$('officeNewPartSap').value.trim().toUpperCase();
  if(name.length<2){newPartError('Wpisz nazwę części.');return;}
  newPartBusy=true;
  $('officeNewPartSave').disabled=true;
  $('officeNewPartCancel').disabled=true;
  newPartError('');
  try{
    const file=$('officeNewPartPhoto').files?.[0]||null;
    if(file)await validatePartPhotoFile(file);
    const now=partCreationTarget();
    if(!now||now.warehouseId!==target.warehouseId||
       now.warehouseKey!==target.warehouseKey)
      throw Error('Wybrano inny magazyn. Otwórz formularz ponownie.');
    const form=new FormData();
    form.set('warehouseId',target.warehouseId);
    if(target.fr)form.set('warehouseKey',target.warehouseKey);
    form.set('name',name);
    form.set('sap',sap);
    if(file)form.set('photo',file,file.name);
    const response=await fetch(target.fr
      ?'/api/office?action=createFrenchCatalogPart':'/api/pl/new-part',{
      method:'POST',
      credentials:'same-origin',
      cache:'no-store',
      body:form
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)throw Error(result.error||'Nie udało się zapisać nowej części.');
    $('officeNewPartDialog').close();
    invalidateOfficeReadCache();
    await render();
    // A visible new catalogue row is sufficient confirmation.
    if(!target.fr){
      $('officeNewPartNotice').textContent='Dodano „'+name+'” do katalogu. Część oczekuje na weryfikację.';
      $('officeNewPartNotice').classList.remove('hidden');
    }
  }catch(ex){
    newPartError(ex.message||'Nie udało się dodać części.');
  }finally{
    newPartBusy=false;
    $('officeNewPartSave').disabled=false;
    $('officeNewPartCancel').disabled=false;
  }
}
function errorBanner(message){$('errorBanner').textContent=message||'';$('errorBanner').classList.toggle('hidden',!message);}
function showLogin(message=''){
  window.GPBSOfficeStickyNotes?.reset();
  hideBelleReceiptTip();
  if($('belOpeningDialog')?.open)$('belOpeningDialog').close();
  belOpeningContext=null;
  if($('belPartCorrectionDialog')?.open)$('belPartCorrectionDialog').close();
  belPartCorrectionContext=null;belPartCorrectionRows=null;
  if($('belOpeningFile'))$('belOpeningFile').value='';
  $('belOpeningMapping')?.replaceChildren();
  window.GPBSBellevilleMail?.setAccount(null);
  resetInlinePart();
  window.GPBSBellevilleCmrCarriers?.reset();
  window.GPBSBellevilleCmrPdfDemo?.reset();
  window.GPBSBellevilleDocsDemo?.clearLocal();
  window.GPBSBellevilleLabelsDemo?.resetTestQueue?.();
  window.GPBSBellevilleTeamSupplyDemo?.setTestVisits(null);belTestData=null;belTestError='';belTestSeq++;
  clearBellevilleTestNotices();
  if($('belDiscrepancyDialog')?.open)$('belDiscrepancyDialog').close();
  $('docPrintSheet')?.replaceChildren();
  $('docPrintModal')?.classList.add('hidden');
  invalidateOfficeReadCache();
  state.user=null;
  syncOfficeHelpAccess();
  try{sessionStorage.removeItem(OFFICE_SYNC_STAMP_KEY);}catch{}
  $('app').classList.add('hidden');$('loginScreen').classList.remove('hidden');
  $('loginError').textContent=message;$('loginError').classList.toggle('hidden',!message);
  $('pin').value='';updateOfficePinSlots();if(!message)$('pin').focus();
}
function greetingName(user){
  // Private profile given name takes precedence over the account's short code.
  // With no given name keep the public symbol or label (e.g. JJ, MT, Ekipa A).
  const first=String(user?.firstName||'').trim().replace(/\s+/g,' ');
  if(first)return first.split(' ')[0];
  const raw=String(user?.nickname||'').trim().replace(/\s+/g,' ');
  if(!raw)return '';
  if(/^(ekipa|zespół|team|grupa)\s+/i.test(raw))return raw;
  return raw.split(' ')[0];
}
// Polish greetings require a vocative form (Łukasz → Łukaszu, Jarosław → Jarosławie).
// Known first names are declined; unknown names retain their original spelling.
function greetingVocative(name){
  const forms={
    'jarosław':'Jarosławie','łukasz':'Łukaszu','artur':'Arturze',
    'tomasz':'Tomaszu','paweł':'Pawle','piotr':'Piotrze',
    'mateusz':'Mateuszu','michał':'Michale','marcin':'Marcinie',
    'kamil':'Kamilu','andrzej':'Andrzeju','krzysztof':'Krzysztofie',
    'adam':'Adamie','bartosz':'Bartoszu','jakub':'Jakubie',
    'maciej':'Macieju','jan':'Janie','marek':'Marku',
    'grzegorz':'Grzegorzu','dariusz':'Dariuszu','sebastian':'Sebastianie',
    'rafał':'Rafale','wojciech':'Wojciechu','przemysław':'Przemysławie',
    'daniel':'Danielu','aleksander':'Aleksandrze','szymon':'Szymonie',
    'stanisław':'Stanisławie','janusz':'Januszu','radosław':'Radosławie',
    'robert':'Robercie','arkadiusz':'Arkadiuszu','zbigniew':'Zbigniewie',
    'damian':'Damianie','filip':'Filipie','patryk':'Patryku',
    'dominik':'Dominiku','anna':'Anno','natalia':'Natalio',
    'katarzyna':'Katarzyno','maria':'Mario','agnieszka':'Agnieszko',
    'aleksandra':'Aleksandro','magdalena':'Magdaleno','joanna':'Joanno',
    'monika':'Moniko','karolina':'Karolino','marta':'Marto',
    'ewa':'Ewo','julia':'Julio','zuzanna':'Zuzanno',
    'maja':'Maju','ola':'Olu','alicja':'Alicjo','agata':'Agato'
  };
  return forms[String(name||'').toLocaleLowerCase('pl-PL')]||name;
}
function setLoggedIn(payload){
  if(!payload?.user||!Array.isArray(payload.warehouses))throw Error('Nieprawidłowe dane konta.');
  state.user=payload.user;window.GPBSBellevilleMail?.setAccount(state.user);state.warehouses=payload.warehouses;state.preview=null;state.frExpanded=null;state.boxesExpanded=false;state.bovisExpanded=false;
  state.warehouseMenus={PL:false,FR:false};state.plExpanded=null;
  state.plRoutesExpanded=false;state.plRoutesTab='list';
  state.archivedFrenchWarehouses=Array.isArray(payload.archivedFrenchWarehouses)?payload.archivedFrenchWarehouses:[];
  if(!state.warehouses.some(w=>w.id===state.warehouse))state.warehouse=state.warehouses.find(w=>w.id==='PL-TYCHY')?.id||state.warehouses[0]?.id||'';
  const name=greetingName(state.user);
  $('username').textContent=name?greetingVocative(name)+'!':'!';
  $('userRole').textContent=({ADMIN:'Administrator',KIEROWNIK:'Kierownik',KOORDYNATOR:'Koordynator',MAGAZYNIER:'Magazynier'})[state.user.role]||state.user.role;
  $('loginScreen').classList.add('hidden');$('app').classList.remove('hidden');
  syncOfficeHelpAccess();
  // Only the signed-in user's own timestamp may be restored. The successful
  // warehouse/session GET immediately stamps this computer's fresh read.
  restoreSyncStamp(state.user);
  invalidateOfficeReadCache();
  markSynced();
  lastManualSyncAt=readManualSyncStamp(state.user);
  updateSyncButtonAvailability();
  showOfficeHome();
}
function showOfficeHome(){
  hideBelleReceiptTip();
  resetInlinePart();
  // No stock data request on login: only the welcome screen.
  ++state.requestId;
  state.view='home';state.preview=null;state.frExpanded=null;state.boxesExpanded=false;state.bovisParisProcess=null;
  $('bovisParisDemoNotice').classList.add('hidden');
  state.bovisExpanded=false;state.expanded=null;state.focusDocument=null;
  state.search='';state.vehicleSelectedInventory=0;
  $('sidebar').classList.remove('open');
  $('officePageHead').classList.add('hidden');
  $('officeHome').classList.remove('hidden');
  $('officeFranceHome').classList.add('hidden');
  $('officePolandHome').classList.add('hidden');
  $('app').classList.add('view-home');
  $('officeTableCard').classList.add('hidden');
  $('officeBovisDashboard').classList.add('hidden');
  $('officeLabelsView').classList.add('hidden');
  $('officePlRoutesView').classList.add('hidden');
  $('plRoutesTopDescription').classList.add('hidden');
  $('app').classList.remove('view-pl-routes','view-pl-home');
  $('officePreview').classList.add('hidden');
  $('errorBanner').classList.add('hidden');
  $('officeNewPartNotice').classList.add('hidden');
  $('crumb').textContent='Strona główna';
  $('warehouseCrumb').classList.add('hidden');
  $('vehicleTopContext').classList.add('hidden');
  $('vehicleTopExportHost').classList.add('hidden');
  $('app').classList.remove('view-stocks','view-receipts','view-vehicles',
    'view-aggregate','view-labels','view-fr-empty','view-modules','view-fr-movements','view-fr-crew-history','view-bovis-overview');
  $('officeTableCard').querySelector('.fr-crew-toolbar')?.remove();
  renderMenu();
}

function showPolandHome(expandMenu=true){
  resetInlinePart();
  // Presentation-only market homepage; no D1 reads or stock changes.
  ++state.requestId;
  state.view='plMarketHome';
  state.preview=null;state.frExpanded=null;state.boxesExpanded=false;state.bovisExpanded=false;
  state.warehouseMenus.PL=expandMenu;state.warehouseMenus.FR=false;
  state.search='';state.expanded=null;state.focusDocument=null;
  $('sidebar').classList.remove('open');
  $('app').classList.remove('view-home','view-stocks','view-receipts','view-vehicles',
    'view-aggregate','view-labels','view-fr-empty','view-modules','view-fr-movements',
    'view-fr-crew-history','view-bovis-overview','view-pl-routes');
  $('app').classList.add('view-pl-home');
  $('officeHome').classList.add('hidden');
  $('officeFranceHome').classList.add('hidden');
  $('officePolandHome').classList.remove('hidden');
  $('officePageHead').classList.add('hidden');
  $('officeTableCard').classList.add('hidden');
  $('officeBovisDashboard').classList.add('hidden');
  $('officePreview').classList.add('hidden');
  $('officeLabelsView').classList.add('hidden');
  $('officePlRoutesView').classList.add('hidden');
  $('plRoutesTopDescription').classList.add('hidden');
  $('errorBanner').classList.add('hidden');
  $('officeNewPartNotice').classList.add('hidden');
  $('vehicleTopContext').classList.add('hidden');
  $('vehicleTopExportHost').classList.add('hidden');
  $('bovisParisDemoNotice').classList.add('hidden');
  $('bovisTopDescription').classList.add('hidden');
  $('warehouseCrumb').classList.add('hidden');
  $('crumb').textContent='Polska';
  renderMenu();
}
// Compact per-warehouse counters. All data is read once per cached dashboard visit.
function renderFrHomeMovements(data){
  const week=data?.week??isoWeek(new Date().toISOString());
  for(const button of $('officeFranceHome').querySelectorAll('[data-fr-home-warehouse],[data-fr-home-real]')){
    const key=button.dataset.frHomeWarehouse;
    const layout=FR_LAYOUT_WAREHOUSES.find(x=>x.key===key)||(key==='bovis-lyon'?{key,name:'Bovis Lyon'}:null);
    const warehouse=button.dataset.frHomeReal?realWarehouse(button.dataset.frHomeReal):layout&&state.warehouses.find(w=>w.country_code==='FR'&&matchesFrenchWarehouse(w,layout));
    const count=data?.counts?.[warehouse?.id]??(key==='belleville'?data?.counts?.belleville:undefined);
    let content=button.querySelector('.fr-home-tile-content');
    if(!content){
      content=document.createElement('span');content.className='fr-home-tile-content';
      const name=document.createElement('span');name.className='fr-home-tile-name';
      for(const node of [...button.childNodes])if(node.nodeType===3){name.append(node);}
      content.append(name);button.append(content);
    }
    content.querySelector('.fr-home-movement')?.remove();
    const meta=document.createElement('span');meta.className='fr-home-movement';
    const title=document.createElement('span');title.className='fr-home-movement-title';title.textContent='Ruchy magazynowe · Tydz. '+week;
    const values=document.createElement('span');values.className='fr-home-movement-values';
    for(const [label,k] of [['PZ','pz'],['WZ','wz']]){
      const cell=document.createElement('span');cell.className='fr-home-movement-'+k;
      cell.textContent=label+': ';const n=document.createElement('b');n.textContent=count?.[k]??'—';cell.append(n);values.append(cell);
    }
    meta.append(title,values);content.append(meta);
    meta.title=count?'Liczba dokumentów w bieżącym tygodniu':'Brak danych lub uprawnień';
  }
}
async function loadFrHomeMovements(){
  const user=state.user,ticket=state.requestId;
  if(!user||state.view!=='frMarketHome')return;
  renderFrHomeMovements(null);
  try{
    const data=await api('frHomeMovements');
    if(state.user===user&&state.requestId===ticket&&state.view==='frMarketHome')renderFrHomeMovements(data);
  }catch(e){if(state.user===user&&state.requestId===ticket&&state.view==='frMarketHome')$('franceHomeStatus').textContent='Nie udało się pobrać liczników PZ/WZ.';}
}
function showFranceHome(expandMenu=true){
  resetInlinePart();
  ++state.requestId;
  state.view='frMarketHome';
  state.preview=null;state.frExpanded=null;state.boxesExpanded=false;state.bovisExpanded=false;
  state.warehouseMenus.FR=expandMenu;state.warehouseMenus.PL=false;
  $('sidebar').classList.remove('open');
  $('app').classList.remove('view-home','view-stocks','view-bovis-overview',
    'view-aggregate','view-vehicles','view-fr-empty','view-pl-routes');
  $('officeHome').classList.add('hidden');
  $('officePolandHome').classList.add('hidden');
  $('app').classList.remove('view-pl-home');
  $('officePageHead').classList.add('hidden');
  $('officeFranceHome').classList.remove('hidden');
  $('officeTableCard').classList.add('hidden');
  $('officeBovisDashboard').classList.add('hidden');
  $('officePreview').classList.add('hidden');
  $('officeLabelsView').classList.add('hidden');
  $('officePlRoutesView').classList.add('hidden');
  $('plRoutesTopDescription').classList.add('hidden');
  $('errorBanner').classList.add('hidden');
  $('officeNewPartNotice').classList.add('hidden');
  $('vehicleTopContext').classList.add('hidden');
  $('vehicleTopExportHost').classList.add('hidden');
  $('bovisParisDemoNotice').classList.add('hidden');
  $('bovisTopDescription').classList.add('hidden');
  $('warehouseCrumb').classList.add('hidden');
  $('crumb').textContent='Francja';
  $('franceHomeDate').textContent=new Intl.DateTimeFormat('pl-PL',{
    timeZone:'Europe/Paris',day:'2-digit',month:'long',year:'numeric',
    hour:'2-digit',minute:'2-digit'
  }).format(new Date());
  // Hide archived locations from the operational homepage while retaining
  // all historic records in Admin. Unconfigured locations remain visible.
  for(const button of $('officeFranceHome').querySelectorAll('[data-fr-home-warehouse]')){
    const key=button.dataset.frHomeWarehouse;
    const layout=FR_LAYOUT_WAREHOUSES.find(x=>x.key===key)||
      (key==='bovis-lyon'?{key,name:'Bovis Lyon'}:null);
    const archived=layout&&state.archivedFrenchWarehouses.some(w=>matchesFrenchWarehouse(w,layout));
    const bovis=key.startsWith('bovis-');
    const granted=layout&&state.warehouses.some(w=>w.country_code==='FR'&&matchesFrenchWarehouse(w,layout));
    button.classList.toggle('hidden',Boolean(archived||(bovis&&!granted&&!canPreviewBovis())));
  }
  $('officeFranceHome').querySelectorAll('[data-fr-home-real]').forEach(el=>el.remove());
  for(const warehouse of state.warehouses.filter(w=>w.country_code==='FR')){
    const existing=FR_LAYOUT_WAREHOUSES.some(layout=>matchesFrenchWarehouse(warehouse,layout))||
      normalizeWarehouseName(warehouse.name)===normalizeWarehouseName('Bovis Lyon');
    if(existing)continue;
    const bovis=isBovisWarehouse(warehouse.name);
    const button=document.createElement('button');button.type='button';
    button.dataset.frHomeReal=warehouse.id;
    const icon=document.createElement('span');icon.className='office-france-link-icon';
    icon.setAttribute('aria-hidden','true');
    icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" '+
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" '+
      'aria-hidden="true"><use href="#france-icon-warehouse"></use></svg>';
    const name=document.createTextNode(bovis?warehouse.name.replace(/^bovis\s+/i,''):warehouse.name);
    button.append(icon,name);
    $(bovis?'franceHomeBovisLinks':'franceHomeGpbsLinks').append(button);
  }
  const locations=[...$('officeFranceHome').querySelectorAll(
    '[data-fr-home-warehouse],[data-fr-home-real]')].filter(el=>!el.classList.contains('hidden')).length;
  $('franceHomeWarehouses').textContent=new Intl.NumberFormat('pl-PL').format(locations);
  $('franceHomeModules').textContent='—';
  $('franceHomeModulesNote').textContent='Brak danych';
  $('franceHomeStatus').textContent='';
  renderMenu();
  void loadFrHomeMovements();
}
function openFranceHomeWarehouse(key){
  const layout=FR_LAYOUT_WAREHOUSES.find(item=>item.key===key)||
    (key==='bovis-lyon'?{key,name:'Bovis Lyon'}:null);
  if(!layout)return;
  const accessible=state.warehouses.filter(w=>w.country_code==='FR');
  const matching=accessible.find(w=>matchesFrenchWarehouse(w,layout));
  state.warehouseMenus.FR=true;
  state.boxesExpanded=['toulouse','paris'].includes(key);
  state.frExpanded=state.boxesExpanded?key:null;
  state.bovisExpanded=false;
  if(matching)selectView('stocks',matching.id);
  else if(layout.key.startsWith('bovis-')?canPreviewBovis():belTestOwner())
    showOfficePreview('warehouse',layout.key,layout.name);
}
function officeMenuIcon(view){
  const paths={
    stocks:'<path d="m3 10 9-7 9 7v11H3z"/><path d="M9 21v-7h6v7"/>',
    pz:'<path d="m4 9 8-5 8 5v10l-8 4-8-4z"/><path d="m4 9 8 5 8-5"/><path d="M12 2v8m-3-3 3 3 3-3"/>',
    wz:'<path d="m4 9 8-5 8 5v10l-8 4-8-4z"/><path d="m4 9 8 5 8-5"/><path d="M12 10V2m-3 3 3-3 3 3"/>',
    inventories:'<rect x="5" y="4" width="14" height="18" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="m9 13 2 2 4-4M9 19h6"/>',
    labels:'<path d="M3 3h7v7H3zM5 5h3v3H5zM14 3h7v7h-7zM16 5h3v3h-3zM3 14h7v7H3zM5 16h3v3H5zM14 14h3v3h-3zM20 14v3M14 20h3M20 20h1"/><path d="M12 23h10"/>',
    vehicles:'<path d="M3 17V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v11"/><path d="M17 9h2l3 4v4h-5M3 17h19"/><path d="M17 10v4h4"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
    aggregate:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12M15 9v12M9 15h12"/>',
    plRoutes:'<circle cx="6" cy="19" r="2"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="2"/>',
    plRoutesList:'<path d="M2 7h12v11H2zM14 10h4l4 4v4h-8"/><path d="M18 10v4h4"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
    plRoutesBalance:'<path d="M12 3v18M5 7h14"/><path d="m7 7-4 7h8L7 7Zm10 0-4 7h8l-4-7ZM8 21h8"/>',
    plRoutesHistory:'<path d="M3 12a9 9 0 1 0 2.5-6.2L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    plWarehouse:'<path d="M3 9 12 3l9 6v12H3z"/><path d="M7 21v-9h10v9M7 16h10"/>'
  };
  if(!paths[view])return '';
  return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" '+
    'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" '+
    'stroke-linejoin="round" aria-hidden="true">'+paths[view]+'</svg>';
}
function canPreviewBovis(){
  return Boolean(state.user?.markets?.FR&&(belTestOwner()||state.user?.features?.bovis===true));
}
function renderMenu(){
  window.GPBSOfficeStickyNotes?.onViewChange();
  updateOfficeNoteIndicator();
  // Keep planned-loading pane in sync with navigation, including home screens.
  window.GPBSBellevilleLoadingPlans?.onViewChange(
    state.view==='wz'&&state.preview?.type==='operation'&&
    state.preview?.warehouseKey==='belleville');
  // Real warehouses obey D1 grants. Other FR entries are layout-only placeholders
  // visible to Admin, not permission grants and NEVER queried through the API.
  const pl=state.warehouses.filter(w=>w.country_code==='PL');
  const fr=state.warehouses.filter(w=>w.country_code==='FR');
  const canPreviewFrance=state.user?.role==='ADMIN'&&
    String(state.user?.nickname||'').trim().toUpperCase()==='JJ';
  const renderReal=w=>'<button type="button" class="subnav-btn" data-warehouse="'+escapeHtml(w.id)+'">'+
    escapeHtml(w.name)+'</button>';
  const renderPolishWarehouse=w=>{
    const title=String(w.name||'').replace(/^magazyn\s+/i,'').trim()||'Tychy';
    const displayTitle=/^tychy$/i.test(title)?'Tychy magazyn':title;
    const open=state.plExpanded===w.id;
    const ops=[
      {view:'stocks',label:'Stany magazynowe',right:'stocks'},
      {view:'pz',label:'Przyjęcia',right:'pz'},
      {view:'wz',label:'Wydania',right:'wz'},
      {view:'inventories',label:'Inwentaryzacje',right:'inventory'},
      {view:'labels',label:'Druk etykiet',right:'labels'}
    ].filter(op=>state.user?.features?.[op.right]!==false);
    return '<div class="office-pl-warehouse-group">'+
      '<button type="button" class="subnav-btn office-pl-warehouse office-pl-warehouse-toggle" '+
      'data-pl-warehouse-toggle="'+escapeHtml(w.id)+'" '+
      'aria-expanded="'+String(open)+'" aria-controls="pl-ops-'+escapeHtml(w.id)+'">'+
      '<span class="office-pl-warehouse-caption">'+
        '<span class="office-operation-icon" aria-hidden="true">'+officeMenuIcon('plWarehouse')+'</span>'+
        '<span>'+escapeHtml(displayTitle)+'</span></span>'+
      '<svg class="office-fr-warehouse-chevron" width="16" height="16" viewBox="0 0 24 24" '+
        'fill="none" stroke="currentColor" stroke-width="2.25" '+
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
        '<path d="m6 9 6 6 6-6"/></svg></button>'+
      '<div id="pl-ops-'+escapeHtml(w.id)+'" class="office-pl-operations'+(open?'':' hidden')+'">'+ops.map(op=>
        '<button type="button" class="subnav-btn office-operation-link office-pl-operation" '+
        'data-pl-warehouse="'+escapeHtml(w.id)+'" data-view="'+op.view+'">'+
        '<span class="office-operation-icon" aria-hidden="true">'+officeMenuIcon(op.view)+'</span>'+
        escapeHtml(op.label)+'</button>').join('')+'</div></div>';
  };
  const aggregateButton=()=>'<button type="button" class="subnav-btn office-aggregate-link" '+
    'data-aggregate-market="FR"><span class="office-aggregate-symbol" aria-hidden="true">'+
    officeMenuIcon('aggregate')+'</span>'+
    '<span class="office-aggregate-label">Zestawienie zbiorcze</span></button>';
  const vehicleButton=country=>state.user?.features?.stocks===false?'':(
    '<button type="button" class="subnav-btn office-operation-link office-vehicle-link" '+
    'data-market-vehicles="'+country+'">'+
    '<span class="office-operation-icon" aria-hidden="true">'+officeMenuIcon('vehicles')+'</span>'+
    'Stany samochodowe</button>');
  const routesButton=()=>{
    const open=state.plRoutesExpanded;
    const tabs=[
      {id:'list',label:'Aktualne trasy',icon:'plRoutesList'},
      {id:'balance',label:'Bilans części',icon:'plRoutesBalance'},
      {id:'history',label:'Historia tras',icon:'plRoutesHistory'}
    ];
    return '<div class="office-pl-routes-group">'+
      '<button type="button" class="subnav-btn office-operation-link office-routes-link office-pl-routes-toggle" '+
        'data-pl-routes-toggle="1" aria-expanded="'+String(open)+'" aria-controls="officePlRoutesEntries">'+
        '<span class="office-pl-routes-caption">'+
          '<span class="office-operation-icon" aria-hidden="true">'+officeMenuIcon('plRoutes')+'</span>'+
          '<span>Trasy</span></span>'+
        '<svg class="office-fr-warehouse-chevron" width="16" height="16" viewBox="0 0 24 24" '+
          'fill="none" stroke="currentColor" stroke-width="2.25" '+
          'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
          '<path d="m6 9 6 6 6-6"/></svg></button>'+
      '<div id="officePlRoutesEntries" class="office-pl-routes-entries'+(open?'':' hidden')+'">'+
      tabs.map(tab=>
        '<button type="button" class="subnav-btn office-pl-routes-tab" '+
          'data-pl-routes-tab="'+tab.id+'">'+
          '<span class="office-pl-routes-tab-icon" aria-hidden="true">'+officeMenuIcon(tab.icon)+'</span>'+
          '<span>'+escapeHtml(tab.label)+'</span></button>'
      ).join('')+'</div></div>';
  };
  const permittedOperations=country=>OFFICE_MARKET_OPERATIONS.filter(op=>{
    // In Poland, NOK is already a stock tab rather than a sidebar operation.
    if(country==='PL'&&op.view==='nok')return false;
    // Vehicle stock has its own country-level menu in both markets.
    if(op.view==='vehicles')return false;
    const feature={pz:'pz',wz:'wz',nok:'stocks',inventories:'inventory',
      vehicles:'stocks',labels:'labels'}[op.view];
    return state.user?.features?.[feature]!==false;
  });
  const marketOperations=country=>'<div class="office-market-operations">'+
    '<div class="office-market-operations-label">OPERACJE</div>'+
    permittedOperations(country).map(op=>
      '<button type="button" class="subnav-btn office-operation-link" '+
      'data-market-view="'+country+'" data-view="'+escapeHtml(op.view)+'">'+
      '<span class="office-operation-icon" aria-hidden="true">'+(officeMenuIcon(op.view)||escapeHtml(op.icon))+'</span>'+
      escapeHtml(op.label)+'</button>'
    ).join('')+'</div>';
  // French operational menu is scoped to one warehouse, never to the whole country.
  const frenchWarehouse=(label,key,realId='',expandable=true,menuLabel=label)=>{
    if(!expandable)return realId
      ?'<button type="button" class="subnav-btn" data-warehouse="'+escapeHtml(realId)+'">'+escapeHtml(label)+'</button>'
      :'<button type="button" class="subnav-btn office-preview-link" '+
        'data-preview-warehouse="'+escapeHtml(key)+'">'+escapeHtml(label)+'</button>';
    const open=state.frExpanded===key;
    const stockButton=state.user?.features?.stocks===false?'':(
      '<button type="button" class="subnav-btn office-operation-link office-fr-operation office-fr-stock-link" '+
        'data-fr-stock="'+escapeHtml(key)+'" data-fr-real-id="'+escapeHtml(realId)+'" '+
        'data-fr-warehouse-name="'+escapeHtml(label)+'">'+
        '<span class="office-operation-icon" aria-hidden="true">'+officeMenuIcon('stocks')+'</span>'+
        'Stany magazynowe</button>');
    // Box Toulouse and Box Paryż need only stock, movements and inventories.
    // Label printing remains available elsewhere (including the PL menus).
    const isBox=key==='toulouse'||key==='paris'||String(realId).startsWith('FR-BOX-');
    const warehouseOperations=permittedOperations('FR').filter(op=>
      !(isBox&&['pz','wz','labels'].includes(op.view))&&
      !(['belleville','toulouse','paris'].includes(key)&&op.view==='nok')
    );
    // Only the two self-storage BOX menus replace separate PZ/WZ with one view.
    // Polish menus and other French warehouses are deliberately unchanged.
    if(isBox&&(state.user?.features?.pz!==false||state.user?.features?.wz!==false))
      warehouseOperations.unshift({view:'frMovements',label:'Ruchy magazynowe',icon:'⇄'});
    const operationButton=op=>
      '<button type="button" class="subnav-btn office-operation-link office-fr-operation" '+
        'data-fr-operation="'+escapeHtml(key)+'" data-fr-real-id="'+escapeHtml(realId)+'" '+
        'data-fr-warehouse-name="'+escapeHtml(label)+'" data-view="'+escapeHtml(op.view)+'">'+
        '<span class="office-operation-icon" aria-hidden="true">'+(officeMenuIcon(op.view)||escapeHtml(op.icon))+'</span>'+
        escapeHtml(key==='belleville'&&op.view==='labels'?'Druk etykiet':op.label)+'</button>';
    const mainOperations=key==='belleville'
      ?warehouseOperations.filter(op=>op.view!=='labels')
      :warehouseOperations;
    const children=stockButton+mainOperations.map(operationButton).join('')+
      (key==='belleville'
        ?'<button type="button" class="subnav-btn office-operation-link office-fr-operation" '+
          'data-belleville-service="1" data-fr-warehouse-name="'+escapeHtml(label)+'">'+
          '<span class="office-operation-icon" aria-hidden="true">'+BELLEVILLE_SERVICE.icon+'</span>'+
          BELLEVILLE_SERVICE.name+'</button>'+
          '<button type="button" class="subnav-btn office-operation-link office-fr-operation" '+
          'data-belleville-orders="1" data-fr-warehouse-name="'+escapeHtml(label)+'">'+
          '<span class="office-operation-icon" aria-hidden="true">'+BELLEVILLE_ORDER_LIST.icon+'</span>'+
          BELLEVILLE_ORDER_LIST.name+'</button>'+
          warehouseOperations.filter(op=>op.view==='labels').map(operationButton).join('')+
          '<button type="button" class="subnav-btn office-operation-link office-fr-operation" data-belleville-carriers="1">'+
          '<span class="office-operation-icon" aria-hidden="true">▣</span>Przewoźnicy</button>'
        :'');
    return '<div class="office-fr-warehouse">'+
      '<button type="button" class="subnav-btn office-fr-warehouse-toggle" '+
        'data-fr-warehouse-toggle="'+escapeHtml(key)+'" '+
        'data-fr-real-id="'+escapeHtml(realId)+'" '+
        'data-fr-warehouse-name="'+escapeHtml(label)+'" '+
        'aria-expanded="'+String(open)+'" aria-controls="fr-ops-'+escapeHtml(key)+'">'+
        '<span>'+escapeHtml(menuLabel)+'</span>'+
        '<svg class="office-fr-warehouse-chevron" width="16" height="16" viewBox="0 0 24 24" '+
          'fill="none" stroke="currentColor" stroke-width="2.25" '+
          'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
          '<path d="m6 9 6 6 6-6"/></svg>'+
      '</button>'+
      '<div id="fr-ops-'+escapeHtml(key)+'" class="office-fr-warehouse-operations'+(open?'':' hidden')+'">'+
        children+'</div></div>';
  };
  const boxesMenu=items=>{
    if(!items.length)return '';
    return '<div class="office-boxes-group">'+
      '<button type="button" class="subnav-btn office-fr-warehouse-toggle office-boxes-toggle" '+
        'data-boxes-toggle="1" aria-expanded="'+String(state.boxesExpanded)+'" aria-controls="officeBoxesEntries">'+
        '<span>Boxy</span><svg class="office-fr-warehouse-chevron" width="16" height="16" '+
          'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" '+
          'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
          '<path d="m6 9 6 6 6-6"/></svg></button>'+
      '<div id="officeBoxesEntries" class="office-boxes-entries'+(state.boxesExpanded?'':' hidden')+'">'+
        items.join('')+'</div></div>';
  };
  const bovisMenu=items=>{
    if(!items.length)return '';
    return '<div class="office-bovis-group">'+
      '<button type="button" class="subnav-btn office-fr-warehouse-toggle office-bovis-toggle" '+
        'data-bovis-toggle="1" aria-expanded="'+String(state.bovisExpanded)+'" '+
        'aria-controls="officeBovisEntries">'+
        '<span>Bovis</span><svg class="office-fr-warehouse-chevron" width="16" height="16" '+
          'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" '+
          'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
          '<path d="m6 9 6 6 6-6"/></svg>'+
      '</button>'+
      '<div id="officeBovisEntries" class="office-bovis-entries'+(state.bovisExpanded?'':' hidden')+'">'+
        items.join('')+'</div></div>';
  };
  const group=(country,items,showAggregate=false,showOperations=true)=>{
    const expanded=Boolean(state.warehouseMenus[country]);
    return '<div class="office-market-group">'+
      '<button type="button" class="office-market-toggle" data-market-toggle="'+country+'" '+
      'aria-expanded="'+String(expanded)+'" aria-controls="officeMarket'+country+'">'+
      '<span class="office-market-flag office-market-flag-'+country.toLowerCase()+'" aria-hidden="true"></span>'+
      '<span class="office-market-name">'+(country==='PL'?'POLSKA':'FRANCJA')+'</span>'+
      '<svg class="office-market-chevron" width="18" height="18" viewBox="0 0 24 24" '+
      'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '+
      'stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>'+
      '<div id="officeMarket'+country+'" class="office-market-list'+(expanded?'':' hidden')+'">'+
      (country==='PL'?routesButton():'')+
      items+
      (showAggregate?aggregateButton()+vehicleButton('FR'):'')+
      (showOperations?marketOperations(country):'')+
      (country==='FR'&&canPreviewFrance?'<button type="button" class="subnav-btn office-operation-link office-daily-report-link" data-view="frDailyMovements"><span class="office-operation-icon" aria-hidden="true">'+officeMenuIcon('inventories')+'</span><span>Ruchy magazynowe dziś</span></button>':'')+
      (country==='PL'&&pl.length?'<div class="office-pl-country-actions">'+vehicleButton('PL')+'</div>':'')+'</div></div>';
  };
  // Do not reveal the Poland section to FR-only users. The server already
  // filtered state.warehouses by live per-user market settings.
  const plSection=state.user?.markets?.PL?group('PL',pl.map(renderPolishWarehouse).join(''),false,false):'';

  const frItems=[],boxItems=[],bovisItems=[];
  const pushFrench=(label,key,realId='')=>{
    if(isBovisWarehouse(label)){
      const city=label.replace(/^Bovis\s+/i,'');
      const item=realId
        ?'<button type="button" class="subnav-btn" data-warehouse="'+escapeHtml(realId)+'">'+escapeHtml(city)+'</button>'
        :'<button type="button" class="subnav-btn office-preview-link" '+
          'data-preview-warehouse="'+escapeHtml(key)+'">'+escapeHtml(city)+'</button>';
      bovisItems.push(item);
    }else if(key==='toulouse'||key==='paris'){
      boxItems.push(frenchWarehouse(label,key,realId,true,key==='toulouse'?'Tuluza':'Paryż'));
    }else frItems.push(frenchWarehouse(label,key,realId,true));
  };
  if(canPreviewFrance){
    const used=new Set();
    for(const location of FR_LAYOUT_WAREHOUSES){
      const archived=state.archivedFrenchWarehouses.some(w=>matchesFrenchWarehouse(w,location));
      if(archived)continue;
      const real=fr.find(w=>matchesFrenchWarehouse(w,location));
      if(real)used.add(real.id);
      pushFrench(location.name,location.key,real?.id||'');
    }
    for(const warehouse of fr.filter(w=>!used.has(w.id))){
      pushFrench(warehouse.name,'real-'+warehouse.id,warehouse.id);
    }
  }else{
    for(const warehouse of fr){
      const location=FR_LAYOUT_WAREHOUSES.find(item=>matchesFrenchWarehouse(warehouse,item));
      pushFrench(location?.name||warehouse.name,location?.key||'real-'+warehouse.id,
        warehouse.id);
    }
  }
  if(!canPreviewFrance&&canPreviewBovis()){
    for(const location of FR_LAYOUT_WAREHOUSES.filter(x=>x.key.startsWith('bovis-'))){
      if(fr.some(w=>matchesFrenchWarehouse(w,location))||state.archivedFrenchWarehouses.some(w=>matchesFrenchWarehouse(w,location)))continue;
      pushFrench(location.name,location.key);
    }
  }
  if(boxItems.length)frItems.push(boxesMenu(boxItems));
  if(bovisItems.length)frItems.push(bovisMenu(bovisItems));
  const hasFrance=Boolean(state.user?.markets?.FR);
  $('warehouseMenu').innerHTML=plSection+
    (hasFrance?group('FR',frItems.join(''),canPreviewFrance||frItems.length>0,false):'');
  for(const el of document.querySelectorAll('#sidebar [data-warehouse],#sidebar [data-preview-warehouse],#sidebar [data-fr-warehouse-toggle],#sidebar [data-fr-stock],#sidebar [data-fr-operation],#sidebar [data-belleville-service],#sidebar [data-belleville-orders],#sidebar [data-belleville-carriers],#sidebar [data-market-vehicles],#sidebar [data-view],#sidebar [data-pl-warehouse],#sidebar [data-aggregate-market],#sidebar [data-bovis-toggle],#sidebar [data-pl-warehouse-toggle],#sidebar [data-pl-routes-toggle],#sidebar [data-pl-routes-tab]')){
    const isReal=state.view==='stocks'&&!state.preview&&el.dataset.warehouse===state.warehouse;
    const isPreview=Boolean(state.preview)&&(
      el.dataset.previewWarehouse===state.preview?.key&&state.preview?.type==='warehouse'||
      el.dataset.frModule===state.preview?.key&&state.preview?.type==='module');
    const isAggregate=state.view==='aggregate'&&el.dataset.aggregateMarket==='FR';
     const isPolishScoped=Boolean(el.dataset.plWarehouse)&&!state.preview&&
      el.dataset.plWarehouse===state.warehouse&&state.view===el.dataset.view;
    const isMarketView=el.dataset.marketView==='PL'
      ?!state.preview&&state.view===el.dataset.view&&state.view!=='preview'&&
        realWarehouse(state.warehouse)?.country_code==='PL'
      :el.dataset.marketView==='FR'
        ?state.view==='preview'&&state.preview?.type==='operation'&&
          state.preview?.key===el.dataset.view
        :false;
    // Generic view matching must not mark another warehouse's submenu active.
    const isView=!el.dataset.marketView&&!el.dataset.frOperation&&
      !el.dataset.plWarehouse&&state.view!=='preview'&&el.dataset.view===state.view;
    const isFrStock=Boolean(el.dataset.frStock)&&state.view==='stocks'&&(
      state.preview?.type==='warehouse'
        ?state.preview.key===el.dataset.frStock
        :!state.preview&&el.dataset.frRealId===state.warehouse);
    const isFrWarehouseExpanded=Boolean(el.dataset.frWarehouseToggle)&&
      state.frExpanded===el.dataset.frWarehouseToggle;
    const isFrOperation=Boolean(el.dataset.frOperation)&&(
      (state.view==='frMovements'&&state.preview?.type==='fr-box-movements'&&
        el.dataset.view==='frMovements'&&el.dataset.frOperation===state.preview.warehouseKey)||
      (state.preview?.type==='operation'&&
        state.preview.warehouseKey===el.dataset.frOperation&&
        state.preview.key===el.dataset.view)||
      (!state.preview&&state.view===el.dataset.view&&
        el.dataset.frRealId===state.warehouse&&
        realWarehouse(state.warehouse)?.country_code==='FR')
    );
    const isService=Boolean(el.dataset.bellevilleService)&&
      state.preview?.type==='module'&&state.preview?.key===BELLEVILLE_SERVICE.key&&
      state.preview?.warehouseKey==='belleville';
    const isCarriers=Boolean(el.dataset.bellevilleCarriers)&&isBellevilleCarriers();
    const isOrderList=Boolean(el.dataset.bellevilleOrders)&&
      state.preview?.type==='module'&&state.preview?.key===BELLEVILLE_ORDER_LIST.key&&
      state.preview?.warehouseKey==='belleville';
    const isMarketVehicles=el.dataset.marketVehicles==='FR'
      ?state.preview?.type==='operation'&&state.preview?.key==='vehicles'&&
        !state.preview?.warehouseKey
      :el.dataset.marketVehicles==='PL'
        ?!state.preview&&state.view==='vehicles'&&
          realWarehouse(state.warehouse)?.country_code==='PL':false;
     const isPlRoutesTab=el.hasAttribute('data-pl-routes-tab')&&
      state.view==='plRoutes'&&el.dataset.plRoutesTab===state.plRoutesTab;
    el.classList.toggle('active',Boolean(isReal||isPreview||isAggregate||isMarketView||isView||isFrStock||isFrOperation||isService||isOrderList||isCarriers||isMarketVehicles||isPolishScoped||isPlRoutesTab));
    if(el.dataset.frWarehouseToggle)el.classList.toggle('is-expanded',isFrWarehouseExpanded);
  }
  // Parent section shows an understated white selection while its active child
  // keeps the usual red accent. Use DOM ancestry so PL, FR and Bovis stay in sync.
  for(const group of document.querySelectorAll(
    '#sidebar .office-pl-routes-group, #sidebar .office-pl-warehouse-group, '+
    '#sidebar .office-fr-warehouse, #sidebar .office-bovis-group, #sidebar .office-boxes-group')){
    const parent=group.querySelector(':scope > button');
    if(!parent)continue;
    const activeChild=Array.from(group.querySelectorAll('.subnav-btn.active'))
      .some(child=>child!==parent);
    const sectionPage=(parent.hasAttribute('data-pl-routes-toggle')&&
      state.view==='plRoutes')||
      (parent.hasAttribute('data-bovis-toggle')&&state.view==='bovisOverview');
    parent.classList.toggle('active-parent',activeChild||sectionPage);
  }
}
function showOfficePreview(type,key,label,warehouseContext=null){
  if(type==='warehouse'&&String(key).startsWith('bovis-')&&!canPreviewBovis())return;
  resetInlinePart();
  if(type==='operation'&&warehouseContext?.warehouseKey==='belleville'&&['pz','wz'].includes(key))window.GPBSBellevilleDocsDemo?.resetSort();
  if(type==='warehouse'){
    // Unconnected French warehouses use exactly the same stock layout as Tychy.
    // No D1 request or invented stock quantities are made for a layout-only entry.
    ++state.requestId;
    state.bovisParisProcess=null;
    state.view='stocks';state.preview={type,key,label};
    state.stockTab=(frenchStockKind('',state.preview)==='bovis'||key==='belleville')?'modules':'parts';
    state.bellevilleModuleStatus='ok';
    belleSerialOpenGroups.clear();
    state.moduleCategory='all';state.search='';state.focusDocument=null;
    $('sidebar').classList.remove('open');
    $('officePreview').classList.add('hidden');
    $('pageActions').classList.remove('hidden');
    setHead('Stany magazynowe','', '');
    $('warehouseCrumb').textContent=label.replace(/^magazyn\s+/i,'').toLocaleUpperCase('pl');
    
    renderMenu();
    render();
    return;
  }
  // French operations and modules share the real Office window layout.
  // Until their data sources are connected, render empty content without warehouse API calls.
  ++state.requestId;
  state.view=type==='operation'?key:'preview';
  state.preview={type,key,label,...(warehouseContext||{})};
  if(key==='vehicles'){state.vehicleTab='detail';state.frVehicleCrew=null;state.frVehicleData=null;state.frVehicleDetailView='stock';state.frCrewWarehouseFilter='all';state.frVehicleHistorySearch='';}
  state.stockTab='parts';state.moduleCategory='all';state.search='';
  state.focusDocument=null;state.expanded=null;
  $('sidebar').classList.remove('open');
  $('officePreview').classList.add('hidden');
  $('pageActions').classList.remove('hidden');
  setHead(label,'','');
  if(warehouseContext?.warehouseName){
    $('warehouseCrumb').textContent=warehouseContext.warehouseName.toLocaleUpperCase('pl');
    $('warehouseCrumb').classList.remove('hidden');
  }
  
  renderMenu();
  render();
}
// Replace the source below with real warehouse and machine parameters only after
// the preview is approved. The display functions are independent of the source.
function bovisOverviewModel(source=BOVIS_OVERVIEW_PREVIEW){
  const types=MODULE_GROUPS.flatMap(group=>group.types.map(type=>({
    key:group.id+':'+type,group:group.name,type
  })));
  const m2=source.squareMetersPerMachine;
  const warehouses=source.warehouses.map(warehouse=>{
    const machines=types.reduce((sum,type)=>sum+Number(warehouse.stock[type.key]||0),0);
    const occupied=machines*m2;
    const free=Math.max(0,warehouse.area-occupied);
    return {...warehouse,machines,occupied,free,
      usedPercent:warehouse.area>0?occupied/warehouse.area*100:0};
  });
  const totals=warehouses.reduce((acc,w)=>({
    machines:acc.machines+w.machines,
    area:acc.area+w.area,
    occupied:acc.occupied+w.occupied,
    free:acc.free+w.free
  }),{machines:0,area:0,occupied:0,free:0});
  const counts=types.map(type=>({...type,
    counts:warehouses.map(w=>Number(w.stock[type.key]||0)),
    total:warehouses.reduce((sum,w)=>sum+Number(w.stock[type.key]||0),0)
  }));
  return {warehouses,totals,counts,m2};
}
function drawBovisOverview(){
  const {warehouses,totals,counts}=bovisOverviewModel();
  const fmt=n=>new Intl.NumberFormat('pl-PL',{maximumFractionDigits:1}).format(n);
  const percent=n=>fmt(Math.round(n))+'%';
  const percentPair=n=>{
    const used=Math.round(n);
    return '<span class="bovis-used-pct">'+used+'%</span>'+
      '<span class="bovis-pct-divider"> / </span>'+
      '<span class="bovis-free-pct">'+(100-used)+'%</span>';
  };
  const totalUsed=totals.area?totals.occupied/totals.area*100:0;
  // Warehouse names are columns, and the five measures are the rows.
  // Percentages are derived from actual group totals, never added together.
  const warehouseMetrics=[
    {name:'Maszyny',values:warehouses.map(w=>w.machines),total:totals.machines},
    {name:'Powierzchnia m²',values:warehouses.map(w=>w.area),total:totals.area},
    {name:'Zajęte m²',values:warehouses.map(w=>w.occupied),total:totals.occupied},
    {name:'Wolne m²',values:warehouses.map(w=>w.free),total:totals.free},
    {name:'Zajęte / wolne',values:warehouses.map(w=>w.usedPercent),total:totalUsed,percent:true}
  ];
  const warehouseRows=warehouseMetrics.map(metric=>'<tr>'+
    '<th scope="row">'+escapeHtml(metric.name)+'</th>'+
    metric.values.map(value=>'<td class="bovis-number'+(metric.percent?' bovis-percent-cell':'')+'">'+
      (metric.percent?percentPair(value):fmt(value))+'</td>').join('')+
    '<td class="bovis-number bovis-sum'+(metric.percent?' bovis-percent-cell':'')+'">'+
      (metric.percent?percentPair(metric.total):fmt(metric.total))+'</td></tr>').join('');
  const machineRows=counts.map(item=>'<tr>'+
    '<td class="bovis-type-group">'+escapeHtml(item.group)+'</td>'+
    '<th scope="row" title="'+escapeHtml(item.type)+'">'+escapeHtml(item.type)+'</th>'+
    item.counts.map(count=>'<td class="bovis-number'+(count?'':' is-zero')+'">'+fmt(count)+'</td>').join('')+
    '<td class="bovis-number bovis-sum">'+fmt(item.total)+'</td></tr>').join('');
  const areaBars=warehouses.map(w=>{
    const used=Math.round(w.usedPercent),free=100-used;
    const level=w.usedPercent>=85?'high':w.usedPercent>=60?'medium':'low';
    const description=w.name+': zajęte '+used+'%, wolne '+free+'% · '+fmt(w.occupied)+' / '+fmt(w.area)+' m²';
    return '<div class="bovis-chart-column bovis-util-'+level+'">'+
      '<span class="bovis-chart-name" title="'+escapeHtml(w.name)+'">'+escapeHtml(w.name)+'</span>'+
      '<small class="bovis-chart-area">'+fmt(w.area)+' m²</small>'+
      '<strong class="bovis-chart-reading">'+used+'<small>%</small></strong>'+
      '<div class="bovis-chart-track" role="img" title="'+escapeHtml(description)+'" aria-label="'+escapeHtml(description)+'">'+
        '<span class="bovis-chart-used" style="height:'+
          Math.min(100,Math.max(0,w.usedPercent))+'%"></span>'+
      '</div><div class="bovis-chart-percentages">'+
        '<span class="bovis-chart-area-used">'+fmt(w.occupied)+' m²</span>'+
        '<span class="bovis-free-pct">'+free+'% wol.</span>'+
      '</div></div>';
  }).join('');
  $('officeBovisDashboard').innerHTML=
    '<div class="bovis-tables-grid">'+
    '<div class="bovis-capacity-column">'+
    '<section class="bovis-section" aria-labelledby="bovisWarehouseHead">'+
      '<div class="bovis-section-heading"><h2 id="bovisWarehouseHead">Magazyny Bovis</h2></div>'+
      '<div class="bovis-table-scroll"><table class="bovis-table bovis-warehouses-table">'+
      '<thead><tr><th scope="col">Dane</th>'+
      warehouses.map(w=>'<th scope="col">'+escapeHtml(w.name)+'</th>').join('')+
      '<th scope="col">SUMA</th></tr></thead>'+
      '<tbody>'+warehouseRows+'</tbody></table></div></section>'+
    '<section class="bovis-section bovis-capacity-chart" aria-labelledby="bovisUseHead">'+
      '<div class="bovis-section-heading"><h2 id="bovisUseHead">Wykorzystanie powierzchni</h2>'+
        '<span>Zajęta / wolna</span></div>'+
      '<div class="bovis-chart-list">'+areaBars+'</div>'+
      '<div class="bovis-chart-legend" aria-label="Poziomy wykorzystania powierzchni">'+
        '<span class="bovis-legend-entry"><i class="bovis-legend-dot bovis-legend-low"></i> poniżej 60%</span>'+
        '<span class="bovis-legend-entry"><i class="bovis-legend-dot bovis-legend-medium"></i> 60–84%</span>'+
        '<span class="bovis-legend-entry"><i class="bovis-legend-dot bovis-legend-high"></i> od 85%</span>'+
        '<span class="bovis-legend-entry"><i class="bovis-legend-dot bovis-legend-free"></i> Wolna</span></div>'+
    '</section></div>'+
    '<section class="bovis-section" aria-labelledby="bovisTypesHead">'+
      '<div class="bovis-section-heading"><h2 id="bovisTypesHead">Maszyny według typu</h2></div>'+
      '<div class="bovis-machine-scroll"><table class="bovis-table bovis-machines-table">'+
      '<thead><tr><th scope="col">Grupa</th><th scope="col">Typ</th>'+
      warehouses.map(w=>'<th scope="col">'+escapeHtml(w.name)+'</th>').join('')+
      '<th scope="col">SUMA</th></tr></thead><tbody>'+machineRows+
      '<tr class="bovis-total-row"><th scope="row" colspan="2">ŁĄCZNIE</th>'+
      warehouses.map(w=>'<td class="bovis-number">'+fmt(w.machines)+'</td>').join('')+
      '<td class="bovis-number">'+fmt(totals.machines)+'</td></tr>'+
      '</tbody></table></div></section></div>';
}
function showBovisOverview(){
  if(!canPreviewBovis()&&!state.warehouses.some(w=>w.country_code==='FR'&&isBovisWarehouse(w.name)))return;
  // Click of Bovis opens this layout only. No server requests or state changes.
  ++state.requestId;
  state.view='bovisOverview';
  state.preview={type:'bovis-overview'};
  state.frExpanded=null;
  state.warehouseMenus.FR=true;
  state.search='';
  state.expanded=null;
  state.focusDocument=null;
  $('sidebar').classList.remove('open');
  $('officePreview').classList.add('hidden');
  $('pageActions').classList.remove('hidden');
  setHead('Bovis – Zestawienie zbiorcze','GPBS STORAGE / FRANCJA','');
  $('warehouseCrumb').classList.add('hidden');
  
  renderMenu();
  render();
}
function showFrBoxMovements(key,realId,warehouseName){
  if(key!=='toulouse'&&key!=='paris')return;
  const expectedId=key==='toulouse'?'FR-TOULOUSE':'FR-PARIS';
  const real=realId===expectedId&&realWarehouse(realId)?.country_code==='FR';
  const label=warehouseName||(key==='toulouse'?'Box Toulouse':'Box Paryż');
  ++state.requestId;
  state.view='frMovements';
  state.preview={type:'fr-box-movements',warehouseKey:key,warehouseName:label};
  if(real)state.warehouse=realId;
  state.frExpanded=key;
  state.boxesExpanded=true;
  state.frBoxVisits=null;
  state.bovisExpanded=false;
  state.warehouseMenus.FR=true;
  state.search='';
  state.expanded=null;
  state.frMovementCrew=null;
  state.frCrewWarehouseFilter='all';
  state.frCrewMatrixScroll=0;
  state.focusDocument=null;
  $('sidebar').classList.remove('open');
  $('officePreview').classList.add('hidden');
  $('pageActions').classList.remove('hidden');
  setHead('Ruchy magazynowe','GPBS STORAGE / FRANCJA',
    'Wizyty ekip w magazynie: pobrania i zwroty w jednym zestawieniu.');
  $('warehouseCrumb').textContent=label.toLocaleUpperCase('pl');
  $('warehouseCrumb').classList.remove('hidden');
  
  renderMenu();
  render();
}
function syncAggregateTabControls(){
  updateOfficeNoteIndicator();
  const active=state.view==='aggregate';
  const modules=active&&state.aggregateTab==='modules';
  $('aggregateTabs').classList.toggle('hidden',!active);
  if(!active)return;
  $('aggregateTabs').querySelectorAll('[data-aggregate-tab]').forEach(button=>{
    const selected=button.dataset.aggregateTab===state.aggregateTab;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-selected',String(selected));
  });
  $('search').placeholder=modules?'Szukaj typu modułu...':'Szukaj po SAP lub nazwie części';
  $('sort').classList.toggle('hidden',modules);
  $('receiptToolbarInfo').querySelector('span').textContent=modules
    ?'Typy modułów według magazynu: OK / NOK.'
    :'Porównanie stanów części pomiędzy magazynami.';
}
function setHead(title,kicker,desc){
  state.belStockModulesReady=false;
  // Clear the old table before applying the next view's CSS classes.
  if(belTestScreen())setLoading();
  clearBellevilleTestNotices();
  $('app').classList.remove('view-home','view-pl-home');
  $('officeHome').classList.add('hidden');
  $('officeFranceHome').classList.add('hidden');
  $('officePolandHome').classList.add('hidden');
  $('officePageHead').classList.toggle('hidden',state.view==='plRoutes');
  $('pageTitle').textContent=title;$('pageKicker').textContent=kicker;$('pageDesc').textContent=desc;
  $('crumb').textContent=title;
  $('newPart').classList.toggle('hidden',!partCreationTarget());
  $('stockTabs').classList.toggle('hidden',state.view!=='stocks');
  const polishStocks=state.view==='stocks'&&!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL';
  $('modulesTab').dataset.stockTab=polishStocks?'nok':'modules';
  $('modulesTab').textContent=polishStocks?'CZĘŚCI NIEKOMPLETNE':'MODUŁY';
  // The visual order is reversed only in Bovis Paryż during layout review.
  $('app').classList.toggle('view-bovis-paris',isBovisParisStock());
  $('app').classList.toggle('view-bovis-layout',isBovisStock());
  $('bovisParisDemoNotice').classList.toggle('hidden',
    !(isBovisParisStock()||state.view==='bovisOverview'));
  for(const id of ['bovisParisPzTab','bovisParisWzTab'])$(id).classList.toggle('hidden',!isBovisStock());
  // Boxes have no machines: show only Części, without an inactive Moduły tab.
  const boxStocks=state.view==='stocks'&&
    frenchStockKind(state.warehouse,state.preview)==='box';
  $('modulesTab').classList.toggle('hidden',boxStocks);
  const frEmpty=state.preview?.type==='operation'||state.preview?.type==='module';
  const workingLabels=state.view==='labels'&&!frEmpty;
  const isBovisOverview=state.view==='bovisOverview';
  const isPlRoutes=state.view==='plRoutes';
  $('app').classList.toggle('view-pl-routes',isPlRoutes);
  $('app').classList.toggle('view-pl-routes-list',isPlRoutes&&state.plRoutesTab==='list');
  $('plRoutesTopDescription').classList.toggle('hidden',!isPlRoutes);
  $('plRoutesTopActions').classList.toggle('hidden',
    !isPlRoutes||state.plRoutesTab!=='balance');
  $('officePlRoutesView').classList.toggle('hidden',!isPlRoutes);
  if(isPlRoutes){
    const detail={
      list:'Aktualne trasy montażowe, wprowadzane przez biuro.',
      balance:'Bilans wszystkich tras i stanów magazynu Tychy.',
      history:'Historia tras zakończonych, pogrupowana według tygodni.'
    };
    $('officePlRoutesMessage').textContent=detail[state.plRoutesTab]||detail.list;
    if(typeof window.renderPlRoutesList==='function')window.renderPlRoutesList();
  }
  $('pageActions').classList.toggle('hidden',isPlRoutes);
  $('officeLabelsView').classList.toggle('hidden',!workingLabels);
  $('officeBovisDashboard').classList.toggle('hidden',!isBovisOverview);
  $('officeTableCard').classList.toggle('hidden',workingLabels||isBovisOverview||isPlRoutes);
  $('bovisTopDescription').classList.toggle('hidden',!isBovisOverview);
  syncStockTabUI();
  $('sort').classList.toggle('hidden',!['stocks','aggregate'].includes(state.view));
  $('export').classList.toggle('hidden',state.view==='frMovements'||isBellevilleOrderDemo()||isBellevilleLabelsDemo());
  $('belServiceVisitCount').classList.toggle('hidden',!isBellevilleTeamSupplyDemo());
  if(isBellevilleTeamSupplyDemo()){
    belSupplyLoaded=false;$('belServiceVisitCount').textContent='Wizyty: —';
    $('export').disabled=true;$('export').title='Eksport wizyt do CSV (Excel)';
  }
  $('search').closest('.search-wrap').classList.toggle('hidden',state.view==='vehicles'||isBellevilleLabelsDemo());
  $('search').placeholder=state.view==='frMovements'?'Szukaj: ekipa, data, rejestracja, część...':state.view==='stocks'||state.view==='aggregate'||state.view==='vehicles'||state.view==='nok'?'Szukaj po SAP lub nazwie części':state.view==='inventories'?'Szukaj inwentaryzacji...':'Szukaj: SAP, nazwa, dostawca, pracownik...';
  if(isBellevilleDemoDocuments()){belDocsLoaded=false;$('search').placeholder='Szukaj: dokument, trasa, S/N, przewoźnik, część...';}
  if(isBellevilleTeamSupplyDemo())$('search').placeholder='Szukaj: numer, ekipa, SAP lub nazwa części...';
  $('search').closest('.search-wrap').classList.toggle('bel-order-search',isBellevilleOrderDemo());
  if(isBellevilleOrderDemo())$('search').placeholder='Szukaj po SAP, nazwie lub statusie';
  $('search').value=state.search;$('sort').textContent=state.sortReverse?'Nazwa Z–A':'Nazwa A–Z';
  const name=realWarehouse(state.warehouse)?.name||'Magazyn';
  const stockView=state.view==='stocks';
  const documentsView=state.view==='pz'||state.view==='wz';
  const vehicleView=state.view==='vehicles';
  const aggregateView=state.view==='aggregate';
  syncAggregateTabControls();
  const inventoriesView=state.view==='inventories';
  const compactView=documentsView||vehicleView||aggregateView||inventoriesView||
    state.view==='nok'||state.view==='frMovements'||frEmpty;
  $('app').classList.toggle('view-stocks',stockView);
  $('app').classList.toggle('view-receipts',compactView);
  $('app').classList.toggle('view-fr-movements',state.view==='frMovements');
  syncFrCrewToolbar();
  $('app').classList.toggle('view-vehicles',vehicleView);
  $('app').classList.toggle('view-aggregate',aggregateView);
  $('app').classList.toggle('view-bovis-overview',isBovisOverview);
  $('app').classList.toggle('view-labels',workingLabels);
  $('app').classList.toggle('view-fr-empty',frEmpty);
  $('vehicleTopContext').classList.toggle('hidden',!vehicleView);
  // Show this warning only where fictional fleet data are rendered.
  const fictionalFleet=OFFICE_VEHICLE_DEMO_ENABLED&&vehicleView&&!state.preview&&
    realWarehouse(state.warehouse)?.country_code==='PL';
  $('vehicleDemoBanner').classList.toggle('hidden',!fictionalFleet);
  $('vehicleTopExportHost').classList.toggle('hidden',!vehicleView&&!isBovisOverview);
  $('officeTableCard').querySelector('.table-toolbar').classList.toggle('hidden',state.view==='frDailyMovements'||vehicleView||isBellevilleCarriers()||isBellevilleLabelsDemo());
  if(vehicleView)$('vehicleTopExportHost').append($('export'));
  else $('tableToolbarTools').append($('export'));
  $('receiptToolbarInfo').classList.toggle('hidden',!compactView||vehicleView);
  // Keep the toolbar compact when no action buttons are hosted here.
  $('receiptToolbarActions').classList.toggle('hidden',
    !compactView||!$('receiptToolbarActions').childElementCount);
  $('bellevilleDocCommentLegend').classList.toggle('hidden',!isBellevilleDemoDocuments());
  // The fleet scroll track is useful only when a real crew-stock table exists.
  // Do not show an empty horizontal strip above the no-data message.
  $('vehicleTopScroll').classList.add('hidden');
  if(compactView){
    $('receiptToolbarInfo').querySelector('strong').textContent=state.preview?.type==='module'
      ?state.preview.label:state.view==='frMovements'?'Ruchy magazynowe':aggregateView?'Zestawienie zbiorcze':vehicleView?'Stany samochodowe':
      inventoriesView?'Inwentaryzacje':state.view==='labels'?'Drukowanie etykiet':
      state.view==='nok'?'Części niekompletne / uszkodzone':state.view==='pz'?'Przyjęcia':'Wydania';
    $('receiptToolbarInfo').querySelector('span').textContent=isBellevilleTeamSupplyDemo()
      ?'Przykładowa wizyta: przyjęcia i wydania części w jednym dokumencie.'
      :isBellevilleOrderDemo()?'Aktualne stany części i indywidualne minima.'
      :isBellevilleLabelsDemo()?'Etykiety modułów NOK oraz części.'
      :state.preview?.type==='module'?'':state.view==='frMovements'?'Wizyty ekip — pobrania i zwroty razem.'
      :state.view==='labels'?'Lista części i etykiet.'
      :aggregateView?'Porównanie stanów części pomiędzy magazynami.'
      :vehicleView?'Ewidencja części na samochodach serwisowych.'
      :inventoriesView?'Historia inwentaryzacji i bilanse.'
      :state.view==='nok'?'Oddzielna ewidencja NOK — nie powiększa stanu pełnowartościowego.'
      :state.view==='pz'?'Historia przyjęć i dostaw magazynowych.':'Historia wydań magazynowych.';
  }
  // One manual synchronization control is permanently placed in the sidebar.
  // Changing views must never move it back into a page toolbar.
  const frBoxDocuments=!state.preview&&documentsView&&
    ['FR-TOULOUSE','FR-PARIS'].includes(state.warehouse);
  $('warehouseCrumb').classList.toggle('hidden',!stockView&&!frBoxDocuments&&
    !Boolean(state.preview?.warehouseName));
  $('warehouseCrumb').textContent=name.replace(/^magazyn\s+/i,'').toLocaleUpperCase('pl');
  $('tableCaption').classList.toggle('hidden',!stockView);
  if(stockView){$('pageKicker').textContent=name.toUpperCase();$('pageDesc').textContent='Aktualne stany części w magazynie.';}
  // The sidebar action always refreshes just the currently selected view.
  $('refresh').title=isBovisOverview
    ?'Odśwież listę magazynów (dane na ekranie Bovis są pokazowe)'
    :'Pobierz aktualne dane bieżącej zakładki';
  // French catalogue views can add shared parts, without creating stock.
}
function syncStockTabUI(){
  updateOfficeNoteIndicator();
  const process=isBovisStock()?state.bovisParisProcess:null;
  const modules=state.view==='stocks'&&state.stockTab==='modules'&&!process;
  const nok=state.view==='stocks'&&state.stockTab==='nok'&&!process;
  const secondary=modules||nok;
  const belleville=isBellevilleStock();
  const bellevilleSummary=belleville&&modules&&state.bellevilleModuleStatus==='sum';
  const bellevilleOk=belleville&&modules&&state.bellevilleModuleStatus==='ok';
  const bellevilleNok=belleville&&modules&&state.bellevilleModuleStatus==='nok';
  $('app').classList.toggle('view-belleville-stock',belleville);
  $('app').classList.toggle('view-belleville-module-ok',bellevilleOk);
  $('app').classList.toggle('view-belleville-module-nok',bellevilleNok);
  $('stockTabs').classList.toggle('belleville-stock-tabs',belleville);
  $('app').classList.toggle('view-modules',modules);
  $('moduleCategories').classList.toggle('hidden',!modules);
  syncModuleCategoryButtons(belleville);
  const moduleNotice=$('bellevilleModuleNotice');
  moduleNotice.classList.add('hidden');
  moduleNotice.textContent='';
  $('partsTab').classList.toggle('hidden',belleville);
  $('modulesTab').classList.toggle('hidden',belleville||
    (state.view==='stocks'&&frenchStockKind(state.warehouse,state.preview)==='box'));
  for(const tab of ['sum','ok','nok','parts']){
    const button=$('belleville'+(tab==='sum'?'Sum':tab==='ok'?'Ok':tab==='nok'?'Nok':'Parts')+'Tab');
    button.classList.toggle('hidden',!belleville);
    const active=belleville&&(tab==='parts'?state.stockTab==='parts':
      state.stockTab==='modules'&&state.bellevilleModuleStatus===tab);
    button.classList.toggle('active',active);
    button.setAttribute('aria-selected',String(active));
  }
  for(const [id,active] of [['partsTab',!secondary&&!process],['modulesTab',secondary&&!process]]){
    $(id).classList.toggle('active',active&&!belleville);
    $(id).setAttribute('aria-selected',String(active&&!belleville));
  }
  for(const [id,view] of [['bovisParisPzTab','pz'],['bovisParisWzTab','wz']]){
    $(id).classList.toggle('active',process===view);
    $(id).setAttribute('aria-selected',String(process===view));
  }
  $('search').closest('.search-wrap').classList.toggle('hidden',Boolean(process)||bellevilleSummary);
  $('sort').classList.toggle('hidden',Boolean(process)||bellevilleSummary||
    !['stocks','aggregate'].includes(state.view));
  $('export').classList.toggle('hidden',Boolean(process)||state.view==='frMovements');
  const sampleExport=isBovisParisModuleExample()&&!process;
  const belleExport=belleville&&modules;
  $('belModuleAdd').classList.toggle('hidden',!(belleExport&&belTestOwner()));
  syncBelOpeningImport();
  $('export').disabled=!(sampleExport||belleExport);
  $('export').title=belleExport?'Eksport aktualnych stanów modułów Belleville':sampleExport?'Przykładowy eksport modułów Bovis Paryż (dane fikcyjne)':'Eksport będzie dostępny później';
  $('newPart').textContent=modules?'+ Dodaj moduł':'+ Dodaj część';
  const canAdd=!secondary&&!process&&Boolean(partCreationTarget());
  $('newPart').disabled=!canAdd;
  $('newPart').classList.toggle('hidden',!canAdd);
  $('newPart').title=canAdd?'Dodaj nową część do centralnego katalogu':
    modules?'Dodawanie modułów nie jest jeszcze dostępne':'Brak aktywnego magazynu';
  $('tableCaption').querySelector('strong').textContent=process?(process==='pz'?'PZ — Przyjęcia magazynowe':'WZ — Wydania magazynowe'):
    belleville&&modules?(state.bellevilleModuleStatus==='sum'?'Zestawienie modułów OK / NOK':
      'Numery seryjne modułów '+state.bellevilleModuleStatus.toUpperCase()):
    modules?'Stany magazynowe modułów':nok?'Części niekompletne / uszkodzone (NOK)':'Aktualne stany części w magazynie';
  $('search').placeholder=belleville&&modules?'Szukaj po numerze seryjnym':
    modules?(isBovisParisStock()?'Szukaj typu lub numeru seryjnego':'Szukaj typu modułu'):
    'Szukaj po SAP lub nazwie części';
  $('sort').textContent=state.sortReverse?'Nazwa Z–A':'Nazwa A–Z';
  document.querySelectorAll('[data-module-category]').forEach(btn=>{
    const selected=btn.dataset.moduleCategory===state.moduleCategory;
    btn.classList.toggle('active',selected);
    btn.setAttribute('aria-pressed',String(selected));
  });
}
function setBellevilleStockTab(tab){
  if(!isBellevilleStock()||!['sum','ok','nok','parts'].includes(tab))return;
  const next=tab==='parts'?'parts':'modules';
  if(state.stockTab===next&&(tab==='parts'||state.bellevilleModuleStatus===tab)&&
    state.moduleCategory==='all')return;
  const local=state.stockTab==='modules'&&next==='modules'&&state.belStockModulesReady&&Boolean(belTestData?.moduleCatalogue)&&!belTestError;
  // Invalidate a pending parts request when switching to a module view.
  resetInlinePart();
  ++state.requestId;
  state.stockTab=next;
  state.bellevilleModuleStatus=tab;
  belleSerialOpenGroups.clear();
  if(tab==='sum')state.sortReverse=false;
  state.moduleCategory='all';
  state.search='';
  state.expanded=null;
  $('search').value='';
  syncStockTabUI();
  if(local)drawModules();else render();
}
function setStockTab(tab){
  const polish=!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL';
  if(!['parts',polish?'nok':'modules'].includes(tab)||state.view!=='stocks'||(state.stockTab===tab&&!state.bovisParisProcess)||
    (tab==='modules'&&frenchStockKind(state.warehouse,state.preview)==='box'))return;
  resetInlinePart();
  state.bovisParisProcess=null;state.stockTab=tab;state.moduleCategory='all';state.search='';state.expanded=null;
  if(isBovisParisStock())state.bovisParisSnStatus='ok';
  $('search').value='';
  syncStockTabUI();render();
}
function setModuleCategory(category){
  if(state.view!=='stocks'||state.stockTab!=='modules'||state.bovisParisProcess)return;
  if(!(isBellevilleStock()?belleModuleCategories():MODULE_CATEGORIES).some(c=>c.id===category)||state.moduleCategory===category)return;
  state.moduleCategory=category;
  if(isBovisParisStock())state.bovisParisSnStatus='ok';
  state.search='';
  $('search').value='';
  syncStockTabUI();
  drawModules();
}
function showFrDailyMovements(){
 if(!state.user?.markets?.FR||!window.GPBSBellevilleMail?.allowed())return;
 resetInlinePart();++state.requestId;
 state.view='frDailyMovements';state.preview=null;state.frExpanded=null;state.boxesExpanded=false;state.bovisExpanded=false;state.bovisParisProcess=null;
 state.warehouseMenus.FR=true;state.warehouseMenus.PL=false;state.search='';state.expanded=null;state.focusDocument=null;
 $('sidebar').classList.remove('open');$('officePreview').classList.add('hidden');
 setHead('Ruchy magazynowe dziś','GPBS STORAGE / FRANCJA','Magazyn Belleville');
 $('warehouseCrumb').classList.add('hidden');renderMenu();render();
}
function selectView(view,warehouse,focusDocument=null,balanceInvestigation=null){
  state.balanceInvestigation=balanceInvestigation;
  state.balanceCollapsed=new Set();
  belleSerialOpenGroups.clear();
  resetInlinePart();
  const targetWarehouse=warehouse||state.warehouse;
  if(view==='plRoutes'){
    if(!state.user?.markets?.PL)return;
    ++state.requestId;state.preview=null;
  }
  // Routes are a market-level view, not a warehouse operation.
  const french=view==='plRoutes'?false:warehouse?realWarehouse(warehouse)?.country_code==='FR':
    Boolean(state.preview)||realWarehouse(targetWarehouse)?.country_code==='FR';
  const realBoxDocuments=['pz','wz'].includes(view)&&
    ['FR-TOULOUSE','FR-PARIS'].includes(targetWarehouse)&&
    realWarehouse(targetWarehouse)?.country_code==='FR';
  if(french&&view!=='stocks'&&view!=='aggregate'&&!realBoxDocuments){
    return showOfficePreview('operation',view,OFFICE_OPERATION_PREVIEWS[view]||view);
  }
  if(warehouse||view==='aggregate'||state.preview?.type==='warehouse')state.preview=null;
  $('officePreview').classList.add('hidden');
  $('pageActions').classList.remove('hidden');
  state.bovisParisProcess=null;
  state.view=view;state.stockTab=view==='stocks'&&
    (frenchStockKind(targetWarehouse)==='bovis'||isBellevilleWarehouse(targetWarehouse))?'modules':'parts';
  state.bellevilleModuleStatus='ok';
  state.moduleCategory='all';state.search='';
  if(view==='aggregate'){state.aggregateTab='parts';state.frAggregateSets=null;}
  if(view==='vehicles')state.vehicleTab=realWarehouse(targetWarehouse)?.country_code==='PL'?'routes':'detail';state.expanded=focusDocument;state.focusDocument=focusDocument;state.positive=false;state.negative=false;
  if(warehouse)state.warehouse=warehouse;
  $('sidebar').classList.remove('open');renderMenu();
  const titles={stocks:'Stany magazynowe',aggregate:'Zestawienie zbiorcze',pz:'Przyjęcia',wz:'Wydania',nok:'Części niekompletne / uszkodzone',inventories:'Inwentaryzacje',vehicles:'Stany samochodowe',labels:'Drukowanie etykiet',plRoutes:'Trasy'};
  const descriptions={nok:'Oddzielne stany części niekompletnych / uszkodzonych (NOK).',aggregate:'Porównanie stanów części pomiędzy magazynami.',pz:'Historia przyjęć i dostaw magazynowych.',wz:'Historia wydań magazynowych.',inventories:'Historia inwentaryzacji i bilanse.',vehicles:'Ewidencja części na samochodach serwisowych.',labels:'Wybierz części i wydrukuj dwie etykiety na kartce A4.',plRoutes:'Rozliczenia tras montażowych – Polska.'};
  const market=view==='plRoutes'?'PL':view==='aggregate'?'FR':realWarehouse(state.warehouse)?.country_code;
  const marketName=market==='FR'?'FRANCJA':'POLSKA';
  const routeTitles={list:'Aktualne trasy',balance:'Bilans części',history:'Historia tras'};
  const title=view==='plRoutes'?(routeTitles[state.plRoutesTab]||'Aktualne trasy'):
    view==='aggregate'?'Zestawienie zbiorcze — '+(market==='FR'?'FR':'PL'):
    (titles[view]||'Stany magazynowe');
  setHead(title,'GPBS STORAGE / '+marketName,descriptions[view]||'');
  render();
}
function setLoading(){errorBanner('');$('tableArea').innerHTML='<div class="loading">Wczytywanie danych...</div>';$('tableFooter').textContent='';$('searchNote').classList.add('hidden');}
const OFFICE_SYNC_STAMP_KEY='gpbs-office-last-server-read';
function displaySyncStamp(value){
  const stamp=new Date(value);
  if(Number.isNaN(stamp.getTime()))return false;
  $('syncTime').textContent=new Intl.DateTimeFormat('pl-PL',{
    hour:'2-digit',minute:'2-digit'
  }).format(stamp);
  $('syncDate').textContent=new Intl.DateTimeFormat('pl-PL',{
    day:'2-digit',month:'2-digit',year:'numeric'
  }).format(stamp);
  return true;
}
function markSynced(){
  state.lastSync=new Date();
  displaySyncStamp(state.lastSync);
  if(state.user?.id){
    try{
      sessionStorage.setItem(OFFICE_SYNC_STAMP_KEY,JSON.stringify({
        userId:state.user.id,at:state.lastSync.getTime()
      }));
    }catch{ /* Session storage is optional; server reads still work. */ }
  }
}
function restoreSyncStamp(user){
  if(!user?.id)return;
  try{
    const saved=JSON.parse(sessionStorage.getItem(OFFICE_SYNC_STAMP_KEY)||'null');
    if(saved?.userId===user.id&&Number.isFinite(saved.at)&&
       saved.at<=Date.now()&&saved.at>Date.now()-24*60*60*1000)
      displaySyncStamp(saved.at);
  }catch{ /* No saved timestamp is not an error. */ }
}
async function loadStocks(warehouseId){
  if(!freshPartsCache(warehouseId)){
    const payload=await api('stocks',{warehouse:warehouseId});
    putPartsCache(warehouseId,payload.parts);
  }
  return state.partsCache.get(warehouseId);
}
function sortedFiltered(rows){
  const q=state.search.toLocaleLowerCase('pl').trim();
  const result=rows.filter(p=>!q||[p.sap_number,p.name,p.mainName].some(s=>String(s||'').toLocaleLowerCase('pl').includes(q)));
  return result.sort((a,b)=>(state.sortReverse?-1:1)*String(a.name||'').localeCompare(String(b.name||''),'pl',{sensitivity:'base'}));
}
function quantity(value){return value===null||value===undefined?'<span class="stock-unknown">—</span>':Number(value)===0?'<span class="stock-zero">0</span>':escapeHtml(value);}
function wrapTable(headers,rows,extraClass=''){
  const cols=headers.map(h=>'<th'+(h.numeric?' class="num"':'')+'>'+escapeHtml(h.label)+'</th>').join('');
  return '<table class="table'+(extraClass?' '+escapeHtml(extraClass):'')+'"><thead><tr>'+cols+'</tr></thead><tbody>'+rows+'</tbody></table>';
}
function noteSearch(count,total,noun){
  $('searchNote').classList.toggle('hidden',!state.search.trim());
  $('searchNote').textContent=state.search.trim()?'Znaleziono w '+count+' '+noun+' z '+total+'.':'';
}
let inlinePartId=null,inlinePartScope='',partDetailRequest=0,photoTrigger=null;
function inlineStockParts(){
  if(state.view!=='stocks'||state.stockTab!=='parts')return false;
  const w=realWarehouse(state.warehouse);
  return isBellevilleStock()||(!state.preview&&w?.country_code==='PL'&&
    (w.id==='PL-TYCHY'||/tychy/i.test(w.name||'')));
}
function partScope(){
  return inlineStockParts()?String(state.user?.id||'')+':'+
    (state.preview?.type==='warehouse'?'preview:'+state.preview.key:state.warehouse):'';
}
function resetInlinePart(){
  ++partDetailRequest;inlinePartId=null;inlinePartScope='';
  state.labelPart=null;
}
function markInlinePart(){
  for(const row of $('tableArea').querySelectorAll('tr[data-part-row]')){
    const selected=row.dataset.partRow===inlinePartId;
    row.classList.toggle('part-row-selected',selected);
    row.setAttribute('aria-selected',String(selected));
  }
}
function belleStockParts(parts){
 if(!belTestData)return parts.map(p=>({...p,quantity:null,stock_source:null}));
 const byId=new Map(belTestData.parts.map(p=>[p.key,p])),used=new Set();
 const result=parts.map(p=>{const key='PART:'+p.id;used.add(key);return {...p,quantity:byId.has(key)?byId.get(key).quantity:0,stock_source:'D1'};});
 for(const p of belTestData.parts)if(!used.has(p.key))result.push({id:p.key,name:p.name,sap_number:p.sap,quantity:p.quantity,stock_source:'D1',testOnly:true});
 return result;
}
let belPartCorrectionRows=null,belPartCorrectionContext=null,belPartCorrectionBusy=false;
function belCanCorrectPart(){return belTestOwner()&&isBellevilleStock()&&state.stockTab==='parts'&&Boolean(belTestData?.documents?.some(d=>d.direction==='PZ'&&d.historical));}
function drawStocks(parts,warehouseId){
  if(warehouseId==='PL-TYCHY'&&!state.preview){
    parts=parts.map(p=>p.stock_display_name?{...p,mainName:p.name,name:p.stock_display_name}:p);
  }
  if(isBellevilleStock()){belPartCorrectionRows={user:state.user,scope:partScope(),parts,warehouseId};parts=belleStockParts(parts);}
  const compactBelleville=inlineStockParts();
  const filtered=sortedFiltered(parts);
  const rows=filtered.map(p=>{
    const amount=p.quantity;
    return (p.testOnly?'<tr>':'<tr data-part-row="'+escapeHtml(p.id)+'" tabindex="0" aria-label="Szczegóły części: '+escapeHtml(p.name)+'">')+
      '<td>'+escapeHtml(p.sap_number||'—')+'</td><td>'+(p.testOnly?escapeHtml(p.name):'<button class="row-link" data-part="'+escapeHtml(p.id)+'">'+escapeHtml(p.name)+'</button>')+'</td>'+
      '<td class="num'+(belCanCorrectPart()&&!p.testOnly?' bel-part-correction-cell':'')+'">'+quantity(amount)+(belCanCorrectPart()&&!p.testOnly?'<button type="button" class="bel-part-edit" data-bel-part-edit="'+escapeHtml(p.id)+'" title="Koryguj stan" aria-label="Koryguj stan: '+escapeHtml(p.name)+'">✎</button>':'')+'</td>'+
      (compactBelleville?'':'<td class="num stock-demo-order">—</td><td class="num stock-demo-min">—</td>')+'</tr>';
  }).join('');
  const table=wrapTable([
    {label:'Indeks SAP'},{label:'Nazwa części'},{label:'Stan',numeric:true},
    ...(compactBelleville?[]:[{label:'Zamówić',numeric:true},{label:'Stan min.',numeric:true}])
  ],rows,'part-stock-table'+(compactBelleville?' bel-stock-three':''));
  if(compactBelleville){
    const scope=partScope(),area=$('tableArea');
    if(inlinePartScope!==scope){resetInlinePart();inlinePartScope=scope;}
    let split=area.querySelector('.stock-parts-split');
    if(!split){
      area.innerHTML='<div class="stock-parts-split'+(isBellevilleStock()?'':' stock-parts-split-pl')+'"><div class="stock-parts-list"></div>'+
        '<aside class="stock-part-pane part-detail-card" aria-label="Karta części" aria-live="polite">'+
        '<div class="empty">Wybierz część z listy.</div></aside></div>';
      split=area.querySelector('.stock-parts-split');
      split.querySelector('.stock-parts-list').innerHTML=table;
      if(inlinePartId&&parts.some(p=>p.id===inlinePartId))void openPart(inlinePartId);
    }else{
      split.querySelector('.stock-parts-list').innerHTML=table;
      const selected=parts.find(p=>p.id===inlinePartId);
      if(inlinePartId&&!selected){
        resetInlinePart();inlinePartScope=scope;
        split.querySelector('.stock-part-pane').innerHTML='<div class="empty">Wybierz część z listy.</div>';
      }else if(selected){
        const amount=split.querySelector('.part-stock-block strong');
        if(amount)amount.innerHTML=quantity(selected.quantity)+
          (selected.quantity==null?'':' <span>szt.</span>');
        if(state.labelPart?.id===selected.id)state.labelPart.quantity=selected.quantity;
      }
    }
    markInlinePart();
  }else{
    resetInlinePart();
    $('tableArea').innerHTML=table;
  }
  if(isBellevilleStock())drawBellevilleTestPanel();
  const fromD1=parts.filter(p=>p.stock_source==='D1').length;
  const fromSheet=parts.filter(p=>p.stock_source==='arkusz').length;
  const sourceInfo=fromSheet
    ?' · Ilości: '+fromD1+' z D1, '+fromSheet+' z arkusza Stock FR GPBS'
    :fromD1?' · Ilości z D1':'';
  // Internal stock-source details are not useful to French Office operators.
  const inFrenchStock=Boolean(state.preview?.warehouseKey||
    state.preview?.type==='warehouse')||
    realWarehouse(warehouseId)?.country_code==='FR';
  $('tableFooter').textContent=filtered.length+' części'+
    (inFrenchStock?'':sourceInfo);
  noteSearch(filtered.length,parts.length,'częściach');
}
function isBovisParisStock(){
  if(state.view!=='stocks')return false;
  if(state.preview?.type==='warehouse')return state.preview.key==='bovis-paris';
  const warehouse=realWarehouse(state.warehouse);
  const paris=FR_LAYOUT_WAREHOUSES.find(w=>w.key==='bovis-paris');
  return Boolean(!state.preview&&warehouse?.country_code==='FR'&&paris&&
    matchesFrenchWarehouse(warehouse,paris));
}
function isBovisStock(){
  if(state.view!=='stocks')return false;
  if(state.preview?.type==='warehouse')
    return String(state.preview.key||'').startsWith('bovis-');
  if(state.preview)return false;
  const warehouse=realWarehouse(state.warehouse);
  return warehouse?.country_code==='FR'&&isBovisWarehouse(warehouse.name);
}
function bovisDisplayWarehouse(){
  return state.preview?.type==='warehouse'
    ?state.preview.label
    :realWarehouse(state.warehouse)?.name||'Bovis';
}
function isBovisParisModuleExample(){
  return state.stockTab==='modules'&&isBovisParisStock();
}
function setBovisParisProcess(process){
  if(!isBovisStock()||!['pz','wz'].includes(process))return;
  ++state.requestId;
  state.bovisParisProcess=process;
  state.search='';
  $('search').value='';
  syncStockTabUI();
  render();
}
function drawBovisParisProcess(){
  if(!isBovisStock()||!['pz','wz'].includes(state.bovisParisProcess))return;
  const incoming=state.bovisParisProcess==='pz';
  const name=bovisDisplayWarehouse();
  const title=incoming?'PZ — Przyjęcia magazynowe':'WZ — Wydania magazynowe';
  const details=incoming
    ?'Tutaj będzie można rejestrować dostawy modułów i części do '+name+'. '+
      'Po zapoznaniu się z procedurą przekazywania dokumentów i rzeczywistym '+
      'sposobem przyjmowania oraz zapisywania dostaw ustalimy sposób wpisywania i wyświetlania '+
      'danych, a także ewentualny import lub wydruk do pliku.'
    :'Tutaj będzie można rejestrować wydania modułów i części z '+name+'. '+
      'Po zapoznaniu się z procedurą wydawania i obiegiem dokumentów ustalimy sposób '+
      'wpisywania, wyświetlania oraz zapisywania danych, a także ewentualny import lub wydruk do pliku.';
  errorBanner('');
  $('tableArea').innerHTML='<section class="fr-paris-process-preview" aria-label="'+escapeHtml(title)+'">'+
    '<span class="fr-paris-process-tag">W OPRACOWANIU</span>'+
    '<h2>'+escapeHtml(title)+'</h2><p>'+escapeHtml(details)+'</p>'+
    '<small>Na tym etapie nie ma formularza, importu ani zapisu danych.</small></section>';
  $('tableFooter').textContent=String(name||'Bovis')+
    ' · funkcja do opracowania po uzyskaniu informacji o procesie.';
  $('searchNote').classList.add('hidden');
}

// Bovis Paryż: a read-only export prototype. All S/N, arrival dates and
// routes below are fictional and come ONLY from local preview constants.
const BOVIS_PARIS_EXPORT_SAMPLE_DELIVERIES=[
  {date:'26.10.2026',week:'44',route:'Trasa dostawy — Paryż A',routeNo:'TR-101'},
  {date:'29.10.2026',week:'44',route:'Trasa dostawy — Paryż B',routeNo:'TR-102'},
  {date:'02.11.2026',week:'45',route:'Trasa dostawy — Paryż A',routeNo:'TR-103'},
  {date:'05.11.2026',week:'45',route:'Trasa dostawy — Paryż B',routeNo:'TR-104'},
  {date:'09.11.2026',week:'46',route:'Trasa dostawy — Paryż A',routeNo:'TR-105'},
  {date:'12.11.2026',week:'46',route:'Trasa dostawy — Paryż B',routeNo:'TR-106'}
];
const BOVIS_PARIS_EXPORT_FIELDS=[
  {key:'serial',label:'Numer seryjny'},
  {key:'date',label:'Data przyjęcia'},
  {key:'week',label:'Tydzień'},
  {key:'route',label:'Nazwa trasy'},
  {key:'routeNo',label:'Numer trasy'}
];
let bovisParisExportSelection=null;
function bovisParisExportTypes(group){
  return MODULE_GROUPS.filter(item=>group==='all'||item.id===group)
    .flatMap(item=>item.types.map(type=>({
      group:item.id,groupName:item.name,type,key:item.id+':'+type
    })));
}
function bovisParisExportRows(){
  let counter=0;
  return BOVIS_PARIS_MODULE_EXAMPLES.flatMap(item=>
    ['ok','nok'].flatMap(status=>
      bovisParisExampleSerials(item,status).map(serial=>{
        const delivery=BOVIS_PARIS_EXPORT_SAMPLE_DELIVERIES[
          counter++%BOVIS_PARIS_EXPORT_SAMPLE_DELIVERIES.length];
        return {group:item.group,
          groupName:MODULE_GROUPS.find(g=>g.id===item.group)?.name||item.group,
          type:item.type,status:status.toUpperCase(),serial,...delivery};
      })
    )
  );
}
function bovisParisExportSelectedRows(){
  if(!bovisParisExportSelection)return [];
  return bovisParisExportRows().filter(row=>
    bovisParisExportSelection.types.has(row.group+':'+row.type)&&
    (bovisParisExportSelection.status==='all'||
     row.status.toLowerCase()===bovisParisExportSelection.status));
}
function renderBovisParisExportTypes(){
  const model=bovisParisExportSelection;
  const container=$('bovisExportTypes');
  if(!model||!container)return;
  const available=bovisParisExportTypes(model.group);
  const allChecked=available.length>0&&available.every(x=>model.types.has(x.key));
  container.innerHTML=
    '<label class="fr-paris-export-all"><input type="checkbox" data-bovis-export-all-types '+
      (allChecked?'checked':'')+'> Zaznacz wszystkie typy</label>'+
    '<div class="fr-paris-export-type-grid">'+available.map(item=>
      '<label><input type="checkbox" data-bovis-export-type="'+escapeHtml(item.key)+'" '+
        (model.types.has(item.key)?'checked':'')+'>'+
        '<span>'+escapeHtml(model.group==='all'?item.groupName+' · '+item.type:item.type)+'</span></label>'
    ).join('')+'</div>';
}
function bovisParisExportResetPreview(){
  if(!bovisParisExportSelection)return;
  bovisParisExportSelection.previewReady=false;
  const preview=$('bovisExportPreview');
  if(preview)preview.innerHTML='<p class="fr-paris-export-hint">'+
    'Wybierz zakres i kliknij „Pokaż podgląd”.</p>';
  if($('bovisExportDownload'))$('bovisExportDownload').disabled=true;
}
function openBovisParisExport(){
  if(!isBovisParisModuleExample()||state.bovisParisProcess)return;
  const initial=state.moduleCategory==='all'?'all':state.moduleCategory;
  bovisParisExportSelection={
    group:initial,status:'all',
    types:new Set(bovisParisExportTypes(initial).map(item=>item.key)),
    fields:new Set(BOVIS_PARIS_EXPORT_FIELDS.map(field=>field.key)),
    previewReady:false
  };
  const modal=$('modal'),body=$('modalBody');
  modal.classList.remove('hidden');
  modal.querySelector('.modal-card').classList.add('bovis-export-dialog');
  body.innerHTML='<div class="fr-paris-export-ui">'+
    '<h2 id="modalTitle">Eksport modułów — Bovis Paryż</h2>'+
    '<p class="fr-paris-export-warning">PRZYKŁADOWY EKRAN: numery seryjne, daty przyjęcia i trasy są fikcyjne. '+
      'Nie są pobierane z rzeczywistych dokumentów ani stanów magazynowych.</p>'+
    '<div class="fr-paris-export-filters">'+
      '<label>Grupa modułów<select id="bovisExportGroup">'+
        '<option value="all">Wszystkie grupy</option>'+
        MODULE_GROUPS.map(g=>'<option value="'+g.id+'"'+(initial===g.id?' selected':'')+'>'+
          escapeHtml(g.name)+'</option>').join('')+'</select></label>'+
      '<label>Stan<select id="bovisExportStatus">'+
        '<option value="all">Wszystkie (OK i NOK)</option>'+
        '<option value="ok">Tylko OK</option><option value="nok">Tylko NOK</option>'+
      '</select></label></div>'+
    '<div class="fr-paris-export-section"><h3>Wybierz typy maszyn</h3>'+
      '<div id="bovisExportTypes"></div></div>'+
    '<div class="fr-paris-export-section"><h3>Kolumny w eksporcie</h3>'+
      '<div class="fr-paris-export-fields">'+BOVIS_PARIS_EXPORT_FIELDS.map(field=>
        '<label><input type="checkbox" data-bovis-export-field="'+field.key+'" checked>'+
          escapeHtml(field.label)+'</label>').join('')+'</div></div>'+
    '<div class="fr-paris-export-actions">'+
      '<button type="button" class="btn dark" data-bovis-export-preview>Pokaż podgląd</button>'+
      '<button type="button" id="bovisExportDownload" class="btn outline" '+
        'data-bovis-export-download disabled>Pobierz Excel (.xlsx)</button></div>'+
    '<div id="bovisExportPreview" class="fr-paris-export-preview" aria-live="polite"></div>'+
    '</div>';
  renderBovisParisExportTypes();
  bovisParisExportResetPreview();
}
function bovisStockExportSheets(model,rows){
  const groups=MODULE_GROUPS.map(g=>({...g,types:g.types.filter(type=>model.types.has(g.id+':'+type))
    .map(type=>({type,items:rows.filter(r=>r.group===g.id&&r.type===type)}))}));
  const sheets=window.GPBSStockExport.stockSheets(groups,model.status,{includeSerials:model.fields.has('serial')});
  const fields=[{key:'groupName',label:'Grupa'},{key:'type',label:'Typ'},
    {key:'status',label:'Stan'},...BOVIS_PARIS_EXPORT_FIELDS.filter(x=>model.fields.has(x.key))];
  sheets.push({name:'Szczegóły',rows:[fields.map(f=>f.label),...rows.map(r=>fields.map(f=>r[f.key]))]});
  return sheets.map(sheet=>({...sheet,name:'TEST - '+sheet.name}));
}
function drawBovisParisExportPreview(){
  const model=bovisParisExportSelection;
  const target=$('bovisExportPreview');
  if(!model||!target)return;
  const rows=bovisParisExportSelectedRows();
  model.previewReady=true;
  const sheets=rows.length?bovisStockExportSheets(model,rows):[];
  const table=sheet=>'<div class="fr-paris-export-scroll"><table><thead>'+
    sheet.rows.slice(0,sheet.headerRows||1).map(row=>'<tr>'+row.map(value=>'<th scope="col">'+escapeHtml(value??'')+'</th>').join('')+'</tr>').join('')+
    '</thead><tbody>'+sheet.rows.slice(sheet.headerRows||1).map(row=>'<tr>'+row.map(value=>'<td>'+escapeHtml(value??'')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  target.innerHTML='<p class="fr-paris-export-result">Przykładowy raport: '+
      rows.length+' maszyn. Dane fikcyjne — tylko do oceny układu.</p>'+
    (rows.length?sheets.map(sheet=>'<h3>'+escapeHtml(sheet.name)+'</h3>'+table(sheet)).join(''):
      '<p class="fr-paris-export-hint">Brak maszyn dla wybranych filtrów.</p>');
  $('bovisExportDownload').disabled=!rows.length;
}
function downloadBovisParisExampleXlsx(){
  const model=bovisParisExportSelection;
  if(!model?.previewReady||$('bovisExportDownload')?.disabled)return;
  const rows=bovisParisExportSelectedRows();
  if(!rows.length)return;
  try{
    window.GPBSStockExport.download(bovisStockExportSheets(model,rows),'Bovis_Paryz_moduly_DANE_PRZYKLADOWE');
  }catch{
    errorBanner('Nie udało się rozpocząć pobierania pliku Excel.');
  }
}
// Source of the temporary serial-number presentation. Counts and example
// numbers come from the SAME list; nothing is saved or sent to a server.
// Later, confirmed movement records can replace this one data source.
function bovisParisExampleSerials(item,status){
  const count=Number(item?.[status]||0);
  const slug=String(item?.type||'').replace(/[^a-z0-9]/gi,'').toUpperCase();
  const category=String(item?.group||'').slice(0,3).toUpperCase();
  return Array.from({length:count},(_,index)=>
    'TEST-26-'+category.slice(0,1)+slug.slice(0,5)+'-'+
    String(index+1+(status==='nok'?Number(item?.ok||0):0)).padStart(3,'0'));
}
// On Bovis Paryż only: keep the full module table on the left and the
// capacity/status dashboard in the previously unused right-hand area.
// Figures are derived from the same fictitious S/N counts, never from D1.
// Common Bovis presentation layout. Only Bovis Paryż has fictional values.
// Other Bovis warehouses get exactly the same visual components with no figures.
// Bovis layout is shared visually; only Paris uses local example values.
// Replace the sample source with the confirmed stock registry when approved.
function bovisParisModuleLayout(mainHtml,groupId){
  const sample=isBovisParisStock();
  const all=sample?BOVIS_PARIS_MODULE_EXAMPLES:[];
  const okCount=all.reduce((sum,item)=>sum+item.ok,0);
  const nokCount=all.reduce((sum,item)=>sum+item.nok,0);
  const count=okCount+nokCount;
  const sampleArea=BOVIS_OVERVIEW_PREVIEW.warehouses.find(w=>w.key==='bovis-paris');
  const area=sample?Number(sampleArea?.area||0):null;
  // Demo-only footprint. In live mode this must come from actual dimensions.
  const demoFootprint=BOVIS_OVERVIEW_PREVIEW.squareMetersPerMachine;
  const okArea=sample?okCount*demoFootprint:null;
  const nokArea=sample?nokCount*demoFootprint:null;
  const occupied=sample?okArea+nokArea:null;
  const free=sample?Math.max(0,area-occupied):null;
  const percent=sample&&area>0?Math.round(occupied/area*100):null;
  const freePercent=sample?100-percent:null;
  const group=MODULE_GROUPS.find(g=>g.id===groupId);
  const groupItems=group?all.filter(item=>item.group===group.id):[];
  const groupOk=sample?groupItems.reduce((sum,item)=>sum+item.ok,0):null;
  const groupNok=sample?groupItems.reduce((sum,item)=>sum+item.nok,0):null;
  const groupOkArea=sample?groupOk*demoFootprint:null;
  const groupNokArea=sample?groupNok*demoFootprint:null;
  const showArea=value=>sample?value+' m²':'—';
  const showCount=value=>sample?value+' szt.':'—';
  // Four cards total: never duplicate utilization or create a fifth tile.
  const simpleMetrics=[
    ['Maszyny',showCount(count)],
    ['Powierzchnia całkowita',showArea(area)],
    ['Powierzchnia zajęta',showArea(occupied)]
  ];
  const splitMetric='<div class="fr-paris-module-metric fr-bovis-area-split-card">'+
    '<span>Zajęte przez maszyny</span>'+
    '<div class="fr-bovis-area-split-values">'+
      '<span class="fr-bovis-area-ok">OK <b>'+showArea(okArea)+'</b></span>'+
      '<span class="fr-bovis-area-nok">NOK <b>'+showArea(nokArea)+'</b></span>'+
    '</div></div>';
  const metrics=simpleMetrics.map(([name,value])=>
    '<div class="fr-paris-module-metric"><span>'+escapeHtml(name)+'</span>'+
    '<strong>'+escapeHtml(value)+'</strong></div>').join('')+splitMetric;
  const groupSummary=group
    ?'<div class="fr-paris-module-aside-group"><strong>'+escapeHtml(group.name)+' — W TEJ GRUPIE</strong>'+
      '<div class="fr-paris-module-aside-counts">'+
        '<span>Razem <b>'+(sample?groupOk+groupNok:'—')+'</b></span>'+
        '<span class="fr-bovis-group-ok">Moduły OK <b class="module-count-ok">'+
          (sample?groupOk:'—')+'</b>'+
          '<small>'+(sample?showArea(groupOkArea):'—')+'</small></span>'+
        '<span class="fr-bovis-group-nok">Moduły NOK <b class="module-count-nok">'+
          (sample?groupNok:'—')+'</b>'+
          '<small>'+(sample?showArea(groupNokArea):'—')+'</small></span>'+
      '</div></div>'
    :'';
  const percentLabel=sample?percent+'%':'—';
  const freePercentLabel=sample?freePercent+'%':'—';
  const progress=sample
    ?'<div class="fr-paris-module-progress fr-bovis-progress-split" role="progressbar" '+
      'aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'" '+
      'aria-valuetext="'+escapeHtml(occupied+' m² zajęte: '+okArea+
        ' m² OK i '+nokArea+' m² NOK; '+free+' m² wolne')+'">'+
      '<span class="fr-bovis-progress-ok" title="OK: '+okArea+' m²" '+
        'style="width:'+(okArea/area*100).toFixed(3)+'%"></span>'+
      '<span class="fr-bovis-progress-nok" title="NOK: '+nokArea+' m²" '+
        'style="width:'+(nokArea/area*100).toFixed(3)+'%"></span></div>'
    :'<div class="fr-paris-module-progress" role="img" '+
      'aria-label="Brak danych o wykorzystaniu powierzchni"></div>';
  const right='<aside class="fr-paris-module-aside" aria-label="Podsumowanie powierzchni magazynu">'+
    '<div class="fr-paris-module-aside-head"><strong>POWIERZCHNIA MAGAZYNU</strong>'+
      '<span>'+(sample?'Dane przykładowe':'Brak danych')+'</span></div>'+
    '<div class="fr-paris-module-usage-labels">'+
      '<span><b>'+percentLabel+'</b> wykorzystanej</span>'+
      '<span class="fr-bovis-nok-highlight">'+(sample?'NOK '+showArea(nokArea):'NOK —')+'</span>'+
      '<span><b>'+freePercentLabel+'</b> wolnej</span></div>'+
    progress+
    '<div class="fr-paris-module-metrics">'+metrics+'</div>'+
    (group?'':bovisMonthlyHistoryChart(sample))+
    groupSummary+'</aside>';
  return '<div class="fr-paris-module-workspace'+(groupId?' fr-paris-module-workspace--serial':'')+'">'+
    '<div class="fr-paris-module-content">'+mainHtml+'</div>'+right+'</div>';
}

// Monthly Bovis historical presentation: ONE chart with 12 months in the
// SUMA right panel. Month-end OK/NOK counts/area must eventually come from
// actual starting inventory and dated PZ/WZ; no fake data is written to D1.
// January-October are deliberately irregular so the preview looks realistic.
const BOVIS_PARIS_MONTHLY_SAMPLE_2026=[
  {month:1,okCount:87,nokCount:13},
  {month:2,okCount:68,nokCount:12},
  {month:3,okCount:52,nokCount:8},
  {month:4,okCount:80,nokCount:15},
  {month:5,okCount:61,nokCount:13},
  {month:6,okCount:90,nokCount:20},
  {month:7,okCount:73,nokCount:15},
  {month:8,okCount:100,nokCount:19},
  {month:9,okCount:76,nokCount:18},
  {month:10,okCount:87,nokCount:18}
];
const BOVIS_PARIS_MONTH_NAMES=[
  ['Styczeń','Sty'],['Luty','Lut'],['Marzec','Mar'],['Kwiecień','Kwi'],
  ['Maj','Maj'],['Czerwiec','Cze'],['Lipiec','Lip'],['Sierpień','Sie'],
  ['Wrzesień','Wrz'],['Październik','Paź'],['Listopad','Lis'],['Grudzień','Gru']
];
// Future input contract: [{month,okCount,nokCount,okArea,nokArea}]
// Month-end snapshots, NOT monthly PZ/WZ movement totals. A missing month
// remains null rather than a false zero. Footprints are explicit in input.
function bovisParisMonthlyHistoryModel(snapshots,capacity){
  const area=Number(capacity);
  const validArea=Number.isFinite(area)&&area>0?area:0;
  const values=new Map((snapshots||[]).filter(row=>
    Number.isInteger(row.month)&&row.month>=1&&row.month<=12&&
    Number.isInteger(row.okCount)&&row.okCount>=0&&
    Number.isInteger(row.nokCount)&&row.nokCount>=0&&
    Number.isFinite(row.okArea)&&row.okArea>=0&&
    Number.isFinite(row.nokArea)&&row.nokArea>=0
  ).map(row=>[row.month,row]));
  return BOVIS_PARIS_MONTH_NAMES.map(([name,short],i)=>{
    const month=i+1,found=values.get(month);
    if(!found||!validArea)return {month,name,short,machines:null,okCount:null,
      nokCount:null,okArea:null,nokArea:null,occupied:null,free:null,percent:null};
    const occupied=found.okArea+found.nokArea;
    return {month,name,short,okCount:found.okCount,nokCount:found.nokCount,
      machines:found.okCount+found.nokCount,okArea:found.okArea,
      nokArea:found.nokArea,occupied,
      free:Math.max(0,validArea-occupied),
      percent:Math.round(occupied/validArea*100)};
  });
}
function bovisMonthlyHistoryChart(sample){
  const year=2026;
  const capacity=sample?Number(BOVIS_OVERVIEW_PREVIEW.warehouses.find(w=>
    w.key==='bovis-paris')?.area||0):null;
  const footprint=BOVIS_OVERVIEW_PREVIEW.squareMetersPerMachine;
  const okCount=sample?BOVIS_PARIS_MODULE_EXAMPLES.reduce((sum,row)=>sum+row.ok,0):null;
  const nokCount=sample?BOVIS_PARIS_MODULE_EXAMPLES.reduce((sum,row)=>sum+row.nok,0):null;
  const currentSample=sample?{month:11,okCount,nokCount,
    okArea:okCount*footprint,nokArea:nokCount*footprint}:null;
  const sampleHistory=sample?BOVIS_PARIS_MONTHLY_SAMPLE_2026.map(row=>({
    ...row,okArea:row.okCount*footprint,nokArea:row.nokCount*footprint
  })):[];
  const data=bovisParisMonthlyHistoryModel(
    sample?[...sampleHistory,currentSample]:[],capacity);
  const columns=data.map(row=>{
    const available=row.machines!==null;
    const title=available
      ?row.name+': '+row.machines+' maszyn ('+row.okCount+' OK / '+
        row.nokCount+' NOK), '+row.occupied+' m² zajęte ('+
        row.okArea+' m² OK, '+row.nokArea+' m² NOK), '+row.percent+'%'
      :row.name+': brak danych';
    const height=available?Math.min(100,Math.max(0,row.percent)):0;
    // One full-height column: free space above, NOK in the middle,
    // and OK at the bottom. Segment heights are proportional to used m².
    const occupied=row.occupied||0;
    const okHeight=occupied>0?row.okArea/occupied*100:0;
    const nokHeight=occupied>0?row.nokArea/occupied*100:0;
    return '<div class="fr-bovis-month-column'+(available?'':' is-missing')+
      '" title="'+escapeHtml(title)+'" role="group" aria-label="'+escapeHtml(title)+'">'+
      '<span class="fr-bovis-month-name">'+row.short+'</span>'+
      '<div class="fr-bovis-month-track" aria-hidden="true">'+
        (available?'<div class="fr-bovis-month-occupied" style="height:'+height+'%">'+
          '<span class="fr-bovis-month-ok" style="height:'+okHeight.toFixed(3)+'%"></span>'+
          '<span class="fr-bovis-month-nok" style="height:'+nokHeight.toFixed(3)+'%"></span>'+
          '<span class="fr-bovis-month-machines">'+row.machines+' szt.</span></div>':'')+
      '</div>'+
      '<span class="fr-bovis-month-area">'+(available?row.occupied+' m²':'—')+'</span>'+
    '</div>';
  }).join('');
  return '<section class="fr-bovis-monthly-panel" aria-label="Miesięczna historia wykorzystania magazynu">'+
    '<div class="fr-bovis-monthly-header"><strong>Wykorzystanie w miesiącach</strong>'+
      '<span class="fr-bovis-monthly-year">'+year+'</span></div>'+
    '<div class="fr-bovis-monthly-plot">'+columns+'</div>'+
    '<div class="fr-bovis-monthly-foot">'+
      '<span><i class="fr-bovis-legend-ok"></i>OK</span>'+
      '<span><i class="fr-bovis-legend-nok"></i>NOK</span>'+
      '<span>Na słupku: maszyny · pod słupkiem: zajęte m²</span></div>'+
    '<p class="fr-bovis-monthly-note">'+(sample
      ?'Dane fikcyjne — stan na koniec miesiąca. Grudzień bez danych.'
      :'Brak danych. Wykres uzupełnimy po podłączeniu historii PZ/WZ.')+
    '</p></section>';
}

function drawBovisParisSum(items,search){
  const sample=isBovisParisStock();
  const source=sample?BOVIS_PARIS_MODULE_EXAMPLES:[];
  const groups=MODULE_GROUPS;
  const rows=groups.map(group=>{
    const entries=items.filter(item=>item.group===group.id);
    if(!entries.length)return '';
    return '<tr class="module-group-row"><th scope="rowgroup" colspan="4">'+
      escapeHtml(group.name)+'</th></tr>'+
      (state.sortReverse?[...entries].reverse():entries).map(item=>
        '<tr class="fr-paris-module-row"><th scope="row" class="module-type">'+
        escapeHtml(item.type)+'</th>'+
        '<td class="num module-count-ok">'+item.ok+'</td>'+
        '<td class="num module-count-nok">'+item.nok+'</td>'+
        '<td class="num module-count-total">'+(item.ok+item.nok)+'</td></tr>'
      ).join('');
  }).join('');
  const ok=items.reduce((sum,item)=>sum+item.ok,0);
  const nok=items.reduce((sum,item)=>sum+item.nok,0);
  const table='<table class="table module-summary-table fr-paris-modules-table">'+
      '<thead><tr><th scope="col">Typ modułu</th>'+
        '<th scope="col" class="num">OK</th>'+
        '<th scope="col" class="num">NOK</th>'+
        '<th scope="col" class="num">SUMA</th></tr></thead>'+
      '<tbody>'+(rows||'<tr><td colspan="4" class="module-no-results">'+
        (sample?'Brak pasujących modułów.':'Brak zapisanych modułów.')+'</td></tr>')+
      (items.length?'<tr class="module-grand-total">'+
        '<th scope="row">ŁĄCZNIE</th>'+
        '<td class="num module-count-ok">'+ok+'</td><td class="num module-count-nok">'+nok+'</td>'+
        '<td class="num">'+(ok+nok)+'</td></tr>':'')+
      '</tbody></table>';
  $('tableArea').innerHTML=bovisParisModuleLayout(table,null);
  $('tableFooter').textContent=sample
    ?'Bovis Paryż · fikcyjne dane służące do prezentacji. '+
      'Powierzchnia według przykładowego przelicznika 2 m² na maszynę.'
    :bovisDisplayWarehouse()+' · szablon gotowy, brak danych magazynowych.';
  noteSearch(items.length,source.length,'typach modułów');
}
function drawBovisParisSerials(group,search){
  const sample=isBovisParisStock();
  const status=state.bovisParisSnStatus==='nok'?'nok':'ok';
  const definitions=group.types.map(type=>({
    type,item:sample?BOVIS_PARIS_MODULE_EXAMPLES.find(e=>
      e.group===group.id&&e.type===type):null
  })).map(entry=>({
    type:entry.type,
    serials:sample?bovisParisExampleSerials(entry.item,status):[]
  }));
  const columns=definitions.filter(entry=>!search||
    (group.name+' '+entry.type+' '+entry.serials.join(' ')).toLocaleLowerCase('pl')
      .includes(search));
  const rowCount=Math.max(1,...columns.map(entry=>entry.serials.length));
  const tab=(name,label)=>'<button type="button" class="fr-paris-sn-tab'+
    (status===name?' active':'')+'" data-bovis-paris-sn="'+name+
    '" role="tab" aria-selected="'+String(status===name)+'">'+label+'</button>';
  const top='<div class="fr-paris-serial-top"><strong>'+escapeHtml(group.name)+
    (sample?' · PRZYKŁADOWE NUMERY SERYJNE':' · NUMERY SERYJNE')+'</strong>'+
    '<div class="fr-paris-serial-tabs" role="tablist" aria-label="Status numerów seryjnych">'+
    tab('ok','S/N OK')+tab('nok','S/N NOK')+'</div></div>';
  if(!columns.length){
    $('tableArea').innerHTML=bovisParisModuleLayout(top+
      '<div class="empty">Brak pasujących typów lub numerów seryjnych.</div>',group.id);
    $('tableFooter').textContent=bovisDisplayWarehouse()+' · brak pasujących typów.';
    noteSearch(0,group.types.length,'typach modułów');
    return;
  }
  const headers=columns.map(col=>'<th scope="col" title="'+escapeHtml(col.type)+'">'+
    '<span class="fr-paris-serial-type">'+escapeHtml(col.type)+'</span></th>').join('');
  const rows=Array.from({length:rowCount},(_,index)=>'<tr>'+
    columns.map(col=>{
      const serial=col.serials[index];
      return '<td>'+(serial
        ?'<span class="fr-paris-serial-number" title="'+escapeHtml(serial)+'">'+escapeHtml(serial)+'</span>'
        :'<span class="fr-paris-serial-empty">—</span>')+'</td>';
    }).join('')+'</tr>').join('');
  $('tableArea').innerHTML=bovisParisModuleLayout(top+
    '<div class="fr-paris-serial-scroll"><table class="fr-paris-serial-table">'+
      '<thead><tr>'+headers+'</tr></thead>'+
      '<tbody>'+rows+'</tbody></table></div>',group.id);
  const total=columns.reduce((sum,col)=>sum+col.serials.length,0);
  $('tableFooter').textContent=sample
    ?'Bovis Paryż · '+group.name+' · S/N '+status.toUpperCase()+
      ' · '+total+' przykładowych numerów (nie są to rzeczywiste numery maszyn).'
    :bovisDisplayWarehouse()+' · '+group.name+' · szablon gotowy, brak numerów seryjnych.';
  noteSearch(columns.length,group.types.length,'typach modułów');
}
// Belleville is layout-only until its real serial-number inventory is connected.
// No sample quantities or serial numbers are borrowed from the Bovis demonstration.
function belleModuleGroups(modules,catalogue){
 const groups=(catalogue?.groups||[]).map(g=>({id:g.id,name:g.name,types:[]}));
 const byGroup=new Map(groups.map(g=>[g.id,g])),byType=new Map();
 for(const t of catalogue?.types||[]){
  const group=byGroup.get(t.groupId);if(!group)continue;
  const items=modules.filter(m=>m.catalogueTypeId===t.id);
  if(!Number(t.active)&&!items.length)continue;
  const col={id:t.id,type:t.name,items};group.types.push(col);byType.set(t.id,col);
 }
 const other={id:'__unassigned',name:'NIEPRZYPISANE',types:[]};
 for(const m of modules){
  if(byType.has(m.catalogueTypeId))continue;
  let col=other.types.find(t=>t.type===m.type);
  if(!col){col={type:m.type,items:[]};other.types.push(col);}
  col.items.push(m);
 }
 if(other.types.length)groups.push(other);
 return groups;
}
function belleModuleCategories(){
 return [{id:'all',name:'SUMA'},...belleModuleGroups(belTestData?.modules||[],belTestData?.moduleCatalogue)];
}
function syncModuleCategoryButtons(belleville){
 const root=$('moduleCategories'),notice=$('bellevilleModuleNotice');
 const options=belleville?belleModuleCategories():MODULE_CATEGORIES;
 if(!options.some(c=>c.id===state.moduleCategory))state.moduleCategory='all';
 const previous=Array.from(root.querySelectorAll('[data-module-category]'));
 const signature=JSON.stringify(options.map(c=>[c.id,c.name]));
 if(root.dataset.catalogueSignature!==signature){
  previous.forEach(b=>b.remove());
  for(const c of options){
   const b=document.createElement('button');b.type='button';b.className='module-category';b.dataset.moduleCategory=c.id;b.textContent=c.name;root.insertBefore(b,notice);
  }
  root.dataset.catalogueSignature=signature;
 }
 for(const b of root.querySelectorAll('[data-module-category]')){
  b.classList.toggle('hidden',belleville&&b.dataset.moduleCategory==='all');
  const selected=b.dataset.moduleCategory===state.moduleCategory;
  b.classList.toggle('active',selected);b.setAttribute('aria-pressed',String(selected));
 }
}
// Temporary, owner-only opening stock import. Source grid is pasted locally, never stored in Git.
let belOpeningContext=null;
// RFC 4180 CSV, including quoted multiline comments and original whitespace.
function parseBelHistoryCsv(raw,wz=false,ze=false){
 const rows=[];let row=[],cell='',quoted=false,closed=false;
 const finishCell=()=>{row.push(cell);cell='';closed=false;};
 const finishRow=()=>{finishCell();rows.push(row);row=[];};
 const input=raw.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
 for(let i=0;i<input.length;i++){
  const c=input[i];
  if(quoted){if(c==='"'){if(input[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
  if(c===','){finishCell();continue;}
  if(c==='\n'){finishRow();continue;}
  if(closed)throw Error('Nieprawidłowy format CSV.');
  if(c==='"'){if(cell)throw Error('Nieprawidłowe cudzysłowy CSV.');quoted=true;}else cell+=c;
 }
 if(quoted)throw Error('Niezakończone pole CSV.');
 if(cell||row.length||closed)finishRow();
 if(ze){
  if(rows[0]?.[1]!=='Data'||rows[1]?.[1]!=='Ekipa \\ Trasa'||rows[2]?.[0]!=='Index'||rows[2]?.[1]!=='Nazwa')throw Error('Wybierz CSV zakładki Serwisy z MagBelleville.');
  return rows.filter(r=>r.some(Boolean)).map(r=>{if(r.slice(47).some(Boolean))throw Error('Nieprawidłowy wiersz Serwisy.');return r.slice(0,47);});
 }
 const header=rows.shift();
 const width=wz?110:109,dir=wz?'WZ':'PZ';
 if(!header||header[0]!==(wz?'Nr WZ':'Nr Pz')||header[width-2]!=='ID sesji'||header[width-1]!=='ID wysyłki')throw Error('Wybierz CSV zakładki '+dir+' z MagBelleville.');
 return rows.filter(r=>r.some(Boolean)).map(r=>{if(!r[0]||r.slice(width).some(Boolean))throw Error('Nieprawidłowy wiersz '+dir+'.');return r.slice(0,width);});
}
function belOpeningMode(){
 if(!belTestOwner()||!belTestData)return null;
 if(isBellevilleDemoDocuments()&&state.view==='pz'&&belTestData.historyPzAvailable)return 'pz';
 if(isBellevilleDemoDocuments()&&state.view==='wz'&&belTestData.historyWzAvailable)return 'wz';
 if(isBellevilleTeamSupplyDemo()&&belTestData.historyZeAvailable)return 'ze';
 if(!isBellevilleStock())return null;
 if(state.stockTab==='parts'&&belTestData.openingPartsAvailable)return 'parts';
 if(state.stockTab==='modules'&&belTestData.openingModulesAvailable)return 'modules';
 return null;
}
function openBelOpeningImport(){
 const mode=belOpeningMode();if(!mode)return;
 const parts=mode==='parts',wz=mode==='wz',ze=mode==='ze',pz=mode==='pz'||wz;
 const dialog=$('belOpeningDialog');if(dialog.open)return;
 belOpeningContext={user:state.user,parts,pz,wz,ze,rows:null,mapping:null,mappingDigest:null,busy:false};
 $('belOpeningFile').accept=pz||ze?'.csv,text/csv':'.json,application/json';
 $('belOpeningTitle').textContent=ze?'Import historii ZE':pz?'Import historii '+(wz?'WZ':'PZ'):parts?'Import stanu początkowego części':'Import stanu początkowego modułów';
 $('belOpeningDescription').textContent=ze?'Wybierz plik CSV zakładki Serwisy z MagBelleville. Zapis obejmie 44 wizyty, bez zmian stanów magazynowych. Trzy wpisy X1 zachowano zgodnie ze źródłem.':pz?'Wybierz plik CSV zakładki '+(wz?'WZ':'PZ')+' z MagBelleville. Zapis obejmie '+(wz?'60':'62')+' dokumenty, bez zmian stanów i etykiet.':parts?'Wybierz plik Belleville_import_czesci.json. System sprawdzi indeksy, SAP i ilości: 114 dodatnich, 74 zerowe (w tym 9 skorygowanych), 10 nieustalonych.':'Wybierz plik Belleville_import_moduly.json. System sprawdzi numery seryjne, statusy i typy: 183 OK i 260 NOK.';
 $('belOpeningFile').value='';$('belOpeningFile').disabled=false;$('belOpeningCancel').disabled=false;
 $('belOpeningMapping').replaceChildren();$('belOpeningStatus').textContent='Wybierz przygotowany plik importu.';
 $('belOpeningSave').disabled=true;
 dialog.showModal();
}
function showBelOpeningMapping(mapping,parts=false,pz=false,ze=false){
 const table=document.createElement('table');table.className='table';
 const head=table.createTHead().insertRow();
 for(const label of (ze?['Dokument','Data','Ekipa','Przyjęto (szt.)','Wydano (szt.)']:pz?['Dokument','Data i godzina','Moduły','Części']:parts?['Indeks z arkusza','Nazwa w katalogu','Stan źródłowy','Stan do importu']:['Typ z arkusza','Typ w katalogu','OK','NOK'])){const th=document.createElement('th');th.textContent=label;head.append(th);}
 const body=table.createTBody();
 for(const m of mapping){
  const row=body.insertRow();
  for(const value of (ze?[m.id,m.date,m.crew,m.received,m.issued]:pz?[m.id,m.date,m.modules,m.parts]:parts?[m.sourceIndex,m.name,m.sourceQty??'—',m.qty??'—']:[m.sourceType,m.group+' / '+m.name,m.ok,m.nok]))row.insertCell().textContent=String(value);
 }
 $('belOpeningMapping').replaceChildren(table);
}
async function requestBelOpening(kind,rows,mappingDigest){
 const response=await fetch('/api/fr-belleville-operations',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,rows,mappingDigest})});
 const data=await response.json().catch(()=>({}));if(!response.ok||!data.ok)throw Error(data.error||'Nie potwierdzono operacji. Zsynchronizuj przed ponowną próbą.');
 return data;
}
$('belOpeningFile').addEventListener('change',async e=>{
 const c=belOpeningContext,file=e.target.files?.[0];if(!c||!file||c.busy||c.user!==state.user)return;
 c.rows=null;c.mapping=null;c.mappingDigest=null;c.busy=true;
 $('belOpeningSave').disabled=true;$('belOpeningMapping').replaceChildren();$('belOpeningStatus').textContent='Sprawdzanie pliku i katalogu…';
 $('belOpeningFile').disabled=true;$('belOpeningCancel').disabled=true;
 try{
  if(file.size>100000)throw Error('Nieprawidłowy rozmiar pliku.');
  const raw=await file.text();let rows;
  if(c.pz||c.ze)rows=parseBelHistoryCsv(raw,c.wz,c.ze);
  else{
   const pack=JSON.parse(raw);
   const format=c.parts?'GPBS-BELLEVILLE-OPENING-PARTS-v1':'GPBS-BELLEVILLE-OPENING-MODULES-v1';
   if(pack?.format!==format||pack.source!=='MagBelleville'||!Array.isArray(pack.rows))throw Error('Wybierz właściwy przygotowany plik importu.');
   rows=pack.rows;
  }
  const data=await requestBelOpening(c.ze?'HISTORY_ZE_PREVIEW':c.pz?(c.wz?'HISTORY_WZ_PREVIEW':'HISTORY_PZ_PREVIEW'):c.parts?'OPENING_PARTS_PREVIEW':'OPENING_MODULES_PREVIEW',rows);
  if(c!==belOpeningContext||c.user!==state.user)return;
  c.rows=rows;c.mapping=data.mapping;c.mappingDigest=data.mappingDigest;
  showBelOpeningMapping(data.mapping,c.parts,c.pz,c.ze);
  $('belOpeningStatus').textContent=c.ze?'Zgodność ze źródłem potwierdzona: '+data.positions+' ZE, wydano '+data.issuedQty+' szt. ('+data.issuedRows+' poz.), przyjęto '+data.receivedQty+' szt. ('+data.receivedRows+' poz.).':c.pz?'Zgodność ze źródłem potwierdzona: '+data.positions+' '+(c.wz?'WZ':'PZ')+', '+data.modules+' modułów ('+data.okCount+' OK, '+data.nokCount+' NOK), '+data.parts+' pozycji części ('+data.partQty+' szt.).':c.parts?'Zgodność ze źródłem potwierdzona: '+data.positions+' pozycji, '+data.total+' szt., '+data.zero+' stanów zerowych, '+data.unknown+' nieustalonych. Skorygowano '+data.corrected+' ujemnych stanów.':'Zgodność ze źródłem potwierdzona: '+data.okCount+' OK + '+data.nokCount+' NOK = '+data.modules+'. Wszystkie typy dopasowane.';
  $('belOpeningSave').disabled=false;
 }catch(error){if(c===belOpeningContext)$('belOpeningStatus').textContent=error.message||'Nie można odczytać pliku.';}
 finally{c.busy=false;if(c===belOpeningContext){$('belOpeningFile').disabled=false;$('belOpeningCancel').disabled=false;$('belOpeningFile').value='';}}
});
$('belOpeningCancel').addEventListener('click',()=>{if(!belOpeningContext?.busy)$('belOpeningDialog').close();});
$('belOpeningDialog').addEventListener('cancel',e=>{if(belOpeningContext?.busy)e.preventDefault();});
$('belOpeningDialog').addEventListener('close',()=>{if($('belOpeningDialog').open)return;if(!belOpeningContext?.busy)belOpeningContext=null;$('belOpeningFile').value='';$('belOpeningMapping').replaceChildren();});
$('belOpeningSave').addEventListener('click',async()=>{
 const c=belOpeningContext;if(!c?.rows||!c.mappingDigest||c.busy||c.user!==state.user||!belTestOwner())return;
 c.busy=true;
 const controls=[$('belOpeningSave'),$('belOpeningCancel'),$('belOpeningFile')];
 controls.forEach(x=>x.disabled=true);
 try{
  if(!await window.GPBSDialogs.confirm(c.ze?'Zaimportować 44 historyczne ZE bez zmian stanów magazynowych? Trzy identyczne wpisy X1 pozostaną osobnymi dokumentami.':c.pz?'Zaimportować '+(c.wz?'60 historycznych WZ':'62 historyczne PZ')+' bez zmian stanów magazynowych?':c.parts?'Zapisać stan początkowy 198 części (12428 szt.)? 9 ujemnych stanów zmieni się na zero, 10 pozostanie nieustalonych.':'Zapisać 443 moduły jako stan początkowy? Operacja nie tworzy PZ ani etykiet.','Import stanu początkowego'))return;
  if(c.user!==state.user||!belTestOwner())return;
  const data=await requestBelOpening(c.ze?'HISTORY_ZE':c.pz?(c.wz?'HISTORY_WZ':'HISTORY_PZ'):c.parts?'OPENING_PARTS':'OPENING_MODULES',c.rows,c.mappingDigest);
  if(c.user!==state.user||c!==belOpeningContext)return;
  const mapping=new Map(data.mapping.map(x=>[x.sourceType,x.typeId]));
  const rows=c.pz||c.ze?c.rows:c.rows.map(m=>({...m,typeId:mapping.get(m.sourceType)}));
  $('belOpeningDialog').close();await render();
  const verified=belTestData&&(c.ze?
    data.mapping.length===44&&data.mapping.every(m=>{const v=belTestData.visits.find(n=>n.id===m.id&&n.historical);const col=m.sourceColumn-1;const expected=rows.slice(3).flatMap((r,i)=>r[col]?[[i+4,r[0],r[1],r[col]]]:[]);return v&&v.sourceColumn===m.sourceColumn&&v.date===rows[0][col]&&v.crew===rows[1][col]&&JSON.stringify(v.sourceLines)===JSON.stringify(expected)&&v.lines.length===expected.length&&v.lines.every((l,i)=>l.sourceIndex===expected[i][1]&&l.name===expected[i][2]&&l.received===Math.max(0,Number(expected[i][3]))&&l.issued===Math.max(0,-Number(expected[i][3])));}):c.pz?
    rows.every((r,i)=>{const d=belTestData.documents.find(n=>n.id===(c.wz?'WZ-':'PZ-')+String(i+1).padStart(4,'0')&&n.historical);return d&&JSON.stringify(d.sourceRow)===JSON.stringify(Array.from({length:c.wz?110:109},(_,j)=>r[j]??''));}):c.parts?
    belTestData.parts.length===data.mapping.length&&data.mapping.every(m=>belTestData.parts.some(n=>n.key==='PART:'+m.partId&&n.quantity===m.qty)):
    belTestData.modules.length===rows.length&&rows.every(m=>belTestData.modules.some(n=>n.serial===m.serial&&n.status===m.status&&n.typeId===m.typeId&&n.sourceType===m.sourceType)));
  if(!verified)errorBanner('Zapis potwierdzony, ale odczyt kontrolny wymaga ponownej synchronizacji.');
  else errorBanner('');
 }catch(e){if(c.user===state.user&&c===belOpeningContext)$('belOpeningStatus').textContent=e.message;}
 finally{c.busy=false;if(c===belOpeningContext){controls.forEach(x=>x.disabled=false);$('belOpeningSave').disabled=!c.mappingDigest;if(!$('belOpeningDialog').open)belOpeningContext=null;}}
});
$('belOpeningImport').addEventListener('click',openBelOpeningImport);
function syncBelOpeningImport(){
 const mode=belOpeningMode(),button=$('belOpeningImport');
 button.textContent=mode==='pz'||mode==='wz'||mode==='ze'?'Import historii '+mode.toUpperCase():'Import stanu początkowego';
 button.classList.toggle('hidden',!mode);
}
let belleExportSelection=null;
function openBellevilleModuleExport(){
 hideBelleReceiptTip();
 if(!isBellevilleStock()||state.stockTab!=='modules')return;
 if(!belTestData?.moduleCatalogue){errorBanner('Najpierw pobierz aktualne stany magazynowe.');return;}
 const current=state.bellevilleModuleStatus;
 const statuses=new Set(current==='ok'?['OK']:current==='nok'?['NOK']:['OK','NOK']);
 // Both statuses are already in the loaded inventory; selection is entirely local.
 const groups=belleModuleGroups(belTestData.modules,belTestData.moduleCatalogue).map(g=>({...g,types:g.types.map((t,i)=>({...t,key:g.id+':'+i}))}));
 belleExportSelection={groups,statuses,selectedGroups:new Set(),selectedTypes:new Set(),initializedGroups:new Set(),step:1};
 $('modal').classList.remove('hidden');
 $('modal').querySelector('.modal-card').classList.add('bovis-export-dialog');
 drawBellevilleExportStep();
}
function belleExportTypes(model){return model.groups.filter(g=>model.selectedGroups.has(g.id)).flatMap(g=>g.types);}
function belleExportItems(model,type){return type.items.filter(m=>model.statuses.has(String(m.status).toUpperCase()));}
function belleExportRows(model){
 return model.groups.filter(g=>model.selectedGroups.has(g.id)).flatMap(g=>g.types.filter(t=>model.selectedTypes.has(t.key)).flatMap(t=>belleExportItems(model,t).map(m=>[g.name,t.type,m.status,m.serial])));
}
function drawBellevilleExportStep(){
 const m=belleExportSelection;if(!m)return;
 const esc=escapeHtml,body=$('modalBody'),step=m.step;
 const label=(attr,key,title,checked)=>'<label><input type="checkbox" '+attr+'="'+esc(key)+'" '+(checked?'checked':'')+'><span>'+esc(title)+'</span></label>';
 const groupList=m.groups;
 const types=belleExportTypes(m);
 const statusLabel=['OK','NOK'].filter(s=>m.statuses.has(s)).join(' / ');
 const content=step===1
 ?'<div class="fr-paris-export-section"><h3>Stan modułów</h3><div class="fr-paris-export-type-grid">'+['OK','NOK'].map(s=>label('data-belle-export-status',s,s,m.statuses.has(s))).join('')+'</div></div>'+
 '<div class="fr-paris-export-section"><h3>1. Wybierz grupy modułów</h3><label class="fr-paris-export-all"><input type="checkbox" data-belle-export-all-groups '+(groupList.length&&groupList.every(g=>m.selectedGroups.has(g.id))?'checked':'')+'> Zaznacz wszystkie grupy</label><div class="fr-paris-export-type-grid">'+groupList.map(g=>label('data-belle-export-group',g.id,g.name,m.selectedGroups.has(g.id))).join('')+'</div></div>'
 :'<div class="fr-paris-export-section"><h3>2. Wybierz typy modułów</h3><label class="fr-paris-export-all"><input type="checkbox" data-belle-export-all-types '+(types.length&&types.every(t=>m.selectedTypes.has(t.key))?'checked':'')+'> Zaznacz wszystkie typy</label>'+groupList.filter(g=>m.selectedGroups.has(g.id)).map(g=>'<div class="belle-export-group"><h3>'+esc(g.name)+'</h3>'+(!g.types.length?'<p>Brak typów w katalogu.</p>':'<label class="fr-paris-export-all"><input type="checkbox" data-belle-export-group-types="'+esc(g.id)+'" '+(g.types.every(t=>m.selectedTypes.has(t.key))?'checked':'')+'> Wszystkie w grupie</label><div class="fr-paris-export-type-grid">'+g.types.map(t=>label('data-belle-export-type',t.key,t.type+' – '+belleExportItems(m,t).length+' szt.',m.selectedTypes.has(t.key))).join('')+'</div>')+'</div>').join('')+'</div>';
 body.innerHTML='<div class="fr-paris-export-ui"><h2 id="modalTitle">Eksport modułów — Belleville '+esc(statusLabel)+'</h2>'+content+
 '<div class="fr-paris-export-actions">'+(step===1?'<button type="button" class="btn dark" data-belle-export-next '+(!m.selectedGroups.size||!m.statuses.size?'disabled':'')+'>Dalej</button>':'<button type="button" class="btn outline" data-belle-export-back>Wróć</button><button type="button" class="btn dark" data-belle-export-download '+(!belleExportRows(m).length?'disabled':'')+'>Pobierz Excel (.xlsx)</button>')+'</div>'+(step===2?'<p class="fr-paris-export-result">Wybrano '+belleExportRows(m).length+' modułów.</p>':'')+'</div>';
}
function downloadBellevilleModuleXlsx(){
 const m=belleExportSelection;if(!m||m.step!==2||!belleExportRows(m).length||!isBellevilleStock())return;
 try{
  const groups=m.groups.filter(g=>m.selectedGroups.has(g.id)).map(g=>({...g,types:g.types.filter(t=>m.selectedTypes.has(t.key))}));
  const status=m.statuses.size===2?'both':m.statuses.has('OK')?'ok':'nok';
  const suffix=status==='both'?'OK_NOK':status.toUpperCase();
  const sheets=window.GPBSStockExport.stockSheets(groups,status);
  window.GPBSStockExport.download(sheets,'Belleville_moduly_'+suffix+'_'+new Date().toISOString().slice(0,10));
  closeModal();
 }catch{
  const body=$('modalBody');let msg=body.querySelector('.belle-export-error');
  if(!msg){msg=document.createElement('p');msg.className='belle-export-error';msg.setAttribute('role','alert');body.append(msg);}
  msg.textContent='Nie udało się rozpocząć pobierania pliku Excel. Spróbuj ponownie.';
 }
}
document.addEventListener('change',e=>{
 const m=belleExportSelection;if(!m||$('modal').classList.contains('hidden'))return;
 const b=e.target,set=(s,k)=>b.checked?s.add(k):s.delete(k);
 if(b.matches('[data-belle-export-status]'))set(m.statuses,b.dataset.belleExportStatus);
 else if(b.matches('[data-belle-export-all-groups]')){m.selectedGroups=new Set(b.checked?m.groups.map(g=>g.id):[]);}
 else if(b.matches('[data-belle-export-group]'))set(m.selectedGroups,b.dataset.belleExportGroup);
 else if(b.matches('[data-belle-export-all-types]')){for(const t of belleExportTypes(m))set(m.selectedTypes,t.key);}
 else if(b.matches('[data-belle-export-group-types]')){for(const t of m.groups.find(g=>g.id===b.dataset.belleExportGroupTypes)?.types||[])set(m.selectedTypes,t.key);}
 else if(b.matches('[data-belle-export-type]'))set(m.selectedTypes,b.dataset.belleExportType);
 else return;
 drawBellevilleExportStep();
});
document.addEventListener('click',e=>{
 const m=belleExportSelection;if(!m)return;
 if(e.target.closest('[data-belle-export-next]')&&m.selectedGroups.size&&m.statuses.size){m.step=2;for(const g of m.groups.filter(g=>m.selectedGroups.has(g.id)&&!m.initializedGroups.has(g.id))){for(const t of g.types)m.selectedTypes.add(t.key);m.initializedGroups.add(g.id);}drawBellevilleExportStep();}
 else if(e.target.closest('[data-belle-export-back]')){m.step=1;drawBellevilleExportStep();}
 else if(e.target.closest('[data-belle-export-download]'))downloadBellevilleModuleXlsx();
});
let belleReceiptTimer=null,belleReceiptTarget=null,belleReceiptTip=null;
function hideBelleReceiptTip(){
 clearTimeout(belleReceiptTimer);belleReceiptTimer=null;belleReceiptTarget=null;
 if(belleReceiptTip)belleReceiptTip.hidden=true;
}
function belleSerialCell(m,serviceMap){
 if(!m)return '<td></td>';
 const svc=window.GPBSBellevilleServiceStatus,marker=m.status==='NOK'&&serviceMap&&svc?svc.icon(svc.statusOf(m,serviceMap)):'';
 return '<td class="belle-serial-cell">'+marker+'<span class="belle-serial-receipt" data-receipt-date="'+escapeHtml(m.receiptDate||'')+'" data-receipt-route="'+escapeHtml(m.receiptRoute||'')+'">'+escapeHtml(m.serial)+'</span>'+(m.manuallyAdded?'<span class="bel-manual-star" title="Moduł dodany ręcznie" aria-label="Dodany ręcznie">*</span>':'')+(belTestOwner()?'<button type="button" class="bel-module-edit" data-bel-module-edit="'+escapeHtml(m.serial)+'" aria-label="Edytuj '+escapeHtml(m.serial)+'" title="Edytuj moduł">✎</button>':'')+'</td>';
}
function showBelleReceiptTip(target){
 hideBelleReceiptTip();belleReceiptTarget=target;
 belleReceiptTimer=setTimeout(()=>{
  if(belleReceiptTarget!==target||!target.isConnected||!isBellevilleStock()||state.stockTab!=='modules')return;
  if(!belleReceiptTip){belleReceiptTip=document.createElement('div');belleReceiptTip.className='belle-receipt-tip';belleReceiptTip.setAttribute('role','tooltip');document.body.append(belleReceiptTip);}
  const raw=target.dataset.receiptDate;
  const date=/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw.split('-').reverse().join('.'):raw;
  belleReceiptTip.textContent=date?'Przyjęcie: '+date+'\nTrasa: '+(target.dataset.receiptRoute||'Brak danych'):'Brak zapisanego przyjęcia PZ dla tego modułu.';
  belleReceiptTip.hidden=false;
  const rect=target.getBoundingClientRect(),tip=belleReceiptTip.getBoundingClientRect();
  belleReceiptTip.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-tip.width-8))+'px';
  belleReceiptTip.style.top=(rect.bottom+8+tip.height<=window.innerHeight?rect.bottom+8:Math.max(8,rect.top-tip.height-8))+'px';
 },1000);
}
let belleCopyNotice=null,belleCopyTimer=null;
function showBelleCopyNotice(message){
 if(!belleCopyNotice){belleCopyNotice=document.createElement('div');belleCopyNotice.className='belle-copy-notice';belleCopyNotice.setAttribute('role','status');document.body.append(belleCopyNotice);}
 clearTimeout(belleCopyTimer);belleCopyNotice.hidden=false;belleCopyNotice.textContent=message;
 belleCopyTimer=setTimeout(()=>{belleCopyNotice.hidden=true;},1800);
}
$('tableArea').addEventListener('dblclick',async e=>{
 const cell=e.target.closest('.belle-serial-cell');
 if(e.target.closest('[data-bel-module-edit]'))return;
 const target=cell?.querySelector('.belle-serial-receipt');
 if(!target||!isBellevilleStock()||state.stockTab!=='modules')return;
 e.preventDefault();hideBelleReceiptTip();
 try{
  await navigator.clipboard.writeText(target.textContent);
  const selection=window.getSelection();
  if(selection?.anchorNode&&cell.contains(selection.anchorNode))selection.removeAllRanges();
  showBelleCopyNotice('Skopiowano numer seryjny');
 }catch{showBelleCopyNotice('Nie udało się skopiować numeru seryjnego');}
});
$('tableArea').addEventListener('pointerover',e=>{const target=e.target.closest('.belle-serial-receipt');if(target&&target!==belleReceiptTarget&&e.pointerType!=='touch')showBelleReceiptTip(target);});
$('tableArea').addEventListener('pointerout',e=>{if(belleReceiptTarget&&e.target===belleReceiptTarget&&!belleReceiptTarget.contains(e.relatedTarget))hideBelleReceiptTip();});
window.addEventListener('scroll',hideBelleReceiptTip,true);
window.addEventListener('resize',hideBelleReceiptTip);
let belCorrectionContext=null,belCorrectionBusy=false;
function belCanCorrect(){return belTestOwner()&&isBellevilleStock()&&state.stockTab==='modules'&&Boolean(belTestData?.moduleCatalogue);}
function openBelCorrection(serial=null){
 if(!belCanCorrect()||belCorrectionBusy)return;
 const dialog=$('belModuleCorrectionDialog');if(dialog.open)return;
 const before=serial?belTestData.modules.find(m=>m.serial===serial):null;
 if(serial&&!before)return;
 hideBelleReceiptTip();
 belCorrectionContext={user:state.user,before:before?{serial:before.serial,type:before.type,status:before.status,typeId:before.typeId||null,receiptDate:before.receiptDate??null,receiptRoute:before.receiptRoute??null}:null,requestId:crypto.randomUUID()};
 $('belModuleCorrectionTitle').textContent=before?'Edytuj moduł':'Dodaj moduł';
 $('belCorrectionSerial').value=before?.serial||'';
 const select=$('belCorrectionType');select.replaceChildren(new Option('Wybierz typ modułu',''));
 const catalogue=belTestData.moduleCatalogue;
 for(const group of catalogue.groups||[]){
  const optgroup=document.createElement('optgroup');optgroup.label=group.name;
  for(const t of catalogue.types||[])if(t.groupId===group.id&&(Number(t.active)||t.id===before?.catalogueTypeId))optgroup.append(new Option(t.name,t.id));
  if(optgroup.children.length)select.append(optgroup);
 }
 select.value=before?.catalogueTypeId||'';
 $('belCorrectionStatus').value=before?.status||(state.bellevilleModuleStatus==='nok'?'NOK':'OK');
 $('belModuleCorrectionDelete').classList.toggle('hidden',!before);
 $('belCorrectionCommentField').classList.toggle('hidden',!before);
 $('belCorrectionComment').value='';
 $('belCorrectionError').textContent='';
 dialog.showModal();$('belCorrectionSerial').focus();
}
function gpbsOfficeConfirm(message,title='Potwierdzenie'){return window.GPBSDialogs.confirm(message,title);}
async function submitBelCorrection(action){
 const ctx=belCorrectionContext,dialog=$('belModuleCorrectionDialog');
 if(!ctx||ctx.user!==state.user||!belCanCorrect()||belCorrectionBusy||!dialog.open)return;
 const before=ctx.before;
 if(action==='DELETE'){
  if(!before||!await gpbsOfficeConfirm('Czy usunąć moduł '+before.serial+' ze stanu magazynowego?','Usunięcie modułu ze stanu magazynowego'))return;
  if(ctx!==belCorrectionContext||ctx.user!==state.user||!belCanCorrect()||belCorrectionBusy||!dialog.open)return;
 }
 const after=action==='DELETE'?null:{serial:$('belCorrectionSerial').value.trim().replace(/\s+/g,'').toUpperCase(),typeId:$('belCorrectionType').value,status:$('belCorrectionStatus').value};
 if(after&&(!/^[A-Z0-9][A-Z0-9._/-]*$/.test(after.serial)||!/\d/.test(after.serial)||!after.typeId||!['OK','NOK'].includes(after.status))){$('belCorrectionError').textContent='Sprawdź numer seryjny, typ i stan.';return;}
 const comment=before?$('belCorrectionComment').value.trim():'';
 const body={kind:'MODULE_CORRECTION',action,requestId:ctx.requestId,before,after,comment};
 // Reuse request ID on a retry of the same operation, but not after changing input.
 const fingerprint=JSON.stringify([action,before,after,...(comment?[comment]:[])]);
 if(ctx.fingerprint&&ctx.fingerprint!==fingerprint){ctx.requestId=crypto.randomUUID();body.requestId=ctx.requestId;}
 ctx.fingerprint=fingerprint;
 const controls=['belModuleCorrectionSave','belModuleCorrectionDelete','belModuleCorrectionClose','belCorrectionSerial','belCorrectionType','belCorrectionStatus','belCorrectionComment'].map($);
 belCorrectionBusy=true;controls.forEach(b=>b.disabled=true);$('belCorrectionError').textContent='';
 try{
  const response=await fetch('/api/fr-belleville-operations',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się zapisać korekty.');
  if(state.user!==ctx.user)return;
  // Server returns its authoritative projection; no separate stock reload is needed.
  ++belTestSeq;belTestData=data;belTestError='';
  window.GPBSBellevilleDocsDemo?.setTestDocuments(data.documents);
  window.GPBSBellevilleTeamSupplyDemo?.setTestVisits(data.visits);
  dialog.close();
  if(isBellevilleStock()&&state.stockTab==='modules'){drawBellevilleModules();drawBellevilleTestPanel();}
  showBelleCopyNotice(action==='DELETE'?'Moduł usunięty':'Korekta zapisana');
 }catch(error){if(state.user===ctx.user&&dialog.open)$('belCorrectionError').textContent=error.message||'Nie udało się zapisać korekty.';}
 finally{belCorrectionBusy=false;controls.forEach(b=>b.disabled=false);}
}
function openBelPartCorrection(id){
 if(!belCanCorrectPart()||belPartCorrectionBusy)return;
 const list=belPartCorrectionRows;
 if(list?.user!==state.user||list.scope!==partScope())return;
 const p=list.parts.find(x=>x.id===id);if(!p)return;
 const current=belTestData.parts.find(x=>x.key==='PART:'+id);
 const before=current?current.quantity:0,dialog=$('belPartCorrectionDialog');
 if(dialog.open)return;
 belPartCorrectionContext={user:state.user,scope:partScope(),partId:id,before,requestId:crypto.randomUUID()};
 $('belPartCorrectionName').textContent=p.name;
 $('belPartCorrectionBefore').textContent=before===null?'Nieustalony':before+' szt.';
 $('belPartCorrectionQty').value=before===null?'':String(before);
 $('belPartCorrectionComment').value='';
 $('belPartCorrectionError').textContent='';
 dialog.showModal();$('belPartCorrectionQty').focus();$('belPartCorrectionQty').select();
}
async function submitBelPartCorrection(){
 const ctx=belPartCorrectionContext,dialog=$('belPartCorrectionDialog');
 if(!ctx||ctx.user!==state.user||ctx.scope!==partScope()||!belCanCorrectPart()||belPartCorrectionBusy||!dialog.open)return;
 const raw=$('belPartCorrectionQty').value.trim(),after=Number(raw),comment=$('belPartCorrectionComment').value.trim();
 if(!/^\d+$/.test(raw)||!Number.isSafeInteger(after)||after>100000000){$('belPartCorrectionError').textContent='Wpisz nieujemną liczbę całkowitą.';return;}
 if(after===ctx.before){dialog.close();return;}
 const fingerprint=JSON.stringify([ctx.partId,ctx.before,after,comment]);
 if(ctx.fingerprint&&ctx.fingerprint!==fingerprint)ctx.requestId=crypto.randomUUID();
 ctx.fingerprint=fingerprint;
 const controls=['belPartCorrectionSave','belPartCorrectionClose','belPartCorrectionQty','belPartCorrectionComment'].map($);
 belPartCorrectionBusy=true;controls.forEach(b=>b.disabled=true);$('belPartCorrectionError').textContent='';
 try{
  const response=await fetch('/api/fr-belleville-operations',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'PART_CORRECTION',partId:ctx.partId,before:ctx.before,after,comment,requestId:ctx.requestId})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok||!Array.isArray(data.parts))throw Error(data.error||'Nie udało się zapisać korekty.');
  if(state.user!==ctx.user)return;
  if(belTestData){++belTestSeq;belTestData={...belTestData,parts:data.parts};}
  if(dialog.open)dialog.close();
  const list=belPartCorrectionRows;
  if(belCanCorrectPart()&&list?.user===state.user&&list.scope===partScope())drawStocks(list.parts,list.warehouseId);
  showBelleCopyNotice('Korekta stanu zapisana');
 }catch(error){if(state.user===ctx.user&&dialog.open)$('belPartCorrectionError').textContent=error.message||'Nie udało się zapisać korekty.';}
 finally{belPartCorrectionBusy=false;controls.forEach(b=>b.disabled=false);}
}
$('tableArea').addEventListener('click',e=>{const edit=e.target.closest('[data-bel-part-edit]');if(edit){e.preventDefault();e.stopPropagation();openBelPartCorrection(edit.dataset.belPartEdit);}});
$('tableArea').addEventListener('keydown',e=>{if(e.target.closest('[data-bel-part-edit]'))e.stopPropagation();});
$('belPartCorrectionForm').addEventListener('submit',e=>{e.preventDefault();void submitBelPartCorrection();});
$('belPartCorrectionClose').addEventListener('click',()=>{if(!belPartCorrectionBusy)$('belPartCorrectionDialog').close();});
$('belPartCorrectionDialog').addEventListener('cancel',e=>{if(belPartCorrectionBusy)e.preventDefault();});
$('belPartCorrectionDialog').addEventListener('close',()=>{if(!$('belPartCorrectionDialog').open)belPartCorrectionContext=null;});
function uppercaseBelCorrectionSerial(event){
 if(event.isComposing)return;
 const input=event.currentTarget,start=input.selectionStart,end=input.selectionEnd;
 const upper=input.value.toUpperCase();
 if(input.value!==upper){input.value=upper;if(start!==null&&end!==null)input.setSelectionRange(start,end);}
}
$('belCorrectionSerial').addEventListener('input',uppercaseBelCorrectionSerial);
$('belCorrectionSerial').addEventListener('compositionend',uppercaseBelCorrectionSerial);
$('belModuleAdd').addEventListener('click',()=>openBelCorrection());
$('tableArea').addEventListener('click',e=>{const edit=e.target.closest('[data-bel-module-edit]');if(edit){e.preventDefault();openBelCorrection(edit.dataset.belModuleEdit);}});
$('belModuleCorrectionClose').addEventListener('click',()=>{if(!belCorrectionBusy)$('belModuleCorrectionDialog').close();});
$('belModuleCorrectionDialog').addEventListener('cancel',e=>{if(belCorrectionBusy)e.preventDefault();});
$('belModuleCorrectionDialog').addEventListener('close',()=>{belCorrectionContext=null;});
$('belModuleCorrectionForm').addEventListener('submit',e=>{e.preventDefault();void submitBelCorrection(belCorrectionContext?.before?'EDIT':'ADD');});
$('belModuleCorrectionDelete').addEventListener('click',()=>void submitBelCorrection('DELETE'));
// Local UI state only; no additional warehouse reads.
const belleSerialOpenGroups=new Set();
function belleSerialGroupHeading(group,open){
 const esc=escapeHtml;
 return '<div class="belleville-serial-group-heading"><h3 class="belleville-serial-group-name">'+esc(group.name)+'</h3><button type="button" class="btn subtle belle-serial-toggle" data-belle-serial-toggle="'+esc(group.id)+'" aria-expanded="'+String(open)+'">'+(open?'Ukryj numery seryjne':'Pokaż numery seryjne')+'</button></div>';
}
function drawBellevilleModules(){
 hideBelleReceiptTip();
 const area=$('tableArea'),summary=state.bellevilleModuleStatus==='sum',status=state.bellevilleModuleStatus.toUpperCase();
 $('belModuleAdd').disabled=!belCanCorrect();
 syncModuleCategoryButtons(true);
 if(!belTestData?.moduleCatalogue){area.innerHTML='<div class="empty">'+escapeHtml(belTestError||'Wczytywanie stanów magazynowych…')+'</div>';$('tableFooter').textContent='';return;}
 const q=state.search.trim().toUpperCase(),esc=escapeHtml;
 const svc=window.GPBSBellevilleServiceStatus,serviceInfo=belTestData.serviceStatuses,serviceMap=status==='NOK'&&serviceInfo?.available&&svc?svc.lookup(serviceInfo):null;
 const groups=belleModuleGroups(belTestData.modules,belTestData.moduleCatalogue).filter(g=>state.moduleCategory==='all'||g.id===state.moduleCategory);
 if(summary){
  let ok=0,nok=0;
  const rows=groups.map(g=>'<tr class="module-group-row belleville-summary-group-row"><th scope="rowgroup">'+esc(g.name)+'</th><td colspan="3" class="belleville-summary-group-empty"></td></tr>'+(!g.types.length?'<tr><td colspan="4">Brak typów w katalogu.</td></tr>':'')+g.types.map(t=>{
   const a=t.items.filter(m=>m.status==='OK').length,b=t.items.filter(m=>m.status==='NOK').length;ok+=a;nok+=b;
   return '<tr><th scope="row" class="module-type">'+esc(t.type)+'</th><td class="num">'+a+'</td><td class="num">'+b+'</td><td class="num module-count-total">'+(a+b)+'</td></tr>';
  }).join('')).join('');
  area.innerHTML='<div class="belleville-module-table-scroll"><table class="table module-summary-table belleville-module-summary"><thead><tr><th>Typ modułu</th><th class="num">OK</th><th class="num">NOK</th><th class="num">SUMA</th></tr></thead><tbody>'+rows+'<tr class="module-grand-total"><th>ŁĄCZNIE</th><td class="num">'+ok+'</td><td class="num">'+nok+'</td><td class="num">'+(ok+nok)+'</td></tr></tbody></table></div>';
  $('tableFooter').textContent='Belleville · '+(ok+nok)+' modułów';noteSearch(0,0,'modułach');
 }else{
  let shown=0,total=0;
  const sections=groups.map(g=>{
   let cols=g.types.map(t=>({type:t.type,serials:t.items.filter(m=>m.status===status)}));total+=cols.reduce((n,t)=>n+t.serials.length,0);
   cols=cols.map(t=>({...t,stockCount:t.serials.length,serials:t.serials.filter(m=>!q||m.serial.includes(q)||String(m.type).toUpperCase().includes(q)||String(t.type).toUpperCase().includes(q)).sort((a,b)=>(state.sortReverse?-1:1)*a.serial.localeCompare(b.serial))})).filter(t=>!q||t.serials.length);
   if(!cols.length)return !q&&!g.types.length?'<section class="belleville-serial-group"><h3 class="belleville-serial-group-heading">'+esc(g.name)+'</h3><div class="empty">Brak typów w katalogu.</div></section>':'';if(state.sortReverse)cols.reverse();shown+=cols.reduce((n,t)=>n+t.serials.length,0);
   const open=belleSerialOpenGroups.has(g.id);
   const max=open?Math.max(1,...cols.map(t=>t.serials.length)):0;
   const rows=Array.from({length:max},(_,i)=>'<tr>'+cols.map(t=>belleSerialCell(t.serials[i],serviceMap)).join('')+'</tr>').join('');
   return '<section class="belleville-serial-group">'+belleSerialGroupHeading(g,open)+'<div class="belleville-serial-group-scroll"><table class="belleville-serial-grid"><thead><tr>'+cols.map(t=>'<th scope="col"><span class="belleville-serial-type">'+esc(t.type)+'</span> – '+t.stockCount+' szt.'+'</th>').join('')+'</tr></thead>'+(open?'<tbody>'+rows+'</tbody>':'')+'</table></div></section>';
  }).join('');
  area.innerHTML='<div class="belleville-module-serial-layout">'+(sections||'<div class="empty">Brak pasujących modułów.</div>')+(status==='NOK'&&svc?svc.legend(serviceInfo):'')+'</div>';$('tableFooter').textContent='Belleville · '+status+' · '+shown+' szt.';noteSearch(shown,total,'numerach seryjnych');
 }
}
function drawModules(){
  if(isBellevilleStock()){drawBellevilleModules();drawBellevilleTestPanel();return;}
  if(!isBovisStock()){
    $('tableArea').innerHTML='<div class="empty">Brak danych modułów. Ewidencja modułów nie jest jeszcze dostępna.</div>';
    $('tableFooter').textContent='Brak zapisanych modułów';
    noteSearch(0,0,'modułach');
    return;
  }
  const sample=isBovisParisStock();
  const search=state.search.trim().toLocaleLowerCase('pl');
  if(state.moduleCategory!=='all'){
    const group=MODULE_GROUPS.find(g=>g.id===state.moduleCategory);
    if(group)drawBovisParisSerials(group,search);
    return;
  }
  const visible=sample?BOVIS_PARIS_MODULE_EXAMPLES.filter(item=>!search||
    [item.group,item.type,MODULE_GROUPS.find(g=>g.id===item.group)?.name].some(x=>
      String(x||'').toLocaleLowerCase('pl').includes(search))):[];
  drawBovisParisSum(visible,search);
}
function drawAggregateModules(realSets){
  const all=MODULE_GROUPS.flatMap(group=>group.types.map(type=>({
    group:group.name,type
  })));
  const q=state.search.trim().toLocaleLowerCase('pl');
  const visible=all.filter(item=>!q||
    (item.group+' '+item.type).toLocaleLowerCase('pl').includes(q));
  const empty='<span class="aggregate-module-unknown" title="Brak danych o stanie">—</span>';
  // One narrow warehouse column: OK / NOK, not two wide columns per warehouse.
  const cell='<span class="aggregate-module-pair">'+empty+
    '<span class="aggregate-module-slash">/</span>'+empty+'</span>';
  const headers=[{label:'Grupa'},{label:'Typ modułu'},
    ...realSets.map(store=>({label:store.name+' (OK / NOK)',numeric:true})),
    {label:'SUMA (OK / NOK)',numeric:true}];
  const rows=visible.map(item=>'<tr><td class="aggregate-module-group">'+
    escapeHtml(item.group)+'</td><td class="aggregate-module-type">'+
    escapeHtml(item.type)+'</td>'+
    realSets.map(()=>'<td class="num">'+cell+'</td>').join('')+
    '<td class="num aggregate-module-total">'+cell+'</td></tr>').join('');
  $('tableArea').innerHTML=wrapTable(headers,rows||
    '<tr><td colspan="'+headers.length+'" class="office-aggregate-empty">'+
    'Brak pasujących typów modułów.</td></tr>',
    'aggregate-table aggregate-modules-table');
  const plural=(n,one,few,many)=>n===1?one:
    n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?few:many;
  $('tableFooter').textContent=visible.length+' '+
    plural(visible.length,'typ modułu','typy modułów','typów modułów')+' · '+
    realSets.length+' '+plural(realSets.length,'magazyn','magazyny','magazynów')+
    ' · OK / NOK · kreski oznaczają brak danych o ilościach';
  noteSearch(visible.length,all.length,'typach modułów');
}
function drawAggregate(realSets){
  // Stock rows are D1 reads for *authorized* warehouses only.
  // Union across all stores, rather than depending on first warehouse's catalog.
  const positions=new Map();
  const quantities=realSets.map(store=>{
    const map=new Map();
    for(const part of store.parts||[]){
      if(part?.id&&!positions.has(part.id))positions.set(part.id,part);
      if(part?.id)map.set(part.id,part.quantity);
    }
    return map;
  });
  const filtered=sortedFiltered([...positions.values()]);
  const headers=[
    {label:'Indeks SAP'},{label:'Nazwa części'},
    ...realSets.map(store=>({label:store.name,numeric:true})),
    {label:'SUMA',numeric:true}
  ];
  const rows=filtered.map(part=>{
    let total=0,known=0,unknown=0;
    const values=quantities.map(stock=>{
      const value=stock.get(part.id);
      if(value===null||value===undefined||!Number.isFinite(Number(value))){
        unknown++;
      }else{
        known++;
        total+=Number(value);
      }
      return '<td class="num">'+quantity(value)+'</td>';
    }).join('');
    const displayed=known?
      '<span'+(unknown?' title="Suma znanych stanów; '+unknown+' magazynów bez danych"':'')+'>'+escapeHtml(total)+'</span>':
      '<span title="Brak potwierdzonych stanów we wszystkich magazynach">—</span>';
    return '<tr><td>'+escapeHtml(part.sap_number||'—')+'</td>'+
      '<td>'+escapeHtml(part.name)+'</td>'+values+
      '<td class="num aggregate-total">'+displayed+'</td></tr>';
  }).join('');
  const tableRows=rows||'<tr><td colspan="'+headers.length+'" class="office-aggregate-empty">'+
    'Nie ma jeszcze aktualnych danych części dla tych magazynów.</td></tr>';
  $('tableArea').innerHTML=wrapTable(headers,tableRows,'aggregate-table');
  $('tableFooter').textContent=filtered.length+' pozycji · '+realSets.length+
    (realSets.length===1?' magazyn':realSets.length>=2&&realSets.length<=4?' magazyny':' magazynów')+
    ' · „—” oznacza nieustalony stan';
  noteSearch(filtered.length,positions.size,'częściach');
}
// PZ/WZ: show the team or supplier first and the registration below it.
 // Older sessions kept both in the single counterparty field ("HH | REJ: SK 12345");
 // newer sessions can have the registration in a separate D1 column.
function partyParts(value,registrationPlate=''){
  const raw=String(value??'').trim();
  const match=raw.match(/^([\s\S]*?)\s*(?:\|\s*|\r?\n\s*)REJ\s*:\s*([\s\S]+)$/i);
  return {
    name:(match?match[1]:raw).trim(),
    plate:String(registrationPlate||match?.[2]||'').trim()
  };
}
function partyHtml(value,registrationPlate=''){
  const {name,plate}=partyParts(value,registrationPlate);
  return '<span class="doc-party-lines"><span class="doc-party-name">'+
    escapeHtml(name||'—')+'</span>'+
    (plate?'<span class="doc-party-plate">'+escapeHtml(plate)+'</span>':'')+
    '</span>';
}
function cellButton(label,id,expanded){
  return '<button type="button" class="detail-btn" data-expand="'+escapeHtml(id)+'">'+
    (expanded?'Ukryj':'Pokaż '+label)+' <span aria-hidden="true">'+(expanded?'⌃':'⌄')+'</span></button>';
}
function drawNokStock(){
  const compact=state.warehouse==='PL-TYCHY'&&!state.preview;
  const parts=state.nokParts||[];
  const data=sortedFiltered(state.warehouse==='PL-TYCHY'
    ?parts.map(p=>p.stock_display_name?{...p,mainName:p.name,name:p.stock_display_name}:p):parts);
  const rows=data.map(p=>'<tr>'+
    '<td>'+escapeHtml(p.sap_number||'—')+'</td>'+
    '<td>'+(compact?escapeHtml(p.name):'<span class="office-nok-name">'+escapeHtml(p.name)+' <strong>NOK</strong></span>')+'</td>'+
    (compact?'':'<td>'+escapeHtml(p.part_number||'—')+'</td>')+
    '<td class="num">'+quantity(p.quantity)+'</td></tr>').join('');
  $('tableArea').innerHTML=wrapTable([
    {label:'Indeks SAP'},{label:'Nazwa części'},...(compact?[]:[{label:'Indeks magazynowy'}]),
    {label:'Stan NOK',numeric:true}
  ],rows,compact?'tychy-nok-table':'')||'<div class="empty">Brak części niekompletnych w tym magazynie.</div>';
  $('tableFooter').textContent=data.length+' pozycji NOK';
  noteSearch(data.length,(state.nokParts||[]).length,'częściach');
}


// FR-only compact header, shared by the existing Office screen.
function syncFrCrewToolbar(){
  const active=state.view==='frMovements'&&Boolean(state.frMovementCrew);
  $('app').classList.toggle('view-fr-crew-history',active);
  const surface=$('officeTableCard').querySelector('.table-toolbar');
  let bar=surface.querySelector('.fr-crew-toolbar');
  if(!active){bar?.remove();return;}
  if(!bar){
    bar=document.createElement('div');
    bar.className='fr-crew-toolbar';
    surface.prepend(bar);
  }
  const labels=[['all','Wszystkie'],['toulouse','Tuluza'],['paris','Paryż']];
  bar.innerHTML='<button type="button" class="fr-crew-back-compact" '+
    'data-fr-crew-back="1" aria-label="Wróć do ruchów magazynowych">‹ Powrót</button>'+
    '<strong class="fr-crew-compact-title">Historia ekipy '+escapeHtml(state.frMovementCrew)+'</strong>'+
    '<div class="fr-crew-warehouse-filter" role="group" aria-label="Filtruj wizyty według magazynu">'+
    labels.map(([key,label])=>'<button type="button" data-fr-warehouse-filter="'+key+
      '" aria-pressed="'+(state.frCrewWarehouseFilter===key)+'"'+
      (state.frCrewWarehouseFilter===key?' class="active"':'')+'>'+
      label+'</button>').join('')+'</div>'+
    '<span class="fr-crew-sample-indicator">Zapisane w D1</span>';
}
function drawFrCrewHistory({embed=false,crewOverride=null,visitsOverride=null,queryOverride=null}={}){
  const team=crewOverride||state.frMovementCrew;
  const all=visitsOverride||frCrewRealVisits(team);
  const chosen=all.filter(visit=>state.frCrewWarehouseFilter==='all'||
    visit.warehouseKey===state.frCrewWarehouseFilter);
  const query=String(queryOverride??state.search).trim().toLocaleLowerCase('pl');
  // Search the visit header or the part name. Looking up one part keeps
  // every visit column visible, so its movements can be compared over time.
  const visitMatches=visit=>[visit.date,visit.time,visit.team,visit.plate,
    frPreviewWarehouseName(visit.warehouseKey),visit.note]
    .join(' ').toLocaleLowerCase('pl').includes(query);
  const filterVisits=Boolean(query)&&chosen.some(visitMatches);
  const visits=filterVisits?chosen.filter(visitMatches):chosen;
  const catalogue=new Map();
  for(const visit of visits){
    for(const line of visit.lines){
      if(!catalogue.has(line.code))catalogue.set(line.code,{
        code:line.code,name:line.name,byVisit:new Map(),pickup:0,returned:0
      });
      const part=catalogue.get(line.code);
      const amount=part.byVisit.get(visit.id)||{pickup:0,returned:0};
      amount.pickup+=Number(line.pickup||0);
      amount.returned+=Number(line.returned||0);
      part.byVisit.set(visit.id,amount);
      part.pickup+=Number(line.pickup||0);
      part.returned+=Number(line.returned||0);
    }
  }
  const parts=[...catalogue.values()].filter(part=>
    !query||filterVisits||(part.code+' '+part.name)
      .toLocaleLowerCase('pl').includes(query))
    .sort((a,b)=>a.name.localeCompare(b.name,'pl')||a.code.localeCompare(b.code));
  const qty=n=>n>0?escapeHtml(n):'—';
  const visitHead=visits.map(visit=>
    '<th scope="colgroup" class="fr-matrix-visit" colspan="2" title="'+
      escapeHtml('Wizyta '+(all.length-all.indexOf(visit))+
        ' · '+frPreviewWarehouseName(visit.warehouseKey)+
        ' · '+visit.date+' · '+visit.time)+'">'+
      '<strong>'+escapeHtml(visit.date)+'</strong>'+
      '<small>'+escapeHtml(frPreviewWarehouseName(visit.warehouseKey))+'</small></th>'
  ).join('');
  const subHead=visits.map(()=>
    '<th class="fr-matrix-subhead" scope="col"><span>Ekipa</span> <span>pobrała</span></th>'+
    '<th class="fr-matrix-subhead fr-matrix-visit-end" scope="col"><span>Ekipa</span> <span>zostawiła</span></th>'
  ).join('');
  const rows=parts.map(part=>'<tr>'+
    '<td class="fr-matrix-index">'+escapeHtml(part.code)+'</td>'+
    '<th scope="row" class="fr-matrix-name">'+escapeHtml(part.name)+'</th>'+
    visits.map(visit=>{
      const value=part.byVisit.get(visit.id)||{pickup:0,returned:0};
      return '<td class="fr-matrix-number'+(value.pickup>0?' is-pickup':' is-empty')+'">'+qty(value.pickup)+'</td>'+
        '<td class="fr-matrix-number fr-matrix-visit-end'+
          (value.returned>0?' is-return':' is-empty')+'">'+qty(value.returned)+'</td>';
    }).join('')+
    '<td class="fr-matrix-number fr-matrix-total-pickup'+
      (part.pickup>0?'':' is-empty')+'">'+qty(part.pickup)+'</td>'+
    '<td class="fr-matrix-number fr-matrix-total-return'+
      (part.returned>0?'':' is-empty')+'">'+qty(part.returned)+'</td>'+
    '</tr>').join('');
  // Matching visit dates retains the whole visit. Matching a part shows
  // the same ten visit columns but only rows for that part.
  const compact=window.matchMedia('(max-width:720px)').matches;
  const indexWidth=compact?86:116,nameWidth=compact?150:238;
  // Narrow each Wydanie/Przyjęcie pair without shrinking the pinned part names.
  const visitWidth=compact?52:56,totalWidth=compact?66:70;
  const matrixWidth=indexWidth+nameWidth+visits.length*2*visitWidth+2*totalWidth;
  const columns='<col style="width:'+indexWidth+'px">'+
    '<col style="width:'+nameWidth+'px">'+
    Array.from({length:visits.length*2},()=>'<col style="width:'+visitWidth+'px">').join('')+
    Array.from({length:2},()=>'<col style="width:'+totalWidth+'px">').join('');
  const matrix='<div class="fr-crew-matrix-rail">'+
    '<button type="button" data-fr-crew-scroll="-1" aria-label="Przewiń wizyty w lewo">‹</button>'+
    '<div class="fr-crew-matrix-track" tabindex="0" role="region" aria-label="Przewijanie historii wizyt">'+
    '<div style="width:'+matrixWidth+'px;height:1px"></div></div>'+
    '<button type="button" data-fr-crew-scroll="1" aria-label="Przewiń wizyty w prawo">›</button>'+
    '</div>'+
    '<div class="fr-crew-matrix-viewport" tabindex="0" role="region" '+
    'aria-label="Tabela historii wizyt ekipy '+escapeHtml(team)+'">'+
    '<table class="fr-crew-matrix" style="width:'+matrixWidth+'px">'+
    '<colgroup>'+columns+'</colgroup>'+
    '<thead><tr>'+
    '<th class="fr-matrix-index" scope="col" rowspan="2">Indeks</th>'+
    '<th class="fr-matrix-name" scope="col" rowspan="2">Nazwa części</th>'+
    visitHead+
    '<th class="fr-matrix-total-title" scope="colgroup" colspan="2">SUMA</th>'+
    '</tr><tr>'+subHead+
    '<th class="fr-matrix-total-pickup" scope="col"><span>Ekipa</span> <span>pobrała</span></th>'+
    '<th class="fr-matrix-total-return" scope="col"><span>Ekipa</span> <span>zostawiła</span></th>'+
    '</tr></thead><tbody>'+
    (rows||'<tr><td class="fr-matrix-empty" colspan="'+(visits.length*2+4)+
      '">Brak pasujących części.</td></tr>')+
    '</tbody></table></div>';
  if(embed)return {markup:'<div class="fr-crew-history">'+matrix+'</div>',
    visits:visits.length,totalVisits:all.length,parts:parts.length};
  syncFrCrewToolbar();
  $('tableArea').innerHTML='<div class="fr-crew-history">'+matrix+'</div>';
  $('tableFooter').textContent=visits.length+' z '+all.length+
    ' wizyt ekipy '+team+' · '+parts.length+' części';
  $('searchNote').classList.toggle('hidden',!query);
  $('searchNote').textContent=query?
    'Znaleziono: '+parts.length+' części · '+visits.length+' wizyt.':'';
  attachFrCrewMatrixScroll();
}
function attachFrCrewMatrixScroll(){
  const scroll=$('tableArea').querySelector('.fr-crew-matrix-viewport');
  if(!scroll)return;
  const track=$('tableArea').querySelector('.fr-crew-matrix-track');
  // Keep the top scrollbar's scroll range equal to the table's range,
  // despite the always-visible arrow buttons on either side.
  track.firstElementChild.style.width=Math.max(track.clientWidth,
    scroll.scrollWidth-scroll.clientWidth+track.clientWidth)+'px';
  const position=Number(state.frCrewMatrixScroll)||0;
  scroll.scrollLeft=position;
  track.scrollLeft=position;
  scroll.addEventListener('scroll',()=>{
    state.frCrewMatrixScroll=scroll.scrollLeft;
    if(track.scrollLeft!==scroll.scrollLeft)track.scrollLeft=scroll.scrollLeft;
  });
  track.addEventListener('scroll',()=>{
    state.frCrewMatrixScroll=track.scrollLeft;
    if(scroll.scrollLeft!==track.scrollLeft)scroll.scrollLeft=track.scrollLeft;
  });
}

// One Office entry per BOX visit, with both columns as in Stock FR GPBS / WZ/PZ Ekipy.
// Permanent Office layout, now loaded from confirmed D1 visit movements.
function drawFrBoxMovements(){
  syncFrCrewToolbar();
  if(state.frMovementCrew){drawFrCrewHistory();return;}
  const key=state.preview?.warehouseKey;
  const entries=frBoxRealVisits(key);
  const query=state.search.trim().toLocaleLowerCase('pl');
  const matches=visit=>{
    if(!query)return true;
    const haystack=[visit.date,visit.time,visit.team,visit.plate,visit.note,
      ...visit.lines.flatMap(line=>[line.code,line.name])]
      .join(' ').toLocaleLowerCase('pl');
    return haystack.includes(query);
  };
  // Group order is newest ISO week first, then newest visit inside each week.
  const weekSort=(a,b)=>{
    const wa=frBoxWeek(a.date),wb=frBoxWeek(b.date);
    return wb.year-wa.year||wb.week-wa.week||frPreviewVisitSort(a,b);
  };
  const visible=entries.filter(matches).sort(weekSort);
  const sum=(visit,direction)=>visit.lines.reduce((acc,line)=>acc+Number(line[direction]||0),0);
  const qty=value=>Number(value)>0?escapeHtml(value):'—';
  const warehouse=state.preview?.warehouseName||'Box';
  const rows=visible.map(visit=>{
    const pickup=sum(visit,'pickup'),returned=sum(visit,'returned');
    const expanded=state.expanded===visit.id;
    const kind=pickup&&returned?'WZ/PZ':pickup?'Pobranie':'Zwrot';
    const badge=pickup&&returned?'mixed':pickup?'pickup':'return';
    const iso=frBoxWeek(visit.date);
    const lines=visit.lines.map(line=>'<tr>'+
      '<td>'+escapeHtml(line.code)+'</td>'+
      '<td>'+escapeHtml(line.name)+'</td>'+
      '<td class="fr-mov-qty">'+qty(line.pickup)+'</td>'+
      '<td class="fr-mov-qty">'+qty(line.returned)+'</td></tr>').join('');
    const details=expanded?'<tr class="fr-mov-expansion"><td colspan="7">'+
      '<div class="fr-mov-expanded-card">'+
      '<div class="fr-mov-expanded-top"><div><strong>Wizyta '+escapeHtml(visit.team)+'</strong>'+
      '<span>'+escapeHtml(warehouse)+' · '+escapeHtml(visit.date)+' · '+escapeHtml(visit.time)+
      ' · '+escapeHtml(visit.plate)+'</span></div></div>'+
      '<div class="fr-mov-lines-wrap"><table class="fr-mov-lines">'+
      '<thead><tr><th>Indeks</th><th>Nazwa części</th>'+
      '<th>Pobranie</th><th>Zwrot</th></tr></thead>'+
      '<tbody>'+lines+'</tbody>'+
      '<tfoot><tr><th colspan="2">Łącznie sztuk</th>'+
      '<td class="fr-mov-qty">'+pickup+'</td>'+
      '<td class="fr-mov-qty">'+returned+'</td></tr></tfoot>'+
      '</table></div>'+
      (visit.note?'<div class="fr-mov-note"><strong>Komentarz:</strong> '+
      escapeHtml(visit.note)+'</div>':'')+
      '</div></td></tr>':'';
    return '<tr class="fr-mov-session-row'+(expanded?' is-open':'')+'">'+
      '<td class="fr-mov-date"><strong>'+escapeHtml(visit.date)+'</strong>'+
        '<small>'+escapeHtml(visit.time)+'</small></td>'+
      '<td class="fr-mov-week">'+(iso.week?escapeHtml(iso.week)+' / '+escapeHtml(iso.year):'—')+'</td>'+
      '<td><span class="fr-mov-team"><button type="button" class="fr-mov-team-button" data-fr-movement-crew="'+escapeHtml(visit.team)+'" title="Pokaż pełną historię ekipy">'+escapeHtml(visit.team)+'</button>'+
        '<small>'+escapeHtml(visit.plate)+'</small></span></td>'+
      '<td><span class="fr-mov-kind '+badge+'">'+kind+'</span></td>'+
      '<td class="fr-mov-qty fr-mov-pickup">'+(pickup||'—')+'</td>'+
      '<td class="fr-mov-qty fr-mov-return">'+(returned||'—')+'</td>'+
      '<td class="fr-mov-detail-cell"><button type="button" class="fr-mov-detail-btn" '+
        'data-fr-movement-example="'+escapeHtml(visit.id)+'" aria-expanded="'+expanded+'">'+
        (expanded?'Ukryj':'Szczegóły')+
        '<span aria-hidden="true">'+(expanded?'▴':'▾')+'</span></button></td>'+
      '</tr>'+details;
  }).join('');
  $('tableArea').innerHTML='<div class="fr-mov-design">'+
    '<div class="fr-mov-intro"><div><strong>Historia wizyt ekip</strong>'+
    '<span>Jedna wizyta = pobrania i zwroty w jednym wpisie.</span></div>'+
    '<span class="fr-mov-preview-badge">Zapisane w D1</span></div>'+
    '<div class="fr-mov-table-scroll"><table class="fr-mov-table">'+
    '<thead><tr><th>Data / godz.</th><th>Tydz.</th><th>Ekipa / samochód</th><th>Operacja</th>'+
    '<th>Pobrano</th><th>Zwrócono</th><th></th></tr></thead>'+
    '<tbody>'+(rows||'<tr><td class="fr-mov-no-results" colspan="7">'+
      (query?'Brak pasujących wizyt.':'Brak zapisanych wizyt.')+'</td></tr>')+
    '</tbody></table></div></div>';
  $('tableFooter').textContent=visible.length+' z '+entries.length+
    ' zapisanych wizyt';
  $('searchNote').classList.toggle('hidden',!query);
  $('searchNote').textContent=query?'Wyszukiwanie wizyt: '+visible.length+' wyników.':'';
}
function tychPzDetailsButton(id,expanded){
  return '<button type="button" class="tychy-pz-toggle" data-expand="'+escapeHtml(id)+'" aria-expanded="'+String(expanded)+'">'+
    (expanded?'Zwiń':'Szczegóły')+
    '<svg class="tychy-pz-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg></button>';
}
function tychPzParty(d){
  const party=partyParts(d.counterparty,d.registration_plate);
  if(d.vehiclePz&&!Number(d.is_route_return)){
    const extra=(d.pzExcess||[]).reduce((sum,r)=>sum+r.excess,0);
    return {route:'—',party:party.name,plate:party.plate,type:extra?'Nadwyżka +'+extra+' · do wyjaśnienia':'Zwrot z auta'};
  }
  if(!Number(d.is_route_return))return {route:'—',party:party.name,plate:party.plate,type:'Dostawa'};
  const snapshot=party.name.match(/^TRASA\s+(.+?)\s*\/\s*EKIPA\s*(.*)$/i);
  return {route:snapshot?.[1]||d.route_number||'—',party:snapshot?.[2]||d.route_crew||'—',plate:party.plate,type:'Zwrot z trasy'};
}
const tychPzCommentDrafts=new Map();
let tychPzCommentBusy=false;
function tychPzCommentKey(id){return String(state.user?.id||'')+':'+id;}
function drawTychyPzDetails(d,details,note,link){
  const history=Array.isArray(d.office_comments)?d.office_comments:[];
  const id=escapeHtml(d.id);
  const draft=tychPzCommentDrafts.get(tychPzCommentKey(d.id));
  const comments=history.map(c=>'<div class="tychy-pz-added-comment"><strong>'+escapeHtml(c.worker||'—')+' · '+escapeHtml(formatTimestampPzComment(c.date))+'</strong><p>'+escapeHtml(c.comment)+'</p></div>').join('');
  return '<div class="tychy-pz-detail"><div class="tychy-pz-parts">'+details+'</div>'+
    '<div class="tychy-pz-notes">'+
    (d.pzExcess||[]).map(r=>'<p class="tychy-pz-original-comment"><strong>Nadwyżka PZ +'+Number(r.excess)+
      '</strong> · '+escapeHtml(r.name||r.partId)+' · na aucie '+Number(r.available)+' · przyjęto '+Number(r.quantity)+'</p>').join('')+
    '<h3>Komentarz magazyniera</h3>'+
    (note?'<p class="tychy-pz-original-comment">'+escapeHtml(note)+'</p>':'<p class="muted">Brak komentarza.</p>')+
    (history.length?'<h3>Dodatkowe komentarze</h3>'+comments:'')+
    '<div class="tychy-pz-actions"><button type="button" class="doc-print-btn" data-pz-comment-open="'+id+'">Dodaj komentarz</button>'+
    '<button type="button" class="doc-print-btn" data-doc-print="'+id+'" data-doc-direction="PZ">Wydrukuj PZ</button></div>'+
    (draft?'<form class="tychy-pz-comment-form" data-pz-comment-form="'+id+'"><textarea name="comment" maxlength="500" required placeholder="Dodatkowy komentarz...">'+escapeHtml(draft.text)+'</textarea>'+
      '<div class="tychy-pz-actions"><button type="button" class="doc-print-btn" data-pz-comment-cancel="'+id+'" '+(tychPzCommentBusy?'disabled':'')+'>Anuluj</button>'+
      '<button class="doc-print-btn" type="submit" '+(tychPzCommentBusy?'disabled':'')+'>Zapisz komentarz</button></div></form>':'')+
    link+'</div></div>';
}
function formatTimestampPzComment(value){
  const raw=String(value||'');
  const date=new Date(raw.includes('T')?raw:raw.replace(' ','T')+'Z');
  return Number.isNaN(date.getTime())?raw:date.toLocaleString('pl-PL',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
}
async function saveTychyPzComment(form){
  if(tychPzCommentBusy||state.view!=='pz'||state.warehouse!=='PL-TYCHY'||state.preview)return;
  const id=form.dataset.pzCommentForm,key=tychPzCommentKey(id),draft=tychPzCommentDrafts.get(key);
  const comment=form.elements.comment.value.trim();
  if(!draft||!comment||comment.length>500)return;
  if(draft.sentText!==comment){draft.commentId='PL-PZC-'+crypto.randomUUID();draft.sentText=comment;}
  draft.text=comment;
  const user=state.user;
  tychPzCommentBusy=true;form.querySelectorAll('button,textarea').forEach(el=>el.disabled=true);
  try{
    const response=await fetch('/api/office',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'appendPzComment',warehouseId:'PL-TYCHY',id,commentId:draft.commentId,comment})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)throw Error(result.error||'Nie udało się zapisać komentarza.');
    tychPzCommentDrafts.delete(key);
    // Invalidate only document-list reads; keep the loaded receipt lines and stock.
    ++officeCacheGeneration;
    for(const k of officeReadCache.keys())if(k.includes('view=documents'))officeReadCache.delete(k);
    for(const k of officeInFlight.keys())if(k.includes('view=documents'))officeInFlight.delete(k);
    if(user===state.user&&state.view==='pz'&&state.warehouse==='PL-TYCHY'){
      const d=state.docs.find(x=>x.id===id);
      if(d){d.office_comments=[...(d.office_comments||[]).filter(c=>c.id!==result.comment.id),result.comment];}
      markSynced();errorBanner('');
    }
  }catch(ex){
    if(user===state.user)errorBanner(ex.message||'Nie udało się zapisać komentarza.');
  }finally{
    tychPzCommentBusy=false;
    if(user===state.user&&state.view==='pz'&&state.warehouse==='PL-TYCHY')drawDocs();
  }
}
let balanceReturnScroll=0;
window.openBalanceExplanation=(part,period={},doc=null)=>{
  if(!part?.partId||!realWarehouse('PL-TYCHY')||state.user?.features?.stocks===false)return;
  balanceReturnScroll=window.scrollY;
  const context={partId:part.partId,mg:part.mg,name:part.name,from:part.investigateFrom||'',period};
  const first=state.user?.features?.pz===false?'wz':'pz';
  if(state.user?.features?.pz===false&&state.user?.features?.wz===false){errorBanner('Brak dostępu do dokumentów.');return;}
  const view=doc?.kind==='PZ'?'pz':doc?.kind==='WZ'?'wz':first;
  if(state.user?.features?.[view]===false){errorBanner('Brak dostępu do dokumentu.');return;}
  selectView(view,'PL-TYCHY',doc?.id||null,context);
};
function balanceDocumentTools(direction,context){
  if(!context)return '';
  return '<div class="pl-balance-doc-tools"><button type="button" data-balance-back>← Wróć do bilansu</button>'+
    '<strong>'+escapeHtml(context.mg||'—')+' · '+escapeHtml(context.name||'')+
    (context.from?' · od '+escapeHtml(dateText(context.from)):'')+'</strong>'+
    (state.user?.features?.pz===false?'':'<button type="button" data-balance-doc-tab="pz" aria-current="'+String(direction==='PZ')+'">Przyjęcia (PZ)</button>')+
    (state.user?.features?.wz===false?'':'<button type="button" data-balance-doc-tab="wz" aria-current="'+String(direction==='WZ')+'">Wydania (WZ)</button>')+
    '<button type="button" data-balance-doc-tab="routes">Trasy</button></div>';
}
function wzRecipient(d){
  if(d.issueType==='INPOST')return 'Zwrot do InPost';
  if(d.issueType==='CREW')return 'Własna ekipa'+(d.confirmedSymbol?' · '+escapeHtml(d.confirmedSymbol):'');
  if(d.issueType!=='PENDING')return 'Do sprawdzenia';
  const label='Ekipa niezarejestrowana – '+escapeHtml(d.confirmedSymbol||d.pendingSymbol);
  const action=d.confirmedSymbol?'Popraw symbol':'Potwierdź symbol';
  return '<strong style="color:#e77b10">'+label+'</strong>'+
    (d.confirmedSymbol?' · czeka na Admin':'')+
    (['KOORDYNATOR','ADMIN'].includes(state.user?.role)?
      ' <button type="button" class="doc-print-btn" data-confirm-wz="'+escapeHtml(d.id)+'">'+action+'</button>':'');
}

function drawDocs(){
  const direction=state.view==='pz'?'PZ':'WZ';
  const investigation=state.warehouse==='PL-TYCHY'?state.balanceInvestigation:null;
  const compactPz=direction==='PZ'&&state.warehouse==='PL-TYCHY'&&!state.preview;
  const tychWz=direction==='WZ'&&state.warehouse==='PL-TYCHY'&&!state.preview;
  const opposite=direction==='PZ'?'WZ':'PZ';
  const docs=state.docs;
  const frenchBox=!state.preview&&['FR-TOULOUSE','FR-PARIS'].includes(state.warehouse);
  const rows=docs.map(d=>{
    const over=Number(d.shortage||0)>0||d.pzExcess?.length>0;
    const expanded=investigation?!state.balanceCollapsed?.has(d.id):state.expanded===d.id;
    const related=Number(d.has_related||0)>0;
    const note=String(d.comment||'').trim();
    const commentIndicator=(note||d.office_comments?.length)?'<span class="doc-comment-indicator" title="Dokument zawiera komentarz">✎ Komentarz</span>':'';
    const actions='<div class="doc-row-actions">'+(compactPz?tychPzDetailsButton(d.id,expanded):cellButton('części',d.id,expanded))+commentIndicator+
      (compactPz?'':'<button type="button" class="doc-print-btn" data-doc-print="'+escapeHtml(d.id)+'" data-doc-direction="'+direction+'">Wydrukuj '+direction+'</button>')+
      '</div>';
    let expandedHtml='';
    if(expanded){
      const details=drawDocLines(state.detailCache.get(direction+':'+d.id),direction,compactPz,investigation?.partId);
      const link=related?'<div class="doc-related-link"><span>W tej samej wizycie wykonano również '+
        (direction==='PZ'?'wydanie.':'przyjęcie.')+'</span>'+
        '<button type="button" data-related-direction="'+opposite+'" data-related-session="'+escapeHtml(d.id)+'">Zobacz '+opposite+' →</button></div>':'';
      const commentHtml=note?'<div class="doc-comment-box"><strong>Komentarz '+direction+
        '</strong><p>'+escapeHtml(note)+'</p></div>':'';
      expandedHtml='<tr class="receipt-expansion-row"><td colspan="'+(compactPz?7:tychWz?6:5)+'" class="receipt-expanded-cell">'+
        (compactPz?drawTychyPzDetails(d,details,note,link):'<div class="receipt-lines-anchor"><div class="receipt-lines-card">'+details+commentHtml+link+'</div></div>')+'</td></tr>';
    }
    const party=compactPz?tychPzParty(d):null;
    return '<tr data-doc-id="'+escapeHtml(d.id)+'"'+(over?' class="warning-row"':'')+'>'+
      '<td>'+dateText(d.date)+'</td><td>'+isoWeek(d.date)+'</td>'+
      (compactPz?'<td>'+escapeHtml(party.route)+'</td><td>'+partyHtml(party.party,party.plate)+'</td><td>'+escapeHtml(party.type)+'</td>':'<td>'+partyHtml(d.counterparty,d.registration_plate)+'</td>')+
      (tychWz?'<td>'+wzRecipient(d)+'</td>':'')+
      '<td>'+escapeHtml(d.worker)+'</td>'+
      '<td class="doc-actions-cell">'+actions+'</td></tr>'+expandedHtml;
  }).join('');
  $('tableArea').innerHTML=balanceDocumentTools(direction,investigation)+wrapTable([
    {label:'Data'},{label:'Tydz.'},
    ...(compactPz?[{label:'Trasa'},{label:'Dostawca / Ekipa'},{label:'Typ przyjęcia'}]:[{label:frenchBox?'Ekipa':direction==='PZ'?'Dostawca / Ekipa':'Odbiorca'}]),
    ...(tychWz?[{label:'Typ wydania'}]:[]),
    {label:frenchBox?'Operację wykonała':direction==='PZ'?'Przyjmował':'Wydawał'},
    {label:''}
  ],rows,compactPz?'tychy-pz-table':'')||'<div class="empty">Brak dokumentów.</div>';
  $('tableFooter').textContent=docs.length+' dokumentów'+
    (state.docsMatched>docs.length?' · pokazano pierwsze '+docs.length:'');
  $('searchNote').classList.toggle('hidden',!state.search.trim());
  $('searchNote').textContent=state.search.trim()?
    'Znaleziono w '+state.docsMatched+' '+(direction==='PZ'?'dostawach':'wydaniach')+' z '+state.docsTotal+'.':'';
}
function drawDocLines(parts,direction,compactPz=false,highlightPartId=null){
  if(!parts)return '<div class="loading">Wczytywanie pozycji...</div>';
  const rows=parts.map(p=>'<tr'+(highlightPartId&&p.part_id===highlightPartId?' class="balance-part-highlight"':'')+'><td>'+escapeHtml((compactPz||highlightPartId?p.part_number:p.sap_number)||'—')+'</td><td>'+
    (p.nok?'<span class="office-nok-name">'+escapeHtml(p.name)+' <strong>NOK</strong></span>':escapeHtml(p.name))+
    '</td><td class="num">'+quantity(p.quantity)+'</td></tr>').join('');
  return '<h3>'+ (compactPz?'Przyjęte części':direction==='PZ'?'Zawartość dostawy':'Wydane części')+'</h3>'+wrapTable([{label:compactPz||highlightPartId?'Indeks MG':'Indeks SAP'},{label:'Nazwa części'},{label:'Ilość',numeric:true}],rows,compactPz?'tychy-pz-lines':'');
}
function printField(label,value,registrationPlate=null){
  const content=registrationPlate===null?escapeHtml(value||'—'):partyHtml(value,registrationPlate);
  return '<div class="doc-print-field"><span>'+escapeHtml(label)+'</span><strong>'+content+'</strong></div>';
}
async function openDocumentPrint(id,direction){
  if(direction!=='PZ'&&direction!=='WZ')return;
  if(state.view!==(direction==='PZ'?'pz':'wz'))return;
  const documentRow=state.docs.find(d=>String(d.id)===String(id));
  if(!documentRow){
    errorBanner('Nie znaleziono dokumentu do wydruku.');
    return;
  }
  const warehouseAtClick=state.warehouse;
  let lines=freshDetailCache(direction+':'+id)
    ?state.detailCache.get(direction+':'+id):null;
  if(!Array.isArray(lines)){
    try{
      const response=await api('document',{warehouse:warehouseAtClick,direction,id});
      if(state.view!==(direction==='PZ'?'pz':'wz')||state.warehouse!==warehouseAtClick)return;
      lines=response.lines;
      if(!Array.isArray(lines))throw Error('Nieprawidłowe dane dokumentu.');
      putDetailCache(direction+':'+id,lines);
    }catch(ex){
      errorBanner(ex.message||'Nie udało się przygotować dokumentu do wydruku.');
      return;
    }
  }
  const warehouse=realWarehouse(state.warehouse)?.name||'Magazyn';
  const frenchBox=realWarehouse(state.warehouse)?.country_code==='FR'&&
    ['FR-TOULOUSE','FR-PARIS'].includes(state.warehouse);
  const isReceipt=direction==='PZ';
  const title=isReceipt?'POTWIERDZENIE PRZYJĘCIA':'POTWIERDZENIE WYDANIA';
  const items=lines.map((p,i)=>
    '<tr><td class="doc-print-number">'+(i+1)+'</td><td>'+escapeHtml(p.sap_number||'—')+'</td>'+
    '<td>'+escapeHtml(p.name||'—')+(p.nok?' (NOK)':'')+'</td><td class="doc-print-qty">'+escapeHtml(p.quantity)+'</td></tr>').join('');
  const total=lines.reduce((sum,p)=>sum+(Number(p.quantity)||0),0);
  const warn=direction==='WZ'&&lines.some(p=>Number(p.shortage_quantity||0)>0);
  const leftName=isReceipt?'Przekazujący / dostawca':'Wydający / pracownik magazynu';
  const rightName=isReceipt?'Przyjmujący / pracownik magazynu':'Odbierający / ekipa';
  const leftPerson=isReceipt?documentRow.counterparty:documentRow.worker;
  const rightPerson=isReceipt?documentRow.worker:documentRow.counterparty;
  const signature=(label,person,registrationPlate=null)=>'<div class="doc-print-signature">'+
    '<div class="doc-print-sign-line"></div>'+
    '<strong>'+escapeHtml(label)+'</strong>'+
    '<span>'+(registrationPlate===null?escapeHtml(person||'—'):partyHtml(person,registrationPlate))+'</span></div>';
  $('docPrintTitle').textContent='Podgląd '+direction;
  $('docPrintSheet').innerHTML=
    '<div class="doc-print-letterhead">'+
      '<div class="doc-print-brand"><strong>GPBS</strong><span>STORAGE</span></div>'+
      '<span class="doc-print-region">'+(frenchBox?'FRANCJA · OPERACJA BOX':'POLSKA · DOKUMENT MAGAZYNOWY')+'</span>'+
    '</div>'+
    '<div class="doc-print-title-row"><div><span class="doc-print-kicker">DOKUMENT '+direction+'</span>'+
      '<h2>'+title+'</h2></div><strong class="doc-print-type">'+direction+'</strong></div>'+
    '<div class="doc-print-fields">'+
      printField('Magazyn',warehouse)+
      printField('Data operacji',dateText(documentRow.date))+
      printField('Tydzień',isoWeek(documentRow.date))+
      printField(frenchBox?'Ekipa':isReceipt?'Dostawca / ekipa':'Odbiorca',
        documentRow.counterparty,documentRow.registration_plate||'')+
      printField(frenchBox?'Wykonała operację':isReceipt?'Przyjmował':'Wydawał',
        documentRow.worker)+
    '</div>'+
    '<div class="doc-print-section-title">Lista części</div>'+
    '<table class="doc-print-parts"><thead><tr><th>Lp.</th><th>Indeks SAP</th><th>Nazwa części</th><th>Ilość</th></tr></thead>'+
      '<tbody>'+items+'</tbody></table>'+
    '<div class="doc-print-totals"><span>Pozycji: <strong>'+lines.length+'</strong></span>'+
      '<span>Łącznie sztuk: <strong>'+total+'</strong></span></div>'+
    (warn?'<p class="doc-print-warning">Uwaga: wydanie obejmuje pozycje przekraczające stan ewidencyjny.</p>':'')+
    '<div class="doc-print-bottom"><div class="doc-print-notes"><strong>Uwagi:</strong><div></div><div></div></div>'+
    '<div class="doc-print-signatures">'+
      (frenchBox
        ?signature('Ekipa wykonująca operację',documentRow.counterparty,
          documentRow.registration_plate||'')
        :signature(leftName,leftPerson,isReceipt?(documentRow.registration_plate||''):null)+
         signature(rightName,rightPerson,!isReceipt?(documentRow.registration_plate||''):null))+
      '</div></div>';
  $('docPrintModal').classList.remove('hidden');
  $('docPrintClose').focus();
}
function clearOfficePrintStyle(){
  document.body.classList.remove('printing-office-document');
  document.getElementById('officeDocumentPageStyle')?.remove();
}
function closeDocumentPrint(){
  $('docPrintEmail').classList.add('hidden');
  delete $('docPrintEmail').dataset.documentId;
  clearOfficePrintStyle();
  $('docPrintModal').classList.add('hidden');
  $('docPrintSheet').innerHTML='';
  $('tableArea').querySelector('[data-doc-print]')?.focus();
}
document.addEventListener('gpbs:close-document-print',closeDocumentPrint);
function printOfficeDocument(){
  if($('docPrintModal').classList.contains('hidden'))return;
  clearOfficePrintStyle();
  const pageStyle=document.createElement('style');
  pageStyle.id='officeDocumentPageStyle';
  pageStyle.textContent='@page{size:A4 portrait;margin:0}';
  document.head.appendChild(pageStyle);
  document.body.classList.add('printing-office-document');
  window.print();
}
function drawInventories(){
  const inventories=state.inventories;const q=state.search.toLocaleLowerCase('pl').trim();
  const visible=inventories.filter(x=>!q||[x.date,x.worker].some(s=>String(s||'').toLocaleLowerCase('pl').includes(q)));
  const rows=visible.map(inv=>'<tr><td>'+dateText(inv.date)+'</td><td>'+isoWeek(inv.date)+'</td><td>'+escapeHtml(inv.worker)+'</td><td class="num">'+escapeHtml(inv.positions)+'</td><td>'+cellButton('bilans',inv.id,state.expanded===inv.id)+'</td></tr>'+
    (state.expanded===inv.id?'<tr class="inventory-summary-row"><td colspan="5" class="inventory-summary-cell">'+
      '<div class="inventory-summary-anchor"><div class="expanded inventory-summary-card">'+
      drawInventoryLines(state.detailCache.get('inv:'+inv.id))+
      '</div></div></td></tr>':'')).join('');
  $('tableArea').innerHTML=wrapTable([{label:'Data'},{label:'Tydz.'},{label:'Liczył'},{label:'Pozycji',numeric:true},{label:''}],rows)||'<div class="empty">Brak inwentaryzacji.</div>';
  $('tableFooter').textContent=visible.length+' inwentaryzacji';noteSearch(visible.length,inventories.length,'inwentaryzacjach');
}
function drawInventoryLines(lines){
  if(!lines)return '<div class="loading">Wczytywanie bilansu...</div>';
  const filtered=lines.filter(p=>{const delta=p.quantity_before===null?null:p.quantity_after-p.quantity_before;
    return (!state.positive&&!state.negative)||(state.positive&&delta!==null&&delta>0)||(state.negative&&delta!==null&&delta<0);});
  const rows=filtered.map(p=>{const diff=p.quantity_before===null?null:Number(p.quantity_after)-Number(p.quantity_before);
    const display=diff===null?'—':diff>0?'+'+diff:String(diff);
    return '<tr><td>'+escapeHtml(p.sap_number||'—')+'</td><td>'+escapeHtml(p.name)+'</td><td class="num">'+quantity(p.quantity_before)+'</td><td class="num">'+quantity(p.quantity_after)+'</td><td class="num '+(diff>0?'diff-plus':diff<0?'diff-minus':'')+'">'+display+'</td></tr>';}).join('');
  return '<h3>Bilans inwentaryzacji</h3><div class="section-controls">Pokaż różnice: <label><input type="checkbox" data-diff="positive" '+(state.positive?'checked':'')+'> Dodatnie (+)</label><label><input type="checkbox" data-diff="negative" '+(state.negative?'checked':'')+'> Ujemne (−)</label></div>'+
    wrapTable([{label:'Indeks SAP'},{label:'Nazwa części'},{label:'Przed',numeric:true},{label:'Po',numeric:true},{label:'Różnica',numeric:true}],rows)+
    '<p class="placeholder-note" style="margin-top:12px">Pozycji: '+filtered.length+' z '+lines.length+'. Nieustalony wcześniejszy stan oznaczono „—”.</p>';
}
function syncVehicleTopScroll(){
  const scroller=$('vehicleTopScroll');
  const content=state.view==='vehicles'
    ?$('tableArea').querySelector('.vehicle-stock-table'):null;
  if(!content){
    scroller.classList.add('hidden');
    $('vehicleScrollWidth').style.width='0px';
    // The preview uses its own slider aligned only with older inventories.
    setupVehicleHistoryRail();
    return;
  }
  scroller.classList.remove('hidden');
  // The top scrollbar starts at the first crew, not at the frozen SAP/name
  // columns. Match its scroll range to the inner table's horizontal range.
  const narrow=window.matchMedia('(max-width:690px)').matches;
  const width=narrow?content.scrollWidth:Math.max(0,content.scrollWidth-450);
  $('vehicleScrollWidth').style.width=width+'px';
  $('vehicleTopScroll').scrollLeft=$('tableArea').scrollLeft;
}
function vehicleViewTabs(tab,hasInventories=true){
  const polish=!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL';
  const tabs=[...(polish?[['routes','Trasy']]:[]),['detail','Ekipy'],['summary','Zestawienie zbiorcze'],['transfers','Transfery']];
  return '<div class="vehicle-tabs-row"><nav class="vehicle-setup-tabs" role="tablist" aria-label="Widoki stanów samochodowych">'+
    tabs.map(([id,label])=>'<button type="button" role="tab" data-vehicle-tab="'+id+'" '+
      'aria-selected="'+String(tab===id)+'" '+
      'class="vehicle-setup-tab'+(tab===id?' active':'')+'">'+label+'</button>'
    ).join('')+'</nav>'+
    (tab==='detail'&&hasInventories?'<span class="vehicle-tabs-hint"><span aria-hidden="true">ⓘ</span> Kliknij nagłówek inwentaryzacji, aby otworzyć jej raport</span>':'')+
    '</div>';
}
function frenchFleetTransfersPlaceholder(){
  return '<div class="vehicle-transfer-empty">'+
    '<h3>Transfery między ekipami</h3>'+
    '<p>W przyszłości, jeśli będzie taka potrzeba, pojawi się tutaj historia '+
    'przekazywania części między ekipami i samochodami.</p>'+
    '</div>';
}
function fleetTransfersPlaceholder(){
  return '<div class="vehicle-transfer-empty">'+
    '<h3>Transfery między ekipami</h3>'+
    '<p>Po połączeniu magazynów mobilnych z D1 w tym miejscu będą zgłoszenia i potwierdzenia transferów.</p>'+
    '<small>Nie ma jeszcze realnych transferów do pokazania.</small>'+
    '</div>';
}
function vehicleDemoTransfersView(){
  const rights=['ADMIN','KIEROWNIK','KOORDYNATOR'].includes(state.user?.role);
  const roleNames={ADMIN:'Administrator',KIEROWNIK:'Kierownik',KOORDYNATOR:'Koordynator'};
  const label=roleNames[state.user?.role]||'Pracownik';
  const rows=PL_VEHICLE_DEMO_MOVEMENTS.filter(x=>x.kind==='transfer')
    .sort((a,b)=>vehicleDemoDateKey(b.date).localeCompare(vehicleDemoDateKey(a.date)));
  return '<section class="vehicle-demo-transfers">'+
    '<div class="vehicle-demo-transfers-head">'+
      '<div><h3>Transfery pomiędzy ekipami</h3>'+
      '<p>Przekazanie zmienia oba stany dopiero po potwierdzeniu odbiorcy albo decyzji uprawnionej osoby.</p></div>'+
      '<span class="vehicle-demo-label">DANE FIKCYJNE · PODGLĄD</span></div>'+
    '<div class="vehicle-demo-transfers-list">'+rows.map(t=>{
      const status=vehicleDemoTransferStatus(t);
      const itemList=vehicleDemoItems(t).map(item=>{
        const p=PL_VEHICLE_TEST_PREVIEW.parts[item.i];
        return escapeHtml(p?.name||'Część')+' <b>'+escapeHtml(item.qty)+' szt.</b>';
      }).join(' · ');
      const from=vehicleDemoCrewName(t.crew),to=vehicleDemoCrewName(t.peer);
      return '<article class="vehicle-demo-transfer-card'+vehicleDemoStatusClass(t)+'">'+
        '<div class="vehicle-demo-transfer-main">'+
          '<div class="vehicle-demo-transfer-title">'+
            '<strong>'+escapeHtml(from)+' <span aria-hidden="true">→</span> '+escapeHtml(to)+'</strong>'+
            '<span class="vehicle-demo-transfer-status">'+escapeHtml(vehicleDemoStatusText(t))+'</span>'+
          '</div>'+
          '<p>'+itemList+'</p>'+
          '<small>'+escapeHtml(t.date)+' · '+escapeHtml(t.time)+
            ' · Zgłosił: '+escapeHtml(t.actor)+'</small>'+
        '</div>'+
        (status==='pending'&&rights?
          '<button type="button" class="btn subtle vehicle-demo-approve" '+
          'data-vehicle-demo-approve="'+escapeHtml(t.id)+'" '+
          'title="Tylko podgląd. Nie zapisuje nic w bazie D1.">'+
          'Zatwierdź jako '+escapeHtml(label.toLowerCase())+'</button>':'')+
      '</article>';
    }).join('')+'</div>'+
    '<p class="vehicle-demo-transfers-foot">Przy prawdziwym transferze uprawniona osoba po wyjaśnieniu sytuacji zatwierdziłaby go pod własnym kontem. '+
      'W tym podglądzie przycisk zmienia wyłącznie dane przykładowe w bieżącej sesji, bez zapisu do D1.</p>'+
    '</section>';
}
function vehicleInventoryButton(h,index){
  const history=PL_VEHICLE_TEST_HISTORY[state.vehiclePreviewCrew]||[];
  const movements=vehicleDemoMovementsFor(
    state.vehiclePreviewCrew,h.date,history[index+1]?.date);
  const moveIcon='<svg width="13" height="13" viewBox="0 0 24 24" '+
    'fill="none" stroke="currentColor" stroke-width="2.3" '+
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
    '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/>'+
    '<path d="m16 13 4 4-4 4"/><path d="M20 17H4"/></svg>';
  const noteIcon='<svg width="13" height="13" viewBox="0 0 24 24" '+
    'fill="none" stroke="currentColor" stroke-width="2.3" '+
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
    '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6A8.4 8.4 0 0 1 12.5 3h.5a8.5 8.5 0 0 1 8 8v.5Z"/>'+
    '<path d="M8 10h8M8 14h5"/></svg>';
  const markers=(movements.length
    ?'<span title="Ruchy części w tym okresie" class="vehicle-inventory-marker is-movement">'+moveIcon+'</span>':'')+
    (h.note?'<span title="Komentarz do inwentaryzacji" class="vehicle-inventory-marker is-comment">'+noteIcon+'</span>':'');
  return '<button type="button" class="vehicle-inventory-button" '+
    'data-vehicle-inventory-index="'+index+'" '+
    'aria-label="Otwórz raport inwentaryzacji z '+escapeHtml(h.date)+'">'+
    '<span>Inwentaryzacja</span><small>'+escapeHtml(h.date)+'</small>'+
    (markers?'<span class="vehicle-inventory-markers" aria-hidden="true">'+markers+'</span>':'')+
    '</button>';
}
// Stable custom slider: no dependence on OS auto-hidden scrollbars.
function vehicleHistoryRail(label){
  return '<div class="vehicle-history-scrollbar" role="group" aria-label="'+escapeHtml(label)+'">'+
    '<button type="button" class="vehicle-history-rail-arrow" data-vehicle-rail-step="-1" aria-label="W lewo">‹</button>'+
    '<input type="range" class="vehicle-history-rail-range" min="0" max="0" value="0" aria-label="Przewijanie poziome"/>'+
    '<button type="button" class="vehicle-history-rail-arrow" data-vehicle-rail-step="1" aria-label="W prawo">›</button></div>';
}
function setupVehicleHistoryRail(){
  const area=$('tableArea');
  const rail=area.querySelector('.vehicle-preview-split-table .vehicle-history-scrollbar');
  const wrap=area.querySelector('.vehicle-preview-split-table .vehicle-history-table-wrap');
  if(!rail||!wrap)return;
  const slider=rail.querySelector('.vehicle-history-rail-range');
  if(!slider)return;
  const update=()=>{
    const max=Math.max(0,wrap.scrollWidth-wrap.clientWidth);
    const trackWidth=slider.clientWidth;
    // Like a real scrollbar, the thumb represents the visible fraction
    // of the inventory/crew columns, rather than always being 38px wide.
    if(trackWidth>0){
      const ratio=wrap.scrollWidth>0?Math.min(1,wrap.clientWidth/wrap.scrollWidth):1;
      const thumbWidth=max<1?trackWidth:
        Math.min(trackWidth,Math.max(56,Math.round(trackWidth*ratio)));
      slider.style.setProperty('--vehicle-rail-thumb-width',thumbWidth+'px');
    }
    slider.max=String(Math.ceil(max));
    slider.value=String(Math.round(Math.min(max,wrap.scrollLeft)));
    slider.disabled=max<1;
    rail.querySelectorAll('[data-vehicle-rail-step]').forEach(btn=>{btn.disabled=max<1;});
  };
  update();
  if(rail.dataset.linked==='1')return;
  rail.dataset.linked='1';
  slider.addEventListener('input',()=>{wrap.scrollLeft=Number(slider.value);});
  rail.addEventListener('click',event=>{
    const button=event.target.closest('[data-vehicle-rail-step]');
    if(button&&!button.disabled){
      const firstCol=wrap.querySelector('col');
      const columnWidth=Number.parseFloat(firstCol?.style.width)||88;
      wrap.scrollLeft+=Number(button.dataset.vehicleRailStep)*columnWidth;
      slider.value=String(Math.round(wrap.scrollLeft));
    }
  });
  wrap.addEventListener('scroll',()=>{slider.value=String(Math.round(wrap.scrollLeft));},{passive:true});
  if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(update);
    observer.observe(wrap);
    observer.observe(rail);
  }
}
// The fixed stock columns and scrolling inventories are separate tables.
// Mirror the hovered row across them so one part highlights end to end.
function setupVehiclePairedRowHover(){
  const split=$('tableArea').querySelector('.vehicle-preview-split-table');
  if(!split)return;
  const fixed=()=>[...split.querySelectorAll('.vehicle-split-fixed-table tbody tr')];
  const history=()=>[...split.querySelectorAll('.vehicle-split-history-table tbody tr')];
  let active=-1;
  const clear=()=>{
    if(active<0)return;
    split.querySelectorAll('.vehicle-paired-hover').forEach(row=>row.classList.remove('vehicle-paired-hover'));
    active=-1;
  };
  split.addEventListener('mouseover',event=>{
    const row=event.target.closest('tbody tr');
    const index=row?.sectionRowIndex;
    if(index===active)return;
    clear();
    if(!Number.isInteger(index)||index<0||
       (fixed()[index]!==row&&history()[index]!==row))return;
    fixed()[index]?.classList.add('vehicle-paired-hover');
    history()[index]?.classList.add('vehicle-paired-hover');
    active=index;
  });
  split.addEventListener('mouseleave',clear);
}
function drawPolishVehiclePreview(){
  const {crews,parts}=PL_VEHICLE_TEST_PREVIEW;
  const crew=crews.find(c=>c.id===state.vehiclePreviewCrew)||crews[0];
  const history=PL_VEHICLE_TEST_HISTORY[crew.id]||[];
  const tab=state.vehicleTab;
  const tabs=vehicleViewTabs(tab);
  if(tab==='transfers'){
    $('tableArea').innerHTML='<div class="vehicle-setup vehicle-preview">'+tabs+
      vehicleDemoTransfersView()+'</div>';
    $('tableFooter').textContent='Podgląd transferów — dane przykładowe, bez zapisu D1';
    $('searchNote').classList.add('hidden');$('vehicleTopScroll').classList.add('hidden');
    return;
  }
  const summary=tab==='summary';
  const teamSelector=summary?'':('<div class="vehicle-preview-teams" aria-label="Wybierz samochód">'+
    crews.map(c=>'<button type="button" data-vehicle-crew="'+escapeHtml(c.id)+'" '+
      'class="vehicle-preview-team-btn'+(c.id===crew.id?' active':'')+'" '+
      'aria-pressed="'+String(c.id===crew.id)+'">'+
      '<span class="vehicle-team-caption">Ekipa</span>'+
      '<span class="vehicle-team-name">'+escapeHtml(c.team)+'</span>'+
      '<small>'+escapeHtml(c.plate)+'</small></button>').join('')+
    '</div>');
  const meta=summary?'':('<div class="vehicle-setup-meta">'+
    [['Ekipa',crew.team],['Tablica rejestracyjna',crew.plate],
     ['Inwentaryzacja',crew.frequency],
     ['Ostatnia inwentaryzacja',crew.inventory]].map(([key,value])=>
      '<div><span>'+escapeHtml(key)+'</span>'+
      '<div class="vehicle-preview-meta-value"><strong>'+escapeHtml(value)+'</strong>'+
      '</div></div>').join('')+
    '</div>');
  // Measure actual labels instead of allocating extra room by character count.
  // A one-line name stays visible without wasting horizontal space.
  const measure=document.createElement('canvas').getContext('2d');
  if(measure)measure.font='11px Inter, "Segoe UI", system-ui, sans-serif';
  const maxMeasured=Math.max(0,...parts.map(p=>measure
    ?measure.measureText(p.name).width:Array.from(p.name).length*6.2));
  const nameWidth=Math.max(210,Math.ceil(maxMeasured+22));
  // Indices shrink to the longest real value plus a small safety margin.
  // A longer SAP/GPBS number automatically makes only its column wider.
  const measureCode=(text)=>measure?measure.measureText(text).width:
    Array.from(String(text)).length*6.6;
  const gpbsWidth=Math.max(80,Math.ceil(
    Math.max(...parts.map(p=>measureCode(p.index||'')))+20));
  const sapWidth=Math.max(88,Math.ceil(
    Math.max(...parts.map(p=>measureCode(p.external||'')))+20));
  const minWidth=Math.max(46,Math.ceil(Math.max(measureCode('Stock'),measureCode('min.'))+12));
  const currentWidth=88;
  const inventoryWidth=88,selectedSubWidth=49;
  // Newest audit is permanently split into Suma / Różnica.
  // Opening any historical report must not modify visible table columns.
  const newestWidth=history.length?2*selectedSubWidth:0;
  const fixedWidth=gpbsWidth+sapWidth+minWidth+nameWidth+currentWidth;
  const historyWidth=newestWidth+Math.max(0,history.length-1)*inventoryWidth;
  const layout=' style="--vehicle-name-width:'+nameWidth+'px;'+
    '--vehicle-gpbs-width:'+gpbsWidth+'px;'+
    '--vehicle-sap-width:'+sapWidth+'px;'+
    '--vehicle-min-width:'+minWidth+'px;'+
    '--vehicle-current-width:'+currentWidth+'px;'+
    '--vehicle-inventory-width:'+inventoryWidth+'px;'+
    '--vehicle-fixed-width:'+fixedWidth+'px;'+
    '--vehicle-selected-sub-width:'+selectedSubWidth+'px;'+
    '--vehicle-history-rail-start:'+
      (fixedWidth+newestWidth)+'px;'+
    '--vehicle-table-width:'+(fixedWidth+historyWidth)+'px"';
  let table='';
  if(summary){
    // Compact fixed columns on the left; only the 14 crew columns scroll.
    const teams=PL_VEHICLE_SUMMARY_CREWS;
    const summarySapWidth=Math.max(78,Math.ceil(
      Math.max(...parts.map(p=>measureCode(p.external||'')))+11));
    const summaryMinWidth=46;
    const summaryNameWidth=Math.max(180,Math.ceil(maxMeasured+14));
    const summarySumWidth=52;
    const summaryCrewWidth=81;
    const summaryFixedWidth=summarySapWidth+summaryMinWidth+
      summaryNameWidth+summarySumWidth;
    const cols=width=>'<col style="width:'+width+'px">';
    const fixedCols='<colgroup>'+
      [summarySapWidth,summaryMinWidth,summaryNameWidth,summarySumWidth]
        .map(cols).join('')+'</colgroup>';
    const crewCols='<colgroup>'+teams.map(()=>cols(summaryCrewWidth))
      .join('')+'</colgroup>';
    const headFixed='<thead><tr>'+
      '<th>Indeks<br>SAP</th><th>Stock<br>min.</th>'+
      '<th>Nazwa części</th><th class="vehicle-preview-num">Suma</th>'+
      '</tr></thead>';
    const headCrews='<thead><tr>'+teams.map(team=>
      '<th class="vehicle-preview-column" title="Ekipa '+
        escapeHtml(team.team)+' · '+escapeHtml(team.plate)+
        ' · Ostatnia inwentaryzacja: '+escapeHtml(team.inventory)+'">'+
        '<div class="vehicle-preview-car-header"><strong>'+escapeHtml(team.team)+
        '</strong><small>'+escapeHtml(team.plate)+'</small>'+
        '<span>'+escapeHtml(team.inventory)+'</span></div></th>'
    ).join('')+'</tr></thead>';
    const fixedRows=parts.map((part,index)=>{
      const values=teams.map((team,i)=>vehicleSummaryStock(part,index,team,i));
      const total=values.reduce((a,b)=>a+b,0);
      return '<tr>'+
        '<td title="'+escapeHtml(part.external||'—')+'">'+
          escapeHtml(part.external||'—')+'</td>'+
        '<td class="vehicle-preview-num">'+quantity(part.required)+'</td>'+
        '<td class="vehicle-split-part-name" title="'+escapeHtml(part.name)+'">'+
          escapeHtml(part.name)+'</td>'+
        '<td class="vehicle-preview-num vehicle-preview-sum">'+
          quantity(total)+'</td></tr>';
    }).join('');
    const crewRows=parts.map((part,index)=>'<tr>'+teams.map((team,i)=>{
      const qty=vehicleSummaryStock(part,index,team,i);
      const missing=qty<part.required;
      return '<td class="vehicle-preview-num'+
        (missing?' vehicle-summary-shortage':'')+'" title="'+
        escapeHtml(team.team)+': '+qty+' szt.'+
        (missing?' · brakuje '+(part.required-qty)+' szt.':'')+'">'+
        quantity(qty)+'</td>';
    }).join('')+'</tr>').join('');
    const fixedTable='<table class="table vehicle-split-fixed-table" style="width:'+
      summaryFixedWidth+'px">'+fixedCols+headFixed+
      '<tbody>'+fixedRows+'</tbody></table>';
    const teamTable='<table class="table vehicle-split-history-table" style="width:'+
      (teams.length*summaryCrewWidth)+'px">'+crewCols+headCrews+
      '<tbody>'+crewRows+'</tbody></table>';
    const rail=vehicleHistoryRail('Przewijanie ekip w zestawieniu zbiorczym');
    table='<div class="vehicle-preview-split-table vehicle-summary-split">'+
      '<div class="vehicle-split-fixed" style="width:'+summaryFixedWidth+'px">'+
        fixedTable+'</div>'+
      '<div class="vehicle-split-history">'+rail+
        '<div class="vehicle-history-table-wrap">'+teamTable+'</div></div>'+
      '</div>';
  }else{
    // Fixed left pane: part indexes, stock and the newest inventory.
    // Only the separate right-hand table with older audits can scroll.
    const newest=history[0]||null;
    const past=history.slice(1);
    const pastWidth=past.length*inventoryWidth;
    const subhead='<div class="vehicle-split-subhead"><span>SUMA</span><span>Różnica</span></div>';
    const col=(width)=>'<col style="width:'+width+'px">';
    const fixedCols='<colgroup>'+
      [gpbsWidth,sapWidth,minWidth,nameWidth,currentWidth,
       ...(newest?[selectedSubWidth,selectedSubWidth]:[])]
      .map(col).join('')+'</colgroup>';
    const fixedHead='<thead><tr>'+
      '<th>Indeks GPBS</th><th>Indeks SAP</th>'+
      '<th>Stock<br>min.</th><th>Nazwa części</th><th>Aktualny<br>stan</th>'+
      (newest?'<th class="vehicle-split-newest-head" colspan="2">'+
        vehicleInventoryButton(newest,0)+subhead+'</th>':'')+'</tr></thead>';
    const fixedBody=parts.map((p,index)=>{
      const stock=vehicleDemoStockFor(p,index,crew.id),shortage=stock.current<p.required;
      let latestCells='';
      if(newest){
        const sum=newest.counts[index];
        const before=newest.before[index];
        const d=sum==null||before==null?null:sum-before;
        const diff=d==null?'—':d>0?'+'+d:String(d);
        const color=d>0?' is-positive':d<0?' is-negative':'';
        latestCells='<td class="vehicle-preview-num">'+quantity(sum)+'</td>'+
          '<td class="vehicle-preview-num vehicle-preview-difference'+color+'">'+
          escapeHtml(diff)+'</td>';
      }
      return '<tr>'+
        '<td>'+escapeHtml(p.index)+'</td>'+
        '<td>'+escapeHtml(p.external||'—')+'</td>'+
        '<td class="vehicle-preview-num">'+quantity(p.required)+'</td>'+
        '<td class="vehicle-split-part-name" title="'+escapeHtml(p.name)+'">'+
          escapeHtml(p.name)+'</td>'+
        '<td class="vehicle-preview-num vehicle-preview-current'+
          (shortage?' vehicle-preview-shortage':'')+'">'+
          '<div class="vehicle-current-compact">'+
            '<strong>'+quantity(stock.current)+'</strong>'+
            (shortage?'<small>Brakuje '+escapeHtml(p.required-stock.current)+'</small>':'')+
          '</div>'+
        '</td>'+latestCells+'</tr>';
    }).join('');
    const fixedTable='<table class="table vehicle-split-fixed-table" style="width:'+
      (fixedWidth+newestWidth)+'px">'+fixedCols+fixedHead+
      '<tbody>'+fixedBody+'</tbody></table>';
    // Older audits stay single-column: detail/differences live in their reports.
    const pastCols='<colgroup>'+past.map(()=>col(inventoryWidth))
      .join('')+'</colgroup>';
    const pastHead='<thead><tr>'+past.map((h,i)=>
      '<th>'+vehicleInventoryButton(h,i+1)+'</th>'
    ).join('')+'</tr></thead>';
    const pastBody=parts.map((p,index)=>'<tr>'+past.map(h=>
      '<td class="vehicle-preview-num">'+quantity(h.counts[index])+'</td>'
    ).join('')+'</tr>').join('');
    const pastTable='<table class="table vehicle-split-history-table" style="width:'+
      Math.max(1,pastWidth)+'px">'+pastCols+pastHead+
      '<tbody>'+pastBody+'</tbody></table>';
    const rail=vehicleHistoryRail('Przewijanie starszych inwentaryzacji');
    table='<div class="vehicle-preview-split-table">'+
      '<div class="vehicle-split-fixed" style="width:'+(fixedWidth+newestWidth)+'px">'+
        fixedTable+'</div>'+
      '<div class="vehicle-split-history">'+rail+
        '<div class="vehicle-history-table-wrap">'+pastTable+'</div></div>'+
      '</div>';
  }
  $('tableArea').innerHTML='<div class="vehicle-setup vehicle-preview"'+layout+'>'+
    tabs+teamSelector+meta+table+'</div>';
  $('tableFooter').textContent=summary
    ?'Dane fikcyjne · '+PL_VEHICLE_SUMMARY_CREWS.length+
      ' ekip · '+parts.length+' przykładowych części'
    :'Podgląd · '+crew.team+' · '+crew.plate+' · '+parts.length+
      ' części · '+history.length+' przykładowych inwentaryzacji';
  $('searchNote').classList.add('hidden');
  $('vehicleTopScroll').classList.add('hidden');
  setupVehiclePairedRowHover();
  requestAnimationFrame(setupVehicleHistoryRail);
}
function openVehicleInventoryReport(report){
  if(!report||!Array.isArray(report.items))return;
  state.vehicleReportContext=report;
  const modal=$('modal'),body=$('modalBody');
  modal.querySelector('.modal-card').classList.remove('part-detail-card');
  modal.querySelector('.modal-card').classList.add('vehicle-history-card');
  const rows=report.items.map((item,index)=>{
    const diff=item.difference;
    const sign=diff===null||diff===undefined?'—':diff>0?'+'+diff:String(diff);
    const color=diff>0?' is-positive':diff<0?' is-negative':'';
    const moves=Array.isArray(item.movements)?item.movements:[];
    const toggle=moves.length?'<button type="button" class="vehicle-report-expand" '+
      'data-vehicle-report-expand="'+index+'" aria-expanded="false" '+
      'title="Pokaż ruchy tej części w okresie inwentaryzacji">'+
      '<span class="vehicle-report-expand-icon" aria-hidden="true">⌄</span> '+
      'Ruchy <strong>'+moves.length+'</strong></button>':'';
    const normal='<tr><td>'+escapeHtml(item.index||'—')+'</td>'+
      '<td>'+escapeHtml(item.sap||'—')+'</td>'+
      '<td class="vehicle-preview-part-name"><div class="vehicle-report-part-line">'+
        '<span class="vehicle-report-part-label" title="'+escapeHtml(item.name||'—')+'">'+
          escapeHtml(item.name||'—')+'</span>'+toggle+'</div></td>'+
      '<td class="vehicle-preview-num">'+quantity(item.before)+'</td>'+
      '<td class="vehicle-preview-num">'+quantity(item.counted)+'</td>'+
      '<td class="vehicle-preview-num vehicle-preview-difference'+color+'">'+
        escapeHtml(sign)+'</td></tr>';
    if(!moves.length)return normal;
    const detail='<tr class="vehicle-report-movement-row hidden" '+
      'data-vehicle-report-detail="'+index+'"><td colspan="6">'+
      '<div class="vehicle-report-movement-list">'+moves.map(move=>
        '<div class="vehicle-report-movement'+escapeHtml(move.statusClass||'')+'">'+
          '<div class="vehicle-report-movement-info">'+
            '<strong>'+escapeHtml(move.date)+' · '+escapeHtml(move.time)+
            ' · '+escapeHtml(move.description)+'</strong>'+
            '<small>'+escapeHtml(move.status||'Zapisano')+
            (move.actor?' · '+escapeHtml(move.actor):'')+'</small>'+
          '</div>'+
          '<span>'+escapeHtml(move.quantity)+' szt.</span>'+
        '</div>').join('')+'</div></td></tr>';
    return normal+detail;
  }).join('');
  const field=(label,value)=>'<div><span>'+escapeHtml(label)+'</span>'+
    '<strong>'+escapeHtml(value||'—')+'</strong></div>';
  const totalDiff=report.items.reduce((totals,item)=>{
    if(item.difference>0)totals.plus++;
    else if(item.difference<0)totals.minus++;
    return totals;
  },{plus:0,minus:0});
  const movesCount=report.items.reduce((n,item)=>n+(item.movements?.length||0),0);
  body.innerHTML=
    '<div class="vehicle-report-heading">'+
      '<div class="vehicle-history-top">'+
        '<span class="vehicle-report-eyebrow">GPBS STORAGE / RAPORT</span>'+
        '<h2 id="modalTitle">Raport inwentaryzacji samochodu</h2>'+
      '</div>'+
      '<div class="vehicle-report-actions" role="group" aria-label="Eksport i drukowanie raportu">'+
        '<button type="button" class="btn dark" data-vehicle-report-excel="1">Eksport do Excela</button>'+
        '<button type="button" class="btn subtle" data-vehicle-report-print="1">Drukuj</button>'+
      '</div>'+
    '</div>'+
    '<div class="vehicle-report-meta">'+
      '<div class="vehicle-report-date-time">'+
        '<div><span>Data</span><strong>'+escapeHtml(report.date||'—')+'</strong></div>'+
        '<div><span>Godzina</span><strong>'+escapeHtml(report.time||'—')+'</strong></div>'+
      '</div>'+
      field('Ekipa',report.team)+field('Tablica rejestracyjna',report.plate)+
      field('Inwentaryzację wykonał',report.by)+
    '</div>'+
    (report.note?'<p class="vehicle-report-general-note"><strong>Komentarz:</strong> '+
      escapeHtml(report.note)+'</p>':'')+
    '<div class="vehicle-report-section-heading">'+
      '<strong>Porównanie stanów części</strong>'+
      '<span>Pozycji: '+report.items.length+
        ' · Nadwyżki: '+totalDiff.plus+' · Niedobory: '+totalDiff.minus+'</span>'+
    '</div>'+
    (movesCount?'<p class="vehicle-report-period">Ruchy części od poprzedniej inwentaryzacji'+
      (report.periodStart?' ('+escapeHtml(report.periodStart)+'–'+escapeHtml(report.date)+')':'')+
      ' — kliknij „ruchy” pod wybraną częścią. Na wydruku pokażą się wszystkie.</p>':'')+
    '<div class="vehicle-history-table-wrap">'+
      '<table class="table vehicle-preview-history-table">'+
        '<thead><tr><th>Indeks GPBS</th><th>Indeks SAP</th><th>Nazwa części</th>'+
        '<th class="vehicle-preview-num">Stan przed</th>'+
        '<th class="vehicle-preview-num">Policzono</th>'+
        '<th class="vehicle-preview-num">Różnica</th></tr></thead>'+
        '<tbody>'+rows+'</tbody></table>'+
    '</div>'+
    (report.preview?'<p class="vehicle-history-note">Dane fikcyjne do oceny wyglądu. '+
      'Nie pochodzą z inwentaryzacji ani z bazy D1.</p>':'')+
    '<p id="vehicleReportActionError" class="vehicle-report-error hidden" role="alert"></p>';
  modal.classList.remove('hidden');
  $('modalClose').focus();
}
function openPolishVehicleInventory(index){
  if(state.view!=='vehicles'||state.preview||
     realWarehouse(state.warehouse)?.country_code!=='PL')return;
  const {crews,parts}=PL_VEHICLE_TEST_PREVIEW;
  const crew=crews.find(c=>c.id===state.vehiclePreviewCrew)||crews[0];
  const h=(PL_VEHICLE_TEST_HISTORY[crew.id]||[])[index];
  if(!h)return;
  const previous=(PL_VEHICLE_TEST_HISTORY[crew.id]||[])[index+1]?.date||'';
  const moves=vehicleDemoMovementsFor(crew.id,h.date,previous);
  const items=parts.map((p,i)=>{
    const before=h.before[i],counted=h.counts[i];
    const partMoves=moves.flatMap(move=>
      vehicleDemoItems(move).filter(line=>line.i===i).map(line=>({
        id:move.id,kind:move.kind,date:move.date,time:move.time,
        description:vehicleDemoMoveLabel(move,crew.id),status:vehicleDemoStatusText(move),
        statusClass:vehicleDemoStatusClass(move),quantity:line.qty,
        machine:move.machine||'',actor:move.actor||''
      })));
    return {index:p.index,sap:p.external,name:p.name,
      before,counted,movements:partMoves,
      difference:before==null||counted==null?null:counted-before};
  });
  openVehicleInventoryReport({
    date:h.date,time:h.time,team:crew.team,plate:crew.plate,by:h.by,
    items,periodStart:previous,note:h.note||'',preview:true
  });
}
function downloadVehicleInventoryReport(){
  if(!state.vehicleReportContext)return;
  try{
    if(!window.GPBSVehicleReportExport)
      throw Error('Eksport Excel jest chwilowo niedostępny. Odśwież stronę.');
    window.GPBSVehicleReportExport.download(state.vehicleReportContext);
  }catch(error){
    const field=$('vehicleReportActionError');
    if(field){
      field.textContent=error?.message||'Nie udało się przygotować pliku Excel.';
      field.classList.remove('hidden');
    }
  }
}
function clearVehicleInventoryPrintStyle(){
  document.body.classList.remove('vehicle-inventory-print-active');
  document.getElementById('vehicleReportPrintPage')?.remove();
}
function printVehicleInventoryReport(){
  if(!state.vehicleReportContext||$('modal').classList.contains('hidden'))return;
  clearVehicleInventoryPrintStyle();
  const sheet=document.createElement('style');
  sheet.id='vehicleReportPrintPage';
  sheet.textContent='@page { size: A4 portrait; margin: 10mm; }';
  document.head.append(sheet);
  document.body.classList.add('vehicle-inventory-print-active');
  try{window.print();}
  catch(error){
    clearVehicleInventoryPrintStyle();
    const field=$('vehicleReportActionError');
    if(field){
      field.textContent='Nie udało się otworzyć okna drukowania.';
      field.classList.remove('hidden');
    }
  }
}
// French audit reports use the same table, modal, Excel export and print
// as the approved Polish preview, but every value comes from real D1 events.
let frInventoryLoadSeq=0;
function frenchInventoryDate(value){
  const raw=String(value||'');
  const parsed=new Date(raw.includes('T')?raw:raw.replace(' ','T')+'Z');
  return Number.isNaN(parsed.getTime())?null:parsed;
}
function frenchInventoryButton(audit){
  return '<button type="button" class="vehicle-inventory-button" data-fr-vehicle-inventory-id="'+
    escapeHtml(audit.id)+'" aria-label="Otwórz inwentaryzację '+escapeHtml(dateText(audit.date))+'">'+
    '<span>Inwentaryzacja</span><small>'+escapeHtml(dateText(audit.date))+'</small></button>';
}
async function loadFrenchVehicleInventories(){
  const data=state.frVehicleData;
  const selected=data?.crews?.find(c=>c.id===state.frVehicleCrew);
  const crewId=selected?.id;
  const seq=++frInventoryLoadSeq;
  if(!data)return;
  data.inventories=[];
  data.inventoryMovements=[];
  data.inventoryUserId=null;
  if(!crewId)return;
  try{
    const response=await api('vehicleInventories',{userId:crewId});
    if(seq!==frInventoryLoadSeq||data!==state.frVehicleData)return;
    data.inventories=response.inventories||[];
    data.inventoryMovements=response.movements||[];
    data.inventoryUserId=crewId;
    if(state.view==='vehicles'&&state.preview?.key==='vehicles')
      drawFrenchVehicleFleet(data.parts,data.crews,data.history);
  }catch(error){
    if(seq!==frInventoryLoadSeq)return;
    errorBanner(error.message||'Nie udało się pobrać historii inwentaryzacji.');
  }
}
function openFrenchVehicleInventory(id){
  const data=state.frVehicleData;
  const selected=data?.crews?.find(c=>c.id===state.frVehicleCrew);
  if(!selected?.id||data.inventoryUserId!==selected.id)return;
  const audits=data.inventories||[];
  const index=audits.findIndex(x=>x.id===id);
  if(index<0)return;
  const audit=audits[index],previous=audits[index+1];
  const auditTime=frenchInventoryDate(audit.date);
  const previousTime=previous?frenchInventoryDate(previous.date):null;
  const time=auditTime?new Intl.DateTimeFormat('pl-PL',{
    timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'
  }).format(auditTime):'—';
  const lines=new Map((audit.lines||[]).map(l=>[l.partId,l]));
  const moves=(data.inventoryMovements||[]).filter(m=>{
    const at=frenchInventoryDate(m.date);
    return m.userId===audit.userId&&at&&auditTime&&at<=auditTime&&
      (!previousTime||at>previousTime);
  });
  const items=(data.parts||[]).map(part=>{
    const line=lines.get(part.id);
    const counted=line?.counted??null,before=line?.before??null;
    const movements=moves.filter(move=>move.partId===part.id).map(move=>{
      const at=frenchInventoryDate(move.date);
      return {date:dateText(move.date),time:at?new Intl.DateTimeFormat('pl-PL',{
        timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'
      }).format(at):'',description:move.direction==='ZWROT'?'Zwrot do magazynu':'Pobranie z magazynu',
        quantity:Number(move.quantity),status:'Zapisano',actor:''};
    });
    return {index:part.part_number||'',sap:part.sap_number||part.source_sap||'',
      name:part.name,before,counted,
      difference:before==null||counted==null?null:counted-before,movements};
  });
  const by=data.crews.find(c=>c.id===audit.userId)?.team||'—';
  openVehicleInventoryReport({
    date:dateText(audit.date),time,team:selected.team,plate:selected.plate,
    by,items,periodStart:previous?dateText(previous.date):'',preview:false
  });
}
function frVehicleCrewPaneTabs(){
  const tabs=[['stock','Stan części'],['inventory','Inwentaryzacje'],['history','Historia ruchów']];
  return '<div class="fr-vehicle-crew-panes" role="group" aria-label="Szczegóły wybranej ekipy">'+
    tabs.map(([key,label])=>'<button type="button" data-fr-vehicle-pane="'+key+
      '" aria-pressed="'+(key===state.frVehicleDetailView)+'"'+
      (key===state.frVehicleDetailView?' class="active"':'')+'>'+label+'</button>').join('')+'</div>';
}
// Convert real D1 movements into the existing Office visit matrix.
// No preview sessions are ever used in the French crew history tab.
function frVehicleRealVisits(crew,parts,history){
  if(!crew?.id)return [];
  const byPart=new Map((parts||[]).filter(p=>p.id).map(p=>[p.id,p]));
  const bySession=new Map();
  for(const move of Array.isArray(history)?history:[]){
    if(move.userId!==crew.id)continue;
    const warehouseKey=move.warehouseId==='FR-TOULOUSE'?'toulouse':
      move.warehouseId==='FR-PARIS'?'paris':null;
    if(!warehouseKey||!move.sessionId)continue;
    let visit=bySession.get(move.sessionId);
    if(!visit){
      const raw=String(move.date||'');
      const timestamp=new Date(raw.includes('T')?raw:raw.replace(' ','T')+'Z');
      let date='—',time='—';
      if(!Number.isNaN(timestamp.getTime())){
        const format=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',
          day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',
          minute:'2-digit',hourCycle:'h23'});
        const values=Object.fromEntries(format.formatToParts(timestamp)
          .filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
        date=values.day+'.'+values.month+'.'+values.year;
        time=values.hour+':'+values.minute;
      }
      visit={id:move.sessionId,warehouseKey,date,time,
        team:crew.team,plate:crew.plate||'',note:'',lines:[]};
      bySession.set(move.sessionId,visit);
    }
    const part=byPart.get(move.partId);
    const code=part?.part_number||part?.source_code||move.partId||'';
    const existing=visit.lines.find(line=>line.id===move.partId);
    const entry=existing||{id:move.partId,code,name:move.partName||part?.name||'Część',
      pickup:0,returned:0};
    const quantity=Number(move.quantity);
    if(!Number.isFinite(quantity)||quantity<=0)continue;
    if(move.direction==='POBRANIE')entry.pickup+=quantity;
    else if(move.direction==='ZWROT')entry.returned+=quantity;
    if(!existing)visit.lines.push(entry);
  }
  return [...bySession.values()];
}
function frVehicleHistoryFilters(){
  const filters=[['all','Wszystkie'],['toulouse','Tuluza'],['paris','Paryż']];
  return '<div class="fr-vehicle-history-controls">'+
    '<div class="fr-crew-warehouse-filter" role="group" aria-label="Pokaż wizyty z magazynu">'+
    filters.map(([key,label])=>'<button type="button" data-fr-vehicle-history-filter="'+key+'"'+
      ' aria-pressed="'+(key===state.frCrewWarehouseFilter)+'"'+
      (key===state.frCrewWarehouseFilter?' class="active"':'')+'>'+label+'</button>').join('')+'</div>'+
    '<label class="fr-vehicle-history-search">Szukaj <input id="frVehicleHistorySearch" '+
    'type="search" autocomplete="off" placeholder="Część, data, Box..." value="'+
    escapeHtml(state.frVehicleHistorySearch)+'"></label>'+
    '<span class="fr-vehicle-fake-badge">Zapisane operacje D1</span></div>';
}
function drawFrenchVehicleFleet(parts,crews,history=[]){
  const entries=Array.isArray(parts)?parts:[];
  const teams=Array.isArray(crews)?crews:[];
  if(!teams.some(c=>c.id===state.frVehicleCrew))
    state.frVehicleCrew=teams[0]?.id||null;
  const chosen=teams.find(c=>c.id===state.frVehicleCrew)||null;
  const reading=(team,part)=>{
    if(!team?.id||!part.id||!team.inventory)return '—';
    const q=team.stock?.[part.id];
    return q!==undefined?String(q):'0';
  };
  const total=part=>{
    // Each active crew contributes once, even when plates are identical.
    const values=teams.map(team=>reading(team,part))
      .filter(value=>value!=='—'&&Number.isFinite(Number(value)));
    return values.length?String(values.reduce((a,b)=>a+Number(b),0)):'—';
  };
  const summary=state.vehicleTab==='summary';
  const showTrialHistory=state.vehicleTab==='detail'&&state.frVehicleDetailView==='history'&&Boolean(chosen);
  $('app').classList.toggle('view-fr-movements',showTrialHistory);
  $('app').classList.toggle('view-fr-crew-history',showTrialHistory);
  const tabs=vehicleViewTabs(state.vehicleTab,false);
  if(state.vehicleTab==='transfers'){
    $('tableArea').innerHTML='<div class="vehicle-setup vehicle-preview">'+tabs+
      frenchFleetTransfersPlaceholder()+'</div>';
    $('tableFooter').textContent='Transfery francuskie — brak zapisanych operacji.';
    $('searchNote').classList.add('hidden');
    $('vehicleTopScroll').classList.add('hidden');
    return;
  }
  const selection=summary||!teams.length?'':(
    '<div class="vehicle-preview-teams" aria-label="Ekipy francuskie">'+
    teams.map(team=>'<button type="button" data-fr-vehicle-crew="'+
      escapeHtml(team.id)+'" class="vehicle-preview-team-btn'+
      (chosen?.id===team.id?' active':'')+'" aria-pressed="'+
      String(chosen?.id===team.id)+'">'+
      '<span class="vehicle-team-caption">Ekipa</span>'+
      '<span class="vehicle-team-name">'+escapeHtml(team.team)+'</span>'+
      '<small>'+escapeHtml(team.plate||'Bez samochodu')+(team.carPending?' · Do weryfikacji':'')+'</small>'+
      '</button>').join('')+
    '</div>');
  const meta=summary||!chosen?'':(
    '<div class="vehicle-setup-meta">'+
      [['Ekipa',chosen.team],['Tablica rejestracyjna',chosen.plate||'—'],
       ['Inwentaryzacja',chosen.inventory?'Wykonana':'Wymagana inwentaryzacja'],
       ...(chosen.carPending?[['Rejestracja','Oczekuje na decyzję Admina']]:[]),
       ['Ostatnia inwentaryzacja',chosen.lastInventory?String(chosen.lastInventory).slice(0,10):'Brak'],
       ['Pominięte inwentaryzacje',(chosen.missedWeeks||[]).length
         ?chosen.missedWeeks.map(w=>'tydz. '+w.split('-W').reverse().join('/')).join(', '):'Brak']]
      .map(([label,value])=>'<div><span>'+escapeHtml(label)+'</span>'+
        '<div class="vehicle-preview-meta-value"><strong>'+
          escapeHtml(value)+'</strong></div></div>').join('')+'</div>');
  const crewPanes=!summary&&chosen?frVehicleCrewPaneTabs():'';
  if(!summary&&chosen&&state.frVehicleDetailView==='history'){
    const fullHistory=state.frVehicleData?.inventoryUserId===chosen.id
      ?state.frVehicleData.inventoryMovements||[]:history;
    const visits=frVehicleRealVisits(chosen,entries,fullHistory);
    const records=drawFrCrewHistory({embed:true,crewOverride:chosen.team,
      visitsOverride:visits,queryOverride:state.frVehicleHistorySearch});
    $('tableArea').innerHTML='<div class="vehicle-setup vehicle-preview fr-weekly-office fr-vehicle-crew-trial">'+
      tabs+selection+crewPanes+
      '<section class="fr-vehicle-history-panel" aria-label="Historia zapisanych ruchów ekipy">'+
      frVehicleHistoryFilters()+records.markup+'</section></div>';
    $('tableFooter').textContent='';
    $('searchNote').classList.add('hidden');
    $('vehicleTopScroll').classList.add('hidden');
    attachFrCrewMatrixScroll();
    return;
  }
  if(!summary&&chosen&&state.frVehicleDetailView==='inventory'){
    const audits=state.frVehicleData?.inventoryUserId===chosen.id
      ?state.frVehicleData?.inventories||[]:[];
    const rows=audits.map(audit=>'<tr>'+
      '<td>'+escapeHtml(dateText(audit.date))+'</td>'+
      '<td>'+escapeHtml(isoWeek(audit.date))+'</td>'+
      '<td class="fr-vehicle-count">'+escapeHtml((audit.lines||[]).length)+'</td>'+
      '<td><button type="button" class="fr-vehicle-audit-open" '+
      'data-fr-vehicle-inventory-id="'+escapeHtml(audit.id)+'">Otwórz raport</button></td></tr>').join('');
    $('tableArea').innerHTML='<div class="vehicle-setup vehicle-preview fr-weekly-office">'+
      tabs+selection+crewPanes+
      '<section class="fr-vehicle-audit-list" aria-label="Inwentaryzacje ekipy">'+
      '<table class="table"><thead><tr><th>Data inwentaryzacji</th><th>Tydz.</th>'+
      '<th>Pozycji</th><th></th></tr></thead><tbody>'+
      (rows||'<tr><td colspan="4" class="fr-vehicle-audit-empty">Brak zapisanych inwentaryzacji'+
        (state.frVehicleData?.inventoryUserId===chosen.id?'.':' lub trwa wczytywanie.')+
        '</td></tr>')+
      '</tbody></table></section></div>';
    $('tableFooter').textContent='';
    $('searchNote').classList.add('hidden');
    $('vehicleTopScroll').classList.add('hidden');
    return;
  }
  const ctx=document.createElement('canvas').getContext('2d');
  if(ctx)ctx.font='11px Inter, "Segoe UI", system-ui, sans-serif';
  const widthText=v=>ctx?ctx.measureText(String(v||'')).width:String(v||'').length*6.5;
  const nameWidth=Math.max(summary?180:210,
    Math.ceil(Math.max(0,...entries.map(p=>widthText(p.name)))+18));
  const sapWidth=Math.max(78,
    Math.ceil(Math.max(0,...entries.map(p=>widthText(p.sap_number||p.source_sap)))+14));
  const indexWidth=Math.max(80,
    Math.ceil(Math.max(0,...entries.map(p=>widthText(p.part_number)))+16));
  const minWidth=46, currentWidth=88, sumWidth=52, teamWidth=81;
  const col=width=>'<col style="width:'+width+'px">';
  const needed=p=>p.required_quantity==null?'—':String(p.required_quantity);
  const partsHead='<thead><tr><th>Indeks GPBS</th><th>Indeks SAP</th>'+
    '<th>Stock<br>min.</th><th>Nazwa części</th>'+
    '<th>Aktualny<br>stan</th></tr></thead>';
  let table;
  if(summary){
    const fixedWidth=sapWidth+minWidth+nameWidth+sumWidth;
    const fixedCols='<colgroup>'+[sapWidth,minWidth,nameWidth,sumWidth]
      .map(col).join('')+'</colgroup>';
    const fixedHead='<thead><tr><th>Indeks<br>SAP</th>'+
      '<th>Stock<br>min.</th><th>Nazwa części</th>'+
      '<th class="vehicle-preview-num">Suma</th></tr></thead>';
    const fixedBody=entries.map(p=>'<tr>'+
      '<td title="'+escapeHtml(p.sap_number||p.source_sap||'')+'">'+
        escapeHtml(p.sap_number||p.source_sap||'—')+'</td>'+
      '<td class="vehicle-preview-num">'+escapeHtml(needed(p))+'</td>'+
      '<td class="vehicle-split-part-name" title="'+escapeHtml(p.name)+'">'+
        escapeHtml(p.name)+'</td>'+
      '<td class="vehicle-preview-num vehicle-preview-sum">'+escapeHtml(total(p))+'</td></tr>').join('');
    const fixedTable='<table class="table vehicle-split-fixed-table" style="width:'+
      fixedWidth+'px">'+fixedCols+fixedHead+'<tbody>'+fixedBody+'</tbody></table>';
    const teamTable='<table class="table vehicle-split-history-table" style="width:'+
      Math.max(1,teams.length*teamWidth)+'px"><colgroup>'+
      teams.map(()=>col(teamWidth)).join('')+'</colgroup>'+
      '<thead><tr>'+teams.map(c=>
        '<th class="vehicle-preview-column" title="'+escapeHtml(c.team)+'">'+
        '<div class="vehicle-preview-car-header"><strong>'+escapeHtml(c.team)+
        '</strong><small>'+escapeHtml(c.plate||'Brak auta')+'</small><span>'+
         (c.inventory?'Po inwentaryzacji':'Do inwentaryzacji')+'</span></div></th>'
      ).join('')+'</tr></thead><tbody>'+
      entries.map(p=>'<tr>'+teams.map(c=>
        '<td class="vehicle-preview-num">'+escapeHtml(reading(c,p))+'</td>').join('')+'</tr>').join('')+
      '</tbody></table>';
    table='<div class="vehicle-preview-split-table vehicle-summary-split vehicle-fr-split">'+
      '<div class="vehicle-split-fixed" style="width:'+fixedWidth+'px">'+fixedTable+'</div>'+
      (teams.length
        ?'<div class="vehicle-split-history">'+
          vehicleHistoryRail('Przewijanie ekip francuskich')+
          '<div class="vehicle-history-table-wrap">'+teamTable+'</div></div>'
        :'<div class="vehicle-split-history vehicle-fr-empty-history">'+
          '<strong>Brak ekip</strong><span>Po dodaniu ekipy w Adminie '+
          'pojawi się tutaj jej kolumna.</span></div>')+
      '</div>';
  }else{
    const audits=chosen&&state.frVehicleData?.inventoryUserId===chosen.id
      ?state.frVehicleData.inventories||[]:[];
    const newest=audits[0]||null,past=audits.slice(1);
    const newestWidth=newest?98:0;
    const fixedWidth=indexWidth+sapWidth+minWidth+nameWidth+currentWidth+newestWidth;
    const fixedCols='<colgroup>'+[indexWidth,sapWidth,minWidth,nameWidth,currentWidth,
      ...(newest?[49,49]:[])].map(col).join('')+'</colgroup>';
    const newestHeader=newest?'<th class="vehicle-split-newest-head" colspan="2">'+
      frenchInventoryButton(newest)+
      '<div class="vehicle-split-subhead"><span>SUMA</span><span>Różnica</span></div></th>':'';
    const fixedHead='<thead><tr><th>Indeks GPBS</th><th>Indeks SAP</th>'+
      '<th>Stock<br>min.</th><th>Nazwa części</th><th>Aktualny<br>stan</th>'+
      newestHeader+'</tr></thead>';
    const recentLines=new Map((newest?.lines||[]).map(l=>[l.partId,l]));
    const fixedBody=entries.map(p=>{
      const line=recentLines.get(p.id);
      const diff=line&&line.before!==null?line.counted-line.before:null;
      const sign=diff===null?'—':diff>0?'+'+diff:String(diff);
      const extra=newest?'<td class="vehicle-preview-num">'+
        escapeHtml(line?String(line.counted):'—')+'</td>'+
        '<td class="vehicle-preview-num vehicle-preview-difference'+
        (diff>0?' is-positive':diff<0?' is-negative':'')+'">'+
        escapeHtml(sign)+'</td>':'';
      return '<tr>'+
        '<td title="'+escapeHtml(p.part_number||'')+'">'+escapeHtml(p.part_number||'—')+'</td>'+
        '<td title="'+escapeHtml(p.sap_number||p.source_sap||'')+'">'+
          escapeHtml(p.sap_number||p.source_sap||'—')+'</td>'+
        '<td class="vehicle-preview-num">'+escapeHtml(needed(p))+'</td>'+
        '<td class="vehicle-split-part-name" title="'+escapeHtml(p.name)+'">'+
          escapeHtml(p.name)+'</td>'+
        '<td class="vehicle-preview-num">'+escapeHtml(reading(chosen,p))+'</td>'+
        extra+'</tr>';
    }).join('');
    const fixedTable='<table class="table vehicle-split-fixed-table" style="width:'+
      fixedWidth+'px">'+fixedCols+fixedHead+'<tbody>'+fixedBody+'</tbody></table>';
    let pastBlock='';
    if(past.length){
      const columns='<colgroup>'+past.map(()=>col(88)).join('')+'</colgroup>';
      const header='<thead><tr>'+past.map(h=>'<th>'+frenchInventoryButton(h)+'</th>').join('')+
        '</tr></thead>';
      const lines=past.map(h=>new Map((h.lines||[]).map(l=>[l.partId,l.counted])));
      const body=entries.map(p=>'<tr>'+lines.map(m=>
        '<td class="vehicle-preview-num">'+escapeHtml(
          m.has(p.id)?String(m.get(p.id)):'—')+'</td>').join('')+'</tr>').join('');
      const historyTable='<table class="table vehicle-split-history-table" style="width:'+
        (past.length*88)+'px">'+columns+header+'<tbody>'+body+'</tbody></table>';
      pastBlock='<div class="vehicle-split-history">'+
        vehicleHistoryRail('Przewijanie starszych inwentaryzacji')+
        '<div class="vehicle-history-table-wrap">'+historyTable+'</div></div>';
    }else{
      pastBlock='<div class="vehicle-split-history vehicle-fr-empty-history">'+
        '<strong>'+(newest?'Brak wcześniejszych inwentaryzacji':
        chosen?.id?'Historia inwentaryzacji':'Brak ekipy')+'</strong>'+
        '<span>'+(newest?'Każda kolejna inwentaryzacja pojawi się tutaj.':
        chosen?.id?'Brak zapisanych inwentaryzacji lub trwa wczytywanie.':
        'Ekipa przypisze samochód po zalogowaniu.')+'</span></div>';
    }
    table='<div class="vehicle-preview-split-table vehicle-fr-split">'+
      '<div class="vehicle-split-fixed" style="width:'+fixedWidth+'px">'+fixedTable+'</div>'+
      pastBlock+'</div>';
  }
  const moves=chosen?(Array.isArray(history)?history:[])
    .filter(x=>x.userId===chosen.id).slice(0,40):[];
  const historyMarkup=!summary&&chosen?(
    '<details class="vehicle-fr-history" style="margin:20px 0">'+
    '<summary style="font-weight:700;cursor:pointer">Historia pobrań i zwrotów ('+moves.length+')</summary>'+
    (moves.length?'<div style="overflow-x:auto"><table class="table"><thead><tr>'+
      '<th>Data</th><th>Magazyn</th><th>Operacja</th><th>Część</th><th>Ilość</th>'+
      '</tr></thead><tbody>'+moves.map(x=>'<tr><td>'+
      escapeHtml(String(x.date||'').slice(0,16))+'</td><td>'+
      escapeHtml(x.warehouseName||x.warehouseId||'')+'</td><td>'+
      escapeHtml(x.direction||'')+'</td><td>'+
      escapeHtml(x.partName||'')+'</td><td>'+
      escapeHtml(String(x.quantity))+'</td></tr>').join('')+
      '</tbody></table></div>':'<p>Brak zapisanych pobrań i zwrotów.</p>')+
    '</details>'
  ):'';
  $('tableArea').innerHTML='<div class="vehicle-setup vehicle-preview fr-weekly-office">'+
    tabs+selection+crewPanes+meta+table+historyMarkup+'</div>';
  $('tableFooter').textContent='Francja · '+entries.length+
    ' części · '+teams.length+' ekip';
  $('searchNote').classList.add('hidden');
  $('vehicleTopScroll').classList.add('hidden');
  if(summary&&teams.length){
    setupVehiclePairedRowHover();
    requestAnimationFrame(setupVehicleHistoryRail);
  }
}
function drawPolishRouteVehicles(){
  const data=state.plRouteVehicleData;
  const tabs=vehicleViewTabs('routes',false);
  const crews=data?.vehicleCrews||[];
  if(!data){$('tableArea').innerHTML='<div class="vehicle-setup">'+tabs+'<div class="loading">Wczytywanie danych z tras…</div></div>';return;}
  if(!Array.isArray(data.vehicleCrews)){$('tableArea').innerHTML='<div class="vehicle-setup">'+tabs+'<div class="empty">Brak danych o samochodach. Zsynchronizuj Office.</div></div>';return;}
  if(!crews.some(c=>c.crewSymbol===state.plRouteVehicleCrew))state.plRouteVehicleCrew=crews[0]?.crewSymbol||'';
  const chosen=crews.find(c=>c.crewSymbol===state.plRouteVehicleCrew);
  const items=chosen?.parts||[];
  const buttons=crews.map(c=>'<button type="button" data-pl-route-vehicle-crew="'+escapeHtml(c.crewSymbol)+'" class="vehicle-preview-team-btn'+(c===chosen?' active':'')+'" aria-pressed="'+String(c===chosen)+'"><span class="vehicle-team-caption">Ekipa</span><span class="vehicle-team-name">'+escapeHtml(c.crewSymbol)+'</span></button>').join('');
  const rows=items.map(p=>'<tr><td>'+escapeHtml(p.mg||'—')+'</td><td>'+escapeHtml(p.name)+'</td><td class="num">'+quantity(p.quantity)+'</td></tr>').join('');
  const table=items.length?wrapTable([{label:'Indeks GPBS'},{label:'Nazwa części'},{label:'Stan',numeric:true}],rows,'pl-route-vehicle-table'):'<div class="empty">Brak części pozostawionych na samochodzie.</div>';
  $('tableArea').innerHTML='<div class="vehicle-setup">'+tabs+(buttons?'<div class="vehicle-preview-teams" aria-label="Wybierz ekipę">'+buttons+'</div>':'')+table+'<p class="placeholder-note">Pozostałości z tras i wydania WZ dla ekipy pomniejszone o zwroty do Tychów. Bez ewidencji zużycia serwisowego.</p></div>';
  $('tableFooter').textContent=(chosen?'Ekipa '+chosen.crewSymbol+' · ':'')+items.length+' części · '+items.reduce((sum,p)=>sum+Number(p.quantity||0),0)+' szt.';
  $('searchNote').classList.add('hidden');$('vehicleTopScroll').classList.add('hidden');
}
function drawVehicles(){
  if(!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL'&&state.vehicleTab==='routes'){drawPolishRouteVehicles();return;}
  // Temporary example remains only in Poland. The French UI stays empty.
  if(OFFICE_VEHICLE_DEMO_ENABLED&&!state.preview&&
     realWarehouse(state.warehouse)?.country_code==='PL'){
    drawPolishVehiclePreview();return;
  }
  const tab=state.vehicleTab;
  const tabs=vehicleViewTabs(tab);
  if(tab==='transfers'){
    $('tableArea').innerHTML='<div class="vehicle-setup">'+tabs+
      fleetTransfersPlaceholder()+'</div>';
    $('tableFooter').textContent='Transfery — funkcja do przygotowania';
    $('searchNote').classList.add('hidden');$('vehicleTopScroll').classList.add('hidden');
    return;
  }
  const summary=tab==='summary';
  const meta=summary?'':(
    '<div class="vehicle-setup-meta">'+
    [['Ekipa','—'],['Tablica rejestracyjna','—'],
     ['Inwentaryzacja','—'],['Ostatnia inwentaryzacja','—']]
      .map(([label,value])=>'<div><span>'+label+'</span>'+
        '<strong>'+value+'</strong></div>').join('')+'</div>');
  const headers=summary?[
    {label:'Indeks GPBS'},{label:'Indeks SAP'},{label:'Stock min.',numeric:true},
    {label:'Nazwa części'},{label:'Suma',numeric:true}
  ]:[
    {label:'Indeks GPBS'},{label:'Indeks SAP'},{label:'Stock min.',numeric:true},
    {label:'Nazwa części'},{label:'Aktualny stan',numeric:true},
    {label:'Ostatnia inwentaryzacja',numeric:true}
  ];
  const message=summary
    ?'Brak samochodów w ewidencji. Po dodaniu ekip pojawią się kolumny z ich stanami oraz suma.'
    :'Brak samochodów w ewidencji. Po pierwszej inwentaryzacji pojawią się tu stany i historia.';
  const empty='<tr><td colspan="'+headers.length+'" class="vehicle-setup-empty">'+
    escapeHtml(message)+'</td></tr>';
  $('tableArea').innerHTML='<div class="vehicle-setup">'+tabs+meta+
    '<div class="vehicle-setup-table-wrap">'+wrapTable(headers,empty,'vehicle-setup-table')+
    '</div></div>';
  $('tableFooter').textContent='Ewidencja samochodowa nie jest jeszcze podłączona do D1';
  $('searchNote').classList.add('hidden');
  $('vehicleTopScroll').classList.add('hidden');
}

// Belleville PZ/WZ layout review: client-only examples (never D1).
// Fikcyjna wizyta zaopatrzenia jest wyłącznie przykładem wizualnym.
// Help content follows the active Office view, without any server request.
// One private note index per administrator session; no queries on navigation.
let officeNoteViews=new Set(),officeNoteChanges=new Map(),officeNoteChangeSeq=0,officeNoteIndexRequest=0;
function updateOfficeNoteIndicator(){
  const hasNote=belTestOwner()&&officeNoteViews.has(officeHelpViewKey());
  document.querySelectorAll('[data-office-help]').forEach(button=>{
    button.classList.toggle('has-note',hasNote);
    button.title=hasNote?'Jak działa ta zakładka? — Dodana notatka':'Jak działa ta zakładka?';
    button.setAttribute('aria-label',hasNote?'Informacje o aktualnym widoku — Dodana notatka':'Informacje o aktualnym widoku');
  });
  const ctx=officeNoteContext;
  $('officeHelpNoteFlag').classList.toggle('hidden',!(belTestOwner()&&ctx&&officeNoteViews.has(ctx.key)));
}
function rememberOfficeNote(key,note){
  const present=Boolean(String(note||'').trim());
  if(present)officeNoteViews.add(key);else officeNoteViews.delete(key);
  officeNoteChanges.set(key,{present,seq:++officeNoteChangeSeq});
  updateOfficeNoteIndicator();
}
async function refreshOfficeNoteIndex(){
  if(!belTestOwner())return;
  const user=state.user,request=++officeNoteIndexRequest,started=officeNoteChangeSeq;
  try{
    const response=await fetch('/api/office-help-notes?mode=index',{credentials:'same-origin',cache:'no-store'});
    const data=await response.json().catch(()=>({}));
    if(state.user!==user||!belTestOwner()||request!==officeNoteIndexRequest)return;
    if(!response.ok||!data.ok||!Array.isArray(data.views))return;
    const next=new Set(data.views);
    // A note read or save may finish while the index is in flight.
    for(const [key,change] of officeNoteChanges){
      if(change.seq>started){if(change.present)next.add(key);else next.delete(key);}
    }
    officeNoteViews=next;
    updateOfficeNoteIndicator();
  }catch{/* Keep the last known indicators; note editing remains available. */}
}
function syncOfficeHelpAccess(){
  const allowed=belTestOwner();
  ++officeNoteIndexRequest;officeNoteViews=new Set();officeNoteChanges.clear();officeNoteChangeSeq=0;
  document.querySelectorAll('[data-office-help]').forEach(button=>button.classList.toggle('hidden',!allowed));
  if(!allowed&&$('officeHelpDialog').open)$('officeHelpDialog').close();
  updateOfficeNoteIndicator();
  if(allowed)void refreshOfficeNoteIndex();
}
let officeNoteContext=null,officeNoteBusy=false;
function officeHelpViewKey(){
  if(isBellevilleCarriers())return 'belleville:carriers';
  if(['home','plMarketHome','frMarketHome','bovisOverview'].includes(state.view))return state.view;
  if(state.view==='plRoutes')return 'plRoutes:'+state.plRoutesTab;
  if(state.view==='aggregate')return 'aggregate:'+state.aggregateMarket+':'+state.aggregateTab;
  const preview=state.preview;
  const location=isBellevilleStock()?'belleville':preview?.warehouseKey||(preview?.type==='warehouse'?preview.key:state.warehouse)||'general';
  const page=preview?.type==='module'?preview.key:state.view;
  const suffix=state.view==='stocks'?[state.stockTab,state.bovisParisProcess||(isBellevilleStock()&&state.stockTab==='modules'?state.bellevilleModuleStatus:'')]:state.view==='vehicles'?[state.vehicleTab]:[];
  return [location,page,...suffix].filter(Boolean).map(v=>String(v).replace(/[^A-Za-z0-9_-]/g,'_')).join(':');
}
function officeNoteActive(ctx){
  return officeNoteContext===ctx&&state.user===ctx.user&&belTestOwner()&&$('officeHelpDialog').open&&officeHelpViewKey()===ctx.key;
}
function updateOfficeNoteControls(){
  const ctx=officeNoteContext,ready=Boolean(ctx?.ready&&officeNoteActive(ctx));
  $('officeHelpNote').disabled=!ready||officeNoteBusy;
  $('officeHelpNoteSave').disabled=!ready||officeNoteBusy||$('officeHelpNote').value===ctx?.saved;
  updateOfficeInstructionControls();
}
async function loadOfficeNote(ctx){
  try{
    const response=await fetch('/api/office-help-notes?view='+encodeURIComponent(ctx.key),{credentials:'same-origin',cache:'no-store'});
    const data=await response.json().catch(()=>({}));
    if(!officeNoteActive(ctx))return;
    if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się odczytać notatki.');
    ctx.saved=data.note;ctx.revision=data.revision;ctx.ready=true;
    $('officeHelpNote').value=data.note;$('officeHelpNoteStatus').textContent='';
    if(Number.isSafeInteger(data.instructionRevision)&&(data.instruction===null||typeof data.instruction==='string')){
      ctx.instructionReady=true;ctx.instructionRevision=data.instructionRevision;
      ctx.instructionSaved=mergeOfficeHelpInstruction(data.instruction,ctx.defaultInstruction,ctx.plSupplementSections);
      renderOfficeInstruction(ctx.instructionSaved);
      $('officeHelpInstructionStatus').textContent='';
    }else $('officeHelpInstructionStatus').textContent='Edycja instrukcji wymaga aktualnej wersji serwera.';
    rememberOfficeNote(ctx.key,data.note);
  }catch(error){if(officeNoteActive(ctx)){$('officeHelpNoteStatus').textContent=error.message;$('officeHelpInstructionStatus').textContent='Nie udało się odczytać zapisanej instrukcji.';}}
  finally{if(officeNoteActive(ctx))updateOfficeNoteControls();}
}
async function saveOfficeNote(){
  const ctx=officeNoteContext;
  if(!ctx?.ready||!officeNoteActive(ctx)||officeNoteBusy)return;
  const note=$('officeHelpNote').value;if(note===ctx.saved)return;
  officeNoteBusy=true;updateOfficeNoteControls();$('officeHelpNoteStatus').textContent='Zapisywanie…';
  try{
    const response=await fetch('/api/office-help-notes',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({view:ctx.key,note,revision:ctx.revision})});
    const data=await response.json().catch(()=>({}));
    if(!officeNoteActive(ctx))return;
    if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się zapisać notatki.');
    ctx.saved=note;ctx.revision=data.revision;$('officeHelpNoteStatus').textContent='Zapisano notatkę.';
    rememberOfficeNote(ctx.key,note);
  }catch(error){if(officeNoteActive(ctx))$('officeHelpNoteStatus').textContent=error.message;}
  finally{officeNoteBusy=false;updateOfficeNoteControls();}
}
async function closeOfficeHelp(){
  if(officeNoteBusy)return;
  const ctx=officeNoteContext;
  const noteDirty=ctx?.ready&&$('officeHelpNote').value!==ctx.saved;
  const instructionDirty=ctx?.editing&&$('officeHelpInstructionEdit').value!==ctx.instructionSaved;
  if(noteDirty||instructionDirty){
    if(!await window.GPBSDialogs.confirm('Zamknąć bez zapisania zmian?','Niezapisane zmiany'))return;
    if(ctx!==officeNoteContext||officeNoteBusy)return;
  }
  $('officeHelpDialog').close();
}
function currentPolishOfficeHelp(){
  const help=window.GPBSOfficeHelp;
  if(state.view==='plMarketHome')return help?.plMarketHome;
  if(state.view==='plRoutes')return help?.[{list:'plRoutesList',history:'plRoutesHistory',balance:'plRouteBalance'}[state.plRoutesTab]];
  if(state.preview||realWarehouse(state.warehouse)?.country_code!=='PL')return null;
  if(state.view==='vehicles')return help?.[{routes:'plRouteVehicles',detail:'plVehicleDetail',summary:'plVehicleSummary',transfers:'plVehicleTransfers'}[state.vehicleTab]];
  if(state.warehouse!=='PL-TYCHY')return null;
  if(state.view==='stocks')return state.stockTab==='nok'?help?.tychyStockNok:help?.tychyStockParts;
  return help?.[{nok:'tychyStockNok',pz:'tychyReceipts',wz:'tychyIssues',inventories:'tychyInventories',labels:'tychyLabels'}[state.view]];
}
function currentOfficeHelp(){
  const polish=currentPolishOfficeHelp();
  if(polish)return polish;
  if(isBellevilleStock()){
    const help=window.GPBSOfficeHelp;
    return state.stockTab==='parts'?help?.bellevilleStockParts:state.bellevilleModuleStatus==='sum'?help?.bellevilleStockSum:state.bellevilleModuleStatus==='nok'?help?.bellevilleStockNok:help?.bellevilleStockOk;
  }
  if(isBellevilleCarriers())return window.GPBSOfficeHelp?.carriers;
  if(isBellevilleLabelsDemo())return window.GPBSOfficeHelp?.bellevilleLabels;
  if(isBellevilleOrderDemo())return window.GPBSOfficeHelp?.bellevilleOrders;
  if(isBellevilleTeamSupplyDemo())return window.GPBSOfficeHelp?.bellevilleSupply;
  if(isBellevilleInventory())return window.GPBSOfficeHelp?.bellevilleInventory;
  if(isBellevilleDemoDocuments()&&state.view==='wz')return window.GPBSOfficeHelp?.bellevilleIssues;
  if(isBellevilleDemoDocuments()&&state.view==='pz')return window.GPBSOfficeHelp?.bellevilleReceipts;
  return null;
}
function officeInstructionText(entry){
  if(!entry)return '';
  return entry.sections.map(section=>['## '+section.title,section.text||'',...(section.items||[]).map(item=>'- '+item)].filter(Boolean).join('\n')).join('\n\n');
}
// Preserve customized instructions and append only missing PL sections, never write automatically to D1.
function mergeOfficeHelpInstruction(saved,fallback,sections){
  if(saved===null)return fallback;
  if(!sections?.length)return saved;
  const headings=new Set(saved.split(/\r?\n/).filter(line=>/^#{1,3}\s+/.test(line.trim())).map(line=>line.trim().replace(/^#{1,3}\s+/,'')));
  const missing=sections.filter(section=>!headings.has(section.title));
  if(!missing.length)return saved;
  return saved.trimEnd()+'\n\n'+officeInstructionText({sections:missing});
}
function renderOfficeInstruction(value){
  const content=$('officeHelpContent');content.replaceChildren();
  if(!String(value||'').trim()){
    const p=document.createElement('p');p.textContent='Instrukcja tej zakładki nie została jeszcze uzupełniona.';content.append(p);return;
  }
  let block=content,list=null;
  for(const raw of String(value).split(/\r?\n/)){
    const line=raw.trim();
    if(!line){list=null;continue;}
    if(/^#{1,3}\s+/.test(line)){
      block=document.createElement('section');const h=document.createElement('h3');
      h.textContent=line.replace(/^#{1,3}\s+/,'');block.append(h);content.append(block);list=null;
    }else if(/^[-•]\s+/.test(line)){
      if(!list){list=document.createElement('ul');block.append(list);}
      const li=document.createElement('li');li.textContent=line.replace(/^[-•]\s+/,'');list.append(li);
    }else{
      list=null;const p=document.createElement('p');p.textContent=line;block.append(p);
    }
  }
}
function updateOfficeInstructionControls(){
  const ctx=officeNoteContext,active=Boolean(ctx&&officeNoteActive(ctx)),ready=Boolean(active&&ctx.instructionReady),editing=Boolean(active&&ctx.editing);
  const input=$('officeHelpInstructionEdit');
  $('officeHelpEdit').disabled=!ready||officeNoteBusy||editing;
  $('officeHelpPrint').disabled=!ready||officeNoteBusy||editing;
  $('officeHelpContent').classList.toggle('hidden',editing);
  $('officeHelpEditor').classList.toggle('hidden',!editing);
  input.disabled=!editing||officeNoteBusy;
  $('officeHelpInstructionSave').disabled=!editing||officeNoteBusy||!input.value.trim()||input.value===ctx?.instructionSaved;
  $('officeHelpInstructionCancel').disabled=officeNoteBusy;
}
function editOfficeInstruction(){
  const ctx=officeNoteContext;
  if(!ctx?.instructionReady||!officeNoteActive(ctx)||officeNoteBusy||ctx.editing)return;
  ctx.editing=true;$('officeHelpInstructionEdit').value=ctx.instructionSaved;
  $('officeHelpInstructionStatus').textContent='';updateOfficeInstructionControls();$('officeHelpInstructionEdit').focus();
}
async function cancelOfficeInstruction(){
  const ctx=officeNoteContext;if(!ctx?.editing||!officeNoteActive(ctx)||officeNoteBusy)return;
  if($('officeHelpInstructionEdit').value!==ctx.instructionSaved&&!await window.GPBSDialogs.confirm('Odrzucić niezapisane zmiany instrukcji?','Edycja instrukcji'))return;
  if(!officeNoteActive(ctx)||officeNoteBusy)return;
  ctx.editing=false;$('officeHelpInstructionEdit').value='';$('officeHelpInstructionStatus').textContent='';updateOfficeInstructionControls();$('officeHelpEdit').focus();
}
async function saveOfficeInstruction(){
  const ctx=officeNoteContext;if(!ctx?.instructionReady||!ctx.editing||!officeNoteActive(ctx)||officeNoteBusy)return;
  const value=$('officeHelpInstructionEdit').value;
  if(!value.trim()||value===ctx.instructionSaved||value.length>10000)return;
  officeNoteBusy=true;updateOfficeNoteControls();$('officeHelpInstructionStatus').textContent='Zapisywanie…';
  try{
    const response=await fetch('/api/office-help-notes',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'instruction',view:ctx.key,note:value,revision:ctx.instructionRevision})});
    const data=await response.json().catch(()=>({}));
    if(!officeNoteActive(ctx))return;
    if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się zapisać instrukcji.');
    ctx.instructionSaved=value;ctx.instructionRevision=data.revision;ctx.editing=false;
    renderOfficeInstruction(value);$('officeHelpInstructionEdit').value='';$('officeHelpInstructionStatus').textContent='Zapisano instrukcję.';
  }catch(error){if(officeNoteActive(ctx))$('officeHelpInstructionStatus').textContent=error.message;}
  finally{officeNoteBusy=false;updateOfficeNoteControls();}
}
function printOfficeInstruction(){
  const ctx=officeNoteContext;if(!ctx?.instructionReady||!officeNoteActive(ctx)||ctx.editing||officeNoteBusy)return;
  const popup=window.open('','_blank');
  if(!popup){$('officeHelpInstructionStatus').textContent='Przeglądarka zablokowała okno wydruku. Zezwól na wyskakujące okna.';return;}
  try{
    popup.opener=null;
    const doc=popup.document;
    doc.open();doc.write('<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>GPBS Storage – instrukcja</title><style>@page{size:A4 portrait;margin:14mm}body{font:11pt/1.45 Arial,sans-serif;color:#222;margin:0}header{border-bottom:1px solid #bbb;padding-bottom:8px;margin-bottom:16px}header small{font-size:9pt;color:#666}h1{font-size:18pt;margin:4px 0}section{margin:14px 0}h3{font-size:12pt;margin:0 0 5px;break-after:avoid}p{margin:0 0 5px;orphans:3;widows:3}ul{margin:0 0 5px;padding-left:22px}li{margin:0 0 4px;break-inside:avoid}.notes{border-top:1px solid #bbb;padding-top:12px}.notes p{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body></body></html>');doc.close();
    const header=doc.createElement('header'),brand=doc.createElement('small'),title=doc.createElement('h1');
    brand.textContent='GPBS STORAGE · INFORMACJE';title.textContent=$('officeHelpTitle').textContent;header.append(brand,title);doc.body.append(header);
    const content=doc.createElement('main');
    for(const node of $('officeHelpContent').childNodes)content.append(doc.importNode(node,true));
    doc.body.append(content);
    const note=$('officeHelpNote').value;
    if(note.trim()){
      const section=doc.createElement('section'),h=doc.createElement('h3'),p=doc.createElement('p');
      section.className='notes';h.textContent='Moje notatki';p.textContent=note;section.append(h,p);doc.body.append(section);
    }
    popup.focus();popup.print();
  }catch(error){popup.close();$('officeHelpInstructionStatus').textContent='Nie udało się przygotować wydruku.';}
}
function openOfficeHelp(){
  if(!belTestOwner()||officeNoteBusy||$('officeHelpDialog').open)return;
  const entry=currentOfficeHelp(),dialog=$('officeHelpDialog');
  $('officeHelpTitle').textContent=entry?.title||(state.view==='home'?'Pulpit':$('pageTitle').textContent||'Informacje');
  const defaultInstruction=officeInstructionText(entry);
  const plSupplementSections=currentPolishOfficeHelp()?.sections||[];
  renderOfficeInstruction(defaultInstruction);
  const ctx={key:officeHelpViewKey(),user:state.user,ready:false,saved:'',revision:0,defaultInstruction,plSupplementSections,instructionSaved:defaultInstruction,instructionReady:false,instructionRevision:0,editing:false};
  officeNoteContext=ctx;
  $('officeHelpInstructionEdit').value='';$('officeHelpInstructionStatus').textContent='Wczytywanie instrukcji…';
  $('officeHelpNote').value='';$('officeHelpNoteStatus').textContent='Wczytywanie notatki…';
  dialog.showModal();updateOfficeNoteControls();updateOfficeNoteIndicator();void loadOfficeNote(ctx);
}
document.querySelectorAll('[data-office-help]').forEach(button=>button.addEventListener('click',openOfficeHelp));
$('officeHelpClose').addEventListener('click',()=>void closeOfficeHelp());
$('officeHelpOk').addEventListener('click',()=>void closeOfficeHelp());
$('officeHelpDialog').addEventListener('cancel',e=>{e.preventDefault();void closeOfficeHelp();});
$('officeHelpDialog').addEventListener('close',()=>{if(!$('officeHelpDialog').open){officeNoteContext=null;$('officeHelpNote').value='';$('officeHelpNoteStatus').textContent='';updateOfficeNoteIndicator();}});
$('officeHelpNote').addEventListener('input',updateOfficeNoteControls);
$('officeHelpNoteSave').addEventListener('click',()=>void saveOfficeNote());
$('officeHelpEdit').addEventListener('click',editOfficeInstruction);
$('officeHelpPrint').addEventListener('click',printOfficeInstruction);
$('officeHelpInstructionEdit').addEventListener('input',updateOfficeInstructionControls);
$('officeHelpInstructionSave').addEventListener('click',()=>void saveOfficeInstruction());
$('officeHelpInstructionCancel').addEventListener('click',()=>void cancelOfficeInstruction());
function isBellevilleCarriers(){
  return Boolean(window.GPBSBellevilleCmrCarriers&&state.preview?.type==='module'&&
    state.preview.key==='carriers'&&state.preview.warehouseKey==='belleville');
}
async function loadBellevilleCarriers(){
  const preview=state.preview,user=state.user;
  const active=()=>state.user===user&&state.preview===preview&&isBellevilleCarriers();
  errorBanner('');
  $('tableFooter').textContent='';
  await window.GPBSBellevilleCmrCarriers.openManager($('tableArea'),active,count=>{
    if(active())$('tableFooter').textContent='Przewoźnicy: '+count;
  });
}
function isBellevilleOrderDemo(){
  return Boolean(window.GPBSBellevilleOrderDemo&&state.preview?.type==='module'&&
    state.preview.key===BELLEVILLE_ORDER_LIST.key&&state.preview.warehouseKey==='belleville');
}
let belOrderLoaded=false;
async function loadBellevilleOrderDemo(silent=false){
  const ticket=++state.requestId;
  belOrderLoaded=false;
  if(!silent)$('tableArea').innerHTML='<div class="loading">Wczytywanie części Belleville…</div>';
  $('tableFooter').textContent='';
  try{
    const warehouse=state.warehouses.find(w=>isBellevilleWarehouse(w.id));
    const scope=String(state.user?.id||'')+':'+(warehouse?.id||'catalog');
    if(belTestAccess()&&(!await loadBellevilleTest()||ticket!==state.requestId))return;
    let parts,minimums=[],editable=false;
    if(warehouse){
      parts=await loadStocks(warehouse.id);
      const response=await fetch('/api/fr-belleville-reorder?warehouse='+encodeURIComponent(warehouse.id),{credentials:'same-origin',cache:'no-store'});
      const data=await response.json().catch(()=>({}));
      if(!response.ok||!data.ok)throw Object.assign(Error(data.error||'Nie można pobrać minimów.'),{status:response.status});
      minimums=data.minimums||[];editable=true;
    }else{
      const data=await api('frCatalog');
      parts=data.parts||[];
    }
    if(ticket!==state.requestId||!isBellevilleOrderDemo())return;
    window.GPBSBellevilleOrderDemo.setParts(belleStockParts(parts||[]),minimums,scope,editable);
    belOrderLoaded=true;
    drawBellevilleOrderDemo();
  }catch(e){
    if(ticket!==state.requestId||!isBellevilleOrderDemo())return;
    errorBanner(e.message||'Nie można pobrać części.');
    $('tableArea').innerHTML='<div class="empty">Nie udało się wczytać listy do zamówienia.</div>';
    if(e.status===401)showLogin('Sesja wygasła. Zaloguj się ponownie.');
  }
}
function drawBellevilleOrderDemo(){
  if(!belOrderLoaded)return;
  const result=window.GPBSBellevilleOrderDemo.render(state.search);
  errorBanner('');
  const root=$('tableArea');
  root.innerHTML=result.html;drawBellevilleTestPanel();
  $('tableFooter').textContent=result.total+' części · Belleville';
  $('searchNote').classList.toggle('hidden',!state.search.trim());
  $('searchNote').textContent=state.search.trim()?'Znaleziono '+result.shown+' z '+result.total+' części.':'';
  $('vehicleTopScroll').classList.add('hidden');
  window.GPBSBellevilleOrderDemo.bind(root,content=>{
    if(!isBellevilleOrderDemo())return;
    $('docPrintTitle').textContent='Zamówienie części · podgląd wydruku';
    $('docPrintSheet').innerHTML=content;
    $('docPrintModal').classList.remove('hidden');
    $('docPrintClose').focus();
  },async(partId,minimum)=>{
    const warehouse=state.warehouses.find(w=>isBellevilleWarehouse(w.id));
    if(!warehouse||!isBellevilleOrderDemo())throw Error('Brak dostępu do magazynu.');
    const response=await fetch('/api/fr-belleville-reorder',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({warehouse:warehouse.id,partId,minimum})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)throw Error(result.error||'Nie udało się zapisać minimum.');
  });
}
let belTestData=null,belTestError='',belTestSeq=0;
function belTestOwner(){return state.user?.role==='ADMIN'&&String(state.user?.nickname||'').trim().toUpperCase()==='JJ';}
function belTestAccess(){return belTestOwner()||(['ADMIN','MAGAZYNIER','KOORDYNATOR','KIEROWNIK'].includes(state.user?.role)&&state.warehouses.some(w=>w.id==='FR-BELLEVILLE'||isBellevilleWarehouse(w.id)));}
function isBellevilleInventory(){return state.view==='inventories'&&state.preview?.warehouseKey==='belleville';}
function belTestScreen(){return isBellevilleStock()||isBellevilleDemoDocuments()||isBellevilleTeamSupplyDemo()||isBellevilleLabelsDemo()||isBellevilleOrderDemo()||isBellevilleInventory();}
function drawBellevilleInventory(){
 const esc=escapeHtml,items=belTestData?.inventories||[];
 const q=state.search.trim().toUpperCase(),shown=items.filter(x=>!q||[x.id,x.date,x.worker,JSON.stringify(x.parts||x.modules)].join(' ').toUpperCase().includes(q));
 const rows=shown.map(x=>{
  const parts=x.kind==='PARTS',open=state.expanded===x.id;
  const details=parts?wrapTable([{label:'Indeks SAP'},{label:'Część'},{label:'Przed',numeric:true},{label:'Policzono',numeric:true},{label:'Różnica',numeric:true}],x.parts.map(p=>'<tr><td>'+esc(p.sap)+'</td><td>'+esc(p.name)+'</td><td class="num">'+p.before+'</td><td class="num">'+p.after+'</td><td class="num">'+p.difference+'</td></tr>').join('')):wrapTable([{label:'Typ'},{label:'Numer seryjny'},{label:'Stan'}],x.modules.map(m=>'<tr><td>'+esc(m.type)+'</td><td>'+esc(m.serial)+'</td><td>'+esc(m.status)+'</td></tr>').join(''));
  return '<tr><td>'+esc(x.id)+'</td><td>'+esc(x.date)+' '+esc(x.time)+'</td><td>'+(parts?'Części':'Moduły')+'</td><td>'+esc(x.worker)+'</td><td class="num">'+(parts?x.parts.length:x.modules.length)+'</td><td><button class="belleville-doc-action" data-bel-inv-expand="'+esc(x.id)+'">'+(open?'Zwiń':'Szczegóły')+'</button></td></tr>'+(open?'<tr><td colspan="6">'+details+'</td></tr>':'');
 }).join('');
 $('tableArea').innerHTML=wrapTable([{label:'Numer'},{label:'Data i godzina'},{label:'Typ'},{label:'Wykonał'},{label:'Pozycje',numeric:true},{label:''}],rows||'<tr><td colspan="6">Brak inwentaryzacji.</td></tr>');
 $('tableFooter').textContent=shown.length+' inwentaryzacji';drawBellevilleTestPanel();
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-bel-inv-expand]');if(!b||!isBellevilleInventory())return;state.expanded=state.expanded===b.dataset.belInvExpand?null:b.dataset.belInvExpand;drawBellevilleInventory();});
async function loadBellevilleTest(){
 const user=state.user,ticket=++belTestSeq;
 if(!belTestAccess())return true;
 try{
  const withService=isBellevilleStock()&&state.stockTab==='modules';
  const response=await fetch('/api/fr-belleville-operations'+(withService?'?serviceStatuses=1':''),{credentials:'same-origin',cache:'no-store'});
  const data=await response.json().catch(()=>({}));
  if(ticket!==belTestSeq||state.user!==user)return false;
  if(!response.ok||!data.ok||data.production!==true)throw Error(data.error||'Nie udało się odczytać stanów Belleville. Odśwież Office.');
  belTestData=data;belTestError='';
  window.GPBSBellevilleDocsDemo?.setTestDocuments(data.documents);
  window.GPBSBellevilleTeamSupplyDemo?.setTestVisits(data.visits);
 }catch(e){
  if(ticket!==belTestSeq||state.user!==user)return false;
  belTestData=null;belTestError=e.message||'Ewidencja Belleville niedostępna.';
  window.GPBSBellevilleDocsDemo?.setTestDocuments([]);
  window.GPBSBellevilleTeamSupplyDemo?.setTestVisits([]);
 }
 return true;
}
function clearBellevilleTestNotices(){
 const root=$('belTestNotices');if(root){root.replaceChildren();root.classList.add('hidden');}
}
function belPendingDiscrepancies(data=belTestData){
 if(!data)return [];
 return [...new Map([...data.documents,...data.visits].filter(doc=>doc.discrepancies?.length&&!doc.discrepancyComment).map(doc=>[doc.id,doc])).values()];
}
function belDiscrepancyLabel(doc){
 return 'Rozbieżność magazynowa · '+(doc.number||doc.id)+(doc.route?' · Trasa '+doc.route:doc.crew?' · Ekipa '+doc.crew:'');
}
function belDiscrepancyDetails(doc){
 const esc=escapeHtml;
 return doc.discrepancies.map(x=>x.kind==='PART'
  ?'<div class="bel-discrepancy-item"><strong>'+esc(x.name)+' · '+esc(x.sap)+'</strong><span>Stan przed wydaniem: '+esc(x.stockBefore)+' szt.</span><span>Wydano: '+esc(x.issued)+' szt.</span><span class="bel-discrepancy-shortage">Rozbieżność: '+esc(x.shortage)+' szt.</span></div>'
  :'<div class="bel-discrepancy-item"><strong>'+esc(x.serial)+' · '+esc(x.type)+'</strong><span>'+esc(x.reason||'Rozbieżność modułu')+'</span></div>').join('');
}
let belDiscrepancyBusy=false;
function openBellevilleDiscrepancy(id){
 if(!belTestOwner()||belDiscrepancyBusy)return;
 const doc=belPendingDiscrepancies().find(d=>d.id===id);if(!doc)return;
 const dialog=$('belDiscrepancyDialog'),form=$('belDiscrepancyForm');
 if(dialog.open)return;
 form.dataset.belTestComment=doc.id;
 $('belDiscrepancyMeta').textContent=(doc.number||doc.id)+(doc.route?' · Trasa '+doc.route:doc.crew?' · Ekipa '+doc.crew:'');
 $('belDiscrepancyDetails').innerHTML=belDiscrepancyDetails(doc);
 $('belDiscrepancyComment').value='';
 $('belDiscrepancyError').textContent='';
 dialog.showModal();$('belDiscrepancyComment').focus();
}
function drawBellevilleTestPanel(){
 syncBelOpeningImport();
 if(!belTestAccess()||!belTestScreen()){clearBellevilleTestNotices();return;}
 const root=$('belTestNotices');root.replaceChildren();root.classList.add('hidden');
 const esc=escapeHtml,d=belTestData;
 if(!d){
   if(belTestError){const panel=document.createElement('div');panel.className='bel-test-summary';panel.innerHTML='<p>'+esc(belTestError)+'</p><button type="button" class="belleville-doc-action" data-bel-test-refresh>Odśwież</button>';root.append(panel);root.classList.remove('hidden');}
   return;
 }
 const alerts=belPendingDiscrepancies(d).map(doc=>'<div class="bel-discrepancy-row"><span>'+esc(belDiscrepancyLabel(doc))+'</span><button type="button" class="bel-discrepancy-explain" data-bel-test-explain="'+esc(doc.id)+'">Wyjaśnij</button></div>').join('');
 if(alerts&&belTestOwner()){const list=document.createElement('div');list.className='bel-discrepancy-list';list.innerHTML=alerts;root.prepend(list);root.classList.remove('hidden');}
}
document.addEventListener('click',e=>{
 const trigger=e.target.closest('[data-bel-test-explain]');
 if(trigger){openBellevilleDiscrepancy(trigger.dataset.belTestExplain);return;}
 if(e.target.closest('#belDiscrepancyCancel,#belDiscrepancyClose')&&!belDiscrepancyBusy)$('belDiscrepancyDialog').close();
});
$('belDiscrepancyDialog').addEventListener('cancel',e=>{if(belDiscrepancyBusy)e.preventDefault();});
$('belDiscrepancyForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!belTestOwner()||belDiscrepancyBusy)return;
 const form=e.currentTarget,dialog=$('belDiscrepancyDialog'),input=$('belDiscrepancyComment'),text=input.value.trim(),id=form.dataset.belTestComment;
 if(!text){$('belDiscrepancyError').textContent='Wpisz wyjaśnienie rozbieżności.';input.focus();return;}
 const user=state.user;
 belDiscrepancyBusy=true;
 const controls=['belDiscrepancySave','belDiscrepancyClose','belDiscrepancyCancel'].map($);
 controls.forEach(b=>b.disabled=true);input.readOnly=true;$('belDiscrepancyError').textContent='';
 try{
  const response=await fetch('/api/fr-belleville-operations',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'COMMENT',documentId:id,text})});
  const data=await response.json().catch(()=>({}));if(!response.ok||!data.ok)throw Error(data.error||'Nie zapisano komentarza.');
  if(user!==state.user)return;
  // Remove only the confirmed alert immediately; reload the authoritative document and comment.
  if(belTestData){const doc=[...belTestData.documents,...belTestData.visits].find(d=>d.id===id);if(doc)doc.discrepancyComment={text};}
  dialog.close();drawBellevilleTestPanel();await render();
 }catch(error){if(user===state.user&&dialog.open)$('belDiscrepancyError').textContent=error.message||'Nie udało się zapisać wyjaśnienia.';}
 finally{belDiscrepancyBusy=false;controls.forEach(b=>b.disabled=false);input.readOnly=false;}
});
async function refreshBellevilleTestView(){
 if(!belTestAccess())return;
 await render();
}
function isBellevilleTeamSupplyDemo(){
  return Boolean(window.GPBSBellevilleTeamSupplyDemo&&
    state.preview?.type==='module'&&
    state.preview.key===BELLEVILLE_SERVICE.key&&
    state.preview.warehouseKey==='belleville');
}
let belSupplyLoaded=false;
function drawBellevilleTeamSupplyDemo(){
  if(!belSupplyLoaded)return;
  const result=window.GPBSBellevilleTeamSupplyDemo.render(state.search,state.expanded);
  errorBanner('');
  $('tableArea').innerHTML=result.html;
  $('tableFooter').textContent='';
  $('belServiceVisitCount').textContent='Wizyty: '+(state.search.trim()?result.shown+' / '+result.total:result.total);
  $('export').disabled=!result.shown;
  drawBellevilleTestPanel();
  $('searchNote').classList.toggle('hidden',!state.search.trim());
  $('searchNote').textContent=state.search.trim()
    ?'Znaleziono '+result.shown+' z '+result.total+' wizyt.':'';
  $('vehicleTopScroll').classList.add('hidden');
}
function downloadBellevilleSupplyCsv(){
  if(!isBellevilleTeamSupplyDemo()||!belSupplyLoaded)return;
  const rows=window.GPBSBellevilleTeamSupplyDemo.exportRows(state.search);
  if(!rows.length)return;
  const headers=['Źródło danych','Numer ZE','Tydzień','Data','Godzina','Ekipa','Magazyn','Obsługiwał','Indeks SAP','Nazwa części','Przyjęto (szt.)','Wydano (szt.)','Komentarz','Nieprawidłowości','Wyjaśnienie','Wyjaśnił','Data wyjaśnienia','Godzina wyjaśnienia'];
  const cell=value=>{let s=String(value??'');if(/^\s*[=+@-]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  const csv=[headers,...rows].map(row=>row.map(cell).join(';')).join('\r\n');
  let url,a;
  try{
    url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'}));
    a=document.createElement('a');a.href=url;a.download='Belleville_ZE_'+new Date().toISOString().slice(0,10)+'.csv';document.body.append(a);a.click();
  }catch{errorBanner('Nie udało się rozpocząć eksportu wizyt.');}
  finally{a?.remove();if(url)setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
function openBellevilleTeamSupplyDemoPrint(id){
  if(!isBellevilleTeamSupplyDemo())return;
  const html=window.GPBSBellevilleTeamSupplyDemo.printHtml(id);
  if(!html)return;
  $('docPrintTitle').textContent='Zaopatrzenie ekipy · podgląd wydruku';
  $('docPrintEmail').classList.add('hidden');$('docPrintEmail').disabled=true;
  $('docPrintSheet').innerHTML=html;
  $('docPrintModal').classList.remove('hidden');
  $('docPrintClose').focus();
}
function isBellevilleDemoDocuments(){
  return Boolean(window.GPBSBellevilleDocsDemo&&
    state.preview?.type==='operation'&&state.preview.warehouseKey==='belleville'&&
    (state.view==='pz'||state.view==='wz'));
}
let belDocsLoaded=false;
function drawBellevilleDemoDocuments(){
  if(!isBellevilleDemoDocuments())return;
  const result=window.GPBSBellevilleDocsDemo.render(
    state.view,state.search,state.expanded,belTestOwner());
  errorBanner('');
  $('tableArea').innerHTML=result.html;
  $('tableFooter').textContent=result.shown+' z '+result.total+
    ' dokumentów.';
  drawBellevilleTestPanel();
  $('searchNote').classList.toggle('hidden',!state.search.trim());
  $('searchNote').textContent=state.search.trim()
    ?'Znaleziono '+result.shown+' z '+result.total+' dokumentów.':'';
  $('vehicleTopScroll').classList.add('hidden');
}
let belDocEditContext=null,belDocEditBusy=false,belDocCancelBusy=false;
function belDocEditSnapshot(doc){
 return {...Object.fromEntries(['route','carrier','driver','truck','trailer','comment'].map(k=>[k,String(doc[k]??'')])),modules:doc.modules.map(m=>({serial:String(m.serial??''),status:String(m.status??'')}))};
}
function openBelDocumentEdit(id,commentOnly=false){
 if(!belTestOwner()||!isBellevilleDemoDocuments()||belDocEditBusy||belDocCancelBusy)return;
 const doc=window.GPBSBellevilleDocsDemo.find(id);
 if(!doc||doc.test||doc.direction!==state.view.toUpperCase())return;
 const before=belDocEditSnapshot(doc);
 belDocEditContext={user:state.user,id,revision:doc.editRevision||0,before,requestId:crypto.randomUUID(),commentOnly};
 $('belDocEditDialog').classList.toggle('bel-comment-only',commentOnly);
 $('belDocEditTitle').textContent=(commentOnly?'Dodatkowe informacje — ':'Edytuj ')+(doc.number||doc.id);
 for(const k of ['route','carrier','driver','truck','trailer','comment'])$('belDocEditForm').elements.namedItem(k).value=before[k];
 const root=$('belDocEditModules');root.replaceChildren();
 if(!commentOnly)doc.modules.forEach((m,i)=>{
  const row=document.createElement('div');row.className='bel-doc-edit-row';
  const type=document.createElement('span');type.textContent=m.type;
  const serial=document.createElement('input');serial.type='text';serial.required=true;serial.maxLength=100;serial.value=before.modules[i].serial;serial.spellcheck=false;serial.autocomplete='off';serial.setAttribute('aria-label','Numer seryjny '+(i+1));serial.dataset.editSerial=String(i);serial.readOnly=!!doc.historical;
  const status=document.createElement('select');status.dataset.editStatus=String(i);status.setAttribute('aria-label','Stan modułu '+(i+1));
  for(const s of [...new Set([before.modules[i].status,'OK','NOK'])])status.add(new Option(s||'Nieustalony',s));
  status.value=before.modules[i].status;status.disabled=!!doc.historical&&doc.direction==='PZ';
  row.append(type,serial,status);root.append(row);
 });
 $('belDocEditAllOk').hidden=doc.direction!=='WZ'||!doc.modules.length;
 $('belDocEditHint').textContent=doc.historical?'Dokument historyczny: dane opisowe'+(doc.direction==='WZ'?' i stan na WZ':'')+' można poprawić; zmiany wpływające na stan są zablokowane.':'Stan na WZ nie wykonuje ponownego wydania. Korekty numerów oraz stanu PZ są sprawdzane z ewidencją. Późniejsze operacje mogą zablokować zapis.';
 $('belDocEditError').textContent='';$('belDocEditDialog').showModal();
}
$('belDocEditAllOk').addEventListener('click',()=>{$('belDocEditModules').querySelectorAll('select:not(:disabled)').forEach(s=>s.value='OK');});
$('belDocEditCancel').addEventListener('click',()=>{if(!belDocEditBusy)$('belDocEditDialog').close();});
$('belDocEditDialog').addEventListener('cancel',e=>{if(belDocEditBusy)e.preventDefault();});
$('belDocEditDialog').addEventListener('close',()=>{if(!$('belDocEditDialog').open)belDocEditContext=null;});
$('belDocEditForm').addEventListener('submit',async event=>{
 event.preventDefault();
 const ctx=belDocEditContext,form=$('belDocEditForm'),dialog=$('belDocEditDialog');
 if(!ctx||ctx.user!==state.user||!belTestOwner()||!isBellevilleDemoDocuments()||belDocEditBusy||!dialog.open||!form.reportValidity())return;
 const after=ctx.commentOnly?{...ctx.before,comment:form.elements.namedItem('comment').value}:{...Object.fromEntries(['route','carrier','driver','truck','trailer','comment'].map(k=>[k,form.elements.namedItem(k).value])),modules:ctx.before.modules.map((m,i)=>({serial:form.querySelector('[data-edit-serial="'+i+'"]').value,status:form.querySelector('[data-edit-status="'+i+'"]').value}))};
 const fingerprint=JSON.stringify(after);
 if(ctx.fingerprint&&ctx.fingerprint!==fingerprint)ctx.requestId=crypto.randomUUID();
 ctx.fingerprint=fingerprint;belDocEditBusy=true;
 const controls=[...form.querySelectorAll('input,textarea,select,button')],disabled=controls.map(el=>el.disabled);
 controls.forEach(el=>el.disabled=true);$('belDocEditError').textContent='';
 try{
  const res=await fetch('/api/fr-belleville-operations',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'DOCUMENT_EDIT',documentId:ctx.id,requestId:ctx.requestId,baseRevision:ctx.revision,before:ctx.before,after})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.ok||!Array.isArray(data.documents))throw Error(data.error||'Nie udało się zapisać dokumentu.');
  if(state.user!==ctx.user)return;
  ++belTestSeq;
  const previousTypes=new Map((belTestData?.modules||[]).map(m=>[m.serial,m]));
  if(Array.isArray(data.modules))data.modules=data.modules.map(m=>{
   const old=previousTypes.get(m.serial);
   const id=m.catalogueTypeId??(old&&old.type===m.type&&old.typeId===m.typeId?old.catalogueTypeId:null)??m.typeId??null;
   return {...m,catalogueTypeId:id};
  });
  belTestData={...belTestData,...data};belTestError='';
  window.GPBSBellevilleDocsDemo.setTestDocuments(data.documents);
  window.GPBSBellevilleTeamSupplyDemo?.setTestVisits(data.visits);
  dialog.close();
  if(isBellevilleDemoDocuments()){state.expanded=ctx.id;drawBellevilleDemoDocuments();}
  showBelleCopyNotice(data.serviceNokSync?.state==='pending'?'Dokument zapisany. Synchronizacja serwisu oczekuje.':'Dokument zapisany');
 }catch(error){if(state.user===ctx.user&&dialog.open)$('belDocEditError').textContent=error.message||'Nie udało się zapisać dokumentu.';}
 finally{belDocEditBusy=false;controls.forEach((el,i)=>el.disabled=disabled[i]);}
});
async function cancelBelDocument(id){
 if(!belTestOwner()||!isBellevilleDemoDocuments()||belDocEditBusy||belDocCancelBusy)return;
 const doc=window.GPBSBellevilleDocsDemo.find(id),user=state.user;
 if(!doc||doc.test||doc.historical||doc.direction!==state.view.toUpperCase())return;
 belDocCancelBusy=true;
 try{
  const warning='Usunąć '+(doc.number||doc.id)+'? Dokument zniknie z listy, a jego rzeczywisty ruch magazynowy zostanie cofnięty. Numer nie zostanie ponownie użyty.'+
   (doc.loadingPlanId&&doc.direction==='WZ'?'\nZużyta lista załadunkowa nie zostanie przywrócona.':'')+
   '\nWcześniejsze wydruki i wysłane dokumenty nie zostaną wycofane.';
  if(!await window.GPBSDialogs.confirm(warning,'Usunięcie dokumentu'))return;
  if(state.user!==user||!belTestOwner()||!isBellevilleDemoDocuments()||state.view.toUpperCase()!==doc.direction)return;
  const response=await fetch('/api/fr-belleville-operations',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'DOCUMENT_CANCEL',documentId:id,baseRevision:doc.editRevision||0})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok||!Array.isArray(data.documents))throw Error(data.error||'Nie udało się usunąć dokumentu.');
  if(state.user!==user)return;
  ++belTestSeq;belTestData={...belTestData,...data};belTestError='';
  window.GPBSBellevilleDocsDemo.setTestDocuments(data.documents);
  window.GPBSBellevilleTeamSupplyDemo?.setTestVisits(data.visits);
  if(isBellevilleDemoDocuments()){state.expanded=null;drawBellevilleDemoDocuments();}
  showBelleCopyNotice(data.serviceNokSync?.state==='pending'?'Dokument usunięty. Synchronizacja serwisu oczekuje.':'Dokument usunięty');
 }catch(error){if(state.user===user)await window.GPBSDialogs.alert(error.message||'Nie udało się usunąć dokumentu.','Usunięcie dokumentu');}
 finally{belDocCancelBusy=false;}
}
function openBellevilleDemoDocumentPrint(id){
  if(!isBellevilleDemoDocuments())return false;
  const sheet=window.GPBSBellevilleDocsDemo.printHtml(id);
  if(!sheet||sheet.direction!==(state.view==='pz'?'PZ':'WZ'))return false;
  $('docPrintTitle').textContent='Podgląd '+sheet.direction+(sheet.localImport?' · IMPORT LOKALNY':'');
  $('docPrintSheet').innerHTML=sheet.html;
  $('docPrintSheet').dataset.localPz=sheet.localImport?'1':'0';
  const mail=$('docPrintEmail');
  const testDoc=window.GPBSBellevilleDocsDemo.find(id)?.test===true;
  mail.classList.toggle('hidden',testDoc);
  mail.disabled=testDoc||!window.GPBSBellevilleMail?.allowed();
  mail.title=mail.disabled?'Brak uprawnień':'Wyślij dokument jako PDF';
  mail.dataset.documentId=id;
  $('docPrintModal').classList.remove('hidden');
  $('docPrintClose').focus();
  return true;
}
function openBellevilleDemoCmrPrint(id){
  if(!isBellevilleDemoDocuments()||state.view!=='wz')return false;
  if(window.GPBSBellevilleCmrPdfDemo){
    window.GPBSBellevilleCmrPdfDemo.open(id).catch(error=>
      errorBanner(error.message||'Nie udało się otworzyć podglądu PDF CMR.'));
    return true;
  }
  errorBanner('Podgląd CMR jest niedostępny. Odśwież Office.');
  return false;
}

function isBellevilleLabelsDemo(){
  return Boolean(window.GPBSBellevilleLabelsDemo&&state.view==='labels'&&state.preview?.type==='operation'&&state.preview.warehouseKey==='belleville');
}
function bellevilleLabelScope(){
  const warehouse=state.warehouses.find(w=>isBellevilleWarehouse(w.id));
  const key=warehouse?.id||'FR-COMMON-CATALOG';
  return {warehouse,key,scope:String(state.user?.id||'')+':'+key};
}
let belLabelsLoaded=false;
// Printed type uses the catalogue name, not the group-qualified scanner label.
// Opening-stock modules have no linked receipt in the ledger. For their
// labels only, look up the latest dated PZ already present in the projection.
function bellevilleLabelRows(data){
  const types=new Map((data.moduleCatalogue?.types||[]).map(t=>[t.id,t.name]));
  const modules=new Map((data.modules||[]).map(m=>[m.serial,m]));
  const serialKey=v=>String(v??'').toUpperCase().replace(/\s+/g,'');
  const receipts=new Map();
  for(const doc of data.documents||[]){
    if(doc.direction!=='PZ'||!/^\d{4}-\d{2}-\d{2}$/.test(doc.date||''))continue;
    const time=/^\d{2}:\d{2}(:\d{2})?$/.test(doc.time||'')?doc.time:'00:00';
    const order=doc.date+'T'+time.padEnd(8,':00')+'|'+String(doc.id||'');
    for(const m of doc.modules||[]){
      const key=serialKey(m.serial);
      if(!key)continue;
      if(!receipts.has(key)||receipts.get(key).order<order)
        receipts.set(key,{date:doc.date,order});
    }
  }
  return (data.labels||[]).map(p=>{
    const m=modules.get(p.serial);
    const date=m?.receiptDate||p.date||receipts.get(serialKey(p.serial))?.date||'';
    return {...p,date,printType:types.get(m?.catalogueTypeId||m?.typeId||p.typeId)||p.type};
  });
}
async function loadBellevilleLabelsDemo(){
  const ticket=++state.requestId;
  belLabelsLoaded=false;
  $('tableArea').innerHTML='<div class="loading">Wczytywanie katalogu części Belleville…</div>';
  $('tableFooter').textContent='';
  try{
    const {warehouse,key,scope}=bellevilleLabelScope();
    if(belTestAccess()&&(!await loadBellevilleTest()||ticket!==state.requestId))return;
    let parts;
    if(warehouse)parts=await loadStocks(warehouse.id);
    else{
      if(!freshPartsCache(key)){
        const response=await api('frCatalog');
        if(ticket!==state.requestId)return;
        putPartsCache(key,response.parts||[]);
      }
      parts=state.partsCache.get(key)||[];
    }
    if(ticket!==state.requestId||!isBellevilleLabelsDemo())return;
    window.GPBSBellevilleLabelsDemo.setParts(parts||[],warehouse?.id||'',scope);
    window.GPBSBellevilleLabelsDemo.setTestModules?.(belTestAccess()&&belTestData?bellevilleLabelRows(belTestData):null);
    belLabelsLoaded=true;
    drawBellevilleLabelsDemo();
  }catch(e){
    if(ticket!==state.requestId||!isBellevilleLabelsDemo())return;
    errorBanner(e.message||'Nie można pobrać katalogu części.');
    $('tableArea').innerHTML='<div class="empty">Nie udało się wczytać listy etykiet.</div>';
    if(e.status===401)showLogin('Sesja wygasła. Zaloguj się ponownie.');
  }
}
function drawBellevilleLabelsDemo(){
  if(!belLabelsLoaded)return;
  errorBanner('');
  window.GPBSBellevilleLabelsDemo.render($('tableArea'));
  $('tableFooter').textContent='Części: katalog Belleville · Moduły: przyjęcia magazynowe.';
  drawBellevilleTestPanel();
  $('searchNote').classList.add('hidden');
  $('vehicleTopScroll').classList.add('hidden');
}
function drawFrenchEmptyView(){
  const view=state.view;
  const headers={
    pz:[{label:'Data'},{label:'Tydz.'},{label:'Dostawca / Ekipa'},
      {label:'Przyjmował'},{label:''}],
    wz:[{label:'Data'},{label:'Tydz.'},{label:'Odbiorca'},
      {label:'Wydawał'},{label:''}],
    nok:[{label:'Indeks SAP'},{label:'Nazwa części'},
      {label:'Indeks magazynowy'},{label:'Stan NOK',numeric:true}],
    inventories:[{label:'Data'},{label:'Tydz.'},{label:'Liczył'},
      {label:'Pozycji',numeric:true},{label:''}],
    vehicles:[{label:'Indeks SAP'},{label:'Nazwa części'}],
    labels:[{label:'Nazwa części'},{label:'Indeks GPBS'},
      {label:'Ostatni wydruk'},{label:'Do wydruku'}]
  }[view]||[{label:'Nazwa'},{label:'Stan',numeric:true}];
  const message=view==='vehicles'
    ?'Brak danych. Stany samochodowe będą widoczne po pierwszej inwentaryzacji samochodów.'
    :'Brak danych.';
  errorBanner('');
  $('tableArea').innerHTML=wrapTable(headers,
    '<tr><td colspan="'+headers.length+'" class="office-fr-empty-cell">'+
      escapeHtml(message)+'</td></tr>','office-fr-empty-table');
  $('tableFooter').textContent='';
  $('searchNote').classList.add('hidden');
  $('vehicleTopScroll').classList.add('hidden');
}
async function render({silent=false}={}){
  if(isBellevilleStock())state.belStockModulesReady=false;
  updateOfficeNoteIndicator();
  hideBelleReceiptTip();
  if(!(belTestAccess()&&belTestScreen()))clearBellevilleTestNotices();
  if(state.view==='home'||state.view==='plMarketHome'||state.view==='plRoutes')return;
  if(state.view==='frDailyMovements'){
    const ticket=++state.requestId,user=state.user;
    setLoading();
    const current=()=>ticket===state.requestId&&state.user===user&&state.view==='frDailyMovements';
    try{
      const response=await fetch('/api/fr-belleville-operations?dailyMovements=1',{credentials:'same-origin',cache:'no-store'});
      const report=await response.json();if(!current())return;
      if(!response.ok||!report.ok)throw Object.assign(Error(report.error||'Nie udało się pobrać ruchów.'),{status:response.status});
      window.GPBSBellevilleDaily.render($('tableArea'),report,current);markSynced();
    }catch(ex){if(!current())return;errorBanner(ex.message||'Raport jest niedostępny.');$('tableArea').innerHTML='<div class="empty">Nie udało się pobrać raportu.</div>';if(ex.status===401)showLogin('Sesja wygasła. Zaloguj się ponownie.');}
    return;
  }
  if(isBovisStock()&&state.bovisParisProcess){drawBovisParisProcess();return;}
  if(state.view==='bovisOverview'){
    errorBanner('');drawBovisOverview();return;
  }
  if(state.view==='frMovements'){
    const ticket=++state.requestId;
    if(!silent)$('tableArea').innerHTML='<div class="loading">Wczytywanie wizyt ekip z D1…</div>';
    try{
      const response=await api('frBoxVisits');
      if(ticket!==state.requestId||state.view!=='frMovements')return;
      state.frBoxVisits=normalizeFrBoxVisits(response.visits);
      errorBanner('');
      drawFrBoxMovements();
    }catch(ex){
      if(ticket!==state.requestId)return;
      state.frBoxVisits=[];
      errorBanner(ex.message||'Nie udało się pobrać historii wizyt.');
      $('tableArea').innerHTML='<div class="empty">Historia wizyt jest niedostępna.</div>';
      $('tableFooter').textContent='';
      if(ex.status===401)showLogin('Sesja wygasła. Zaloguj się ponownie.');
    }
    return;
  }
  if(state.view==='vehicles'){
    errorBanner('');
    const polish=!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL';
    const french=state.preview?.type==='operation'&&state.preview.key==='vehicles';
    if(polish&&state.vehicleTab==='routes'){
      const ticket=++state.requestId,user=state.user;
      state.plRouteVehicleData=null;drawPolishRouteVehicles();$('tableFooter').textContent='';
      try{
        const data=await window.readPlCurrentBalance();
        if(ticket!==state.requestId||user!==state.user||state.view!=='vehicles'||state.vehicleTab!=='routes')return;
        state.plRouteVehicleData=data;drawPolishRouteVehicles();
      }catch(ex){
        if(ticket!==state.requestId||user!==state.user||state.view!=='vehicles'||state.vehicleTab!=='routes')return;
        errorBanner(ex.message||'Nie udało się pobrać części z tras.');
        $('tableArea').innerHTML='<div class="vehicle-setup">'+vehicleViewTabs('routes',false)+'<div class="empty">Dane tras są niedostępne.</div></div>';
      }
      return;
    }
    if(polish&&!OFFICE_VEHICLE_DEMO_ENABLED){drawVehicles();return;}
    if(polish||french){
      const ticket=++state.requestId;
      if(!silent)$('tableArea').innerHTML='<div class="loading">Wczytywanie katalogu samochodowego…</div>';
      try{
        // French team membership is reloaded on entering each fleet tab,
        // so a newly created Admin EKIPA appears without a second registry.
        const [response,teamResponse]=await Promise.all([
          api('vehicleCatalog'),
          french?api('vehicleCrews'):Promise.resolve({crews:[]})
        ]);
        if(ticket!==state.requestId)return;
        if(polish&&OFFICE_VEHICLE_DEMO_ENABLED){
          useVehicleCatalogueInDemo(response.parts||[]);
          drawPolishVehiclePreview();
        }else if(french){
          state.frVehicleData={parts:response.parts||[],crews:teamResponse.crews||[],history:teamResponse.history||[],inventories:[],inventoryUserId:null};
          drawFrenchVehicleFleet(state.frVehicleData.parts,state.frVehicleData.crews,state.frVehicleData.history);
          loadFrenchVehicleInventories();
        }else drawVehicles();
      }catch(ex){
        if(ticket!==state.requestId)return;
        errorBanner(ex.message||'Nie udało się pobrać katalogu samochodowego.');
        $('tableArea').innerHTML='<div class="empty">Katalog samochodowy jest niedostępny.</div>';
        $('tableFooter').textContent='';
        if(ex.status===401)showLogin('Sesja wygasła. Zaloguj się ponownie.');
      }
    }else drawVehicles();
    return;
  }
  if(state.preview?.type==='operation'||state.preview?.type==='module'){
    if(isBellevilleCarriers())await loadBellevilleCarriers();
    else if(isBellevilleOrderDemo())await loadBellevilleOrderDemo(silent);
    else if(isBellevilleDemoDocuments()||isBellevilleTeamSupplyDemo()||isBellevilleInventory()){
      const ticket=++state.requestId;
      if(isBellevilleDemoDocuments())belDocsLoaded=false;
      if(isBellevilleTeamSupplyDemo()){belSupplyLoaded=false;$('export').disabled=true;$('belServiceVisitCount').textContent='Wizyty: —';}
      if(!silent)setLoading();
      if(!await loadBellevilleTest()||ticket!==state.requestId)return;
      if(belTestError){errorBanner(belTestError);$('tableArea').innerHTML='<div class="empty">Nie udało się pobrać danych.</div>';$('tableFooter').textContent='';drawBellevilleTestPanel();return;}
      if(isBellevilleDemoDocuments()){belDocsLoaded=true;drawBellevilleDemoDocuments();}
      else if(isBellevilleTeamSupplyDemo()){belSupplyLoaded=true;drawBellevilleTeamSupplyDemo();}
      else if(isBellevilleInventory())drawBellevilleInventory();
    }
    else if(isBellevilleLabelsDemo())await loadBellevilleLabelsDemo();
    else drawFrenchEmptyView();
    return;
  }
  if(state.view==='preview')return;
  if(state.preview?.type==='warehouse'&&state.view==='stocks'){
    if(isBellevilleStock()&&belTestAccess()){
      const ticket=++state.requestId;
      if(!silent)setLoading();
      if(!await loadBellevilleTest()||ticket!==state.requestId||!isBellevilleStock())return;
    }
    errorBanner('');
    if(state.stockTab==='modules'){
      if(isBellevilleStock())state.belStockModulesReady=Boolean(belTestData?.moduleCatalogue)&&!belTestError;
      drawModules();
      return;
    }
    const ticket=++state.requestId;
    const isBox=state.preview.key==='toulouse'||state.preview.key==='paris';
    const boxId=state.preview.key==='toulouse'?'FR-TOULOUSE':
      state.preview.key==='paris'?'FR-PARIS':null;
    const bovis=isBovisStock();
    const cacheKey=isBox?'FR-BOX-'+boxId:bovis?'FR-BOVIS-CATALOG':'FR-COMMON-CATALOG';
    try{
      if(!freshPartsCache(cacheKey)){
        if(!silent)setLoading();
        const response=isBox?await api('frBoxCatalog',{warehouse:boxId}):
          await api(bovis?'bovisCatalog':'frCatalog');
        if(ticket!==state.requestId)return;
        putPartsCache(cacheKey,response.parts||[]);
      }
      if(ticket!==state.requestId)return;
      drawStocks(state.partsCache.get(cacheKey)||[],null);
    }catch(ex){
      if(ticket!==state.requestId)return;
      errorBanner(ex.message||'Nie można pobrać katalogu części.');
      $('tableArea').innerHTML='<div class="empty">Brak danych.</div>';
      $('tableFooter').textContent='';
      if(ex.status===401)showLogin('Sesja wygasła. Zaloguj się ponownie.');
    }
    return;
  }
  const ticket=++state.requestId;
  if(state.view==='labels'){
    errorBanner('');
    try{await window.GPBSOfficeLabels.render(state.warehouses,state.warehouse);}
    catch(error){errorBanner(error.message||'Nie udało się otworzyć drukowania etykiet.');}
    return;
  }
  if(!silent)setLoading();
  const params={warehouse:state.warehouse};
  try{
    if(isBellevilleStock()&&belTestAccess()&&(!await loadBellevilleTest()||ticket!==state.requestId||!isBellevilleStock()))return;
    if(state.view==='stocks'){
      if(state.stockTab==='modules'){
        if(ticket!==state.requestId)return;
        if(isBellevilleStock())state.belStockModulesReady=Boolean(belTestData?.moduleCatalogue)&&!belTestError;
        drawModules();
      }else if(state.stockTab==='nok'){
        const payload=await api('nokStock',params);
        if(ticket!==state.requestId)return;
        state.nokParts=payload.parts||[];
        drawNokStock();
      }else{
      const parts=await loadStocks(state.warehouse);
      if(ticket!==state.requestId)return;drawStocks(parts,state.warehouse);
      }
    }else if(state.view==='aggregate'){
      const scoped=state.warehouses.filter(w=>w.country_code==='FR');
      // The FR comparison always lists all planned locations.
      // Only stores actually granted to the signed-in user are queried.
      const named=FR_LAYOUT_WAREHOUSES.map(location=>{
        const matched=scoped.find(w=>matchesFrenchWarehouse(w,location));
        return {id:matched?.id||null,name:location.name,source:matched||null};
      });
      const used=new Set(named.filter(x=>x.id).map(x=>x.id));
      const columns=[
        ...named,
        ...scoped.filter(w=>!used.has(w.id)).map(w=>({id:w.id,name:w.name,source:w}))
      ];
      // Missing warehouse inventory must not hide shared catalogue entries.
      // The same part list is used for all unconnected locations, with unknown quantities.
      let sharedParts=[];
      if(columns.some(col=>!col.source)&&state.user?.role==='ADMIN'&&
         String(state.user?.nickname||'').trim().toUpperCase()==='JJ'){
        const cacheKey='FR-COMMON-CATALOG';
        if(!freshPartsCache(cacheKey)){
          const response=await api('frCatalog');
          if(ticket!==state.requestId)return;
          putPartsCache(cacheKey,response.parts||[]);
        }
        sharedParts=state.partsCache.get(cacheKey)||[];
      }
      const loaded=await Promise.all(columns.map(async col=>({
        id:col.id,name:col.name,parts:col.source?await loadStocks(col.id):sharedParts.map(p=>({...p,quantity:null})),
        preview:!col.source
      })));
      if(ticket!==state.requestId)return;
      const belle=loaded.find(store=>store.id==='FR-BELLEVILLE'||isBellevilleWarehouse(store.id)||/belleville/i.test(store.name));
      if(belle){
        if(belTestAccess()){
          if(!await loadBellevilleTest()||ticket!==state.requestId)return;
          belle.parts=belleStockParts(belle.parts);
        }else belle.parts=belle.parts.map(p=>({...p,quantity:null}));
      }
      state.frAggregateSets=loaded;
      if(state.aggregateTab==='modules')drawAggregateModules(loaded);
      else drawAggregate(loaded);
    }else if(state.view==='vehicles'){
      if(ticket!==state.requestId)return;drawVehicles();
    }else if(state.view==='nok'){
      const payload=await api('nokStock',params);
      if(ticket!==state.requestId)return;
      state.nokParts=payload.parts||[];
      drawNokStock();
    }else if(state.view==='pz'||state.view==='wz'){
      const direction=state.view==='pz'?'PZ':'WZ';
      const focus=state.focusDocument;
      const investigation=state.warehouse==='PL-TYCHY'?state.balanceInvestigation:null;
      const payload=await api('documents',{...params,direction,term:state.search,...(focus?{focus}:{}),
        ...(investigation?{balancePart:investigation.partId,...(investigation.from?{from:investigation.from}:{})}:{})});
      if(ticket!==state.requestId)return;
      state.docs=payload.documents;state.docsTotal=payload.total;state.docsMatched=payload.matched;
      if(investigation&&payload.bulkLines){
        for(const d of state.docs)putDetailCache(direction+':'+d.id,payload.bulkLines[d.id]||[]);
      }
      drawDocs();
      if(focus){
        if(state.docs.some(d=>d.id===focus)){
          state.expanded=focus;
          const key=direction+':'+focus;
          if(!freshDetailCache(key)){
            try{
              const details=await api('document',{...params,direction,id:focus});
              if(ticket!==state.requestId)return;
              putDetailCache(key,details.lines);
            }catch(ex){
              if(ticket!==state.requestId)return;
              errorBanner(ex.message||'Nie można pobrać powiązanego dokumentu.');
            }
          }
          drawDocs();
          const row=Array.from($('tableArea').querySelectorAll('tr[data-doc-id]'))
            .find(el=>el.dataset.docId===focus);
          if(row){
            row.classList.add('linked-document-focus');
            row.scrollIntoView({block:'center',behavior:'smooth'});
          }
        }else errorBanner('Nie znaleziono powiązanego dokumentu.');
        if(state.focusDocument===focus)state.focusDocument=null;
      }
    }else if(state.view==='inventories'){
      state.inventories=(await api('inventories',params)).inventories;
      if(ticket!==state.requestId)return;drawInventories();
    }
    if(state.rememberWarning){errorBanner(state.rememberWarning);state.rememberWarning='';}
  }catch(ex){
    if(ticket!==state.requestId)return;
    errorBanner(ex.message||'Nie można pobrać danych.');$('tableArea').innerHTML='<div class="empty">Nie udało się wczytać danych.</div>';
    if(ex.status===401)showLogin('Sesja wygasła. Zaloguj się ponownie.');
  }
}
function filterCurrent(){
  if(state.view==='home'||state.view==='frDailyMovements')return;
  if(isBovisStock()&&state.bovisParisProcess){drawBovisParisProcess();return;}
  if(state.view==='frMovements'){drawFrBoxMovements();return;}
  if(state.view==='vehicles'){drawVehicles();return;}
  if(state.preview?.type==='operation'||state.preview?.type==='module'){
    if(isBellevilleCarriers())return;
    if(isBellevilleOrderDemo())drawBellevilleOrderDemo();
    else if(isBellevilleDemoDocuments())drawBellevilleDemoDocuments();
    else if(isBellevilleTeamSupplyDemo())drawBellevilleTeamSupplyDemo();
    else if(isBellevilleLabelsDemo())drawBellevilleLabelsDemo();
    else if(isBellevilleInventory())drawBellevilleInventory();
    else drawFrenchEmptyView();
    return;
  }
  if(state.preview?.type==='warehouse'&&state.view==='stocks'){
    if(state.stockTab==='modules')drawModules();
    else drawStocks(state.partsCache.get(
      ['toulouse','paris'].includes(state.preview.key)
        ?'FR-BOX-'+(state.preview.key==='toulouse'?'FR-TOULOUSE':'FR-PARIS')
        :'FR-COMMON-CATALOG')||[],null);
    return;
  }
  if(state.view==='stocks'){
    if(state.stockTab==='modules')drawModules();
    else if(state.stockTab==='nok')drawNokStock();
    else{
      const parts=state.partsCache.get(state.warehouse)||state.partsCache.get(state.warehouses[0]?.id)||[];
      drawStocks(parts,state.warehouse);
    }
  }
  else if(state.view==='aggregate'){
    if(state.frAggregateSets){
      if(state.aggregateTab==='modules')drawAggregateModules(state.frAggregateSets);
      else drawAggregate(state.frAggregateSets);
    }else render();
  }
  else if(state.view==='vehicles'){render();}
  else if(state.view==='pz'||state.view==='wz')drawDocs();
  else if(state.view==='nok')drawNokStock();
  else if(state.view==='inventories')drawInventories();
}
async function expandRow(id){
  if(state.balanceInvestigation&&state.warehouse==='PL-TYCHY'&&['pz','wz'].includes(state.view)){
    if(state.balanceCollapsed.has(id))state.balanceCollapsed.delete(id);else state.balanceCollapsed.add(id);
    drawDocs();return;
  }
  if(state.expanded===id){state.expanded=null;filterCurrent();return;}
  state.expanded=id;filterCurrent();
  let key,view,params;
  if(state.view==='inventories'){key='inv:'+id;view='inventory';params={warehouse:state.warehouse,id};}
  else{const direction=state.view==='pz'?'PZ':'WZ';key=direction+':'+id;view='document';params={warehouse:state.warehouse,direction,id};}
  if(!freshDetailCache(key)){
    try{const payload=await api(view,params);putDetailCache(key,payload.lines);}
    catch(ex){errorBanner(ex.message);}
  }
  if(state.expanded===id)filterCurrent();
}
async function openPart(id){
  const modal=$('modal');
  const pane=inlineStockParts()?$('tableArea').querySelector('.stock-part-pane'):null;
  const inline=Boolean(pane),scope=partScope(),token=++partDetailRequest,user=state.user;
  const body=pane||$('modalBody');
  if(inline){
    inlinePartId=id;inlinePartScope=scope;state.labelPart=null;markInlinePart();
    if(window.innerWidth<=1000)pane.scrollIntoView({block:'nearest'});
  }else{
    modal.classList.remove('hidden');
    modal.querySelector('.modal-card').classList.add('part-detail-card');
  }
  const active=()=>token===partDetailRequest&&user===state.user&&
    (inline?body.isConnected&&partScope()===scope&&inlinePartId===id:!modal.classList.contains('hidden'));
  const heading=inline?'stockPartTitle':'modalTitle';
  body.innerHTML='<h2 id="'+heading+'">Szczegóły części</h2><div class="loading">Wczytywanie...</div>';
  try{
    const warehouse=state.warehouse;
    const virtualFrench=state.preview?.type==='warehouse';
    const payload=virtualFrench
      ?await api(isBovisStock()?'bovisCatalog':'frCatalog',{part:id})
      :await api('part',{warehouse,part:id});
    if(!active())return;
    const p=payload.part;
    const selectedBox=virtualFrench?
      (state.preview?.key==='toulouse'?'FR-TOULOUSE':
       state.preview?.key==='paris'?'FR-PARIS':null):
      ['FR-TOULOUSE','FR-PARIS'].includes(warehouse)?warehouse:null;
    const current=selectedBox?state.partsCache.get(
      virtualFrench?'FR-BOX-'+selectedBox:selectedBox
    )?.find(item=>item.id===id):null;
    if(current){
      p.quantity=current.quantity;
      p.stock_source=current.stock_source;
    }
    if(isBellevilleStock()){const stock=belTestData?.parts.find(x=>x.key==='PART:'+id);p.quantity=belTestData?(stock?stock.quantity:0):null;}
    state.labelPart=p;
    const displayName=inline&&warehouse==='PL-TYCHY'&&!state.preview
      ?(state.partsCache.get(warehouse)?.find(item=>item.id===id)?.stock_display_name||p.name):p.name;
    const amount=p.quantity;
    const uploadedPhoto=Boolean(Number(p.has_photo));
    const photoSrc=virtualFrench
      ?'/api/office?view='+(isBovisStock()?'bovisCatalogPhoto':'frCatalogPhoto')+'&part='+encodeURIComponent(p.id)
      :'/api/office?view=partPhoto&warehouse='+encodeURIComponent(warehouse)+
        '&part='+encodeURIComponent(p.id);
    const photo=uploadedPhoto
      ? '<button type="button" class="part-photo-zoom" data-photo-open="1" aria-label="Powiększ zdjęcie części '+escapeHtml(p.name)+'">'+
        '<img src="'+escapeHtml(photoSrc)+'" alt="'+escapeHtml(p.name)+' — zdjęcie części" loading="lazy">'+
        '<span class="photo-zoom-label" aria-hidden="true">⤢ Powiększ zdjęcie</span></button>'
      : '<div class="part-photo-empty" aria-label="Brak zdjęcia części"><span aria-hidden="true">▧</span><small>Zdjęcie części</small></div>';
    const deliveryQuantity=payload.delivery?'Przyjęto '+escapeHtml(payload.delivery.quantity)+' szt.':'Brak danych';
    body.innerHTML=
      '<div class="kicker">KARTA CZĘŚCI</div>'+
      '<h2 id="'+heading+'">'+escapeHtml(displayName)+'</h2>'+
      '<p class="muted part-sap-line">Indeks SAP: '+escapeHtml(p.sap_number||'—')+'</p>'+
      '<div class="part-detail-layout">'+
        '<div class="part-photo-section">'+photo+'</div>'+
        '<div class="part-detail-data">'+
          '<div class="part-stock-block"><small>AKTUALNY STAN</small><strong>'+quantity(amount)+
            (amount===null||amount===undefined?'':' <span>szt.</span>')+'</strong></div>'+
          '<div class="part-meta-item"><small>Identyfikator magazynowy</small><strong>'+escapeHtml(p.part_number||'—')+'</strong></div>'+
          (virtualFrench?'':(
            '<div class="part-meta-item"><small>Ostatnia dostawa</small><strong>'+dateText(payload.delivery?.date)+'</strong><p>'+deliveryQuantity+'</p></div>'+
            '<div class="part-meta-item"><small>Ostatnia inwentaryzacja</small><strong>'+dateText(payload.inventory?.date)+'</strong></div>'
          ))+
        '</div>'+
      '</div>'+
      (isBellevilleStock()?
        (state.user?.features?.labels===false?'':'<div class="modal-actions">'+
          '<button type="button" class="btn dark" data-bel-part-queue="1" '+
          (String(p.part_number||'').trim()?'':'disabled')+'>Dodaj do druku</button>'+
          '<span data-bel-part-queue-status role="status" class="muted">'+
          (String(p.part_number||'').trim()?'':'Brak indeksu GPBS')+'</span></div>')
        :virtualFrench?'':'<div class="modal-actions">'+
          '<button type="button" class="btn dark" data-label-add-current="1">Drukuj etykietę</button>'+
        '</div>');
    // A saved photo can exist in the catalogue even if the browser cannot decode it.
    // Show a readable error instead of a broken or invisible image.
    const partImage=body.querySelector('.part-photo-zoom img');
    if(partImage)partImage.addEventListener('error',()=>{
      const target=partImage.closest('.part-photo-zoom');
      if(!target||!target.isConnected)return;
      const placeholder=document.createElement('div');
      placeholder.className='part-photo-empty';
      const message=document.createElement('small');
      message.textContent='Nie można wyświetlić zdjęcia. Administrator może wgrać je ponownie jako JPG lub PNG.';
      placeholder.append(message);
      target.replaceWith(placeholder);
    },{once:true});
  }catch(ex){
    if(active())body.innerHTML='<h2 id="'+heading+'">Szczegóły części</h2><p class="error">'+escapeHtml(ex.message)+'</p>';
  }
}
function openPhotoViewer(trigger){
  const viewer=$('photoViewer');
  const image=trigger?.querySelector('img');
  if(!image)return;
  photoTrigger=trigger;
  $('photoViewerImage').src=image.src;
  viewer.classList.remove('hidden');
  $('photoViewerClose').focus();
}
function closePhotoViewer(){
  $('photoViewer').classList.add('hidden');
  $('photoViewerImage').removeAttribute('src');
  if(photoTrigger?.isConnected)photoTrigger.focus();
  photoTrigger=null;
}
function closeModal(){
  if(!$('modal').classList.contains('hidden'))++partDetailRequest;
  state.vehicleReportContext=null;
  clearVehicleInventoryPrintStyle();
  if(!$('photoViewer').classList.contains('hidden'))closePhotoViewer();
  $('modal').classList.add('hidden');
  $('modal').querySelector('.modal-card').classList.remove('part-detail-card','vehicle-history-card','bovis-export-dialog');
  bovisParisExportSelection=null;belleExportSelection=null;
  $('modalBody').innerHTML='';
}
document.addEventListener('click',async e=>{
  const serialToggle=e.target.closest('[data-belle-serial-toggle]');
  if(serialToggle&&isBellevilleStock()&&state.stockTab==='modules'&&state.bellevilleModuleStatus!=='sum'){
    const id=serialToggle.dataset.belleSerialToggle;
    if(belleSerialOpenGroups.has(id))belleSerialOpenGroups.delete(id);else belleSerialOpenGroups.add(id);
    drawModules();
    [...$('tableArea').querySelectorAll('[data-belle-serial-toggle]')].find(b=>b.dataset.belleSerialToggle===id)?.focus({preventScroll:true});
    return;
  }
  if(e.target.closest('[data-bel-test-refresh]')){void refreshBellevilleTestView();return;}
  const supplyToggle=e.target.closest('[data-bel-service-toggle]');
  if(supplyToggle&&isBellevilleTeamSupplyDemo()){
    const id=supplyToggle.dataset.belServiceToggle;
    if(!window.GPBSBellevilleTeamSupplyDemo.find(id))return;
    state.expanded=state.expanded===id?null:id;
    drawBellevilleTeamSupplyDemo();
    return;
  }
  const supplyPrint=e.target.closest('[data-bel-service-print]');
  if(supplyPrint&&isBellevilleTeamSupplyDemo()){
    openBellevilleTeamSupplyDemoPrint(supplyPrint.dataset.belServicePrint);
    return;
  }
  const docSort=e.target.closest('[data-bel-doc-sort]');
  if(docSort&&isBellevilleDemoDocuments()){
    const key=docSort.dataset.belDocSort;
    if(window.GPBSBellevilleDocsDemo.sortBy(key)){
      drawBellevilleDemoDocuments();
      $('tableArea').querySelector('[data-bel-doc-sort="'+key+'"]')?.focus({preventScroll:true});
    }
    return;
  }
  const documentComment=e.target.closest('[data-bel-document-comment]');
  if(documentComment&&isBellevilleDemoDocuments()){openBelDocumentEdit(documentComment.dataset.belDocumentComment,true);return;}
  const documentCancel=e.target.closest('[data-bel-document-cancel]');
  if(documentCancel&&isBellevilleDemoDocuments()){void cancelBelDocument(documentCancel.dataset.belDocumentCancel);return;}
  const documentEdit=e.target.closest('[data-bel-document-edit]');
  if(documentEdit&&isBellevilleDemoDocuments()){openBelDocumentEdit(documentEdit.dataset.belDocumentEdit);return;}
  const demoToggle=e.target.closest('[data-belleville-demo-toggle]');
  if(demoToggle&&isBellevilleDemoDocuments()){
    const id=demoToggle.dataset.bellevilleDemoToggle;
    const doc=window.GPBSBellevilleDocsDemo.find(id);
    if(!doc||doc.direction!==(state.view==='pz'?'PZ':'WZ'))return;
    state.expanded=state.expanded===id?null:id;
    drawBellevilleDemoDocuments();
    return;
  }
  const demoRelated=e.target.closest('[data-belleville-demo-related]');
  if(demoRelated&&isBellevilleDemoDocuments()){
    const doc=window.GPBSBellevilleDocsDemo.find(demoRelated.dataset.bellevilleDemoRelated);
    if(!doc)return;
    showOfficePreview('operation',doc.direction.toLowerCase(),
      doc.direction==='PZ'?'Przyjęcia':'Wydania',
      {warehouseKey:'belleville',warehouseName:'Belleville'});
    state.expanded=doc.id;
    drawBellevilleDemoDocuments();
    $('tableArea').querySelector('[data-belleville-demo-toggle="'+doc.id+'"]')
      ?.scrollIntoView({block:'nearest',behavior:'smooth'});
    return;
  }
  const demoDirectPrint=e.target.closest('[data-belleville-demo-direct-print]');
  if(demoDirectPrint&&isBellevilleDemoDocuments()){
    openBellevilleDemoDocumentPrint(demoDirectPrint.dataset.bellevilleDemoDirectPrint);
    return;
  }
  const demoCmr=e.target.closest('[data-belleville-demo-cmr]');
  if(demoCmr&&isBellevilleDemoDocuments()&&state.view==='wz'){
    openBellevilleDemoCmrPrint(demoCmr.dataset.bellevilleDemoCmr);
    return;
  }
  const demoPrint=e.target.closest('[data-belleville-demo-print]');
  if(demoPrint&&isBellevilleDemoDocuments()){
    openBellevilleDemoDocumentPrint(demoPrint.dataset.bellevilleDemoPrint);
    return;
  }
  if(e.target.closest('[data-bovis-export-preview]')){
    drawBovisParisExportPreview();return;
  }
  if(e.target.closest('[data-bovis-export-download]')){
    downloadBovisParisExampleXlsx();return;
  }
  if(e.target.closest('[data-vehicle-report-excel]')){
    downloadVehicleInventoryReport();
    return;
  }
  if(e.target.closest('[data-vehicle-report-print]')){
    printVehicleInventoryReport();
    return;
  }
  if(e.target.closest('[data-doc-print-close]')){closeDocumentPrint();return;}
  const commentOpen=e.target.closest('[data-pz-comment-open]');
  if(commentOpen&&state.view==='pz'&&state.warehouse==='PL-TYCHY'&&!state.preview){
    if(tychPzCommentBusy)return;
    const id=commentOpen.dataset.pzCommentOpen,key=tychPzCommentKey(id);
    if(!tychPzCommentDrafts.has(key))tychPzCommentDrafts.set(key,{text:''});
    drawDocs();$('tableArea').querySelector('.tychy-pz-comment-form textarea')?.focus();return;
  }
  const commentCancel=e.target.closest('[data-pz-comment-cancel]');
  if(commentCancel&&state.view==='pz'&&state.warehouse==='PL-TYCHY'&&!tychPzCommentBusy){
    tychPzCommentDrafts.delete(tychPzCommentKey(commentCancel.dataset.pzCommentCancel));drawDocs();return;
  }
  if(e.target.closest('[data-balance-back]')&&state.balanceInvestigation){
    state.plRoutesTab='balance';selectView('plRoutes','PL-TYCHY');
    requestAnimationFrame(()=>window.scrollTo(0,balanceReturnScroll));return;
  }
  const balanceTab=e.target.closest('[data-balance-doc-tab]');
  if(balanceTab&&state.balanceInvestigation){
    const target=balanceTab.dataset.balanceDocTab,context=state.balanceInvestigation;
    if(target==='routes'){
      state.plRoutesTab='balance';selectView('plRoutes','PL-TYCHY');
      window.showBalanceRouteHistory?.(context);return;
    }
    if(['pz','wz'].includes(target))selectView(target,'PL-TYCHY',null,context);
    return;
  }
  const confirmWz=e.target.closest('[data-confirm-wz]');
  if(confirmWz){
    const doc=state.docs.find(d=>d.id===confirmWz.dataset.confirmWz);
    if(doc?.issueType!=='PENDING'||confirmWz.disabled)return;
    const symbol=window.prompt('Potwierdź lub popraw symbol ekipy. Konto zakłada administrator.',doc.confirmedSymbol||doc.pendingSymbol);
    if(symbol===null)return;
    confirmWz.disabled=true;
    try{
      const response=await fetch('/api/pl-route-balance',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'confirmWzCrew',id:doc.id,symbol,previous:doc.confirmedSymbol||''})});
      const data=await response.json();
      if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się potwierdzić symbolu.');
      invalidateOfficeReadCache();
      await render();
    }catch(error){errorBanner(error.message);confirmWz.disabled=false;}
    return;
  }
  const docPrint=e.target.closest('[data-doc-print]');
  if(docPrint){openDocumentPrint(docPrint.dataset.docPrint,docPrint.dataset.docDirection);return;}
  const related=e.target.closest('[data-related-session]');
  if(related){
    const direction=related.dataset.relatedDirection;
    const session=related.dataset.relatedSession;
    const frenchBox=['FR-TOULOUSE','FR-PARIS'].includes(state.warehouse)&&
      !state.preview;
    const validSession=frenchBox?/^[A-Za-z0-9_-]{8,120}$/.test(session):
      /^PL-SES-[a-f0-9-]{36}$/.test(session);
    if((direction==='PZ'||direction==='WZ')&&validSession){
      selectView(direction==='PZ'?'pz':'wz',state.warehouse,session);
    }
    return;
  }
  const demoApproval=e.target.closest('[data-vehicle-demo-approve]');
  if(OFFICE_VEHICLE_DEMO_ENABLED&&demoApproval&&state.view==='vehicles'&&!state.preview&&
     realWarehouse(state.warehouse)?.country_code==='PL'){
    const rights=['ADMIN','KIEROWNIK','KOORDYNATOR'];
    if(!rights.includes(state.user?.role))return;
    const movement=PL_VEHICLE_DEMO_MOVEMENTS.find(t=>
      t.id===demoApproval.dataset.vehicleDemoApprove&&t.kind==='transfer'&&
      t.status==='pending');
    if(!movement||vehicleDemoTransferStatus(movement)!=='pending')return;
    const approvingUser=state.user;
    if(!await window.GPBSDialogs.confirm('To jest wyłącznie symulacja. Zatwierdzić fikcyjny transfer '+
        movement.id+'? Rzeczywiste stany D1 nie ulegną zmianie.','Zatwierdzenie transferu'))return;
    if(state.user!==approvingUser||state.view!=='vehicles'||!rights.includes(state.user?.role)||vehicleDemoTransferStatus(movement)!=='pending')return;
    const roleNames={ADMIN:'Administrator',KIEROWNIK:'Kierownik',KOORDYNATOR:'Koordynator'};
    vehicleDemoApprovals.set(movement.id,{status:'approved',
      role:roleNames[state.user.role],by:state.user.nickname||state.user.firstName||'Office'});
    drawVehicles();
    return;
  }
  const reportExpand=e.target.closest('[data-vehicle-report-expand]');
  if(reportExpand&&!$('modal').classList.contains('hidden')){
    const detail=$('modalBody').querySelector(
      '[data-vehicle-report-detail="'+reportExpand.dataset.vehicleReportExpand+'"]');
    if(detail){
      const expanded=detail.classList.toggle('hidden')===false;
      reportExpand.setAttribute('aria-expanded',String(expanded));
      reportExpand.querySelector('.vehicle-report-expand-icon').textContent=expanded?'⌃':'⌄';
    }
    return;
  }
  const vehicleTab=e.target.closest('[data-vehicle-tab]');
  if(vehicleTab&&state.view==='vehicles'){
    const next=vehicleTab.dataset.vehicleTab;
    const polish=!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL';
    if(next==='detail'||next==='summary'||next==='transfers'||(next==='routes'&&polish)){
      state.vehicleTab=next;
      updateOfficeNoteIndicator();
      if((state.preview?.type==='operation'&&state.preview.key==='vehicles')||
         (!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL'&&
          next!=='transfers'))render();
      else drawVehicles();
    }
    return;
  }
  const routeVehicleCrew=e.target.closest('[data-pl-route-vehicle-crew]');
  if(routeVehicleCrew&&state.view==='vehicles'&&state.vehicleTab==='routes'&&!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL'){
    const crew=routeVehicleCrew.dataset.plRouteVehicleCrew;
    if(state.plRouteVehicleData?.vehicleCrews?.some(c=>c.crewSymbol===crew)){state.plRouteVehicleCrew=crew;drawPolishRouteVehicles();}
    return;
  }
  const frenchInventory=e.target.closest('[data-fr-vehicle-inventory-id]');
  if(frenchInventory&&state.view==='vehicles'){
    openFrenchVehicleInventory(frenchInventory.dataset.frVehicleInventoryId);
    return;
  }
  const inventoryButton=e.target.closest('[data-vehicle-inventory-index]');
  if(inventoryButton&&state.view==='vehicles'){
    const index=Number(inventoryButton.dataset.vehicleInventoryIndex);
    if(Number.isInteger(index)&&index>=0){
      // Opening a report does not shift Suma/Różnica or reset scroll position.
      openPolishVehicleInventory(index);
    }
    return;
  }
  const frenchPane=e.target.closest('[data-fr-vehicle-pane]');
  if(frenchPane&&state.view==='vehicles'&&state.preview?.key==='vehicles'&&state.frVehicleData){
    const pane=frenchPane.dataset.frVehiclePane;
    if(!['stock','inventory','history'].includes(pane))return;
    state.frVehicleDetailView=pane;
    state.frCrewWarehouseFilter='all';
    state.frVehicleHistorySearch='';
    state.frCrewMatrixScroll=0;
    drawFrenchVehicleFleet(state.frVehicleData.parts,state.frVehicleData.crews,state.frVehicleData.history);
    return;
  }
  const vehicleHistoryFilter=e.target.closest('[data-fr-vehicle-history-filter]');
  if(vehicleHistoryFilter&&state.view==='vehicles'&&state.preview?.key==='vehicles'&&
     state.frVehicleDetailView==='history'&&state.frVehicleData){
    const value=vehicleHistoryFilter.dataset.frVehicleHistoryFilter;
    if(!['all','toulouse','paris'].includes(value))return;
    state.frCrewWarehouseFilter=value;
    state.frCrewMatrixScroll=0;
    drawFrenchVehicleFleet(state.frVehicleData.parts,state.frVehicleData.crews,state.frVehicleData.history);
    return;
  }
  const frenchCrew=e.target.closest('[data-fr-vehicle-crew]');
  if(frenchCrew&&state.view==='vehicles'&&
     state.preview?.type==='operation'&&state.preview.key==='vehicles'){
    const id=frenchCrew.dataset.frVehicleCrew;
    if(state.frVehicleData?.crews?.some(c=>c.id===id)){
      state.frVehicleCrew=id;
      state.frVehicleDetailView='stock';
      state.frCrewWarehouseFilter='all';
      state.frVehicleHistorySearch='';
      state.frCrewMatrixScroll=0;
      drawFrenchVehicleFleet(state.frVehicleData.parts,state.frVehicleData.crews,state.frVehicleData.history);
      loadFrenchVehicleInventories();
    }
    return;
  }
  const vehicleCrew=e.target.closest('[data-vehicle-crew]');
  if(vehicleCrew&&state.view==='vehicles'&&!state.preview&&
     realWarehouse(state.warehouse)?.country_code==='PL'){
    const id=vehicleCrew.dataset.vehicleCrew;
    if(PL_VEHICLE_TEST_PREVIEW.crews.some(c=>c.id===id)){
      state.vehiclePreviewCrew=id;state.vehicleSelectedInventory=0;drawVehicles();
    }
    return;
  }
  const parisProcess=e.target.closest('[data-bovis-paris-process]');
  if(parisProcess){setBovisParisProcess(parisProcess.dataset.bovisParisProcess);return;}
  const belleTab=e.target.closest('[data-belleville-stock]');
  if(belleTab){setBellevilleStockTab(belleTab.dataset.bellevilleStock);return;}
  const tab=e.target.closest('[data-stock-tab]');if(tab){setStockTab(tab.dataset.stockTab);return;}
  const belPartQueue=e.target.closest('[data-bel-part-queue]');
  if(belPartQueue){
    const part=state.labelPart;
    if(!state.user||!isBellevilleStock()||state.stockTab!=='parts'||
       state.user.features?.labels===false||!part||belPartQueue.disabled)return;
    const status=belPartQueue.parentElement.querySelector('[data-bel-part-queue-status]');
    try{
      const service=window.GPBSBellevilleLabelsDemo;
      if(!service?.enqueuePart)throw Error('Odśwież Office i spróbuj ponownie.');
      const result=service.enqueuePart(part,bellevilleLabelScope().scope);
      status.textContent=result.added?'Dodano do druku · '+result.count+' szt. w kolejce':'W kolejce jest już maks. 20 szt.';
    }catch(err){status.textContent=err.message||'Nie udało się dodać etykiety.';}
    return;
  }
  if(e.target.closest('[data-label-add-current]')){
    const part=state.labelPart;
    if(!part)return;
    closeModal();
    window.GPBSOfficeLabels?.enqueue(part,state.warehouse);
    selectView('labels',state.warehouse);
    return;
  }
  const moduleCategory=e.target.closest('[data-module-category]');if(moduleCategory){setModuleCategory(moduleCategory.dataset.moduleCategory);return;}
  const serialTab=e.target.closest('[data-bovis-paris-sn]');
  if(serialTab&&isBovisStock()&&state.moduleCategory!=='all'){
    if(['ok','nok'].includes(serialTab.dataset.bovisParisSn)){
      state.bovisParisSnStatus=serialTab.dataset.bovisParisSn;
      drawModules();
    }
    return;
  }
  if(e.target.closest('[data-photo-close]')){closePhotoViewer();return;}
  const photoOpen=e.target.closest('[data-photo-open]');
  if(photoOpen){openPhotoViewer(photoOpen);return;}
  const boxesToggle=e.target.closest('[data-boxes-toggle]');
  if(boxesToggle){
    state.boxesExpanded=!state.boxesExpanded;
    if(state.boxesExpanded){
      state.bovisExpanded=false;
      if(!['toulouse','paris'].includes(state.frExpanded))state.frExpanded=null;
    }else if(['toulouse','paris'].includes(state.frExpanded))state.frExpanded=null;
    renderMenu();
    return;
  }
  const bovisToggle=e.target.closest('[data-bovis-toggle]');
  if(bovisToggle){
    state.bovisExpanded=!state.bovisExpanded;
    state.boxesExpanded=false;
    state.frExpanded=null;
    showBovisOverview();
    return;
  }
  const frStock=e.target.closest('[data-fr-stock]');
  if(frStock){
    const key=frStock.dataset.frStock;
    const realId=frStock.dataset.frRealId;
    state.frExpanded=key;state.boxesExpanded=['toulouse','paris'].includes(key);state.bovisExpanded=false;state.warehouseMenus.FR=true;
    if(realId&&realWarehouse(realId)?.country_code==='FR'){
      selectView('stocks',realId);
    }else{
      showOfficePreview('warehouse',key,frStock.dataset.frWarehouseName);
    }
    return;
  }
  const frWarehouse=e.target.closest('[data-fr-warehouse-toggle]');
  if(frWarehouse){
    const key=frWarehouse.dataset.frWarehouseToggle;
    if(state.frExpanded===key){
      state.frExpanded=null;
      renderMenu();
    }else{
      state.frExpanded=key;
      state.boxesExpanded=['toulouse','paris'].includes(key);
      state.bovisExpanded=false;
      const realId=frWarehouse.dataset.frRealId;
      if(realId)selectView('stocks',realId);
      else showOfficePreview('warehouse',key,frWarehouse.dataset.frWarehouseName);
    }
    return;
  }
  const homeReal=e.target.closest('[data-fr-home-real]');
  if(homeReal&&state.view==='frMarketHome'){
    const selected=realWarehouse(homeReal.dataset.frHomeReal);
    if(selected?.country_code==='FR'){
      state.warehouseMenus.FR=true;state.frExpanded=null;state.boxesExpanded=false;state.bovisExpanded=false;
      selectView('stocks',selected.id);
    }
    return;
  }
  const homeWarehouse=e.target.closest('[data-fr-home-warehouse]');
  if(homeWarehouse&&state.view==='frMarketHome'){
    openFranceHomeWarehouse(homeWarehouse.dataset.frHomeWarehouse);
    return;
  }
  const homeVehicles=e.target.closest('[data-fr-home-vehicles]');
  if(homeVehicles&&state.view==='frMarketHome'){
    state.warehouseMenus.FR=true;
    showOfficePreview('operation','vehicles',OFFICE_OPERATION_PREVIEWS.vehicles);
    return;
  }
  const plWarehouseToggle=e.target.closest('[data-pl-warehouse-toggle]');
  if(plWarehouseToggle){
    const id=plWarehouseToggle.dataset.plWarehouseToggle;
    const warehouse=realWarehouse(id);
    if(warehouse?.country_code==='PL'){
      if(state.plExpanded===id){
        state.plExpanded=null;
        renderMenu();
        return;
      }
      state.warehouseMenus.PL=true;
      state.plExpanded=id;
      // Reopening an active section must not reset its selected subpage.
      if(!state.preview&&state.warehouse===id&&
        ['stocks','pz','wz','inventories','labels'].includes(state.view)){
        renderMenu();
      }else{
        selectView('stocks',id);
      }
    }
    return;
  }
  const w=e.target.closest('[data-warehouse]');
  if(w){
    state.frExpanded=null;
    if(!w.closest('.office-bovis-entries'))state.bovisExpanded=false;
    selectView('stocks',w.dataset.warehouse);return;
  }
  const toggle=e.target.closest('[data-market-toggle]');
  if(toggle){
    const market=toggle.dataset.marketToggle;
    if(market==='PL'||market==='FR'){
      if(market==='PL'){
        const opening=!state.warehouseMenus.PL;
        if(!opening){
          // Collapse the sidebar section without replacing the current page.
          state.warehouseMenus.PL=false;
          renderMenu();
          return;
        }
        const onPolishPage=state.view==='plMarketHome'||
          (!state.preview&&realWarehouse(state.warehouse)?.country_code==='PL'&&
            ['stocks','pz','wz','inventories','labels','vehicles','plRoutes']
              .includes(state.view));
        if(onPolishPage){
          // Expand in place; do not throw the user back to the Poland dashboard.
          state.warehouseMenus.PL=true;
          state.warehouseMenus.FR=false;
          renderMenu();
        }else{
          showPolandHome(true);
        }
        return;
      }
      // France: every click returns JJ to the welcome page and toggles
      // the submenu, preserving the original expand/collapse behavior.
      if(market==='FR'&&state.user?.role==='ADMIN'&&
         String(state.user?.nickname||'').trim().toUpperCase()==='JJ'){
        showFranceHome(!state.warehouseMenus.FR);return;
      }
      const opening=!state.warehouseMenus[market];
      state.warehouseMenus[market]=opening;
      if(opening)state.warehouseMenus[market==='PL'?'FR':'PL']=false;
      if(!opening){renderMenu();return;}
      if(market==='PL'){
        const w=state.warehouses.find(x=>x.country_code==='PL'&&
          (x.id==='PL-TYCHY'||/tychy/i.test(x.name)))||
          state.warehouses.find(x=>x.country_code==='PL');
        if(w){selectView('stocks',w.id);return;}
      }else{
        const w=state.warehouses.find(x=>x.country_code==='FR');
        if(w){selectView('stocks',w.id);return;}
        const layout=FR_LAYOUT_WAREHOUSES.find(x=>x.key==='belleville')||
          FR_LAYOUT_WAREHOUSES[0];
        if(layout){showOfficePreview('warehouse',layout.key,layout.name);return;}
      }
      renderMenu();
    }
    return;
  }
  const aggregateTab=e.target.closest('[data-aggregate-tab]');
  if(aggregateTab&&state.view==='aggregate'){
    const next=aggregateTab.dataset.aggregateTab;
    if(!['parts','modules'].includes(next))return;
    if(state.aggregateTab!==next){
      state.aggregateTab=next;
      state.search='';
      $('search').value='';
      $('tableArea').scrollLeft=0;
      $('tableArea').scrollTop=0;
      syncAggregateTabControls();
      filterCurrent();
    }
    return;
  }
  if(e.target.closest('[data-view="frDailyMovements"]')){showFrDailyMovements();return;}
  const aggregate=e.target.closest('[data-aggregate-market]');
  if(aggregate&&aggregate.dataset.aggregateMarket==='FR'){
    state.frExpanded=null;state.boxesExpanded=false;state.bovisExpanded=false;
    state.aggregateMarket='FR';
    state.warehouseMenus.FR=true;
    selectView('aggregate');
    return;
  }
  const marketVehicles=e.target.closest('[data-market-vehicles]');
  if(marketVehicles){
    const market=marketVehicles.dataset.marketVehicles;
    state.frExpanded=null;state.boxesExpanded=false;state.bovisExpanded=false;
    if(market==='FR'){
      state.warehouseMenus.FR=true;
      showOfficePreview('operation','vehicles',OFFICE_OPERATION_PREVIEWS.vehicles);
    }else if(market==='PL'){
      const preferred=realWarehouse(state.warehouse)?.country_code==='PL'
        ?state.warehouse:state.warehouses.find(w=>w.country_code==='PL')?.id;
      if(!preferred){errorBanner('Nie masz przypisanego magazynu PL.');return;}
      state.warehouseMenus.PL=true;
      selectView('vehicles',preferred);
    }
    return;
  }
  const preview=e.target.closest('[data-preview-warehouse]');
  if(preview){
    state.frExpanded=null;
    if(!preview.closest('.office-bovis-entries'))state.bovisExpanded=false;
    const item=FR_LAYOUT_WAREHOUSES.find(x=>x.key===preview.dataset.previewWarehouse);
    if(item)showOfficePreview('warehouse',item.key,item.name);
    return;
  }
  const frOperation=e.target.closest('[data-fr-operation][data-view]');
  if(frOperation){
    const key=frOperation.dataset.frOperation;
    const view=frOperation.dataset.view;
    if(view==='frMovements'){
      if(key==='toulouse'||key==='paris')
        showFrBoxMovements(key,frOperation.dataset.frRealId,frOperation.dataset.frWarehouseName);
      return;
    }
    if(!OFFICE_MARKET_OPERATIONS.some(op=>op.view===view))return;
    state.frExpanded=key;state.boxesExpanded=['toulouse','paris'].includes(key);state.bovisExpanded=false;
    const realId=frOperation.dataset.frRealId;
    if(realId&&realWarehouse(realId)?.country_code==='FR')state.warehouse=realId;
    if(['pz','wz'].includes(view)&&['toulouse','paris'].includes(key)&&
       ['FR-TOULOUSE','FR-PARIS'].includes(realId)&&
       realWarehouse(realId)?.country_code==='FR'){
      selectView(view,realId);
    }else{
      showOfficePreview('operation',view,OFFICE_OPERATION_PREVIEWS[view],{
        warehouseKey:key,warehouseName:frOperation.dataset.frWarehouseName
      });
    }
    return;
  }
  const service=e.target.closest('[data-belleville-service]');
  if(service){
    state.frExpanded='belleville';state.boxesExpanded=false;state.bovisExpanded=false;
    showOfficePreview('module',BELLEVILLE_SERVICE.key,BELLEVILLE_SERVICE.name,{
      warehouseKey:'belleville',warehouseName:service.dataset.frWarehouseName||'Belleville'
    });
    return;
  }
  const orderList=e.target.closest('[data-belleville-orders]');
  if(orderList){
    state.frExpanded='belleville';state.boxesExpanded=false;state.bovisExpanded=false;
    showOfficePreview('module',BELLEVILLE_ORDER_LIST.key,BELLEVILLE_ORDER_LIST.name,{
      warehouseKey:'belleville',warehouseName:orderList.dataset.frWarehouseName||'Belleville'
    });
    return;
  }
  const belCarrierMenu=e.target.closest('[data-belleville-carriers]');
  if(belCarrierMenu){
    state.frExpanded='belleville';state.boxesExpanded=false;state.bovisExpanded=false;
    showOfficePreview('module','carriers','Przewoźnicy',{
      warehouseKey:'belleville',warehouseName:'Belleville'
    });
    return;
  }
  const plRoutesToggle=e.target.closest('[data-pl-routes-toggle]');
  if(plRoutesToggle){
    if(state.plRoutesExpanded){
      state.plRoutesExpanded=false;
      renderMenu();
      return;
    }
    const warehouse=state.warehouses.find(w=>w.country_code==='PL'&&w.id===state.warehouse)||
      state.warehouses.find(w=>w.country_code==='PL');
    if(state.user?.markets?.PL){
      state.plRoutesExpanded=true;
      state.warehouseMenus.PL=true;
      if(state.view==='plRoutes'){
        // Opening the group again preserves Bilans / Historia if selected.
        renderMenu();
      }else{
        state.plRoutesTab='list';
        selectView('plRoutes',warehouse?.id);
      }
    }
    return;
  }
  const plRoutesTab=e.target.closest('[data-pl-routes-tab]');
  if(plRoutesTab){
    const selected=plRoutesTab.dataset.plRoutesTab;
    if(!['list','balance','history'].includes(selected))return;
    const warehouse=state.warehouses.find(w=>w.country_code==='PL'&&w.id===state.warehouse)||
      state.warehouses.find(w=>w.country_code==='PL');
    if(state.user?.markets?.PL){
      state.plRoutesExpanded=true;
      state.plRoutesTab=selected;
      state.warehouseMenus.PL=true;
      selectView('plRoutes',warehouse?.id);
    }
    return;
  }
  const plScoped=e.target.closest('[data-pl-warehouse][data-view]');
  if(plScoped){
    const warehouse=realWarehouse(plScoped.dataset.plWarehouse);
    if(warehouse?.country_code==='PL'){
      state.warehouseMenus.PL=true;state.plExpanded=warehouse.id;
      selectView(plScoped.dataset.view,warehouse.id);
    }
    return;
  }
  const operation=e.target.closest('[data-market-view][data-view]');
  if(operation){
    const market=operation.dataset.marketView;
    const view=operation.dataset.view;
    if(!OFFICE_MARKET_OPERATIONS.some(op=>op.view===view))return;
    if(market==='FR'){
      state.warehouseMenus.FR=true;
      showOfficePreview('operation',view,OFFICE_OPERATION_PREVIEWS[view]);
      return;
    }
    if(market==='PL'){
      const preferred=realWarehouse(state.warehouse)?.country_code==='PL'
        ?state.warehouse
        :state.warehouses.find(w=>w.country_code==='PL'&&w.id==='PL-TYCHY')?.id||
         state.warehouses.find(w=>w.country_code==='PL')?.id;
      if(!preferred){errorBanner('Nie masz przypisanego magazynu PL.');return;}
      state.warehouseMenus.PL=true;
      selectView(view,preferred);
      return;
    }
  }
  const crew=e.target.closest('[data-fr-movement-crew]');
  if(crew&&state.view==='frMovements'){
    const team=crew.dataset.frMovementCrew;
    if(!frCrewRealVisits(team).length)return;
    state.frMovementCrew=team;
    state.frCrewWarehouseFilter='all';
    state.frCrewMatrixScroll=0;
    state.search='';
    $('search').value='';
    $('search').placeholder='Szukaj w historii: data, magazyn, część...';
    $('warehouseCrumb').textContent='FRANCJA · EKIPA '+team;
    state.expanded=null;
    drawFrBoxMovements();
    return;
  }
  const backToBox=e.target.closest('[data-fr-crew-back]');
  if(backToBox&&state.view==='frMovements'){
    state.frMovementCrew=null;
    state.frCrewWarehouseFilter='all';
    state.frCrewMatrixScroll=0;
    state.search='';
    $('search').value='';
    $('search').placeholder='Szukaj: ekipa, data, rejestracja, część...';
    $('warehouseCrumb').textContent=String(state.preview?.warehouseName||'Box').toLocaleUpperCase('pl');
    drawFrBoxMovements();
    return;
  }
  const warehouseFilter=e.target.closest('[data-fr-warehouse-filter]');
  if(warehouseFilter&&state.view==='frMovements'&&state.frMovementCrew){
    const value=warehouseFilter.dataset.frWarehouseFilter;
    if(!['all','toulouse','paris'].includes(value))return;
    state.frCrewWarehouseFilter=value;
    state.frCrewMatrixScroll=0;
    drawFrBoxMovements();
    return;
  }
  const crewScroll=e.target.closest('[data-fr-crew-scroll]');
  if(crewScroll&&((state.view==='frMovements'&&state.frMovementCrew)||
    (state.view==='vehicles'&&state.preview?.key==='vehicles'&&state.frVehicleDetailView==='history'))){
    const area=$('tableArea').querySelector('.fr-crew-matrix-viewport');
    area?.scrollBy({left:Number(crewScroll.dataset.frCrewScroll)*320,behavior:'smooth'});
    return;
  }
  const movement=e.target.closest('[data-fr-movement-example]');
  if(movement&&state.view==='frMovements'){
    state.expanded=state.expanded===movement.dataset.frMovementExample
      ?null:movement.dataset.frMovementExample;
    drawFrBoxMovements();
    return;
  }
  const v=e.target.closest('[data-view]');if(v){selectView(v.dataset.view);return;}
  const part=e.target.closest('[data-part]');if(part){openPart(part.dataset.part);return;}
  const partRow=e.target.closest('tr[data-part-row]');if(partRow){openPart(partRow.dataset.partRow);return;}
  const exp=e.target.closest('[data-expand]');if(exp){expandRow(exp.dataset.expand);return;}
  if(e.target.closest('[data-close]'))closeModal();
});
$('vehicleTopScroll').addEventListener('scroll',()=>{
  if(state.view==='vehicles'&&$('tableArea').scrollLeft!==$('vehicleTopScroll').scrollLeft)
    $('tableArea').scrollLeft=$('vehicleTopScroll').scrollLeft;
});
$('tableArea').addEventListener('scroll',()=>{
  if(state.view==='vehicles'&&$('vehicleTopScroll').scrollLeft!==$('tableArea').scrollLeft)
    $('vehicleTopScroll').scrollLeft=$('tableArea').scrollLeft;
});
window.addEventListener('resize',syncVehicleTopScroll);
$('tableArea').addEventListener('submit',e=>{
  const form=e.target.closest('[data-pz-comment-form]');
  if(form){e.preventDefault();void saveTychyPzComment(form);}
});
$('tableArea').addEventListener('input',e=>{
  const form=e.target.closest('[data-pz-comment-form]');
  if(form&&e.target.name==='comment'){
    const draft=tychPzCommentDrafts.get(tychPzCommentKey(form.dataset.pzCommentForm));
    if(draft)draft.text=e.target.value;
  }
});
$('tableArea').addEventListener('change',e=>{
  if(e.target.id==='frVehicleHistorySearch'&&state.view==='vehicles'&&
     state.preview?.key==='vehicles'&&state.frVehicleDetailView==='history'&&state.frVehicleData){
    state.frVehicleHistorySearch=e.target.value;
    state.frCrewMatrixScroll=0;
    drawFrenchVehicleFleet(state.frVehicleData.parts,state.frVehicleData.crews,state.frVehicleData.history);
    return;
  }
  if(e.target.dataset.diff){if(e.target.dataset.diff==='positive')state.positive=e.target.checked;else state.negative=e.target.checked;drawInventories();}
});
$('export').addEventListener('click',()=>{if(isBellevilleTeamSupplyDemo())downloadBellevilleSupplyCsv();else if(isBellevilleStock())openBellevilleModuleExport();else openBovisParisExport();});
document.addEventListener('change',e=>{
  const model=bovisParisExportSelection;
  if(!model||$('modal').classList.contains('hidden'))return;
  if(e.target.id==='bovisExportGroup'){
    model.group=e.target.value;
    model.types=new Set(bovisParisExportTypes(model.group).map(item=>item.key));
    renderBovisParisExportTypes();bovisParisExportResetPreview();
  }else if(e.target.id==='bovisExportStatus'){
    model.status=e.target.value;bovisParisExportResetPreview();
  }else if(e.target.matches('[data-bovis-export-all-types]')){
    model.types=e.target.checked
      ?new Set(bovisParisExportTypes(model.group).map(item=>item.key)):new Set();
    renderBovisParisExportTypes();bovisParisExportResetPreview();
  }else if(e.target.matches('[data-bovis-export-type]')){
    const key=e.target.dataset.bovisExportType;
    if(e.target.checked)model.types.add(key);
    else model.types.delete(key);
    const all=$('bovisExportTypes')?.querySelector('[data-bovis-export-all-types]');
    if(all)all.checked=bovisParisExportTypes(model.group).every(x=>model.types.has(x.key));
    bovisParisExportResetPreview();
  }else if(e.target.matches('[data-bovis-export-field]')){
    const field=e.target.dataset.bovisExportField;
    if(e.target.checked)model.fields.add(field);
    else model.fields.delete(field);
    bovisParisExportResetPreview();
  }
});
$('newPart').addEventListener('click',openOfficeNewPart);
$('officeNewPartForm').addEventListener('submit',saveOfficeNewPart);
$('officeNewPartCancel').addEventListener('click',closeOfficeNewPart);
$('officeNewPartDialog').addEventListener('cancel',event=>{
  if(newPartBusy)event.preventDefault();
});
$('officeNewPartDialog').addEventListener('close',()=>{
  clearNewPartPreview();
  $('officeNewPartForm').reset();
  newPartError('');
});
$('officeNewPartPhoto').addEventListener('change',async()=>{
  clearNewPartPreview();
  const file=$('officeNewPartPhoto').files?.[0];
  if(!file)return;
  try{
    await validatePartPhotoFile(file);
    if($('officeNewPartPhoto').files?.[0]!==file)return;
    newPartPreviewUrl=URL.createObjectURL(file);
    $('officeNewPartPreview').src=newPartPreviewUrl;
    $('officeNewPartPreview').hidden=false;
    newPartError('');
  }catch(error){
    if($('officeNewPartPhoto').files?.[0]!==file)return;
    $('officeNewPartPhoto').value='';
    newPartError(error.message||'Nieprawidłowy plik zdjęcia.');
  }
});
$('modalClose').addEventListener('click',closeModal);
$('docPrintEmail').addEventListener('click',()=>{
  if(!isBellevilleDemoDocuments()||!window.GPBSBellevilleMail?.allowed())return;
  const id=$('docPrintEmail').dataset.documentId,doc=window.GPBSBellevilleDocsDemo?.find(id);
  if(doc&&!doc.test)window.GPBSBellevilleMail.open(doc.direction,id,doc);
});
$('docPrintButton').addEventListener('click',printOfficeDocument);
window.addEventListener('afterprint',clearOfficePrintStyle);
window.addEventListener('afterprint',clearVehicleInventoryPrintStyle);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(!$('docPrintModal').classList.contains('hidden'))closeDocumentPrint();
    else if(!$('photoViewer').classList.contains('hidden'))closePhotoViewer();
    else closeModal();
    return;
  }
  const row=e.target.closest('tr[data-part-row]');
  if(row&&e.target===row&&(e.key==='Enter'||e.key===' ')){
    e.preventDefault();openPart(row.dataset.partRow);
  }
});
let searchTimer=null;
$('search').addEventListener('input',e=>{
  state.search=e.target.value;
  if(isBellevilleDemoDocuments()){
    clearTimeout(searchTimer);if(belDocsLoaded)drawBellevilleDemoDocuments();
  }else if(isBellevilleTeamSupplyDemo()){
    clearTimeout(searchTimer);filterCurrent();
  }else if(state.view==='pz'||state.view==='wz'){
    clearTimeout(searchTimer);searchTimer=setTimeout(()=>render(),280);
  }else filterCurrent();
});
$('sort').addEventListener('click',()=>{state.sortReverse=!state.sortReverse;$('sort').textContent=state.sortReverse?'Nazwa Z–A':'Nazwa A–Z';filterCurrent();});
// Manual synchronization is allowed at most once per minute in this Office session.
// Ordinary navigation and data-saving actions are never throttled.
const OFFICE_SYNC_INTERVAL_MS=60_000;
const OFFICE_MANUAL_SYNC_STAMP_KEY='gpbs-office-manual-sync';
let syncBusy=false;
let lastManualSyncAt=0;
let syncUnlockTimer=null;
function readManualSyncStamp(user){
  if(!user?.id)return 0;
  try{
    const record=JSON.parse(sessionStorage.getItem(OFFICE_MANUAL_SYNC_STAMP_KEY)||'null');
    if(record?.userId===user.id&&Number.isFinite(record.at)&&
       record.at<=Date.now()&&record.at>Date.now()-OFFICE_SYNC_INTERVAL_MS)
      return record.at;
  }catch{}
  return 0;
}
function saveManualSyncStamp(user,at){
  if(!user?.id)return;
  try{
    if(at>0)sessionStorage.setItem(OFFICE_MANUAL_SYNC_STAMP_KEY,
      JSON.stringify({userId:user.id,at}));
    else sessionStorage.removeItem(OFFICE_MANUAL_SYNC_STAMP_KEY);
  }catch{}
}
function updateSyncButtonAvailability(){
  const button=$('refresh');
  if(!button)return;
  if(syncUnlockTimer!==null){clearTimeout(syncUnlockTimer);syncUnlockTimer=null;}
  const remaining=Math.max(0,lastManualSyncAt+OFFICE_SYNC_INTERVAL_MS-Date.now());
  button.disabled=syncBusy||remaining>0;
  if(!syncBusy&&remaining>0){
    syncUnlockTimer=setTimeout(()=>{
      syncUnlockTimer=null;
      updateSyncButtonAvailability();
    },Math.ceil(remaining)+20);
  }
}
async function synchronizeOffice(){
  if(!state.user||syncBusy||!navigator.onLine||
     Date.now()-lastManualSyncAt<OFFICE_SYNC_INTERVAL_MS)return;
  syncBusy=true;
  lastManualSyncAt=Date.now();
  saveManualSyncStamp(state.user,lastManualSyncAt);
  updateSyncButtonAvailability();
  const user=state.user;
  for(const id of ['refresh','homeRefresh']){
    const button=$(id);
    if(button){button.setAttribute('aria-busy','true');}
  }
  try{
    invalidateOfficeReadCache(); // Current view reloads now; others on demand.
    void window.GPBSOfficeStickyNotes?.refresh();
    if(belTestOwner())void refreshOfficeNoteIndex();
    if(isBellevilleCarriers()){
      await loadBellevilleCarriers();
    }else if(['home','plMarketHome','frMarketHome','bovisOverview'].includes(state.view)||
       state.preview?.type==='module'||
       (state.preview?.type==='operation'&&state.view!=='vehicles')){
      // Welcome and not-yet-connected sections: update warehouse navigation,
      // rather than pretending their fictional/empty tables are live stock.
      const data=await api('warehouses');
      if(user!==state.user)return;
      state.warehouses=data.warehouses||[];
      renderMenu();
      if(state.view==='wz'&&state.preview?.type==='operation'&&
         state.preview?.warehouseKey==='belleville')
        await window.GPBSBellevilleLoadingPlans?.refresh?.();
      if(state.view==='home'){
        const status=$('homeSyncError');
        status.classList.remove('is-error');
        status.textContent='Zaktualizowano: '+new Intl.DateTimeFormat('pl-PL',{
          hour:'2-digit',minute:'2-digit'
        }).format(new Date());
      }else{
        if(state.view==='bovisOverview')drawBovisOverview();
        if(state.view==='frMarketHome'){ $('franceHomeStatus').textContent='';await loadFrHomeMovements(); }
      }
    }else if(state.view==='plRoutes'){
      await window.renderPlRoutesList?.();
    }else if(state.view==='labels'&&!isBellevilleLabelsDemo()){
      // The label component keeps the user's pending print queue intact.
      await window.GPBSOfficeLabels?.refresh();
    }else{
      const scroll=$('tableArea');
      const top=scroll.scrollTop,left=scroll.scrollLeft;
      const viewAtStart=state.view,warehouseAtStart=state.warehouse;
      const previewAtStart=state.preview;
      await render();
      if(user===state.user&&state.view===viewAtStart&&
         state.warehouse===warehouseAtStart&&state.preview===previewAtStart){
        scroll.scrollTop=top;
        scroll.scrollLeft=left;
      }
    }
  }catch(ex){
    // A failed manual refresh may be retried immediately.
    lastManualSyncAt=0;
    saveManualSyncStamp(user,0);
    if(user!==state.user)return;
    if(ex.status===401)showLogin('Sesja wygasła. Zaloguj się ponownie.');
    else if(state.view==='home'){
      const status=$('homeSyncError');
      status.classList.add('is-error');
      status.textContent=ex.message||'Nie udało się pobrać danych.';
    }
    else errorBanner(ex.message||'Synchronizacja nie powiodła się.');
  }finally{
    syncBusy=false;
    for(const id of ['refresh','homeRefresh']){
      const button=$(id);
      if(button){button.removeAttribute('aria-busy');}
    }
    updateSyncButtonAvailability();
  }
}
$('refresh').addEventListener('click',()=>synchronizeOffice());
// Warehouse lists remain permanently visible; no expanding menu.
$('mobileMenu').addEventListener('click',()=>$('sidebar').classList.toggle('open'));
$('logout').addEventListener('click',async()=>{
  try{
    await window.GPBSBellevilleMail?.disconnect();
    // Clear long-term office cookie first; failure must not silently report logout.
    const remembered=await fetch('/api/office',{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'forget'})});
    if(!remembered.ok)throw Error('Nie udało się wylogować. Spróbuj ponownie.');
    const worker=await fetch('/api/pl/auth',{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});
    if(!worker.ok)throw Error('Nie udało się wylogować. Spróbuj ponownie.');
    invalidateOfficeReadCache();
    state.user=null;state.rememberWarning='';
    $('rememberMe').checked=false;showLogin();
  }catch(ex){errorBanner(ex.message||'Nie udało się wylogować.');}
});
function updateOfficePinSlots(){
  const input=$('pin'),field=input.closest('.office-pin-field');
  if(!field)return;
  const length=input.value.length;
  field.querySelectorAll('.office-pin-slots span').forEach((slot,i)=>slot.classList.toggle('is-filled',i<length));
  field.classList.add('is-ready');
}
for(const event of ['input','change','focus'])$('pin').addEventListener(event,updateOfficePinSlots);
window.addEventListener('pageshow',updateOfficePinSlots);
updateOfficePinSlots();
$('loginForm').addEventListener('submit',async e=>{
  e.preventDefault();$('loginError').classList.add('hidden');const btn=$('loginButton');btn.disabled=true;
  try{
    const response=await fetch('/api/pl/auth',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'login',pin:$('pin').value})});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok||!payload.ok)throw Error(payload.error||'Nieprawidłowy PIN.');
    if(!['ADMIN','KIEROWNIK','KOORDYNATOR','MAGAZYNIER'].includes(payload.user?.role)||!payload.user?.apps?.office)throw Error('Brak dostępu do panelu biurowego.');
    const rememberWanted=$('rememberMe').checked;
    const rememberResponse=await fetch('/api/office',{
      method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:rememberWanted?'remember':'forget'})
    });
    if(!rememberResponse.ok){
      if(rememberWanted){
        state.rememberWarning='Nie udało się włączyć zapamiętywania na 30 dni. Zalogowano standardowo.';
      }else{
        // Avoid leaving an old persistent cookie from a different office user.
        throw Error('Nie udało się wyczyścić poprzedniego zapamiętanego logowania. Spróbuj ponownie.');
      }
    }else state.rememberWarning='';
    setLoggedIn(await api('warehouses'));
  }catch(ex){showLogin(ex.message||'Nie można się zalogować.');}finally{btn.disabled=false;}
});
// Office PWA install is separate from the warehouse/mobile application.
let officeInstallPrompt=null;
function officeStandalone(){
  return window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
}
function updateOfficeInstallUI(){
  $('officeInstall').classList.toggle('hidden',officeStandalone());
}
function showOfficeInstallHelp(message){
  $('installOfficeHelp').textContent=message;
  $('installOfficeHelp').classList.remove('hidden');
}
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  officeInstallPrompt=event;
  updateOfficeInstallUI();
});
window.addEventListener('appinstalled',()=>{
  officeInstallPrompt=null;
  $('officeInstall').classList.add('hidden');
  $('installOfficeHelp').classList.add('hidden');
});
$('installOffice').addEventListener('click',async()=>{
  if(officeStandalone()){
    updateOfficeInstallUI();
    return;
  }
  if(officeInstallPrompt){
    const prompt=officeInstallPrompt;
    officeInstallPrompt=null;
    try{
      await prompt.prompt();
      const choice=await prompt.userChoice;
      if(choice?.outcome==='accepted'){
        $('installOfficeHelp').classList.add('hidden');
        return;
      }
      showOfficeInstallHelp('Instalacja została anulowana. Możesz spróbować ponownie z menu przeglądarki.');
    }catch{
      showOfficeInstallHelp('Przeglądarka nie uruchomiła instalacji. Spróbuj z jej menu aplikacji.');
    }
    return;
  }
  const ua=navigator.userAgent;
  if(/Edg\//.test(ua)){
    showOfficeInstallHelp('W Microsoft Edge otwórz menu ⋯ → Więcej narzędzi → Aplikacje → Zainstaluj tę witrynę jako aplikację. Jeśli opcji nie ma, może być zablokowana przez firmę.');
  }else if(/Firefox\//.test(ua)){
    showOfficeInstallHelp('W Firefoksie na Windowsie kliknij ikonę aplikacji przy pasku adresu, aby przypiąć stronę jako aplikację. Utworzy się też skrót w menu Start.');
  }else if(/Chrome\//.test(ua)||/Chromium\//.test(ua)){
    showOfficeInstallHelp('W Chrome otwórz menu ⋮ i wybierz „Zainstaluj stronę jako aplikację” (nazwa opcji może się różnić).');
  }else{
    showOfficeInstallHelp('W menu przeglądarki wybierz instalację strony jako aplikacji lub dodanie skrótu. Opcja zależy od przeglądarki.');
  }
});
updateOfficeInstallUI();
(async()=>{try{setLoggedIn(await api('warehouses'));}catch{showLogin();}})();

})();
