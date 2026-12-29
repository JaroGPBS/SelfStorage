// Shared read-only calculation used by Office and the optional monthly snapshot worker.
import {routePartsLineColumnExists,routePartsTableExists} from './pl-route-parts.js';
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
  const sources=[okLines?'SELECT session_id,part_id,direction,quantity FROM pl_warehouse_session_lines':null,
    nokLines?'SELECT session_id,part_id,direction,quantity FROM pl_nok_session_lines':null].filter(Boolean);
  const ctes=[];
  if(sources.length)ctes.push("movements AS (SELECT l.part_id, SUM(CASE WHEN l.direction='PZ' "+
    (hasReceipts?"AND NOT EXISTS(SELECT 1 FROM pl_route_tychy_receipts tr WHERE tr.session_id=s.id) ":"")+
    "THEN l.quantity ELSE 0 END) AS deliveries,SUM(CASE WHEN l.direction='WZ' THEN l.quantity ELSE 0 END) AS issues "+
    "FROM ("+sources.join(' UNION ALL ')+") l JOIN pl_warehouse_sessions s ON s.id=l.session_id WHERE s.warehouse_id='PL-TYCHY' GROUP BY l.part_id)");
  // First inventory of a previously unestablished quantity is the opening count.
  // Later inventory corrections deliberately do not erase discrepancies.
  if(hasInventory)ctes.push("opening AS (SELECT c.part_id,SUM(c.quantity_after) AS quantity FROM pl_warehouse_inventory_changes c "+
    "JOIN pl_warehouse_inventories i ON i.id=c.inventory_id WHERE c.warehouse_id='PL-TYCHY' AND i.status='COMMITTED' AND c.quantity_before IS NULL "+
    "AND NOT EXISTS(SELECT 1 FROM pl_warehouse_inventory_changes prev JOIN pl_warehouse_inventories pi ON pi.id=prev.inventory_id "+
    "WHERE prev.warehouse_id=c.warehouse_id AND prev.part_id=c.part_id AND pi.status='COMMITTED' AND (pi.committed_at<i.committed_at OR (pi.committed_at=i.committed_at AND pi.id<i.id))) GROUP BY c.part_id)");
  const query=(ctes.length?'WITH '+ctes.join(',')+' ':'')+
    'SELECT p.id,p.name,'+(hasIndexes?'COALESCE(ix.new_index,p.part_number)':'p.part_number')+' AS mg,'+
    (hasStock?'COALESCE(s.quantity,0)':'0')+' AS stockOk,'+(hasNok?'COALESCE(n.quantity,0)':'0')+' AS stockNok,'+
    (sources.length?'COALESCE(m.deliveries,0) AS deliveries,COALESCE(m.issues,0) AS issues':'0 AS deliveries,0 AS issues')+
    ','+(hasInventory?'COALESCE(o.quantity,0)':'0')+' AS opening FROM parts p '+
    (hasIndexes?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
    (hasStock?"LEFT JOIN warehouse_stock s ON s.part_id=p.id AND s.warehouse_id='PL-TYCHY' ":'')+
    (hasNok?"LEFT JOIN pl_nok_stock n ON n.part_id=p.id AND n.warehouse_id='PL-TYCHY' ":'')+
    (sources.length?'LEFT JOIN movements m ON m.part_id=p.id ':'')+
    (hasInventory?'LEFT JOIN opening o ON o.part_id=p.id ':'');
  return db.prepare(query);
}


async function vehicleMovementQuery(db,hasReceipts,stockAccess){
  if(!await tableExists(db,'pl_warehouse_sessions'))return null;
  const cols=(await db.prepare('PRAGMA table_info(pl_warehouse_sessions)').all()).results||[];
  const marker=cols.some(c=>c.name==='route_vehicle_return')?'s.route_vehicle_return':'NULL';
  const sources=[];
  for(const table of ['pl_warehouse_session_lines','pl_nok_session_lines']){
    if(await tableExists(db,table))sources.push('SELECT session_id,part_id,quantity,direction FROM '+table);
  }
  if(!sources.length)return null;
  const pz="(l.direction='PZ' AND "+marker+" IS NOT NULL "+
    (hasReceipts?"AND NOT EXISTS(SELECT 1 FROM pl_route_tychy_receipts tr WHERE tr.session_id=s.id)":"")+")";
  return db.prepare("SELECT s.id AS sessionId,l.direction,s.counterparty,json_extract("+marker+",'$.symbol') AS crewSymbol,"+
    "COALESCE(json_extract("+marker+",'$.at'),s.committed_at) AS receivedAt,l.part_id AS partId,SUM(l.quantity) AS quantity "+
    "FROM pl_warehouse_sessions s JOIN ("+sources.join(' UNION ALL ')+") l ON l.session_id=s.id "+
    "WHERE s.warehouse_id='PL-TYCHY' AND ("+pz+(stockAccess?" OR l.direction='WZ'":"")+") "+
    "GROUP BY s.id,l.direction,l.part_id");
}

export async function readCurrentRouteBalance(db,today,stockAccess=true,tracePartId=''){
    const hasReceipts=await hasTychyReceipts(db);
    const warehouseQuery=await warehousePartsQuery(db,hasReceipts,stockAccess);
    const receiptQuery=tracePartId?null:await vehicleMovementQuery(db,hasReceipts,stockAccess);
    if(!await tableExists(db,'pl_route_lines')||
       !await tableExists(db,'pl_routes')){
      const [warehouse,movements]=await db.batch([warehouseQuery,...(receiptQuery?[receiptQuery]:[])]);
      return {...groupRouteBalanceParts([],today,warehouse.results||[],movements?.results||[],stockAccess),stockAccess,...(tracePartId?{trace:[]}: {})};
    }
    const columns=(await db.prepare('PRAGMA table_info(pl_route_lines)').all())
      .results||[];
    const has=field=>columns.some(x=>x.name===field);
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
      completion+' AS completedAt,l.part_name AS partName,l.part_code AS partCode,l.quantity,'+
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
      'ORDER BY r.route_date,l.route_id,l.position';
    // Read movements, route reports and receipts in one consistent D1 batch.
    const snapshot=await db.batch([warehouseQuery,db.prepare(query),...(receiptQuery?[receiptQuery]:[])]);
    const warehouseParts=snapshot[0].results||[],rows=snapshot[1].results||[],vehicleReceipts=snapshot[2]?.results||[];
    if(tracePartId){
      const part=warehouseParts.find(w=>w.id===tracePartId);
      const mg=String(part?.mg||'').trim().toUpperCase();
      const trace=part?rows.filter(row=>row.receiptPartId===tracePartId||
        (!row.receiptPartId&&/^MG-\d{3}-\d{3}$/.test(mg)&&String(row.catalogCode||row.partCode||'').trim().toUpperCase()===mg)):[];
      return {trace,stockAccess};
    }
    return {...groupRouteBalanceParts(rows,today,warehouseParts,vehicleReceipts,stockAccess),stockAccess};
}
