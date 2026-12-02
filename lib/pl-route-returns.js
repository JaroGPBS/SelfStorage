// Linked Tychy returns. The PZ session and route receipts are committed in one D1 batch.
import {normalizeRoutePart,routePartsTableExists,routePartReadFields} from './pl-route-parts.js';
export const isTychyReturn=value=>String(value||'').trim().toLowerCase().includes('tychy');
export const isTychySql=expr=>"instr(lower(trim(coalesce("+expr+",''))),'tychy')>0";
export async function hasTychyReceipts(db){
  return Boolean(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pl_route_tychy_receipts'").first());
}
export async function ensureTychyReceipts(db){
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS pl_route_tychy_receipts ('+
      'session_id TEXT NOT NULL,route_id TEXT NOT NULL,position INTEGER NOT NULL,part_id TEXT NOT NULL,'+
      'ok_quantity INTEGER NOT NULL CHECK(ok_quantity>=0),nok_quantity INTEGER NOT NULL CHECK(nok_quantity>=0),'+
      'CHECK(ok_quantity+nok_quantity>0),PRIMARY KEY(session_id,position),'+
      'FOREIGN KEY(session_id) REFERENCES pl_warehouse_sessions(id) ON DELETE CASCADE,'+
      'FOREIGN KEY(route_id,position) REFERENCES pl_route_lines(route_id,position) ON DELETE CASCADE,'+
      'FOREIGN KEY(part_id) REFERENCES parts(id))'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_pl_tychy_receipts_route ON pl_route_tychy_receipts(route_id,position)')
  ]);
}
export function tychReceiptTotalSql(route,position){
  return 'COALESCE((SELECT SUM(tr.ok_quantity+tr.nok_quantity) FROM pl_route_tychy_receipts tr WHERE tr.route_id='+route+' AND tr.position='+position+'),0)';
}
export async function readTychyReceipts(db,id){
  if(!await hasTychyReceipts(db))return [];
  return (await db.prepare(
    'SELECT t.position,t.part_id AS partId,t.ok_quantity AS okQuantity,t.nok_quantity AS nokQuantity,'+
    "t.session_id AS sessionId,s.warehouse_id AS warehouseId,w.name AS warehouseName,s.actor_id AS actorId,strftime('%Y-%m-%dT%H:%M:%fZ',s.committed_at) AS createdAt,"+
    "COALESCE(NULLIF(TRIM(profile.display_code),''),u.name,'Magazynier') AS actor "+
    'FROM pl_route_tychy_receipts t JOIN pl_warehouse_sessions s ON s.id=t.session_id '+
    'LEFT JOIN warehouses w ON w.id=s.warehouse_id LEFT JOIN users u ON u.id=s.actor_id LEFT JOIN user_private_profiles profile ON profile.user_id=s.actor_id '+
    'WHERE t.route_id=? ORDER BY s.committed_at,t.session_id,t.position'
  ).bind(id).all()).results||[];
}
export function sumTychyReceipts(receipts){
  const byPosition=new Map();
  for(const item of receipts){
    const p=Number(item.position),previous=byPosition.get(p)||{ok:0,nok:0,partId:item.partId};
    previous.ok+=Number(item.okQuantity);previous.nok+=Number(item.nokQuantity);
    previous.last=item;byPosition.set(p,previous);
  }
  return byPosition;
}
export async function lookupReturnRoute(db,id){
  const route=await db.prepare(
    'SELECT id,route_number AS routeNumber,route_date AS routeDate,crew_symbol AS crewSymbol,status,edit_revision AS revision FROM pl_routes WHERE id=?'
  ).bind(id).first();
  if(!route||route.status!=='COMPLETED')return null;
  const cols=(await db.prepare('PRAGMA table_info(pl_route_lines)').all()).results||[];
  const canonical=cols.some(c=>c.name==='catalog_part_id')&&await routePartsTableExists(db);
  const lines=(await db.prepare('SELECT position,'+routePartReadFields(canonical)+
    'returned_quantity AS expected,return_location AS location FROM pl_route_lines WHERE route_id=? AND returned_quantity>0 AND '+
    isTychySql('return_location')+' ORDER BY position').bind(id).all()).results||[];
  if(!lines.length)return null;
  const totals=sumTychyReceipts(await readTychyReceipts(db,id));
  return {route,lines:lines.map(x=>{
    const t=totals.get(Number(x.position));
    return {...x,receivedOk:t?.ok||0,receivedNok:t?.nok||0,partId:t?.partId||null,
      remaining:Math.max(0,Number(x.expected)-(t?.ok||0)-(t?.nok||0))};
  })};
}
export function suggestWarehousePart(line,parts){
  if(line.partId)return parts.some(p=>p.id===line.partId)?line.partId:null;
  const code=String(line.partCode||'').trim().toUpperCase();
  const name=normalizeRoutePart(line.partName);
  const byName=parts.filter(p=>name&&normalizeRoutePart(p.name)===name);
  if(code){
    const byCode=parts.filter(p=>[p.sap,p.number].some(x=>String(x||'').trim().toUpperCase()===code));
    if(byCode.length===1&&(!byName.length||byName.some(p=>p.id===byCode[0].id)))return byCode[0].id;
    // A supplied but unmatched or conflicting code needs explicit confirmation.
    return null;
  }
  return byName.length===1?byName[0].id:null;
}
// Only positions actually returned from the saved route may become a PZ line.
// No part selector, arbitrary client-supplied part ID, or guessed SAP.
export async function resolveTychyReceiptParts(detail,entries,parts){
  if(!Array.isArray(entries)||!entries.length||entries.length>150)throw Error('Podaj przyjęte części.');
  const available=new Map(detail.lines.map(l=>[Number(l.position),l]));
  const seen=new Set(),newParts=new Map(),resolved=[];
  for(const entry of entries){
    const position=entry?.position,ok=entry?.ok,nok=entry?.nok,source=available.get(position);
    if(!source||seen.has(position)||!Number.isSafeInteger(position)||
      !Number.isSafeInteger(ok)||!Number.isSafeInteger(nok)||ok<0||nok<0||ok+nok<1||ok+nok>100000)
      throw Error('Sprawdź pozycje i ilości zwrotu.');
    if(source.remaining<=0)throw Error('Ta pozycja została już przyjęta. Odśwież trasę.');
    seen.add(position);
    let partId=source.partId;
    if(!partId){
      const name=String(source.partName||source.partCode||'').trim().replace(/\s+/g,' ');
      const key=normalizeRoutePart(name),code=String(source.partCode||'').trim().toUpperCase();
      if(!key||name.length>180||/[\u0000-\u001f\u007f]/.test(name))throw Error('Sprawdź nazwę części w trasie.');
      const byName=parts.filter(p=>normalizeRoutePart(p.name)===key);
      const byCode=code?byName.filter(p=>[p.sap,p.number].some(x=>String(x||'').trim().toUpperCase()===code)):[];
      if(byName.length>1&&byCode.length!==1)
        throw Error('Niejednoznaczna część w trasie: '+name+'. Sprawdź dane w Office.');
      // Different names are not automatically merged across markets.
      const match=byCode[0]||byName[0];
      if(match){
        if(Number(match.active)!==1)throw Error('Część jest nieaktywna: '+name+'. Sprawdź dane w Office.');
        partId=match.id;
      }else{
        // Stable technical identity from the route name, not a new user-maintained catalogue.
        // SAP remains NULL: a route code is not proof of a SAP index.
        const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('GPBS-PL-ROUTE:'+key));
        const hex=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('').slice(0,32);
        partId='GPBS-P-'+[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
        const existing=parts.find(p=>p.id===partId);
        if(existing&&Number(existing.active)!==1)throw Error('Część jest nieaktywna: '+name+'. Sprawdź dane w Office.');
        if(!existing&&!newParts.has(partId))newParts.set(partId,{id:partId,name});
      }
    }
    resolved.push({position,partId,ok,nok});
  }
  return {entries:resolved,newParts:[...newParts.values()]};
}
export function buildTychyReceipt(detail,entries){
  if(!Array.isArray(entries)||!entries.length||entries.length>150)throw Error('Podaj przyjęte części.');
  const available=new Map(detail.lines.map(l=>[Number(l.position),l]));
  const seen=new Set(),parts=new Map(),lines=[];
  for(const row of entries){
    const position=row?.position,partId=String(row?.partId||''),ok=row?.ok,nok=row?.nok;
    const source=available.get(position);
    if(!source||seen.has(position)||!Number.isSafeInteger(position)||! /^[A-Za-z0-9_-]{1,100}$/.test(partId)||
      !Number.isSafeInteger(ok)||!Number.isSafeInteger(nok)||ok<0||nok<0||ok+nok<1||ok+nok>100000||
      (source.partId&&source.partId!==partId))throw Error('Sprawdź pozycje, przypisanie części i ilości.');
    if(source.remaining<=0)throw Error('Ta pozycja została już przyjęta. Odśwież trasę.');
    seen.add(position);
    lines.push({position,partId,ok,nok});
    for(const [quantity,isNok] of [[ok,false],[nok,true]])if(quantity){
      const key=partId+'|'+isNok,entry=parts.get(key)||{partId,nok:isNok,quantity:0};
      entry.quantity+=quantity;if(entry.quantity>100000)throw Error('Za duża ilość części.');parts.set(key,entry);
    }
  }
  return {lines:lines.sort((a,b)=>a.position-b.position),pz:[...parts.values()]};
}
