// Shared read-only calculation used by Office and the optional monthly snapshot worker.
import {routePartsLineColumnExists,routePartsTableExists} from './pl-route-parts.js';
import {readLocationUsage} from './pl-route-crew.js';
import {tychIssueType} from './pl-wz.js';
import {groupRouteBalanceParts} from './pl-route-balance.js';
import {isTychySql,hasTychyReceipts,tychReceiptTotalSql} from './pl-route-returns.js';
const tableExists=async(db,name)=>Boolean(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(name).first());
async function warehousePartsQuery(db,hasReceipts,stockAccess){
  const hasIndexes=await tableExists(db,'pl_part_index_migrations');
  if(!stockAccess)return db.prepare('SELECT p.id,p.name,'+(hasIndexes?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+' AS mg FROM parts p '+(hasIndexes?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id':''));
  const hasStock=await tableExists(db,'warehouse_stock');
  const hasNok=await tableExists(db,'pl_nok_stock');
  const sessions=await tableExists(db,'pl_warehouse_sessions');
  const okLines=sessions&&await tableExists(db,'pl_warehouse_session_lines');
  const nokLines=sessions&&await tableExists(db,'pl_nok_session_lines');
  const hasInventory=await tableExists(db,'pl_warehouse_inventory_changes')&&await tableExists(db,'pl_warehouse_inventories');
  const sources=[okLines?'SELECT session_id,part_id,direction,quantity,0 AS nok FROM pl_warehouse_session_lines':null,
    nokLines?'SELECT session_id,part_id,direction,quantity,1 AS nok FROM pl_nok_session_lines':null].filter(Boolean);
  const ctes=[];
  // The first committed count establishes the baseline for each counted OK
  // part. Earlier stock movements are already in it. NOK has its own ledger.
  if(hasInventory)ctes.push(`opening AS (
    SELECT part_id,quantity_after AS quantity,committed_at,counts FROM (
      SELECT c.part_id,c.quantity_after,i.committed_at,
        LEAD(1,1,0) OVER(PARTITION BY c.part_id ORDER BY i.committed_at,i.id) AS counts,
        ROW_NUMBER() OVER(PARTITION BY c.part_id ORDER BY i.committed_at,i.id) AS seq
      FROM pl_warehouse_inventory_changes c JOIN pl_warehouse_inventories i ON i.id=c.inventory_id
      WHERE c.warehouse_id='PL-TYCHY' AND i.status='COMMITTED'
    ) WHERE seq=1)`);
  const delivery="l.direction='PZ' "+
    (hasReceipts?"AND NOT EXISTS(SELECT 1 FROM pl_route_tychy_receipts tr WHERE tr.session_id=s.id) ":"");
  if(sources.length)ctes.push("movements AS (SELECT l.part_id, SUM(CASE WHEN "+delivery+
    "THEN l.quantity ELSE 0 END) AS deliveries,SUM(CASE WHEN l.direction='WZ' THEN l.quantity ELSE 0 END) AS issues "+
    (hasInventory?",SUM(CASE WHEN l.nok=1 OR julianday(s.committed_at)>julianday(base.committed_at) THEN CASE WHEN l.direction='PZ' THEN l.quantity ELSE -l.quantity END ELSE 0 END) AS afterCount ":"")+
    (hasInventory?",SUM(CASE WHEN l.nok=0 AND julianday(s.committed_at)<=julianday(base.committed_at) THEN CASE WHEN l.direction='PZ' THEN l.quantity ELSE -l.quantity END ELSE 0 END) AS beforeCountNet ":"")+
    "FROM ("+sources.join(' UNION ALL ')+") l JOIN pl_warehouse_sessions s ON s.id=l.session_id "+
    (hasInventory?"LEFT JOIN opening base ON base.part_id=l.part_id ":"")+
    "WHERE s.warehouse_id='PL-TYCHY' GROUP BY l.part_id)");
  const query=(ctes.length?'WITH '+ctes.join(',')+' ':'')+
    'SELECT p.id,p.name,'+(hasIndexes?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+' AS mg,'+
    (hasStock?'COALESCE(s.quantity,0)':'0')+' AS stockOk,'+(hasNok?'COALESCE(n.quantity,0)':'0')+' AS stockNok,'+
    (sources.length?'COALESCE(m.deliveries,0) AS deliveries,COALESCE(m.issues,0) AS issues':'0 AS deliveries,0 AS issues')+
    ','+(hasInventory?'o.counts':'0')+' AS countedParts'+
    ','+(hasInventory?'o.quantity':'NULL')+' AS initialCount,'+
    (hasInventory?'o.committed_at':'NULL')+' AS countedAt,'+
    (hasInventory&&sources.length?'COALESCE(m.afterCount,0)':'0')+' AS afterCount,'+
    (hasInventory&&sources.length?'COALESCE(m.beforeCountNet,0)':'0')+' AS beforeCountNet,'+
    (hasInventory?'COALESCE(o.quantity,0)':'0')+' AS opening FROM parts p '+
    (hasIndexes?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
    (hasStock?"LEFT JOIN warehouse_stock s ON s.part_id=p.id AND s.warehouse_id='PL-TYCHY' ":'')+
    (hasNok?"LEFT JOIN pl_nok_stock n ON n.part_id=p.id AND n.warehouse_id='PL-TYCHY' ":'')+
    (sources.length?'LEFT JOIN movements m ON m.part_id=p.id ':'')+
    (hasInventory?'LEFT JOIN opening o ON o.part_id=p.id ':'');
  return db.prepare(query);
}


async function vehicleMovementQuery(db,hasReceipts,stockAccess,reportPart,check){
  if(!await tableExists(db,'pl_warehouse_sessions'))return null;
  const cols=(await db.prepare('PRAGMA table_info(pl_warehouse_sessions)').all()).results||[];
  const marker=cols.some(c=>c.name==='route_vehicle_return')?'s.route_vehicle_return':'NULL';
  const sources=[];
  for(const table of ['pl_warehouse_session_lines','pl_nok_session_lines']){
    if(await tableExists(db,table))sources.push('SELECT session_id,part_id,quantity,direction,'+(table==='pl_nok_session_lines'?'quantity':'0')+' AS nokQty FROM '+table);
  }
  if(!sources.length)return null;
  const pz="(l.direction='PZ' AND "+marker+" IS NOT NULL "+
    (hasReceipts?"AND NOT EXISTS(SELECT 1 FROM pl_route_tychy_receipts tr WHERE tr.session_id=s.id)":"")+")";
  const directPz=reportPart?" OR (l.direction='PZ' AND l.part_id=? AND (upper(trim(s.counterparty))='INPOST' OR upper(trim(s.counterparty)) GLOB 'INPOST[ /]*') "+
    (hasReceipts?"AND NOT EXISTS(SELECT 1 FROM pl_route_tychy_receipts tr WHERE tr.session_id=s.id)":"")+")":"";
  const statement=db.prepare("SELECT s.id AS sessionId,l.direction,s.counterparty,s.committed_at AS committedAt,SUM(l.nokQty) AS nokQty,json_extract("+marker+",'$.symbol') AS crewSymbol,"+
    "COALESCE(json_extract("+marker+",'$.pendingSymbol'),json_extract("+marker+",'$.pendingPz')) AS pendingSymbol,json_extract("+marker+",'$.confirmedSymbol') AS confirmedSymbol,"+
    "COALESCE(json_extract("+marker+",'$.at'),s.committed_at) AS receivedAt,l.part_id AS partId,SUM(l.quantity) AS quantity "+
    "FROM pl_warehouse_sessions s JOIN ("+sources.join(' UNION ALL ')+") l ON l.session_id=s.id "+
    "WHERE s.warehouse_id='PL-TYCHY' AND ("+pz+directPz+(stockAccess?" OR l.direction='WZ'":"")+") "+
    (check?"AND json_extract("+marker+",'$.symbol')=? "+(check.ids?"AND l.part_id IN (SELECT value FROM json_each(?)) ":""):"")+
    "GROUP BY s.id,l.direction,l.part_id");
  if(check)return statement.bind(check.symbol,...(check.ids?[JSON.stringify(check.ids)]:[]));
  return reportPart?statement.bind(reportPart):statement;
}

// The same guard is read in the inventory snapshot and checked inside the
// write. A concurrent pickup, correction, vehicle use or PZ invalidates it.
async function vehicleGuard(db,symbol){
  const cols=(await db.prepare('PRAGMA table_info(pl_warehouse_sessions)').all()).results||[];
  const marker=cols.some(c=>c.name==='route_vehicle_return');
  const sql="(SELECT COALESCE(SUM(edit_revision+1),0) FROM pl_routes WHERE UPPER(TRIM(crew_symbol))=?)"+
    (marker?"||':'||(SELECT COUNT(*) FROM pl_warehouse_sessions WHERE warehouse_id='PL-TYCHY' AND json_extract(route_vehicle_return,'$.symbol')=?)":
      cols.length?"||':'||(SELECT COUNT(*) FROM pl_warehouse_sessions WHERE warehouse_id='PL-TYCHY')":"||':0'");
  return {sql,args:marker?[symbol,symbol]:[symbol]};
}

export async function readCrewVehicle(db,symbol,ids=null){
  if(!await tableExists(db,'parts'))return {parts:[]};
  const check={symbol,ids,snapshot:true};
  return readCurrentRouteBalance(db,new Date().toISOString().slice(0,10),true,'','',check);
}

// Read only the extra evidence for one index, in the same snapshot as its balance.
// Ordinary pickups, consumption and transfers affect both sides equally.
async function differenceQuery(db,id){
  const queries=[];
  if(await tableExists(db,'pl_nok_session_lines')&&await tableExists(db,'pl_warehouse_sessions')){
    queries.push(`SELECT s.id,s.committed_at AS stamp,'PZ' AS kind,-SUM(l.quantity) AS delta
      FROM pl_nok_session_lines l JOIN pl_warehouse_sessions s ON s.id=l.session_id
      WHERE l.part_id=? AND s.warehouse_id='PL-TYCHY' AND l.direction='PZ' GROUP BY s.id`);
  }
  if(await tableExists(db,'pl_warehouse_inventory_changes')&&await tableExists(db,'pl_warehouse_inventories')){
    queries.push(`SELECT id,stamp,'INV' AS kind,delta FROM (
      SELECT i.id,i.committed_at AS stamp,c.quantity_after-c.quantity_before AS delta,
        ROW_NUMBER() OVER(ORDER BY i.committed_at,i.id) AS seq
      FROM pl_warehouse_inventory_changes c JOIN pl_warehouse_inventories i ON i.id=c.inventory_id
      WHERE c.part_id=? AND c.warehouse_id='PL-TYCHY' AND i.status='COMMITTED'
    ) WHERE seq>1`);
  }
  return queries.length?db.prepare(queries.join(' UNION ALL ')).bind(...queries.map(()=>id)):null;
}

function differenceLog(partId){
  const operations=new Map();
  let missing=false;
  function add({id,stamp,kind,delta,label}){
    if(delta===0)return;
    const time=Date.parse(String(stamp).includes('T')?stamp:String(stamp).replace(' ','T')+'Z');
    if(!Number.isFinite(time)||!Number.isSafeInteger(delta)){missing=true;return;}
    const key=JSON.stringify([kind,id]);
    const prior=operations.get(key);
    operations.set(key,{id,kind,time,label,delta:(prior?.delta||0)+delta});
  }
  return {partId,
    record(m,delta){
      add({id:m.sessionId,stamp:m.committedAt||m.receivedAt,kind:m.direction,delta,
        label:m.direction==='USE'?'Trasa '+m.routeNumber+' · '+m.locationCode:undefined});
    },
    finish(part,rows){
      if(!part||part.difference==null)return null;
      rows.forEach(add);
      const events=[...operations.values()].filter(e=>e.delta).sort((a,b)=>a.time-b.time||String(a.id).localeCompare(String(b.id)));
      let total=0,since=null;
      // Timestamps can coincide (including PZ and WZ saved together).
      // Never infer an intermediate balance from the order of document IDs.
      for(let i=0;i<events.length;i++){
        const event=events[i];
        total+=event.delta;
        if(events[i+1]?.time===event.time)continue;
        if(!total)since=null;
        else if(since===null)since=event.time;
        event.balance=total;
      }
      const complete=!missing&&total===part.difference;
      if(!complete)for(const e of events)delete e.balance;
      return {difference:part.difference,complete,since:complete?since:null,events};
    }
  };
}

export async function readCurrentRouteBalance(db,today,stockAccess=true,tracePartId='',reportKey='',check=null,historyId=''){
    const history=stockAccess&&historyId?differenceLog(historyId):null;
    const evidence=history?await differenceQuery(db,historyId):null;
    const report=stockAccess&&reportKey?{key:reportKey,routes:[],documents:[]}:null;
    const reportPart=report?.key.startsWith('warehouse:')?report.key.slice(10):'';
    async function summarize(rows,warehouseParts,movements,hasReports,evidenceRows){
      for(const m of movements){
        if(!m.pendingSymbol)continue;
        m.counterparty=m.confirmedSymbol||m.pendingSymbol;
        m.pending=!m.crewSymbol;
      }
      if(check){
        const available=groupRouteBalanceParts(rows,today,warehouseParts,movements,true,null,check.symbol);
        if(!check.snapshot)return available;
        const parts=warehouseParts.filter(w=>available.get(w.id)>0).map(w=>({
          partId:w.id,name:w.name,mg:w.mg,quantity:available.get(w.id)
        })).sort((a,b)=>a.name.localeCompare(b.name,'pl-PL'));
        return {parts,guard:check.guard};
      }
      const result=groupRouteBalanceParts(rows,today,warehouseParts,movements,stockAccess,report,null,history);
      if(history)return history.finish(result.parts.find(p=>p.partId===historyId),evidenceRows||[]);
      result.differenceScope='companyOk';
      if(!report)return {...result,stockAccess};
      const part=result.parts.find(p=>p.reportKey===reportKey);
      if(!part)return null;
      const ids=[...new Set(report.routes.filter(r=>r.used&&!r.locations.length).map(r=>r.routeId))];
      const saved=new Map();
      if(hasReports&&ids.length){
        // Fetch only matching route reports, in one query regardless of stops.
        const items=await db.prepare('SELECT route_id,details_json FROM pl_route_reports WHERE route_id IN (SELECT value FROM json_each(?))')
          .bind(JSON.stringify(ids)).all();
        for(const row of items.results||[])saved.set(row.route_id,readLocationUsage(row.details_json)||[]);
      }
      for(const row of report.routes){
        if(!row.locations.length)for(const g of saved.get(row.routeId)||[]){
          const q=g.parts.find(item=>item.linePosition===row.position)?.quantity;
          if(q)row.locations.push({code:g.locationCode||'Lokalizacja '+g.position,quantity:q});
        }
        // Never reconstruct missing history from the planned allocation.
        if(row.locations.reduce((n,x)=>n+x.quantity,0)!==row.used)
          row.locations=row.used?[{code:'Brak rozbicia na lokalizacje',quantity:row.used}]:[];
        delete row.routeId;
        delete row.position;
      }
      for(const m of movements){
        if(m.direction==='USE'||m.partId!==part.partId)continue;
        const type=tychIssueType(m.counterparty,m.crewSymbol);
        if(m.direction==='PZ'&&type!=='INPOST')continue;
        const label=m.direction==='PZ'?'Dostawa z InPost':type==='INPOST'?'Zwrot do InPost':type==='CREW'?'Wydanie dla ekipy':m.pending?'Ekipa niezarejestrowana – '+m.counterparty:'Do sprawdzenia';
        report.documents.push({date:m.receivedAt,direction:m.direction,id:m.sessionId,
          crew:type==='CREW'?m.crewSymbol:'',label,quantity:m.quantity});
      }
      report.documents.sort((a,b)=>String(a.date).localeCompare(String(b.date)));
      return {parts:[part],period:result.period,stockAccess,report};
    }
    const hasReceipts=await hasTychyReceipts(db);
    const warehouseQuery=await warehousePartsQuery(db,hasReceipts,check?false:stockAccess);
    const receiptQuery=tracePartId?null:await vehicleMovementQuery(db,hasReceipts,stockAccess,reportPart,check);
    if(!await tableExists(db,'pl_route_lines')||
       !await tableExists(db,'pl_routes')){
      const batch=await db.batch([warehouseQuery,...(receiptQuery?[receiptQuery]:[]),...(evidence?[evidence]:[])]);
      if(tracePartId)return {trace:[],stockAccess};
      return summarize([],batch[0].results||[],receiptQuery?batch[1].results:[],false,evidence?batch.at(-1).results:[]);
    }
    const columns=(await db.prepare('PRAGMA table_info(pl_route_lines)').all())
      .results||[];
    const has=field=>columns.some(x=>x.name===field);
    const routeColumns=(await db.prepare('PRAGMA table_info(pl_routes)').all()).results;
    const plansExist=routeColumns.some(c=>c.name==='location_plan_json');
    const staged=!check&&!tracePartId&&plansExist;
    const uses=plansExist&&!tracePartId?db.prepare(
      "SELECT r.id AS routeId,r.route_number AS routeNumber,r.route_date AS routeDate,r.crew_symbol AS crewSymbol,"+
      "json_extract(p.value,'$.usage.at') AS receivedAt,json_extract(v.value,'$.partId') AS partId,"+
      "json_extract(v.value,'$.quantity') AS quantity,json_extract(p.value,'$.usage.locationCode') AS locationCode,"+
      "r.id||':'||json_extract(p.value,'$.position') AS sessionId,'USE' AS direction "+
      "FROM pl_routes r,json_each(r.location_plan_json,'$.pickups') p,json_each(p.value,'$.usage.vehicle') v "+
      "WHERE r.location_plan_json IS NOT NULL AND instr(r.location_plan_json,'vehicle')>0 "+
      (check?"AND UPPER(TRIM(r.crew_symbol))=?":"")):null;
    const guard=check?.snapshot&&routeColumns.some(c=>c.name==='edit_revision')?await vehicleGuard(db,check.symbol):null;
    // Read each open plan once, without sending per-stop notes or operation IDs to Office.
    // Future routes can already have physical receipts. Skip untouched future plans.
    const activePlans=staged?db.prepare("SELECT id,location_plan_json AS plan FROM pl_routes WHERE status<>'COMPLETED' AND location_plan_json IS NOT NULL AND (route_date<=? OR json_array_length(location_plan_json,'$.pickups')>0)").bind(today):null;
    const hasLink=await routePartsLineColumnExists(db);
    const hasCatalogue=hasLink&&await routePartsTableExists(db);
    const hasApprovals=await tableExists(db,'pl_route_return_approvals');
    const hasReports=await tableExists(db,'pl_route_reports');
    const hasAudit=await tableExists(db,'pl_route_audit');
    const completionSources=[hasReports?'(SELECT p.submitted_at FROM pl_route_reports p WHERE p.route_id=r.id)':null,
      hasAudit?"(SELECT MIN(a.created_at) FROM pl_route_audit a WHERE a.route_id=r.id AND a.action='EDIT' AND json_extract(a.details_json,'$.after.status')='COMPLETED' AND COALESCE(json_extract(a.details_json,'$.before.status'),'')<>'COMPLETED')":null].filter(Boolean);
    const completion=completionSources.length?'COALESCE('+[...completionSources,'NULL'].join(',')+')':'NULL';
    const received=hasReceipts?tychReceiptTotalSql('l.route_id','l.position'):'0';
    const tych=has('return_location')?isTychySql('l.return_location'):'0';
    const optional=(field,alias)=>has(field)
      ?'l.'+field+' AS '+alias:'NULL AS '+alias;
    const query=
      'SELECT r.id AS routeId,r.route_number AS routeNumber,r.crew_symbol AS crewSymbol,r.route_date AS routeDate,r.status AS routeStatus,'+
      completion+' AS completedAt,l.position,l.part_name AS partName,l.part_code AS partCode,l.quantity,'+
      (hasReceipts?"(SELECT CASE WHEN COUNT(DISTINCT tr.part_id)=1 THEN MIN(tr.part_id) END FROM pl_route_tychy_receipts tr WHERE tr.route_id=l.route_id AND tr.position=l.position) AS receiptPartId,":"NULL AS receiptPartId,")+
      optional('confirmed_quantity','confirmedQuantity')+','+
      optional('verified_quantity','verifiedQuantity')+','+
      optional('returned_quantity','returnedQuantity')+','+
      optional('return_location','returnLocation')+','+
      (hasCatalogue
        ?'l.catalog_part_id AS catalogPartId,c.part_name AS catalogName,'+
          'c.part_code AS catalogCode,'
        :'NULL AS catalogPartId,NULL AS catalogName,NULL AS catalogCode,')+
      'CASE WHEN '+tych+' THEN '+received+' ELSE '+(hasApprovals?'ap.quantity':'NULL')+' END AS approvedReturnQuantity,'+
      'CASE WHEN '+tych+' THEN '+(has('return_location')?'l.return_location':'NULL')+' ELSE '+(hasApprovals?'ap.location':'NULL')+' END AS approvedReturnLocation '+
      'FROM pl_route_lines l JOIN pl_routes r ON r.id=l.route_id '+
      (hasCatalogue?'LEFT JOIN pl_route_part_catalog c ON c.id=l.catalog_part_id ':'')+
      (hasApprovals
        ?'LEFT JOIN pl_route_return_approvals ap '+
          'ON ap.route_id=l.route_id AND ap.position=l.position ':'')+
      (check?"WHERE r.status='COMPLETED' AND UPPER(TRIM(r.crew_symbol))=? ":"")+
      'ORDER BY r.route_date,l.route_id,l.position';
    // Read movements, route reports and receipts in one consistent D1 batch.
    const snapshot=await db.batch([warehouseQuery,check?db.prepare(query).bind(check.symbol):db.prepare(query),...(receiptQuery?[receiptQuery]:[]),
      ...(uses?[check?uses.bind(check.symbol):uses]:[]),
      ...(guard?[db.prepare('SELECT '+guard.sql+' AS stamp').bind(...guard.args)]:[]),
      ...(activePlans?[activePlans]:[]),...(evidence?[evidence]:[])]);
    const warehouseParts=snapshot[0].results||[],rows=snapshot[1].results||[],vehicleReceipts=receiptQuery?snapshot[2].results||[]:[];
    if(uses)for(const use of snapshot[receiptQuery?3:2].results||[])vehicleReceipts.push(use);
    if(guard)check.guard={...guard,value:snapshot.at(-1).results[0].stamp};
    if(activePlans){
      const plans=new Map();
      for(const {id,plan} of snapshot.at(evidence?-2:-1).results||[]){
        const {locations,pickups=[]}=JSON.parse(plan);
        const stops=new Map(locations.map(g=>[Number(g.position),g]));
        const parts=new Map();
        const part=p=>{
          if(!parts.has(p))parts.set(p,{picked:0,plannedPicked:0,usedAtStops:0});
          return parts.get(p);
        };
        for(const receipt of pickups){
          for(const item of stops.get(receipt.position).parts)part(Number(item.linePosition)).plannedPicked+=Number(item.quantity);
          for(const [p,q] of Object.entries(receipt.received))part(Number(p)).picked+=q;
          for(const [p,q] of Object.entries(receipt.usage?.used||{})){
            const item=part(Number(p));
            item.usedAtStops+=q;
            if(report&&q)(item.locations??=[]).push({code:stops.get(receipt.position).locationCode||'Lokalizacja '+receipt.position,quantity:q});
          }
        }
        plans.set(id,parts);
      }
      for(const row of rows)Object.assign(row,plans.get(row.routeId)?.get(Number(row.position)));
    }
    if(tracePartId){
      const part=warehouseParts.find(w=>w.id===tracePartId);
      const mg=String(part?.mg||'').trim().toUpperCase();
      const trace=part?rows.filter(row=>row.receiptPartId===tracePartId||
        (!row.receiptPartId&&/^MG-\d{3}-\d{3}$/.test(mg)&&String(row.catalogCode||row.partCode||'').trim().toUpperCase()===mg)):[];
      return {trace,stockAccess};
    }
    return summarize(rows,warehouseParts,vehicleReceipts,hasReports,evidence?snapshot.at(-1).results:[]);
}

// Use only completed routes and prior movements for one crew, without
// loading warehouse aggregates, open plans or private report details.
export async function vehicleReturnExcess(db,symbol,lines,guardTarget){
  const totals=new Map();
  for(const {partId,quantity} of lines)totals.set(partId,(totals.get(partId)||0)+quantity);
  const snapshot=symbol?await readCrewVehicle(db,symbol,[...totals.keys()]):{parts:[]};
  if(guardTarget)guardTarget.vehicleGuard=snapshot.guard;
  const stock=new Map(snapshot.parts.map(p=>[p.partId,p.quantity]));
  const result=[];
  for(const [partId,quantity] of totals){
    const available=stock.get(partId)||0;
    if(quantity>available)result.push({partId,available,quantity,excess:quantity-available});
  }
  return result;
}
