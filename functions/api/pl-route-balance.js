// Authenticated read-only balance for Polish routes. Does not change inventory.
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';
import {routePartsLineColumnExists,routePartsTableExists} from '../../lib/pl-route-parts.js';
import {groupRouteBalanceParts} from '../../lib/pl-route-balance.js';
import {isTychySql,hasTychyReceipts,tychReceiptTotalSql} from '../../lib/pl-route-returns.js';

const send=(message,status)=>workerJson({ok:false,error:message},status);
const tableExists=async(db,name)=>Boolean(await db.prepare(
  "SELECT name FROM sqlite_master WHERE type='table' AND name=?"
).bind(name).first());
const polishToday=()=>{
  const parts=new Intl.DateTimeFormat('en-US',{
    timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(new Date());
  const date=Object.fromEntries(parts.filter(x=>
    ['year','month','day'].includes(x.type)).map(x=>[x.type,x.value]));
  return date.year+'-'+date.month+'-'+date.day;
};

async function readWarehouseParts(db,hasReceipts){
  const hasIndexes=await tableExists(db,'pl_part_index_migrations');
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
  return (await db.prepare(query).all()).results||[];
}

export async function onRequestGet({request,env}){
  if(!workerAuthReady(env)||!env.DB)return send('Panel biurowy nie jest skonfigurowany.',503);
  let user;
  try{
    user=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
  }catch{
    return send('Nie można potwierdzić sesji.',503);
  }
  if(!user)return send('Zaloguj się ponownie.',401);
  if(!user.apps?.office||!user.markets?.PL)
    return send('Brak dostępu do tras w Polsce.',403);
  try{
    const today=polishToday();
    const stockAccess=Boolean(user.warehouses?.some(w=>w.id==='PL-TYCHY'))&&user.features?.stocks!==false;
    const hasReceipts=await hasTychyReceipts(env.DB);
    const warehouseParts=stockAccess?await readWarehouseParts(env.DB,hasReceipts):[];
    if(!await tableExists(env.DB,'pl_route_lines')||
       !await tableExists(env.DB,'pl_routes')){
      return workerJson({ok:true,...groupRouteBalanceParts([],today,warehouseParts),stockAccess});
    }
    const columns=(await env.DB.prepare('PRAGMA table_info(pl_route_lines)').all())
      .results||[];
    const has=field=>columns.some(x=>x.name===field);
    const hasLink=await routePartsLineColumnExists(env.DB);
    const hasCatalogue=hasLink&&await routePartsTableExists(env.DB);
    const hasApprovals=await tableExists(env.DB,'pl_route_return_approvals');
    const received=hasReceipts?tychReceiptTotalSql('l.route_id','l.position'):'0';
    const tych=has('return_location')?isTychySql('l.return_location'):'0';
    const optional=(field,alias)=>has(field)
      ?'l.'+field+' AS '+alias:'NULL AS '+alias;
    const query=
      'SELECT r.route_date AS routeDate,r.status AS routeStatus,'+
      'l.part_name AS partName,l.part_code AS partCode,l.quantity,'+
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
    const rows=(await env.DB.prepare(query).all()).results||[];
    return workerJson({ok:true,...groupRouteBalanceParts(rows,today,warehouseParts),stockAccess});
  }catch(error){
    console.error('PL route balance unavailable',error?.name||'Error');
    return send('Nie udało się obliczyć bilansu części z tras.',503);
  }
}
