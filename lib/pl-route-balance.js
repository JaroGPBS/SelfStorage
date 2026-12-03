// Read-only PL routes balance. No D1 stock writes or inferred warehouse quantities.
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
export function groupRouteBalanceParts(rows=[],today,warehouseParts=[]){
  const weekInfo=routeBalanceWeek(today);
  const parts=new Map(),byCode=new Map(),byId=new Map(),vehicleCrews=new Map();
  for(const w of warehouseParts){
    const code=String(w.mg||'').trim().toUpperCase();
    byId.set(w.id,w);
    if(/^MG-\d{3}-\d{3}$/.test(code)){
      if(!byCode.has(code))byCode.set(code,[]);
      byCode.get(code).push(w);
    }
  }
  function entry(key,name,mg,w=null,catalogPartId=''){
    if(!parts.has(key))parts.set(key,{partId:w?.id||null,catalogPartId,mg,name,
      issued:0,deliveries:Number(w?.deliveries||0),used:0,returnedInpost:0,
      returnedTychy:0,inRoute:0,onVehicles:0,issuedTychy:Number(w?.issues||0),
      opening:Number(w?.opening||0),warehouse:w?Number(w.stockOk||0)+Number(w.stockNok||0):null,
      stockOk:w?Number(w.stockOk||0):null,stockNok:w?Number(w.stockNok||0):null,
      historicalUnsettled:0,unconfirmed:0});
    return parts.get(key);
  }
  let firstDocumentDate=null,currentWeekIssued=0,unsettledHistoricalUnits=0,unsettledHistorical=0;
  for(const row of rows){
    const date=String(row.routeDate||''),planned=nonnegativeInt(row.quantity),name=normalizedName(row);
    if(!name||planned===null||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today)continue;
    const code=String(row.catalogCode||row.partCode||'').trim().toUpperCase();
    const matches=byCode.get(code)||[];
    const receivedPart=row.receiptPartId?byId.get(row.receiptPartId):null;
    const w=receivedPart?(matches.length===1&&matches[0].id!==receivedPart.id?null:receivedPart):matches.length===1?matches[0]:null;
    const mg=w?String(w.mg||''):/^MG-\d{3}-\d{3}$/.test(code)?code:'';
    const key=w?'warehouse:'+w.id:'route:'+(row.catalogPartId||mg||normalizeRoutePart(name));
    const p=entry(key,row.catalogName||name,mg,w,row.catalogPartId||'');
    if(!firstDocumentDate||date<firstDocumentDate)firstDocumentDate=date;
    const confirmed=nonnegativeInt(row.verifiedQuantity??row.confirmedQuantity);
    const issued=confirmed??planned;
    p.issued+=issued;
    if(confirmed===null)p.unconfirmed+=issued;
    if(date>=weekInfo.weekStart)currentWeekIssued+=issued;
    const returned=nonnegativeInt(row.returnedQuantity);
    const crew=String(row.crewSymbol||'').trim().toUpperCase()||'Nieprzypisana';
    if(!vehicleCrews.has(crew))vehicleCrews.set(crew,new Map());
    let used=0,inpost=0,tych=0,onVehicle=0;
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
    p.used+=used;p.returnedInpost+=inpost;p.returnedTychy+=tych;p.inRoute+=pending;p.onVehicles+=onVehicle;
    if(onVehicle>0){
      const crewParts=vehicleCrews.get(crew);
      const item=crewParts.get(key)||{partId:p.partId,catalogPartId:p.catalogPartId,mg:p.mg,name:p.name,quantity:0};
      item.quantity+=onVehicle;crewParts.set(key,item);
    }
    if(date<weekInfo.weekStart&&pending>0){p.historicalUnsettled+=pending;unsettledHistorical++;unsettledHistoricalUnits+=pending;}
  }
  // Also show parts which entered the warehouse without any route.
  for(const w of warehouseParts){
    if(![w.deliveries,w.issues,w.opening,w.stockOk,w.stockNok].some(v=>Number(v)!==0&&v!=null))continue;
    entry('warehouse:'+w.id,w.name,String(w.mg||''),w);
  }
  const items=[...parts.values()].map(p=>{
    const expected=p.opening+p.issued+p.deliveries-p.used-p.returnedInpost-p.inRoute-p.onVehicles-p.issuedTychy;
    return {...p,expected,difference:p.warehouse===null?null:p.warehouse-expected};
  }).sort((a,b)=>a.name.localeCompare(b.name,'pl-PL',{sensitivity:'base'})||a.mg.localeCompare(b.mg,'pl-PL'));
  const crews=[...vehicleCrews].map(([crewSymbol,crewParts])=>({crewSymbol,parts:[...crewParts.values()].sort((a,b)=>a.name.localeCompare(b.name,'pl-PL',{sensitivity:'base'})||a.mg.localeCompare(b.mg,'pl-PL'))})).sort((a,b)=>a.crewSymbol.localeCompare(b.crewSymbol,'pl-PL',{numeric:true}));
  return {parts:items,vehicleCrews:crews,period:{...weekInfo,asOf:today,firstDocumentDate,currentWeekIssued,unsettledHistorical,unsettledHistoricalUnits}};
}
