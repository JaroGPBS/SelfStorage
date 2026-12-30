// Read-only PL routes balance. No D1 stock writes or inferred warehouse quantities.
import {tychIssueType} from './pl-wz.js';
import {normalizeRoutePart} from './pl-route-parts.js';

const nonnegativeInt=value=>{
  if(value===null||value===undefined||value==='')return null;
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>=0?n:null;
};
const normalizedName=item=>String(item.catalogName||item.partName||item.partCode||'')
  .trim().replace(/\s+/g,' ');

// Week begins on Monday. Comparisons operate on ISO YYYY-MM-DD strings.
export function routeBalanceWeek(today){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(today||'')))
    throw Error('Nieprawidłowa data bilansu.');
  const day=new Date(today+'T00:00:00Z');
  if(Number.isNaN(day.valueOf())||day.toISOString().slice(0,10)!==today)
    throw Error('Nieprawidłowa data bilansu.');
  const monday=new Date(day);
  monday.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);
  const sunday=new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate()-1);
  const thursday=new Date(monday);
  thursday.setUTCDate(monday.getUTCDate()+3);
  const jan4=new Date(Date.UTC(thursday.getUTCFullYear(),0,4));
  const firstMonday=new Date(jan4);
  firstMonday.setUTCDate(jan4.getUTCDate()-(jan4.getUTCDay()+6)%7);
  const week=1+Math.floor((monday.getTime()-firstMonday.getTime())/(7*86400000));
  return {weekStart:monday.toISOString().slice(0,10),
    closedThrough:sunday.toISOString().slice(0,10),week,year:thursday.getUTCFullYear()};
}

// Route quantities are allocated once: used, returned to InPost, received
// in Tychy (up to declared return), or still unresolved / with the crew.
export function groupRouteBalanceParts(rows=[],today,warehouseParts=[],vehicleReceipts=[],stockAccess=true,report=null,checkCrew=null,history=null){
  const weekInfo=routeBalanceWeek(today);
  const parts=new Map(),byCode=new Map(),byId=new Map(),vehicleCrews=new Map(),vehicleEvents=new Map();
  const timestamp=value=>{const s=String(value||'').trim();return s?Date.parse(s.includes('T')?s:s.replace(' ','T')+'Z'):NaN;};
  const eventKey=(crew,partId)=>JSON.stringify([crew,partId]);
  const addEvent=(crew,partId,event)=>{const k=eventKey(crew,partId);if(!vehicleEvents.has(k))vehicleEvents.set(k,[]);vehicleEvents.get(k).push(event);};
  for(const w of warehouseParts){
    const code=String(w.mg||'').trim().toUpperCase();
    byId.set(w.id,w);
    if(/^MG-\d{3}-\d{3}$/.test(code)){
      if(!byCode.has(code))byCode.set(code,[]);
      byCode.get(code).push(w);
    }
  }
  function entry(key,name,mg,w=null,catalogPartId=''){
    if(!parts.has(key))parts.set(key,{...(stockAccess?{reportKey:key}:{}),partId:w?.id||null,catalogPartId,mg,name,
      issued:0,deliveries:Number(w?.deliveries||0),used:0,returnedInpost:0,
      returnedTychy:0,inRoute:0,onVehicles:0,issuedTychy:Number(w?.issues||0),
      pzExcess:0,issuedToCrews:0,unassignedWz:0,returnedInpostWz:0,
      opening:Number(w?.opening||0),warehouse:w&&stockAccess?Number(w.stockOk||0)+Number(w.stockNok||0):null,
      stockOk:w&&stockAccess?Number(w.stockOk||0):null,stockNok:w&&stockAccess?Number(w.stockNok||0):null,
      historicalUnsettled:0,unconfirmed:0});
    return parts.get(key);
  }
  let firstDocumentDate=null,currentWeekIssued=0,unsettledHistoricalUnits=0,unsettledHistorical=0;
  for(const row of rows){
    const date=String(row.routeDate||''),planned=nonnegativeInt(row.quantity),name=normalizedName(row);
    if(!name||planned===null||!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
    // This is a live snapshot. Count saved receipts immediately, never the future allocation.
    const confirmed=nonnegativeInt(row.verifiedQuantity??row.confirmedQuantity);
    const issued=confirmed??nonnegativeInt(row.picked)??0;
    if(date>today&&issued===0)continue;
    const code=String(row.catalogCode||row.partCode||'').trim().toUpperCase();
    const matches=byCode.get(code)||[];
    const receivedPart=row.receiptPartId?byId.get(row.receiptPartId):null;
    const w=receivedPart?(matches.length===1&&matches[0].id!==receivedPart.id?null:receivedPart):matches.length===1?matches[0]:null;
    const mg=w?String(w.mg||''):/^MG-\d{3}-\d{3}$/.test(code)?code:'';
    const key=w?'warehouse:'+w.id:'route:'+(row.catalogPartId||mg||normalizeRoutePart(name));
    const p=entry(key,row.catalogName||name,mg,w,row.catalogPartId||'');
    if(!firstDocumentDate||date<firstDocumentDate)firstDocumentDate=date;
    p.issued+=issued;
    if(confirmed===null)p.unconfirmed+=Math.max(0,planned-(row.plannedPicked||0));
    if(date>=weekInfo.weekStart)currentWeekIssued+=issued;
    const returned=nonnegativeInt(row.returnedQuantity);
    const crew=String(row.crewSymbol||'').trim().toUpperCase()||'Nieprzypisana';
    if(!vehicleCrews.has(crew))vehicleCrews.set(crew,new Map());
    let used=nonnegativeInt(row.usedAtStops)??0,inpost=0,tych=0,onVehicle=0;
    if(row.routeStatus==='COMPLETED'&&confirmed!==null&&returned!==null&&returned<=issued){
      used=issued-returned;
      const location=String(row.returnLocation||'').trim().toLowerCase();
      const approvedLocation=String(row.approvedReturnLocation||'').trim().toLowerCase();
      const approved=nonnegativeInt(row.approvedReturnQuantity)??0;
      if(location.includes('tychy'))tych=Math.min(returned,approved);
      else if(location.includes('inpost')&&location===approvedLocation)inpost=Math.min(returned,approved);
      else if(/samoch[oó]d|aucie|auto|pojazd/.test(location))onVehicle=returned;
    }
    const pending=issued-used-inpost-tych-onVehicle;
    if(report?.key===key){
      const awaitingInpost=String(row.returnLocation||'').trim().toLowerCase().includes('inpost')?Math.max(0,(returned||0)-inpost):0;
      report.routes.push({routeId:row.routeId,position:row.position,date,route:row.routeNumber,crew,
        issued,used,inpost,awaitingInpost,tych,onVehicle,pending,locations:row.locations||[]});
    }
    p.used+=used;p.returnedInpost+=inpost;p.returnedTychy+=tych;p.inRoute+=pending;p.onVehicles+=onVehicle;
    if(onVehicle>0){
      const crewParts=vehicleCrews.get(crew);
      const item=crewParts.get(key)||{partId:p.partId,catalogPartId:p.catalogPartId,mg:p.mg,name:p.name,quantity:0};
      item.quantity+=onVehicle;crewParts.set(key,item);
      // An unknown completion time or ambiguous part cannot settle a later PZ automatically.
      const at=timestamp(row.completedAt);
      if(p.partId&&Number.isFinite(at))addEvent(crew,p.partId,{at,credit:onVehicle,p,item});
    }
    if(date<weekInfo.weekStart&&pending>0){p.historicalUnsettled+=pending;unsettledHistorical++;unsettledHistoricalUnits+=pending;}
  }
  // Reconstruct from immutable session IDs, not counters: each committed PZ line
  // can consume only earlier credits from the same exact crew and warehouse part.
  const seenReceipts=new Set(),outsideNok=new Map();
  for(const receipt of vehicleReceipts){
    const crew=String(receipt.crewSymbol||'').trim().toUpperCase(),partId=String(receipt.partId||'');
    const at=timestamp(receipt.receivedAt),amount=nonnegativeInt(receipt.quantity);
    const issue=receipt.direction==='WZ';
    const key=JSON.stringify([receipt.sessionId,partId,receipt.direction||'PZ']);
    if(!partId||!receipt.sessionId||!amount||seenReceipts.has(key))continue;
    seenReceipts.add(key);
    if(issue){
      const w=byId.get(partId);
      if(!stockAccess||!w)continue;
      const k='warehouse:'+partId;
      const p=entry(k,w.name,String(w.mg||''),w);
      const type=tychIssueType(receipt.counterparty,crew);
      const nok=Math.min(amount,nonnegativeInt(receipt.nokQty)??0);
      if(history?.partId===partId){
        const delta=type==='INPOST'?nok:receipt.pending||type==='CREW'?0:nok-amount;
        history.record(receipt,delta);
      }
      if(nok&&type!=='INPOST'&&(receipt.pending||type==='CREW')){
        outsideNok.set(p,(outsideNok.get(p)||0)+nok);
      }
      if(type==='INPOST'){
        p.returnedInpostWz+=amount;
        p.returnedInpost+=amount;
      }else if(receipt.pending){
        p.unassignedWz+=amount;
      }else if(type==='CREW'){
        p.issuedToCrews+=amount;
        p.onVehicles+=amount;
        if(!vehicleCrews.has(crew))vehicleCrews.set(crew,new Map());
        const crewParts=vehicleCrews.get(crew);
        const item=crewParts.get(k)||{partId,catalogPartId:p.catalogPartId,mg:p.mg,name:p.name,quantity:0};
        item.quantity+=amount;
        crewParts.set(k,item);
        if(Number.isFinite(at))addEvent(crew,partId,{at,credit:amount,nok,p,item});
      }
      continue;
    }
    if((!crew&&!receipt.pending)||!Number.isFinite(at))continue;
    const w=byId.get(partId);
    if(!w)continue;
    const target=entry('warehouse:'+partId,w.name,String(w.mg||''),w);
    if(receipt.direction==='USE'){
      addEvent(crew,partId,{at,debit:amount,usage:true,target,receipt});
      target.used+=amount;
      target.usedFromVehicle=(target.usedFromVehicle||0)+amount;
      if(report?.key==='warehouse:'+partId)report.routes.push({
        routeId:receipt.routeId,date:receipt.routeDate,route:receipt.routeNumber,crew,
        issued:0,used:amount,inpost:0,awaitingInpost:0,tych:0,onVehicle:0,pending:0,
        locations:[{code:receipt.locationCode+' · z auta',quantity:amount}]
      });
      continue;
    }
    if(stockAccess)target.deliveries-=amount;
    addEvent(crew,partId,{at,debit:amount,target,receipt,w});
  }
  const availableByPart=new Map();
  for(const [key,events] of vehicleEvents){
    // Equal timestamps are conservatively ordered receipt first; a later report
    // must not be used to settle an earlier receipt.
    const order=e=>e.usage?2:e.debit?0:1;
    events.sort((a,b)=>a.at-b.at||order(a)-order(b));
    let available=0,availableNok=0,p=null,item=null;
    for(const event of events){
      if(event.credit){available+=event.credit;availableNok+=event.nok||0;p=event.p;item=event.item;continue;}

      const settled=Math.min(available,event.debit);
      let takenNok=0;
      if(settled){
        // Match the PZ condition first. Usage draws OK first. A part can
        // change condition after issue, so honor the total settled above.
        if(availableNok){
          const requestedNok=Math.min(settled,nonnegativeInt(event.receipt?.nokQty)??0);
          takenNok=Math.min(availableNok,Math.max(requestedNok,settled-(available-availableNok)));
          availableNok-=takenNok;
          outsideNok.set(p,outsideNok.get(p)-takenNok);
        }
        available-=settled;item.quantity-=settled;p.onVehicles-=settled;if(!event.usage)p.returnedTychy+=settled;
      }
      const excess=event.debit-settled;
      if(history&&event.target.partId===history.partId){
        // Warehouse NOK receipts are deducted separately, including direct PZ.
        // Before the opening count, only NOK excess survived the OK reset.
        const {receipt,w}=event;
        const absorbed=!event.usage&&w.initialCount!=null&&
          timestamp(receipt.committedAt||receipt.receivedAt)<=timestamp(w.countedAt);
        history.record(receipt,takenNok+(absorbed?Math.min(excess,Number(receipt.nokQty||0)):excess));
      }
      if(event.usage){
        if(excess)event.target.vehicleShortfall=(event.target.vehicleShortfall||0)+excess;
        continue;
      }
      if(excess&&stockAccess){
        const {target,receipt,w}=event;
        target.pzExcess+=excess;
        // A first physical count already absorbed older OK discrepancies.
        if(w.initialCount!=null){
          const after=timestamp(receipt.committedAt||receipt.receivedAt)>timestamp(w.countedAt);
          target.afterCountExcess=(target.afterCountExcess||0)+(after?excess:Math.min(excess,Number(receipt.nokQty||0)));
        }
        if(report?.key===target.reportKey)report.documents.push({date:receipt.receivedAt,direction:'PZ',
          id:receipt.sessionId,crew:receipt.crewSymbol||receipt.pendingSymbol,label:'Nadwyżka PZ do wyjaśnienia',quantity:excess});
      }
    }
    if(checkCrew){
      const [symbol,id]=JSON.parse(key);
      if(symbol===checkCrew)availableByPart.set(id,available);
    }
  }
  if(checkCrew)return availableByPart;
  // Also show parts which entered the warehouse without any route.
  for(const w of warehouseParts){
    if(![w.deliveries,w.issues,w.opening,w.countedParts,w.stockOk,w.stockNok].some(v=>Number(v)!==0&&v!=null))continue;
    entry('warehouse:'+w.id,w.name,String(w.mg||''),w);
  }
  const items=[...parts.values()].map(p=>{
    // Classified WZ already appears in vehicle stock or returns. Only the
    // unclassified remainder needs a separate warehouse deduction.
    const unclassifiedWz=p.issuedTychy-p.issuedToCrews-p.unassignedWz-p.returnedInpostWz;
    const w=byId.get(p.partId);
    const initialCount=w?.initialCount??null;
    const expected=initialCount!=null?initialCount+w.afterCount-(p.afterCountExcess||0):p.opening+p.issued+p.deliveries-p.used-p.returnedInpost-p.inRoute-p.onVehicles-p.unassignedWz-unclassifiedWz;
    // Route and delivery totals span the full history. Remove the net OK
    // movements already included in the opening count, except unexplained
    // PZ excess, which was never included in deliveries in the first place.
    const beforeCountNet=initialCount==null?0:Number(w.beforeCountNet||0)-p.pzExcess+(p.afterCountExcess||0);
    const companyStock=p.warehouse==null?null:
      (initialCount??p.opening)+p.issued+p.deliveries-p.used-p.returnedInpost-beforeCountNet;
    // Direct receipts in Tychy already belong to deliveries, regardless of supplier.
    const receivedInpost=stockAccess?p.issued:null;
    // Pending issues are already outside Tychy but not yet in onVehicles.
    const companyOk=p.stockOk==null?null:p.stockOk+p.inRoute+p.onVehicles+p.unassignedWz-(outsideNok.get(p)||0);
    return {...p,companyOk,initialCount,...(stockAccess?{beforeCountNet}:{}),companyStock,receivedInpost,unclassifiedWz,...(!stockAccess?{partId:null}:{}),expected,difference:companyOk==null?null:companyOk-companyStock};
  }).sort((a,b)=>a.name.localeCompare(b.name,'pl-PL',{sensitivity:'base'})||a.mg.localeCompare(b.mg,'pl-PL'));
  const crews=[...vehicleCrews].map(([crewSymbol,crewParts])=>({crewSymbol,parts:[...crewParts.values()].filter(p=>p.quantity>0).map(p=>stockAccess?p:{...p,partId:null}).sort((a,b)=>a.name.localeCompare(b.name,'pl-PL',{sensitivity:'base'})||a.mg.localeCompare(b.mg,'pl-PL'))})).sort((a,b)=>a.crewSymbol.localeCompare(b.crewSymbol,'pl-PL',{numeric:true}));
  return {parts:items,vehicleCrews:crews,period:{...weekInfo,asOf:today,firstDocumentDate,currentWeekIssued,unsettledHistorical,unsettledHistoricalUnits}};
}
