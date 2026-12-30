// Linked Tychy returns. The PZ session and route receipts are committed in one D1 batch.
import {normalizeRoutePart,routePartsTableExists,routePartReadFields} from './pl-route-parts.js';
import {NEW_MG_FORMAT,ensurePartIndexTables,allocatePLMGIndexes} from './pl-part-indexes.js';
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
export async function resolveTychyReceiptParts(detail,entries,parts,existingOnly=false){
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
      // A deliberately assigned MG index in the route catalogue is authoritative.
      // An original WZ/SAP code alone is not a warehouse-part mapping.
      const linked=NEW_MG_FORMAT.test(code)?parts.filter(p=>[p.number,p.mgIndex].includes(code)):[];
      if(NEW_MG_FORMAT.test(code)){
        if(linked.length!==1||Number(linked[0].active)!==1)
          throw Error('Nieprawidłowy indeks magazynowy '+code+' w trasie. Sprawdź dane w Office.');
        resolved.push({position,partId:linked[0].id,ok,nok});continue;
      }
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
        if(existingOnly)continue;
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

// Read migrated indices as well as native MG codes; never write stock on this path.
export async function readRouteWarehouseParts(db){
  const indexed=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pl_part_index_migrations'").first();
  return (await db.prepare('SELECT p.id,p.name,p.part_number AS number,p.sap_number AS sap,p.active,'+
    (indexed?'COALESCE(i.new_index,p.part_number)':'p.part_number')+' AS mgIndex FROM parts p '+
    (indexed?'LEFT JOIN pl_part_index_migrations i ON i.part_id=p.id':'')).all()).results||[];
}
// Explicit Admin action, only approved catalogue rows without an assigned code.
// An existing name/ID is reused. Unapproved names and already entered codes are untouched.
export async function assignRouteWarehouseIndexes(db){
  if(!await routePartsTableExists(db))return {assigned:0,created:0,remaining:0,skipped:[]};
  const rows=(await db.prepare(
    "SELECT id,part_name AS name,part_code AS code FROM pl_route_part_catalog WHERE merged_into IS NULL ORDER BY part_name COLLATE NOCASE,id"
  ).all()).results||[];
  const parts=await readRouteWarehouseParts(db);
  const candidates=[],skipped=[];
  for(const row of rows){
    if(String(row.code||'').trim()){
      if(!NEW_MG_FORMAT.test(String(row.code).trim())||!parts.some(p=>Number(p.active)===1&&[p.number,p.mgIndex].includes(row.code)))
        skipped.push(row.name+' – istniejący indeks: '+row.code);
      continue;
    }
    candidates.push(row);
  }
  const plan=[],newParts=new Map();
  for(const row of candidates){
    if(plan.length>=20)break;
    try{
      const data=await resolveTychyReceiptParts({lines:[{position:1,partName:row.name,remaining:1}]},[{position:1,ok:1,nok:0}],parts);
      const id=data.entries[0].partId,existing=parts.find(p=>p.id===id);
      if(existing&&!NEW_MG_FORMAT.test(existing.mgIndex||existing.number||'')){
        skipped.push(row.name+' – istniejąca część bez indeksu MG');continue;
      }
      for(const item of data.newParts)if(!newParts.has(item.id))newParts.set(item.id,item);
      plan.push({...row,partId:id});
    }catch(error){skipped.push(row.name+' – '+error.message);}
  }
  if(!plan.length)return {assigned:0,created:0,remaining:0,skipped};
  await ensurePartIndexTables(db);
  const additions=[...newParts.values()];
  const codes=additions.length?await allocatePLMGIndexes(db,additions.length):[];
  const statements=additions.map((p,i)=>{
    const row=plan.find(item=>item.partId===p.id);
    return db.prepare(
      'INSERT INTO parts(id,part_number,name,sap_number,active) SELECT ?,?,?,NULL,1 '+
      "WHERE EXISTS(SELECT 1 FROM pl_route_part_catalog WHERE id=? AND part_name=? AND merged_into IS NULL AND trim(COALESCE(part_code,''))='') "+
      'ON CONFLICT(id) DO NOTHING'
    ).bind(p.id,codes[i],p.name,row.id,row.name);
  });
  for(const row of plan)statements.push(db.prepare(
    "UPDATE pl_route_part_catalog SET part_code=(SELECT COALESCE(i.new_index,p.part_number) FROM parts p LEFT JOIN pl_part_index_migrations i ON i.part_id=p.id WHERE p.id=? AND p.active=1),"+
    "updated_at=CURRENT_TIMESTAMP WHERE id=? AND part_name=? AND merged_into IS NULL AND trim(COALESCE(part_code,''))='' "+
    "AND EXISTS(SELECT 1 FROM parts p LEFT JOIN pl_part_index_migrations i ON i.part_id=p.id WHERE p.id=? AND p.active=1 AND COALESCE(i.new_index,p.part_number) GLOB 'MG-[0-9][0-9][0-9]-[0-9][0-9][0-9]')"
  ).bind(row.partId,row.id,row.name,row.partId));
  const result=await db.batch(statements);
  const changes=items=>items.reduce((sum,item)=>sum+Number(item.meta?.changes||0),0);
  return {assigned:changes(result.slice(additions.length)),created:changes(result.slice(0,additions.length)),
    remaining:Math.max(0,candidates.length-plan.length-skipped.filter(x=>candidates.some(r=>x.startsWith(r.name+' – '))).length),skipped};
}

// An ordinary visit can use the existing route receipt ledger only if the
// entire PZ belongs to one route. WZ in the same visit stays independent.
export async function visitReturnChoices(db,crew,pz){
  if(!pz.length||!crew)return [];
  const tables=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('pl_routes','pl_route_lines','pl_route_tychy_receipts')").all()).results;
  const has=name=>tables.some(t=>t.name===name);
  if(!has('pl_routes')||!has('pl_route_lines'))return [];
  const linked=has('pl_route_tychy_receipts');
  const cols=(await db.prepare('PRAGMA table_info(pl_route_lines)').all()).results;
  if(!cols.some(c=>c.name==='return_location'))return [];
  const canonical=cols.some(c=>c.name==='catalog_part_id')&&await routePartsTableExists(db);
  const current=(await db.prepare('PRAGMA table_info(pl_routes)').all()).results.some(c=>c.name==='edit_revision');
  const position='pl_route_lines.position';
  const received=linked?tychReceiptTotalSql('r.id',position):'0';
  const previous=linked?'(SELECT MIN(t.part_id) FROM pl_route_tychy_receipts t WHERE t.route_id=r.id AND t.position='+position+')':'NULL';
  const rows=(await db.prepare(
    'SELECT r.id,r.route_number AS routeNumber,r.route_date AS routeDate,'+(current?'r.edit_revision':'NULL')+' AS revision,'+
    position+' AS position,'+routePartReadFields(canonical)+previous+' AS partId,'+
    'returned_quantity-'+received+' AS remaining FROM pl_route_lines JOIN pl_routes r ON r.id=pl_route_lines.route_id '+
    "WHERE r.status='COMPLETED' AND UPPER(TRIM(r.crew_symbol))=? AND returned_quantity>0 AND "+
    isTychySql('return_location')+' ORDER BY r.route_date DESC,r.id,pl_route_lines.position'
  ).bind(crew).all()).results.filter(x=>x.remaining>0);
  if(!rows.length)return [];
  const parts=rows.some(x=>!x.partId)?await readRouteWarehouseParts(db):[];
  const totals=new Map(),routes=new Map();
  for(const row of pz){
    const qty=totals.get(row.partId)||{ok:0,nok:0};
    qty[row.nok?'nok':'ok']+=row.quantity;
    totals.set(row.partId,qty);
  }
  for(const row of rows){
    if(!routes.has(row.id))routes.set(row.id,[]);
    routes.get(row.id).push(row);
    if(row.partId)continue;
    // Use the same catalogue rules as the dedicated return screen. Never
    // create a part, or trust a position or part mapping sent by the client.
    try{
      const resolved=await resolveTychyReceiptParts({lines:[row]},[{position:row.position,ok:1,nok:0}],parts,true);
      row.partId=resolved.entries[0]?.partId;
    }catch(error){
      if(!parts.some(p=>totals.has(p.id)&&normalizeRoutePart(p.name)===normalizeRoutePart(row.partName)))continue;
      row.ambiguous=true;
    }
  }
  const choices=[];
  for(const group of routes.values()){
    const {id,routeNumber,routeDate,revision}=group[0];
    const lines=[];
    let overlap=group.some(row=>row.ambiguous),fits=!overlap&&Number.isSafeInteger(revision);
    for(const [partId,qty] of totals){
      const matching=group.filter(r=>r.partId===partId);
      if(matching.length)overlap=true;
      if(matching.length!==1||qty.ok+qty.nok>matching[0].remaining){fits=false;continue;}
      lines.push({partId,position:matching[0].position,...qty});
    }
    if(!overlap)continue;
    const needsComment=lines.some(l=>l.nok>0)||group.some(row=>{
      const line=lines.find(l=>l.position===row.position);
      return !line||line.ok+line.nok!==row.remaining;
    });
    choices.push({id,revision,routeNumber,routeDate,needsComment,fits,lines:fits?lines:[]});
  }
  return choices;
}
