// Shared D1 catalogue data for the Belleville CMR.
// Part weights are stored by existing part ID; no duplicate parts catalogue.
const TYPE_RE=/^[A-Z0-9][A-Z0-9 _.-]{0,39}$/;
const ID_RE=/^[A-Za-z0-9_-]{1,100}$/;
// Explicit module family avoids mixing similarly named CU/DUO units from
// Indoor, Bloq.it and NewGen. Existing plain-type D1 weights remain intact.
export const CMR_MODULE_GROUPS=[
  {name:'OUTDOOR',types:['FM','LQ','RQ','XS','ODL','ODR']},
  {name:'INDOOR',types:['CU','DUO','HICU','HIDUO','HI UNO','CU RJ45','HICU RJ45']},
  {name:'BLOQ.IT',types:['CU','DUO','CU OUT','DUO OUT']},
  {name:'NEWGEN',types:['CU','DUO L','DUO R']},
  {name:'INNE',types:['CUIND','EXTIND']}
];
export const CMR_MODULE_TYPES=CMR_MODULE_GROUPS.flatMap(group=>
  group.types.map(type=>group.name+' - '+type));
export function cmrWeight(value){
  if(value===null||value===undefined||String(value).trim()==='')return null;
  const n=Number(String(value).trim().replace(',','.'));
  if(!Number.isFinite(n)||n<0||n>100000||Math.abs(Math.round(n*1000)-n*1000)>0.000001)
    throw Error('Waga musi być liczbą od 0 do 100 000 kg (maks. 3 miejsca po przecinku).');
  return n;
}
export async function ensureCmrWeights(db){
  await db.prepare('CREATE TABLE IF NOT EXISTS cmr_part_weights ('+
    'part_id TEXT PRIMARY KEY REFERENCES parts(id),'+
    'weight_kg REAL NOT NULL CHECK(weight_kg>=0),'+
    'updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS cmr_module_weights ('+
    'module_type TEXT PRIMARY KEY,'+
    'weight_kg REAL NOT NULL CHECK(weight_kg>=0),'+
    'updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
}
export async function listCmrModuleWeights(db){
  await ensureCmrWeights(db);
  const rows=await db.prepare(
    'SELECT module_type AS moduleType,weight_kg AS weightKg '+
    'FROM cmr_module_weights ORDER BY module_type').all();
  return {types:CMR_MODULE_TYPES,weights:rows.results||[]};
}
// Migration is explicit and only invoked by the authenticated Admin editor.
const weightKey=value=>String(value??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
export function legacyWeightTargets(type){
 if(CMR_MODULE_TYPES.includes(type))return [];
 const key=weightKey(type);
 const full=CMR_MODULE_TYPES.filter(t=>weightKey(t)===key);
 if(full.length)return full;
 return CMR_MODULE_TYPES.filter(t=>weightKey(t.split(' - ')[1])===key);
}
export function planCmrWeightMigration(weights){
 const byType=new Map(weights.map(w=>[w.moduleType,w.weightKg]));
 const pending=weights.filter(w=>!CMR_MODULE_TYPES.includes(w.moduleType));
 const candidates=pending.map(w=>({...w,targets:legacyWeightTargets(w.moduleType)}));
 return candidates.map(w=>{
  const target=w.targets.length===1?w.targets[0]:null;
  const conflict=target&&(byType.has(target)&&byType.get(target)!==w.weightKg||
    candidates.some(x=>x.moduleType!==w.moduleType&&x.targets.length===1&&x.targets[0]===target&&x.weightKg!==w.weightKg));
  return {...w,target,automatic:Boolean(target&&!conflict)};
 });
}
export async function migrateCmrModuleWeights(db,actor,choice=null){
 const {weights}=await listCmrModuleWeights(db);
 const plan=planCmrWeightMigration(weights);
 let moves=plan.filter(p=>p.automatic).map(p=>({...p,destination:p.target}));
 if(choice){
  const p=plan.find(x=>x.moduleType===choice.source);
  if(!p||!CMR_MODULE_TYPES.includes(choice.target)||!p.targets.includes(choice.target)||p.weightKg!==choice.weightKg)
    throw Error('Wpis zmienił się lub wybrano niezgodny typ. Odśwież listę.');
  if(weights.some(w=>w.moduleType===choice.target&&w.weightKg!==p.weightKg))
    throw Error('Nowy typ ma już inną wagę. Najpierw porównaj obie wartości; nic nie nadpisano.');
  moves=[{...p,destination:choice.target}];
 }
 if(!moves.length)return {moved:0,remaining:plan.length};
 const statements=[];
 for(const m of moves){
  // Insert only if the original value still matches, never overwrite a target.
  statements.push(db.prepare('INSERT OR IGNORE INTO cmr_module_weights(module_type,weight_kg) SELECT ?,weight_kg FROM cmr_module_weights WHERE module_type=? AND weight_kg=?').bind(m.destination,m.moduleType,m.weightKg));
  // Delete only when the exact original value is preserved at the destination.
  statements.push(db.prepare('INSERT INTO panel_audit_log(id,actor_id,action,target_type,target_id,details) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM cmr_module_weights WHERE module_type=? AND weight_kg=?) AND EXISTS(SELECT 1 FROM cmr_module_weights WHERE module_type=? AND weight_kg=?)').bind(crypto.randomUUID(),actor,'CMR_WEIGHT_MIGRATE','MODULE_WEIGHT',m.moduleType,JSON.stringify({target:m.destination,weightKg:m.weightKg}),m.moduleType,m.weightKg,m.destination,m.weightKg));
  statements.push(db.prepare('DELETE FROM cmr_module_weights WHERE module_type=? AND weight_kg=? AND EXISTS(SELECT 1 FROM cmr_module_weights WHERE module_type=? AND weight_kg=?)').bind(m.moduleType,m.weightKg,m.destination,m.weightKg));
 }
 const result=await db.batch(statements);
 const moved=moves.reduce((n,m,i)=>n+Number(result[i*3+2]?.meta?.changes||0),0);
 return {moved,remaining:plan.length-moved};
}
export async function listCmrPartWeights(db){
  await ensureCmrWeights(db);
  const rows=await db.prepare('SELECT p.id,p.name,p.sap_number AS sap,'+
    'w.weight_kg AS weightKg FROM parts p '+
    'LEFT JOIN cmr_part_weights w ON w.part_id=p.id '+
    'WHERE p.active=1 ORDER BY p.name COLLATE NOCASE LIMIT 4000').all();
  return rows.results||[];
}
export async function saveCmrModuleWeight(db,type,value){
  const t=String(type||'').trim().replace(/\s+/g,' ').toUpperCase();
  if(!TYPE_RE.test(t))throw Error('Nieprawidłowy typ modułu.');
  const kg=cmrWeight(value);
  if(kg===null){
    await ensureCmrWeights(db);
    await db.prepare('DELETE FROM cmr_module_weights WHERE module_type=?').bind(t).run();
  }else{
    await ensureCmrWeights(db);
    await db.prepare('INSERT INTO cmr_module_weights(module_type,weight_kg) VALUES(?,?) '+
      'ON CONFLICT(module_type) DO UPDATE SET weight_kg=excluded.weight_kg,'+
      'updated_at=CURRENT_TIMESTAMP').bind(t,kg).run();
  }
  return {moduleType:t,weightKg:kg};
}
export function partWeightStatement(db,partId,value){
  if(!ID_RE.test(String(partId)))throw Error('Nieprawidłowa część.');
  const kg=cmrWeight(value);
  return kg===null
    ?db.prepare('DELETE FROM cmr_part_weights WHERE part_id=?').bind(partId)
    :db.prepare('INSERT INTO cmr_part_weights(part_id,weight_kg) VALUES(?,?) '+
      'ON CONFLICT(part_id) DO UPDATE SET weight_kg=excluded.weight_kg,'+
      'updated_at=CURRENT_TIMESTAMP').bind(partId,kg);
}
// Add the text column once per D1 binding; existing carrier rows stay intact.
const carrierSchemaReady=new WeakMap();
export async function ensureCmrCarriers(db){
  let pending=carrierSchemaReady.get(db);
  if(!pending){
    pending=(async()=>{
      await db.prepare("CREATE TABLE IF NOT EXISTS cmr_belleville_carriers ("+
        "id TEXT PRIMARY KEY,name TEXT NOT NULL COLLATE NOCASE UNIQUE,"+
        "address TEXT NOT NULL DEFAULT '',stamp_png_base64 TEXT,"+
        "cmr_field23_text TEXT NOT NULL DEFAULT '',"+
        "updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
      const columns=await db.prepare('PRAGMA table_info(cmr_belleville_carriers)').all();
      if(!(columns.results||[]).some(col=>col.name==='cmr_field23_text')){
        try{
          await db.prepare("ALTER TABLE cmr_belleville_carriers ADD COLUMN cmr_field23_text TEXT NOT NULL DEFAULT ''").run();
        }catch(error){
          if(!/duplicate column name/i.test(String(error?.message||'')))throw error;
        }
      }
    })();
    carrierSchemaReady.set(db,pending);
  }
  try{await pending;}catch(error){carrierSchemaReady.delete(db);throw error;}
}
export async function listCmrCarriers(db){
  await ensureCmrCarriers(db);
  const rows=await db.prepare(
    'SELECT id,name,address,cmr_field23_text AS cmrText '+
    'FROM cmr_belleville_carriers ORDER BY name COLLATE NOCASE').all();
  return rows.results||[];
}
export async function upsertCmrCarrier(db,body){
  const id=String(body?.id||'');
  const name=String(body?.name||'').trim();
  const address=String(body?.address||'').trim();
  if(name.length<2||name.length>120||/[\r\n<>]/.test(name)||
    address.length>1600||/[<>]/.test(address))
    throw Error('Sprawdź nazwę i adres przewoźnika.');
  if(typeof body?.cmrText!=='string')throw Error('Odśwież Office, aby edytować dane do pola 23 CMR.');
  const cmrText=body.cmrText.replace(/\r\n?/g,'\n').trim();
  if(cmrText.length>400||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(cmrText))
    throw Error('Dane do pola 23 CMR mogą mieć maksymalnie 400 znaków.');
  if(id&&!/^[0-9a-f-]{36}$/.test(id))throw Error('Nieprawidłowy przewoźnik.');
  await ensureCmrCarriers(db);
  const key=id||crypto.randomUUID();
  if(id){
    const old=await db.prepare('SELECT id FROM cmr_belleville_carriers WHERE id=?').bind(id).first();
    if(!old)throw Error('Przewoźnik został usunięty. Odśwież listę.');
    await db.prepare('UPDATE cmr_belleville_carriers SET name=?,address=?,'+
      'cmr_field23_text=?,stamp_png_base64=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?')
      .bind(name,address,cmrText,key).run();
  }else{
    await db.prepare('INSERT INTO cmr_belleville_carriers(id,name,address,cmr_field23_text) '+
      'VALUES(?,?,?,?)').bind(key,name,address,cmrText).run();
  }
  return {id:key,name,address,cmrText};
}
export async function deleteCmrCarrier(db,id){
  if(!/^[0-9a-f-]{36}$/.test(String(id)))throw Error('Nieprawidłowy przewoźnik.');
  await ensureCmrCarriers(db);
  await db.prepare('DELETE FROM cmr_belleville_carriers WHERE id=?').bind(id).run();
}
