// PL route-only parts catalogue. Independent of warehouse stock; optional index for later linkage.
const REMOVED_ROUTE_PART='__REMOVED__';
const PENDING_ROUTE_PART='__PENDING__';
// Keep decimals and technical numbers distinct. Ignore ordinary separators and accents.
export const exactRoutePartKey=value=>String(value??'').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').replace(/[łŁ]/g,'l').toLowerCase()
  .replace(/(\d),(?=\d)/g,'$1.')
  .replace(/(?<!\d)[.,]|[.,](?!\d)|[\s_]/g,'');
export function exactRoutePartMatch(name,code,parts){
  const n=exactRoutePartKey(name),c=exactRoutePartKey(code);
  const hits=parts.filter(p=>[p.name,...(p.aliases||[])].some(x=>n&&exactRoutePartKey(x)===n));
  if(c){
    const byCode=parts.filter(p=>exactRoutePartKey(p.code)===c);
    if(byCode.length===1&&(!hits.length||hits.some(p=>p.id===byCode[0].id)))return byCode[0];
    if(byCode.length)return null;
    if(hits.length===1&&(!hits[0].code||exactRoutePartKey(hits[0].code)===c))return hits[0];
    return null;
  }
  return hits.length===1?hits[0]:null;
}
export const normalizeRoutePart = value => String(value||'').trim()
  .replace(/\s+/g,' ')
  .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[łŁ]/g,'l').toLocaleLowerCase('pl-PL');

export function routePartFields(value){
  const name=String(value?.partName??value?.name??'').trim().replace(/\s+/g,' ');
  const code=String(value?.partCode??value?.code??'').trim().replace(/\s+/g,' ').toUpperCase();
  const id=String(value?.catalogPartId||'').trim();
  if((!name&&!code)||name.length>180||code.length>100||
     (id&&!/^PL-RPART-[a-f0-9-]{36}$/.test(id)))return null;
  return {name,code,id,key:'n:'+normalizeRoutePart(name||code)};
}

export async function routePartsTableExists(db){
  return Boolean(await db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='pl_route_part_catalog'"
  ).first());
}

export async function routePartsLineColumnExists(db){
  const table=await db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='pl_route_lines'"
  ).first();
  if(!table)return false;
  const info=(await db.prepare('PRAGMA table_info(pl_route_lines)').all()).results||[];
  return info.some(row=>row.name==='catalog_part_id');
}

export async function ensureRoutePartsSchema(db){
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS pl_route_part_catalog ('+
      'id TEXT PRIMARY KEY,part_name TEXT NOT NULL,part_code TEXT NOT NULL DEFAULT \'\','+
      'name_key TEXT NOT NULL UNIQUE,merged_into TEXT,'+
      'created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,'+
      'updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)'
  ).run();
  if(await routePartsLineColumnExists(db))return;
  const table=await db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='pl_route_lines'"
  ).first();
  if(!table)return;
  try{
    await db.prepare('ALTER TABLE pl_route_lines ADD COLUMN catalog_part_id TEXT').run();
  }catch(error){
    if(!await routePartsLineColumnExists(db))throw error;
  }
}

export async function listRouteParts(db,query='',limit=40){
  if(!await routePartsTableExists(db))return [];
  const term=normalizeRoutePart(query);
  if(term.length>100)return [];
  const safe=term.replace(/[!%_]/g,'!$&');
  const max=Math.max(1,Math.min(3000,Number(limit)||40));
  const statement=term
    ?db.prepare(
      "SELECT id,part_name AS name,part_code AS code FROM pl_route_part_catalog "+
      "WHERE merged_into IS NULL AND (name_key LIKE ? ESCAPE '!' OR lower(part_code) LIKE ? ESCAPE '!') "+
      'ORDER BY part_name COLLATE NOCASE LIMIT ?'
    ).bind('%'+safe+'%','%'+safe+'%',max)
    :db.prepare(
      'SELECT id,part_name AS name,part_code AS code FROM pl_route_part_catalog '+
      'WHERE merged_into IS NULL ORDER BY part_name COLLATE NOCASE LIMIT ?'
    ).bind(max);
  return (await statement.all()).results||[];
}

// Fetch the active catalogue and explicitly merged spellings in one bounded read.
// Resolve historical merge chains locally; never guess a target for missing/cyclic rows.
export async function listRoutePartsWithAliases(db,includePending=false){
  if(!await routePartsTableExists(db))return {parts:[],pending:[],truncated:false};
  const limit=6000;
  const rows=(await db.prepare(
    'SELECT id,part_name AS name,part_code AS code,merged_into AS mergedInto,created_at AS createdAt,updated_at AS updatedAt '+
    'FROM pl_route_part_catalog ORDER BY id LIMIT ?'
  ).bind(limit+1).all()).results||[];
  const truncated=rows.length>limit;
  const indexed=new Map(rows.slice(0,limit).map(row=>[row.id,row]));
  const active=new Map();
  for(const row of indexed.values())if(!row.mergedInto)
    active.set(row.id,{id:row.id,name:row.name,code:row.code,aliases:[]});
  for(const row of indexed.values()){
    if(!row.mergedInto)continue;
    const visited=new Set([row.id]);
    let target=row.mergedInto;
    while(target&&!active.has(target)&&!visited.has(target)){
      visited.add(target);
      target=indexed.get(target)?.mergedInto;
    }
    const canonical=active.get(target);
    if(!canonical)continue;
    for(const alias of [row.name,row.code]){
      if(!alias)continue;
      const key=exactRoutePartKey(alias);
      const printed=STARTER_ROUTE_PARTS.find(p=>p.name===canonical.name)?.aliases||[];
      // Retain actual printed WZ spellings; don't display redundant case/space variants.
      if(key===exactRoutePartKey(canonical.name)&&!printed.includes(alias))continue;
      if(!canonical.aliases.some(a=>exactRoutePartKey(a)===key))canonical.aliases.push(alias);
    }
  }
  const parts=[...active.values()].sort((a,b)=>a.name.localeCompare(b.name,'pl'));
  const pending=includePending?[...indexed.values()].filter(r=>r.mergedInto===PENDING_ROUTE_PART)
    .map(r=>({id:r.id,name:r.name,code:r.code,createdAt:r.createdAt,pending:true}))
    .sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))):[];
  return {parts,pending,truncated};
}

// Keep archived rows for historical route reads, but never offer them as active names.
export function routePartAliasNames(value){
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>30)throw Error('Podaj maksymalnie 30 aliasów.');
  const result=new Map();
  for(const entry of value){
    const name=typeof entry==='string'?entry.trim().replace(/\s+/g,' '):'';
    if(!name||name.length>180)throw Error('Nieprawidłowa nazwa aliasu.');
    result.set('n:'+normalizeRoutePart(name),name);
  }
  return [...result].map(([key,name])=>({key,name}));
}
async function resolveActiveRow(db,row){
  const seen=new Set();
  while(row?.mergedInto){
    if([REMOVED_ROUTE_PART,PENDING_ROUTE_PART].includes(row.mergedInto)||seen.has(row.id))return null;
    seen.add(row.id);
    row=await db.prepare(
      'SELECT id,part_name AS name,part_code AS code,merged_into AS mergedInto FROM pl_route_part_catalog WHERE id=?'
    ).bind(row.mergedInto).first();
  }
  return row||null;
}
async function aliasStatements(db,id,canonicalKey,aliases){
  const statements=[];
  for(const alias of routePartAliasNames(aliases)){
    if(alias.key===canonicalKey)continue;
    const existing=await db.prepare(
      'SELECT id,part_name AS name,part_code AS code,merged_into AS mergedInto FROM pl_route_part_catalog WHERE name_key=?'
    ).bind(alias.key).first();
    if(existing){
      if((await resolveActiveRow(db,existing))?.id===id)continue;
      throw Error('Alias „'+alias.name+'” należy już do innej pozycji. Użyj scalania.');
    }
    statements.push(db.prepare(
      "INSERT INTO pl_route_part_catalog(id,part_name,part_code,name_key,merged_into) VALUES(?,?,'',?,?)"
    ).bind('PL-RPART-'+crypto.randomUUID(),alias.name,alias.key,id));
  }
  return statements;
}
export async function removeRoutePart(db,id){
  if(!/^PL-RPART-[a-f0-9-]{36}$/.test(String(id||'')))return {error:'Nieprawidłowy identyfikator części.'};
  if(!await routePartsTableExists(db))return {error:'Nie ma katalogu części.'};
  // A single atomic update retires the canonical item and all its aliases.
  // Keep IDs and saved names/codes so existing routes are never deleted or rewritten.
  const result=await db.prepare(
    "WITH RECURSIVE tree(id) AS (SELECT id FROM pl_route_part_catalog WHERE id=? AND (merged_into IS NULL OR merged_into='__PENDING__') "+
    "UNION SELECT p.id FROM pl_route_part_catalog p JOIN tree t ON p.merged_into=t.id) "+
    "UPDATE pl_route_part_catalog SET merged_into=?,name_key='removed:'||id,updated_at=CURRENT_TIMESTAMP "+
    "WHERE id IN (SELECT id FROM tree)"
  ).bind(id,REMOVED_ROUTE_PART).run();
  if(!Number(result?.meta?.changes||0))return {error:'Pozycja nie istnieje lub jest już usunięta.'};
  return {removed:true};
}

export const STARTER_ROUTE_PARTS=[
  {name:'Dach uniwersalny',aliases:['DACH.UNIWERSALNY']},
  {name:'Uber rynna + uszczelka',aliases:['UBER.RYNNA+USZCZELKA','Uber rynna plus uszczelka']},
  {name:'Osłona przyłącza',aliases:['OSŁONA.PRZYŁĄCZA']},
  {name:'Kotwa trójkątna',aliases:['KOTWA.TRÓJKĄTNA']},
  {name:'Kotwa T',aliases:['KOTWA.T','Kotwa typu T']},
  {name:'Płyta betonowa 2M',aliases:['2m Płyta','Płyta 2m']}
];
// Explicit one-time clean-up approved by the administrator: six active items.
// Unknown older names remain in the review queue, not in Office suggestions.
export async function seedStarterRouteParts(db){
  await ensureRoutePartsSchema(db);
  const rows=(await db.prepare(
    'SELECT id,part_name AS name,part_code AS code,name_key AS nameKey,merged_into AS mergedInto FROM pl_route_part_catalog ORDER BY id LIMIT 601'
  ).all()).results||[];
  if(rows.length>600)throw Error('Katalog jest za duży do jednorazowego uporządkowania.');
  const byKey=new Map(rows.map(r=>[r.nameKey,r]));
  const statements=[],kept=new Set(),mapped=new Set();
  let added=0,aliasesAdded=0,reviewed=0;
  const hasLines=await routePartsLineColumnExists(db);
  for(const item of STARTER_ROUTE_PARTS){
    const fields=routePartFields(item);
    const spellings=new Set([item.name,...item.aliases].map(exactRoutePartKey));
    const exact=byKey.get(fields.key);
    if(exact&&exact.mergedInto&&exact.mergedInto!==PENDING_ROUTE_PART)
      throw Error('Nazwa '+item.name+' jest już aliasem innej części. Sprawdź katalog.');
    const candidates=rows.filter(r=>(!r.mergedInto||r.mergedInto===PENDING_ROUTE_PART)&&spellings.has(exactRoutePartKey(r.name)));
    const target=exact||candidates[0];
    const id=target?.id||'PL-RPART-'+crypto.randomUUID();
    const codes=[...new Set(candidates.map(r=>r.code).filter(Boolean))];
    if(codes.length>1)throw Error('Sprzeczne indeksy dla '+item.name+'. Najpierw sprawdź indeksy.');
    kept.add(id);
    if(target){
      statements.push(db.prepare(
        'UPDATE pl_route_part_catalog SET part_name=?,part_code=?,name_key=?,merged_into=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?'
      ).bind(item.name,codes[0]||target.code||'',fields.key,id));
    }else{
      statements.push(db.prepare('INSERT INTO pl_route_part_catalog(id,part_name,part_code,name_key) VALUES(?,?,?,?)')
        .bind(id,item.name,'',fields.key));added++;
    }
    for(const row of candidates){
      if(row.id===id)continue;
      mapped.add(row.id);
      // A spelling variant must not appear as a second active item.
      // Keep old route IDs and quantities; only catalogue association changes.
      statements.push(db.prepare('UPDATE pl_route_part_catalog SET merged_into=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(id,row.id));
      if(hasLines)statements.push(db.prepare('UPDATE pl_route_lines SET catalog_part_id=? WHERE catalog_part_id=?').bind(id,row.id));
    }
    for(const alias of routePartAliasNames(item.aliases)){
      if(alias.key===fields.key)continue;
      const existing=byKey.get(alias.key);
      if(existing&&existing.id!==id){
        if(mapped.has(existing.id)||existing.mergedInto===id)continue;
        if(!existing.mergedInto||existing.mergedInto===PENDING_ROUTE_PART){
          mapped.add(existing.id);
          statements.push(db.prepare('UPDATE pl_route_part_catalog SET merged_into=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(id,existing.id));
          if(hasLines)statements.push(db.prepare('UPDATE pl_route_lines SET catalog_part_id=? WHERE catalog_part_id=?').bind(id,existing.id));
          continue;
        }
        throw Error('Alias '+alias.name+' należy do innej części.');
      }
      statements.push(db.prepare("INSERT INTO pl_route_part_catalog(id,part_name,part_code,name_key,merged_into) VALUES(?,?,'',?,?)")
        .bind('PL-RPART-'+crypto.randomUUID(),alias.name,alias.key,id));aliasesAdded++;
    }
  }
  for(const row of rows){
    if(row.mergedInto||kept.has(row.id)||mapped.has(row.id))continue;
    statements.push(db.prepare('UPDATE pl_route_part_catalog SET merged_into=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND merged_into IS NULL')
      .bind(PENDING_ROUTE_PART,row.id));reviewed++;
  }
  if(statements.length>95)throw Error('Za dużo zmian naraz. Uporządkuj katalog w mniejszych partiach.');
  if(statements.length)await db.batch(statements);
  return {added,aliasesAdded,reviewed,active:6};
}

// One catalogue snapshot per saved route. Unmatched text is queued once, not
// promoted to the active catalogue. A pending ID still identifies the route line.
export async function resolveRouteParts(db,lines){
  await ensureRoutePartsSchema(db);
  const catalogue=await listRoutePartsWithAliases(db,true);
  if(catalogue.truncated)throw Error('Katalog części przekracza limit. Skontaktuj się z administratorem.');
  const active=new Map(catalogue.parts.map(p=>[p.id,p]));
  const pendingById=new Map(catalogue.pending.map(p=>[p.id,p]));
  const pendingByKey=new Map(catalogue.pending.map(p=>[exactRoutePartKey(p.name),p]));
  const staged=[];
  function queue(name,code=''){
    const key=exactRoutePartKey(name||code);
    if(!key)return null;
    let part=pendingByKey.get(key);
    if(part)return part;
    const id='PL-RPART-'+crypto.randomUUID();
    part={id,name:name||code,code,pending:true};
    pendingByKey.set(key,part);pendingById.set(id,part);
    staged.push(db.prepare(
      'INSERT OR IGNORE INTO pl_route_part_catalog(id,part_name,part_code,name_key,merged_into) VALUES(?,?,?,?,?)'
    ).bind(id,part.name,code,'pending:'+key,PENDING_ROUTE_PART));
    return part;
  }
  const resolved=[];
  for(const item of lines){
    const fields=routePartFields(item);
    if(!fields)throw Error('Nieprawidłowa nazwa lub indeks części.');
    let part=active.get(fields.id);
    if(!part&&fields.id&&!pendingById.has(fields.id)){
      const old=await db.prepare('SELECT id,part_name AS name,part_code AS code,merged_into AS mergedInto FROM pl_route_part_catalog WHERE id=?').bind(fields.id).first();
      part=await resolveActiveRow(db,old);
    }
    if(!part)part=exactRoutePartMatch(fields.name,fields.code,catalogue.parts);
    if(!part)part=queue(fields.name,fields.code);
    if(!part)throw Error('Nie udało się rozpoznać nazwy części.');
    const raw=String(item.rawPartName||'').trim();
    if(raw&&raw.length<=180&&exactRoutePartKey(raw)!==exactRoutePartKey(fields.name)&&
       !exactRoutePartMatch(raw,'',catalogue.parts)){
      queue(raw);
    }
    resolved.push({catalogPartId:part.id,partName:part.name,partCode:part.code,quantity:item.quantity});
  }
  // D1 batch is atomic within each chunk. If another worker inserted an
  // identical pending name concurrently, use its persisted ID.
  for(let i=0;i<staged.length;i+=90)await db.batch(staged.slice(i,i+90));
  if(staged.length){
    const actual=await listRoutePartsWithAliases(db,true);
    const saved=new Map(actual.pending.map(p=>[exactRoutePartKey(p.name),p]));
    for(const line of resolved){
      if(!pendingById.has(line.catalogPartId))continue;
      const found=saved.get(exactRoutePartKey(line.partName));
      if(!found)throw Error('Nie udało się zapisać zgłoszenia części. Spróbuj ponownie.');
      line.catalogPartId=found.id;
    }
  }
  return resolved;
}

export async function createRoutePart(db,value){
  const fields=routePartFields(value);
  if(!fields||fields.id)return {error:'Podaj prawidłową nazwę lub indeks części.'};
  await ensureRoutePartsSchema(db);
  const catalogue=await listRoutePartsWithAliases(db,true);
  if(catalogue.truncated)return {error:'Katalog przekracza limit.',conflict:true};
  if(exactRoutePartMatch(fields.name,fields.code,catalogue.parts))
    return {error:'Taka część lub alias już istnieje. Użyj istniejącej pozycji.',conflict:true};
  const exists=await db.prepare(
    'SELECT id FROM pl_route_part_catalog WHERE name_key=?'
  ).bind(fields.key).first();
  if(exists)return {error:'Część o tej nazwie już istnieje. Wybierz ją z katalogu.',conflict:true};
  const id='PL-RPART-'+crypto.randomUUID();
  let aliases;
  try{aliases=await aliasStatements(db,id,fields.key,value.aliases);}
  catch(error){if(/^(Alias „|Podaj maksymalnie|Nieprawidłowa nazwa aliasu)/.test(error.message))return {error:error.message,conflict:true};throw error;}
  let stockDisplay;
  try{stockDisplay=await tychStockDisplayStatements(db,fields.code,value.stockDisplayName);}
  catch(error){return {error:error.message,conflict:true};}
  await db.batch([db.prepare(
    'INSERT INTO pl_route_part_catalog(id,part_name,part_code,name_key) VALUES(?,?,?,?)'
  ).bind(id,fields.name||fields.code,fields.code,fields.key),...aliases,...stockDisplay]);
  return {part:{id,name:fields.name||fields.code,code:fields.code}};
}

export async function updateRoutePart(db,id,value){
  if(!/^PL-RPART-[a-f0-9-]{36}$/.test(String(id||'')))
    return {error:'Nieprawidłowy identyfikator części.'};
  const fields=routePartFields(value);
  if(!fields||fields.id)return {error:'Podaj prawidłowe dane części.'};
  if(!await routePartsTableExists(db))return {error:'Nie ma jeszcze katalogu części.'};
  const current=await db.prepare(
    "SELECT id FROM pl_route_part_catalog WHERE id=? AND (merged_into IS NULL OR merged_into='__PENDING__')"
  ).bind(id).first();
  if(!current)return {error:'Część nie istnieje lub została scalona.'};
  const catalogue=await listRoutePartsWithAliases(db);
  if(catalogue.truncated)return {error:'Katalog przekracza limit.',conflict:true};
  const nameKey=exactRoutePartKey(fields.name||fields.code);
  if(catalogue.parts.some(p=>p.id!==id&&[p.name,...p.aliases].some(a=>exactRoutePartKey(a)===nameKey)))
    return {error:'Taka część lub alias już istnieje. Użyj opcji scalania.',conflict:true};
  const duplicate=await db.prepare(
    'SELECT id FROM pl_route_part_catalog WHERE name_key=? AND id<>?'
  ).bind(fields.key,id).first();
  if(duplicate)return {error:'Taka nazwa istnieje. Użyj opcji scalania części.',conflict:true};
  let aliases;
  try{aliases=await aliasStatements(db,id,fields.key,value.aliases);}
  catch(error){if(/^(Alias „|Podaj maksymalnie|Nieprawidłowa nazwa aliasu)/.test(error.message))return {error:error.message,conflict:true};throw error;}
  let stockDisplay;
  try{stockDisplay=await tychStockDisplayStatements(db,fields.code,value.stockDisplayName);}
  catch(error){return {error:error.message,conflict:true};}
  await db.batch([db.prepare(
    "UPDATE pl_route_part_catalog SET part_name=?,part_code=?,name_key=?,merged_into=NULL,"+
    "updated_at=CURRENT_TIMESTAMP WHERE id=? AND (merged_into IS NULL OR merged_into='__PENDING__')"
  ).bind(fields.name||fields.code,fields.code,fields.key,id),...aliases,...stockDisplay]);
  return {part:{id,name:fields.name||fields.code,code:fields.code}};
}

export async function mergeRouteParts(db,sourceId,targetId){
  const valid=id=>/^PL-RPART-[a-f0-9-]{36}$/.test(String(id||''));
  if(!valid(sourceId)||!valid(targetId)||sourceId===targetId)
    return {error:'Wybierz dwie różne części z katalogu.'};
  if(!await routePartsTableExists(db))return {error:'Nie ma jeszcze katalogu części.'};
  const rows=(await db.prepare(
    'SELECT id,merged_into AS mergedInto FROM pl_route_part_catalog WHERE id IN (?,?)'
  ).bind(sourceId,targetId).all()).results||[];
  const source=rows.find(row=>row.id===sourceId),target=rows.find(row=>row.id===targetId);
  if(!source||!target||target.mergedInto||(source.mergedInto&&source.mergedInto!==PENDING_ROUTE_PART))
    return {error:'Część docelowa musi być aktywna, a źródło niescalone.'};
  const statements=[];
  if(await routePartsLineColumnExists(db)){
    statements.push(db.prepare(
      'UPDATE pl_route_lines SET catalog_part_id=? WHERE catalog_part_id=?'
    ).bind(targetId,sourceId));
  }
  statements.push(db.prepare(
    "UPDATE pl_route_part_catalog SET merged_into=?,updated_at=CURRENT_TIMESTAMP "+
    "WHERE id=? AND (merged_into IS NULL OR merged_into='__PENDING__')"
  ).bind(targetId,sourceId));
  const results=await db.batch(statements);
  if(Number(results[results.length-1]?.meta?.changes||0)!==1)
    return {error:'Nie udało się scalić części. Odśwież katalog.'};
  return {merged:true,remapped:statements.length>1?Number(results[0]?.meta?.changes||0):0};
}

export async function importPreviousRouteParts(db,limit=100){
  await ensureRoutePartsSchema(db);
  const hasPresentation=(await db.prepare('PRAGMA table_info(pl_routes)').all())
    .results?.some(row=>row.name==='is_presentation');
  const onlyReal=hasPresentation?'AND COALESCE(r.is_presentation,0)=0 ':'';
  const sql='SELECT l.route_id AS routeId,l.position,l.part_code AS partCode,'+
    'l.part_name AS partName,l.quantity FROM pl_route_lines l '+
    'JOIN pl_routes r ON r.id=l.route_id WHERE l.catalog_part_id IS NULL '+
    onlyReal+'ORDER BY r.route_date DESC,l.route_id,l.position LIMIT ?';
  const rows=(await db.prepare(sql).bind(Math.max(1,Math.min(100,limit))).all()).results||[];
  if(!rows.length)return {imported:0,remaining:0};
  const parts=await resolveRouteParts(db,rows);
  const stmts=rows.map((line,i)=>db.prepare(
    'UPDATE pl_route_lines SET catalog_part_id=? WHERE route_id=? '+
    'AND position=? AND catalog_part_id IS NULL'
  ).bind(parts[i].catalogPartId,line.routeId,line.position));
  const result=await db.batch(stmts);
  const imported=result.reduce((s,r)=>s+Number(r?.meta?.changes||0),0);
  const remaining=await db.prepare(
    'SELECT COUNT(*) AS n FROM pl_route_lines l JOIN pl_routes r ON r.id=l.route_id '+
    'WHERE l.catalog_part_id IS NULL '+onlyReal
  ).first();
  return {imported,remaining:Number(remaining?.n||0)};
}

// Shared read contract for Office and mobile. Keep saved line positions and quantities intact.
export function routePartReadFields(canonical){
  return canonical
    ?'COALESCE((SELECT p.part_code FROM pl_route_part_catalog p WHERE p.id=pl_route_lines.catalog_part_id),part_code) AS partCode,'+
      'COALESCE((SELECT p.part_name FROM pl_route_part_catalog p WHERE p.id=pl_route_lines.catalog_part_id),part_name) AS partName,'
    :'part_code AS partCode,part_name AS partName,';
}

// Reject inconsistent saved allocations instead of silently omitting any parts.
export function readCheckedLocationPlan(raw,lines){
  if(raw==null||raw==='')return null; // historical route without a location breakdown
  const plan=JSON.parse(raw);
  if(plan?.version!==1||!Array.isArray(plan.locations)||!plan.locations.length)throw Error('Invalid saved location plan');
  const expected=new Map(),totals=new Map(),groups=new Set();
  for(const line of lines){
    const p=Number(line.position),q=Number(line.quantity);
    if(!Number.isSafeInteger(p)||p<1||expected.has(p)||!Number.isSafeInteger(q)||q<1)throw Error('Invalid route line');
    expected.set(p,q);
  }
  for(const group of plan.locations){
    const p=Number(group?.position);
    if(!Number.isSafeInteger(p)||p<0||groups.has(p)||!Array.isArray(group.parts))throw Error('Invalid location group');
    groups.add(p);
    for(const item of group.parts){
      const pos=Number(item?.linePosition),q=Number(item?.quantity);
      if(!expected.has(pos)||!Number.isSafeInteger(q)||q<1)throw Error('Invalid location part reference');
      totals.set(pos,(totals.get(pos)||0)+q);
    }
  }
  if([...expected].some(([p,q])=>totals.get(p)!==q))throw Error('Location quantities do not match route totals');
  return plan;
}

// A display label belongs to the existing stock part, never to its OCR name.
// Separate storage prevents the label from entering route matching or documents.
export async function hasTychyStockDisplayNames(db){
  return Boolean(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pl_tychy_stock_display_names'").first());
}
export async function readTychyRouteStockDisplayNames(db){
  if(!await hasTychyStockDisplayNames(db))return new Map();
  const indexed=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pl_part_index_migrations'").first();
  const rows=(await db.prepare(
    'SELECT r.id,d.display_name AS displayName FROM pl_route_part_catalog r '+
    'JOIN parts p ON p.active=1 '+
    (indexed?'LEFT JOIN pl_part_index_migrations i ON i.part_id=p.id ':'')+
    'JOIN pl_tychy_stock_display_names d ON d.part_id=p.id '+
    'WHERE r.merged_into IS NULL AND (r.part_code=p.part_number'+(indexed?' OR r.part_code=i.new_index':'')+')'
  ).all()).results||[];
  return new Map(rows.map(row=>[row.id,row.displayName]));
}
async function tychStockDisplayStatements(db,code,value){
  if(value===undefined)return [];
  if(typeof value!=='string'||value.trim().length>180||/[\u0000-\u001f\u007f]/.test(value))
    throw Error('Podaj poprawną nazwę wyświetlaną w stanach (maks. 180 znaków).');
  const label=value.trim();
  if(!label&&!await hasTychyStockDisplayNames(db))return [];
  if(!/^MG-[0-9]{3}-[0-9]{3}$/.test(code)){
    if(!label)return [];
    throw Error('Najpierw przypisz części indeks magazynowy MG.');
  }
  const indexed=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pl_part_index_migrations'").first();
  const rows=(await db.prepare(
    'SELECT p.id FROM parts p '+(indexed?'LEFT JOIN pl_part_index_migrations i ON i.part_id=p.id ':'')+
    'WHERE p.active=1 AND (p.part_number=?'+(indexed?' OR i.new_index=?':'')+') LIMIT 2'
  ).bind(...(indexed?[code,code]:[code])).all()).results||[];
  if(rows.length!==1){
    if(!label)return [];
    throw Error('Indeks MG musi wskazywać jedną aktywną część magazynową.');
  }
  if(!label)return [db.prepare('DELETE FROM pl_tychy_stock_display_names WHERE part_id=?').bind(rows[0].id)];
  await db.prepare('CREATE TABLE IF NOT EXISTS pl_tychy_stock_display_names ('+
    'part_id TEXT PRIMARY KEY REFERENCES parts(id) ON DELETE CASCADE,display_name TEXT NOT NULL)').run();
  return [db.prepare('INSERT INTO pl_tychy_stock_display_names(part_id,display_name) VALUES(?,?) '+
    'ON CONFLICT(part_id) DO UPDATE SET display_name=excluded.display_name').bind(rows[0].id,label)];
}
