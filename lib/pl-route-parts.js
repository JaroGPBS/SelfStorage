// PL route-only parts catalogue. Independent of warehouse stock; optional index for later linkage.
const REMOVED_ROUTE_PART='__REMOVED__';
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
export async function listRoutePartsWithAliases(db){
  if(!await routePartsTableExists(db))return {parts:[],truncated:false};
  const limit=6000;
  const rows=(await db.prepare(
    'SELECT id,part_name AS name,part_code AS code,merged_into AS mergedInto '+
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
    for(const alias of [row.name,row.code])if(alias&&!canonical.aliases.includes(alias))
      canonical.aliases.push(alias);
  }
  return {parts:[...active.values()].sort((a,b)=>a.name.localeCompare(b.name,'pl')),truncated};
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
    if(row.mergedInto===REMOVED_ROUTE_PART||seen.has(row.id))return null;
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
    "WITH RECURSIVE tree(id) AS (SELECT id FROM pl_route_part_catalog WHERE id=? AND merged_into IS NULL "+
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
export async function seedStarterRouteParts(db){
  await ensureRoutePartsSchema(db);
  const statements=[],conflicts=[];
  let added=0,aliasesAdded=0;
  for(const item of STARTER_ROUTE_PARTS){
    const fields=routePartFields(item);
    const existing=await db.prepare(
      'SELECT id,merged_into AS mergedInto FROM pl_route_part_catalog WHERE name_key=?'
    ).bind(fields.key).first();
    if(existing?.mergedInto){conflicts.push(item.name);continue;}
    const id=existing?.id||'PL-RPART-'+crypto.randomUUID();
    let aliases=[];
    for(const alias of item.aliases){
      try{aliases.push(...await aliasStatements(db,id,fields.key,[alias]));}
      catch(error){if(!String(error?.message||'').startsWith('Alias „'))throw error;conflicts.push(alias);}
    }
    if(!existing){
      statements.push(db.prepare(
        "INSERT INTO pl_route_part_catalog(id,part_name,part_code,name_key) VALUES(?,?,'',?)"
      ).bind(id,item.name,fields.key));added++;
    }
    statements.push(...aliases);aliasesAdded+=aliases.length;
  }
  if(statements.length)await db.batch(statements);
  return {added,aliasesAdded,conflicts};
}

// Resolve a chosen catalogue ID, or register new free text once.
// The canonical ID (not the visible spelling) is persisted with each route line.
export async function resolveRouteParts(db,lines){
  await ensureRoutePartsSchema(db);
  const resolved=[];
  for(const item of lines){
    const fields=routePartFields(item);
    if(!fields)throw Error('Nieprawidłowa nazwa lub indeks części.');
    let part=null;
    if(fields.id){
      part=await db.prepare(
        'SELECT id,part_name AS name,part_code AS code,merged_into AS mergedInto '+
        'FROM pl_route_part_catalog WHERE id=?'
      ).bind(fields.id).first();
      if(!part)throw Error('Wybrana część nie istnieje już w katalogu. Wybierz ponownie.');
      part=await resolveActiveRow(db,part);
      if(!part)throw Error('Część została usunięta lub scalona. Odśwież formularz.');
    }else{
      // Deduplicate regardless of case, Polish accents or surplus spaces.
      await db.prepare(
        'INSERT OR IGNORE INTO pl_route_part_catalog(id,part_name,part_code,name_key) '+
        'VALUES(?,?,?,?)'
      ).bind('PL-RPART-'+crypto.randomUUID(),fields.name||fields.code,fields.code,fields.key).run();
      part=await db.prepare(
        'SELECT id,part_name AS name,part_code AS code,merged_into AS mergedInto '+
        'FROM pl_route_part_catalog WHERE name_key=?'
      ).bind(fields.key).first();
      // A merged old spelling remains an alias for the target canonical ID.
      part=await resolveActiveRow(db,part);
      if(!part)throw Error('Nie udało się dopasować części do katalogu.');
      // An existing canonical part may not yet have had an index recorded.
      // Do not silently overwrite an Admin-maintained index with free text.
    }
    resolved.push({catalogPartId:part.id,partName:part.name,
      partCode:part.code,quantity:item.quantity});
  }
  return resolved;
}

export async function createRoutePart(db,value){
  const fields=routePartFields(value);
  if(!fields||fields.id)return {error:'Podaj prawidłową nazwę lub indeks części.'};
  await ensureRoutePartsSchema(db);
  const exists=await db.prepare(
    'SELECT id FROM pl_route_part_catalog WHERE name_key=?'
  ).bind(fields.key).first();
  if(exists)return {error:'Część o tej nazwie już istnieje. Wybierz ją z katalogu.',conflict:true};
  const id='PL-RPART-'+crypto.randomUUID();
  let aliases;
  try{aliases=await aliasStatements(db,id,fields.key,value.aliases);}
  catch(error){if(/^(Alias „|Podaj maksymalnie|Nieprawidłowa nazwa aliasu)/.test(error.message))return {error:error.message,conflict:true};throw error;}
  await db.batch([db.prepare(
    'INSERT INTO pl_route_part_catalog(id,part_name,part_code,name_key) VALUES(?,?,?,?)'
  ).bind(id,fields.name||fields.code,fields.code,fields.key),...aliases]);
  return {part:{id,name:fields.name||fields.code,code:fields.code}};
}

export async function updateRoutePart(db,id,value){
  if(!/^PL-RPART-[a-f0-9-]{36}$/.test(String(id||'')))
    return {error:'Nieprawidłowy identyfikator części.'};
  const fields=routePartFields(value);
  if(!fields||fields.id)return {error:'Podaj prawidłowe dane części.'};
  if(!await routePartsTableExists(db))return {error:'Nie ma jeszcze katalogu części.'};
  const current=await db.prepare(
    'SELECT id FROM pl_route_part_catalog WHERE id=? AND merged_into IS NULL'
  ).bind(id).first();
  if(!current)return {error:'Część nie istnieje lub została scalona.'};
  const duplicate=await db.prepare(
    'SELECT id FROM pl_route_part_catalog WHERE name_key=? AND id<>?'
  ).bind(fields.key,id).first();
  if(duplicate)return {error:'Taka nazwa istnieje. Użyj opcji scalania części.',conflict:true};
  let aliases;
  try{aliases=await aliasStatements(db,id,fields.key,value.aliases);}
  catch(error){if(/^(Alias „|Podaj maksymalnie|Nieprawidłowa nazwa aliasu)/.test(error.message))return {error:error.message,conflict:true};throw error;}
  await db.batch([db.prepare(
    'UPDATE pl_route_part_catalog SET part_name=?,part_code=?,name_key=?,'+
    'updated_at=CURRENT_TIMESTAMP WHERE id=? AND merged_into IS NULL'
  ).bind(fields.name||fields.code,fields.code,fields.key,id),...aliases]);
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
  if(rows.length!==2||rows.some(row=>row.mergedInto))
    return {error:'Wybrane części muszą być aktywne i niescalone.'};
  const statements=[];
  if(await routePartsLineColumnExists(db)){
    statements.push(db.prepare(
      'UPDATE pl_route_lines SET catalog_part_id=? WHERE catalog_part_id=?'
    ).bind(targetId,sourceId));
  }
  statements.push(db.prepare(
    'UPDATE pl_route_part_catalog SET merged_into=?,updated_at=CURRENT_TIMESTAMP '+
    'WHERE id=? AND merged_into IS NULL'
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
