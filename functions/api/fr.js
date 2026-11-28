// GPBS Storage FR: D1-only mobile gateway. Never reads Google Sheets / Apps Script.
// The signed D1 PIN cookie is issued by /api/pl/auth; FR-only crews use it here.
import {verifyInventoryPin} from '../../lib/belleville-inventory-pin.js';
import {readModuleScannerCatalog} from '../../lib/module-catalog.js';
import {verifyWorkerSession,workerJson} from '../../lib/pl-worker-auth.js';
import {getVehicleCatalogue} from '../../lib/vehicle-catalogue-service.js';
import {ensureFrCarClaims,normalPlate} from '../../lib/fr-car-claims.js';
import {ensureFrenchBoxSetup} from '../../lib/fr-fixed-box-setup.js';
import {BOX_CATALOG_SNAPSHOT} from '../../lib/box-catalog-20261111.js';
import {activeBoxCatalogItems,readFrBoxOfficeParts} from '../../lib/fr-box-office-stock.js';

// One authoritative, 78-item list for both self-service BOX warehouses.
const BOX_CATALOG_VERSION='FR-BOX-78-20261111';
const BOX_WAREHOUSES=new Map([['FR-TOULOUSE','Box Toulouse'],['FR-PARIS','Box Paryż']]);
const BOX_PARTS=new Map(BOX_CATALOG_SNAPSHOT.map(x=>[x.part_id,x]));
const fail=(message,status=400)=>workerJson({ok:false,error:message},status);
const clean=value=>String(value||'').trim();
const plate=value=>clean(value).toUpperCase().replace(/\s+/g,'');
const positive=n=>Number.isSafeInteger(n)&&n>0;
const uuid=()=>crypto.randomUUID();
const entryCode=value=>clean(value).toUpperCase();
const validId=value=>typeof value==='string'&&value.length>=8&&value.length<=120&&/^[A-Za-z0-9_-]+$/.test(value);

async function ready(db){
  const r=await db.prepare(
    "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ("+
    "'fr_warehouse_qr','fr_vehicle_usage','fr_visits','fr_sessions','fr_session_lines',"+
    "'fr_vehicle_events','fr_vehicle_event_lines','fr_vehicle_event_fingerprints','vehicle_stock','vehicles',"+
    "'fr_crew_stock','fr_crew_first_inventory','fr_crew_stock_revisions')"
  ).first();
  return Number(r?.n)===13;
}
// Non-destructive first-use bootstrap. Never updates existing warehouse quantities.
async function ensureSchema(db){
  if(await ready(db))return;
  // First-time schema bootstrap requires actual warehouse rows for the fixed QR codes.
  await ensureFrenchBoxSetup(db);
  const ddl=[
    "CREATE TABLE IF NOT EXISTS vehicles ("+
      "id TEXT PRIMARY KEY,registration_number TEXT NOT NULL UNIQUE COLLATE NOCASE,"+
      "active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),"+
      "created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TABLE IF NOT EXISTS vehicle_stock ("+
      "vehicle_id TEXT NOT NULL,part_id TEXT NOT NULL,"+
      "quantity INTEGER NOT NULL CHECK(quantity>=0),"+
      "updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,"+
      "PRIMARY KEY(vehicle_id,part_id),"+
      "FOREIGN KEY(vehicle_id) REFERENCES vehicles(id),"+
      "FOREIGN KEY(part_id) REFERENCES parts(id))",
    "CREATE TABLE IF NOT EXISTS fr_warehouse_qr ("+
      "warehouse_id TEXT PRIMARY KEY REFERENCES warehouses(id),"+
      "code TEXT NOT NULL UNIQUE)",
    "CREATE TABLE IF NOT EXISTS fr_vehicle_usage ("+
      "user_id TEXT PRIMARY KEY REFERENCES users(id),"+
      "vehicle_id TEXT NOT NULL REFERENCES vehicles(id),"+
      "assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE INDEX IF NOT EXISTS idx_fr_vehicle_usage_vehicle ON fr_vehicle_usage(vehicle_id)",
    "CREATE TABLE IF NOT EXISTS fr_visits ("+
      "id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),"+
      "vehicle_id TEXT NOT NULL REFERENCES vehicles(id),"+
      "warehouse_id TEXT NOT NULL REFERENCES warehouses(id),"+
      "started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,ended_at TEXT,"+
      "status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ENDED')))",
    "CREATE INDEX IF NOT EXISTS idx_fr_visits_user ON fr_visits(user_id,started_at)",
    "CREATE INDEX IF NOT EXISTS idx_fr_visits_warehouse ON fr_visits(warehouse_id,started_at)",
    "CREATE TABLE IF NOT EXISTS fr_sessions ("+
      "id TEXT PRIMARY KEY,visit_id TEXT NOT NULL REFERENCES fr_visits(id),"+
      "user_id TEXT NOT NULL REFERENCES users(id),"+
      "vehicle_id TEXT NOT NULL REFERENCES vehicles(id),"+
      "warehouse_id TEXT NOT NULL REFERENCES warehouses(id),"+
      "content_hash TEXT NOT NULL,comment TEXT,"+
      "saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE INDEX IF NOT EXISTS idx_fr_sessions_warehouse ON fr_sessions(warehouse_id,saved_at)",
    "CREATE TABLE IF NOT EXISTS fr_session_lines ("+
      "session_id TEXT NOT NULL REFERENCES fr_sessions(id),"+
      "direction TEXT NOT NULL CHECK(direction IN ('POBRANIE','ZWROT')),"+
      "part_id TEXT NOT NULL REFERENCES parts(id),"+
      "quantity INTEGER NOT NULL CHECK(quantity>0),"+
      "PRIMARY KEY(session_id,direction,part_id))",
    "CREATE INDEX IF NOT EXISTS idx_fr_session_lines_part ON fr_session_lines(part_id)",
    "CREATE TABLE IF NOT EXISTS fr_vehicle_events ("+
      "id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),"+
      "vehicle_id TEXT NOT NULL REFERENCES vehicles(id),"+
      "type TEXT NOT NULL CHECK(type IN ('INWENTARYZACJA','RECZNA')),"+
      "event_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TABLE IF NOT EXISTS fr_vehicle_event_lines ("+
      "event_id TEXT NOT NULL REFERENCES fr_vehicle_events(id),"+
      "part_id TEXT NOT NULL REFERENCES parts(id),"+
      "quantity_before INTEGER,quantity_after INTEGER NOT NULL CHECK(quantity_after>=0),"+
      "PRIMARY KEY(event_id,part_id))",
    "CREATE TABLE IF NOT EXISTS fr_vehicle_event_fingerprints ("+
      "event_id TEXT PRIMARY KEY REFERENCES fr_vehicle_events(id),"+
      "content_hash TEXT NOT NULL)",
    // France only: team stock must NOT be shared by license plate.
    "CREATE TABLE IF NOT EXISTS fr_crew_stock ("+
      "user_id TEXT NOT NULL REFERENCES users(id),"+
      "part_id TEXT NOT NULL REFERENCES parts(id),"+
      "quantity INTEGER NOT NULL CHECK(quantity>=0),"+
      "updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,"+
      "PRIMARY KEY(user_id,part_id))",
    "CREATE TABLE IF NOT EXISTS fr_crew_first_inventory ("+
      "user_id TEXT PRIMARY KEY REFERENCES users(id),"+
      "event_id TEXT NOT NULL REFERENCES fr_vehicle_events(id),"+
      "completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TABLE IF NOT EXISTS fr_crew_stock_revisions ("+
      "user_id TEXT PRIMARY KEY REFERENCES users(id),"+
      "revision INTEGER NOT NULL DEFAULT 0,"+
      "updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
  ];
  for(const sql of ddl)await db.prepare(sql).run();
  await db.prepare(
    "INSERT INTO fr_warehouse_qr(warehouse_id,code) VALUES "+
    "('FR-TOULOUSE','MAG-TL7A2Q'),('FR-PARIS','MAG-PA5A4B') "+
    "ON CONFLICT(warehouse_id) DO NOTHING"
  ).run();
  if(!await ready(db))throw Error('Nie udało się przygotować tabel francuskich w D1.');
}

async function vehicle(db,userId){
  return db.prepare(
    'SELECT v.id,v.registration_number FROM fr_vehicle_usage a '+
    'JOIN vehicles v ON v.id=a.vehicle_id WHERE a.user_id=? AND v.active=1'
  ).bind(userId).first();
}
// JJ is the protected owner. Operational FR visits require an internal vehicle
// reference in the existing schema, but the owner must not enter a real plate.
// Create a dedicated administrative reference only when JJ actually needs it.
function isOwnerAdmin(user){
  return user?.role==='ADMIN' && String(user?.nickname||'').trim().toUpperCase()==='JJ';
}
async function operationalVehicle(db,user){
  const assigned=await vehicle(db,user.id);
  if(assigned || !isOwnerAdmin(user))return assigned;
  const internalId='GPBS-V-ADMIN-JJ';
  const internalCode='GPBS-ADMIN-JJ';
  await db.prepare(
    'INSERT OR IGNORE INTO vehicles(id,registration_number,active) VALUES(?,?,1)'
  ).bind(internalId,internalCode).run();
  const record=await db.prepare(
    'SELECT id,registration_number FROM vehicles WHERE id=? AND active=1'
  ).bind(internalId).first();
  if(!record)throw Error('Administracyjny dostęp do magazynu jest niedostępny.');
  await db.prepare(
    'INSERT OR IGNORE INTO fr_vehicle_usage(user_id,vehicle_id,assigned_at) VALUES(?,?,CURRENT_TIMESTAMP)'
  ).bind(user.id,record.id).run();
  return vehicle(db,user.id);
}
async function hasCrewVehicleInventory(db,userId,_vehicleId){
  // First inventory is per crew, not per vehicle registration.
  const row=await db.prepare(
    'SELECT 1 FROM fr_crew_first_inventory WHERE user_id=? LIMIT 1'
  ).bind(userId).first();
  return Boolean(row);
}
async function crewStockVersion(db,userId){
  const row=await db.prepare(
    'SELECT revision FROM fr_crew_stock_revisions WHERE user_id=?'
  ).bind(userId).first();
  return Math.max(0,Number(row?.revision||0));
}
async function parts(db){
  const staged=!!await db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='fr_stock_import_20261107'"
  ).first();
  const indexed=!!await db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='pl_part_index_migrations'"
  ).first();
  const sql='SELECT p.id,p.name,p.part_number,p.sap_number,'+
    (staged?'s.source_code':'NULL AS source_code')+','+
    (indexed?'ix.old_index,ix.new_index':'NULL AS old_index,NULL AS new_index')+
    ' FROM parts p '+
    (staged?'LEFT JOIN fr_stock_import_20261107 s ON s.part_id=p.id ':'')+
    (indexed?'LEFT JOIN pl_part_index_migrations ix ON ix.part_id=p.id ':'')+
    ' WHERE p.active=1 ORDER BY p.name COLLATE NOCASE LIMIT 3000';
  return (await db.prepare(sql).all()).results||[];
}
function codeForPart(p){return p.source_code||p.old_index||p.new_index||p.part_number||p.id;}
// Resolve only parts assigned to this BOX. A globally valid part code
// must never create a new stock row in a box that does not list that part.
async function resolveParts(db,items,warehouseId){
  const newBox=warehouseId.startsWith('FR-BOX-');
  let warehouse=BOX_WAREHOUSES.get(warehouseId);
  if(newBox){
    const active=await db.prepare(
      "SELECT w.name FROM warehouses w JOIN fr_warehouse_qr q ON q.warehouse_id=w.id "+
      "WHERE w.id=? AND w.country_code='FR' AND w.active=1"
    ).bind(warehouseId).first();
    warehouse=active?.name;
  }
  if(!warehouse)throw Error('Nieprawidłowy lub nieaktywny magazyn BOX.');
  const activeItems=await activeBoxCatalogItems(db);
  const allowed=new Map(activeItems.map(item=>[item.part_id,item]));
  const catalogue=(await parts(db)).filter(p=>allowed.has(p.id));
  const mapping=new Map();
  for(const p of catalogue){
    const box=allowed.get(p.id);
    for(const code of [p.id,p.part_number,p.sap_number,p.source_code,p.old_index,
      p.new_index,box.source_code,box.legacy_index,box.sap]){
      if(!code)continue;
      const key=entryCode(code);
      if(mapping.has(key)&&mapping.get(key)?.id!==p.id)
        mapping.set(key,null); // Reject ambiguous aliases.
      else if(!mapping.has(key))mapping.set(key,p);
    }
  }
  const result=new Map();
  for(const item of items){
    const code=entryCode(item?.kod||item?.code||item?.indexQr);
    const qty=Number(item?.ilosc??item?.qty);
    if(!code||!positive(qty))throw Error('Sprawdź kod części i ilość.');
    const p=mapping.get(code);
    if(!p)throw Error('Ta część nie jest przypisana do magazynu '+warehouse+'.');
    result.set(p.id,{part:p,qty:(result.get(p.id)?.qty||0)+qty});
  }
  return result;
}
async function fingerprint(data){
  const encoded=new TextEncoder().encode(JSON.stringify(data));
  const digest=await crypto.subtle.digest('SHA-256',encoded);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
// Assign the vehicle directly to the crew after PIN login. The vehicle (not
// the crew) owns its stock, so multiple crews may use the same registration.
// No Admin approval or inventory is required just to record a plate.
async function assignVehicle(db,user,value){
  const number=normalPlate(value);
  if(!number)throw Error('Podaj poprawny numer rejestracyjny samochodu.');
  const own=await vehicle(db,user.id);
  if(own?.registration_number===number){
    await db.prepare(
      "DELETE FROM fr_car_claims WHERE user_id=? AND status='PENDING'"
    ).bind(user.id).run();
    return {id:own.id,registration_number:number,wymagaZatwierdzenia:false};
  }
  if(own){
    const active=await db.prepare(
      "SELECT 1 FROM fr_visits WHERE user_id=? AND status='ACTIVE' LIMIT 1"
    ).bind(user.id).first();
    if(active)throw Error('Najpierw zakończ aktualną wizytę przed zmianą samochodu.');
  }
  const existing=await db.prepare(
    'SELECT id,active FROM vehicles WHERE registration_number=? COLLATE NOCASE'
  ).bind(number).first();
  if(existing&&Number(existing.active)===0)
    throw Error('Ten samochód jest nieaktywny. Skontaktuj się z administratorem.');
  if(!existing){
    await db.prepare(
      'INSERT OR IGNORE INTO vehicles(id,registration_number,active) VALUES(?,?,1)'
    ).bind('GPBS-V-'+uuid(),number).run();
  }
  const found=await db.prepare(
    'SELECT id FROM vehicles WHERE registration_number=? COLLATE NOCASE AND active=1'
  ).bind(number).first();
  if(!found)throw Error('Nie udało się zapisać samochodu.');
  await db.batch([
    db.prepare(
      'INSERT INTO fr_vehicle_usage(user_id,vehicle_id,assigned_at) VALUES(?,?,CURRENT_TIMESTAMP) '+
      'ON CONFLICT(user_id) DO UPDATE SET vehicle_id=excluded.vehicle_id,assigned_at=CURRENT_TIMESTAMP'
    ).bind(user.id,found.id),
    db.prepare(
      "DELETE FROM fr_car_claims WHERE user_id=? AND status='PENDING'"
    ).bind(user.id)
  ]);
  return {id:found.id,registration_number:number,wymagaZatwierdzenia:false};
}
async function startVisit(db,user,data){
  const id=clean(data.idWizyty)||'WIZ-'+uuid();
  if(!validId(id))throw Error('Nieprawidłowy identyfikator wizyty.');
  const qr=entryCode(data.kodMagazynu).replace(/\s+/g,'');
  const matches=(await db.prepare(
    "SELECT q.warehouse_id,w.name FROM fr_warehouse_qr q JOIN warehouses w "+
    "ON w.id=q.warehouse_id WHERE q.code=? AND w.country_code='FR' AND w.active=1"
  ).bind(qr).all()).results||[];
  let warehouse=matches.length===1?matches[0]:null;
  if(!warehouse){
    // The original printed BOX codes are immutable. Older D1 databases may
    // have the QR table without its two rows: Admin can still display those
    // codes, but a direct QR lookup would otherwise reject them.
    const fixedBoxes={
      'MAG-TL7A2Q':'FR-TOULOUSE',
      'MAG-PA5A4B':'FR-PARIS'
    };
    const boxId=fixedBoxes[qr];
    if(boxId){
      const box=await db.prepare(
        "SELECT id AS warehouse_id,name FROM warehouses "+
        "WHERE id=? AND country_code='FR' AND active=1"
      ).bind(boxId).first();
      if(!box)throw Error(
        boxId==='FR-TOULOUSE'
          ?'Kod QR jest poprawny, ale Box Toulouse nie jest aktywny w systemie.'
          :'Kod QR jest poprawny, ale Box Paryż nie jest aktywny w systemie.'
      );
      await db.prepare(
        'INSERT OR IGNORE INTO fr_warehouse_qr(warehouse_id,code) VALUES(?,?)'
      ).bind(boxId,qr).run();
      warehouse=box;
    }
  }
  if(!warehouse)throw Error('Nieznany lub nieaktywny kod magazynu.');
  if(!await canUseFrWarehouse(db,user,warehouse.warehouse_id))throw Error('Brak dostępu do tego magazynu.');
  if(user.features?.pz===false&&user.features?.wz===false)throw Error('Brak uprawnień do przyjęć i wydań.');
  const car=await operationalVehicle(db,user);
  if(!car)throw Error('Najpierw wpisz numer rejestracyjny samochodu.');
  if(user.role!=='ADMIN'&&!await hasCrewVehicleInventory(db,user.id,car.id))
    throw Error('Najpierw wykonaj inwentaryzację samochodu.');
  const found=await db.prepare('SELECT * FROM fr_visits WHERE id=?').bind(id).first();
  if(found){
    if(found.user_id!==user.id||found.warehouse_id!==warehouse.warehouse_id||
       found.vehicle_id!==car.id)throw Error('Konflikt identyfikatora wizyty.');
    return {ok:true,duplicate:true,idWizyty:id,status:found.status==='ACTIVE'?'AKTYWNA':'ZAKOŃCZONA',
      magazyn:{id:warehouse.warehouse_id,nazwa:warehouse.name,kodQr:qr},start:found.started_at};
  }
  await db.prepare(
    'INSERT INTO fr_visits(id,user_id,vehicle_id,warehouse_id) VALUES(?,?,?,?)'
  ).bind(id,user.id,car.id,warehouse.warehouse_id).run();
  return {ok:true,idWizyty:id,status:'AKTYWNA',start:new Date().toISOString(),
    magazyn:{id:warehouse.warehouse_id,nazwa:warehouse.name,kodQr:qr}};
}
async function endVisit(db,user,data){
  const id=clean(data.idWizyty);
  if(!validId(id))throw Error('Nieprawidłowa wizyta.');
  const visit=await db.prepare('SELECT user_id,status FROM fr_visits WHERE id=?').bind(id).first();
  if(!visit||visit.user_id!==user.id)throw Error('Nie znaleziono wizyty ekipy.');
  if(visit.status==='ENDED')return {ok:true,duplicate:true,idWizyty:id,status:'ZAKOŃCZONA'};
  await db.prepare(
    "UPDATE fr_visits SET status='ENDED',ended_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='ACTIVE'"
  ).bind(id,user.id).run();
  return {ok:true,idWizyty:id,status:'ZAKOŃCZONA'};
}
async function saveSession(db,user,data){
  const sessionId=clean(data.idSesji),visitId=clean(data.idWizyty);
  if(!validId(sessionId)||!validId(visitId))throw Error('Nieprawidłowa sesja lub wizyta.');
  const visit=await db.prepare('SELECT * FROM fr_visits WHERE id=?').bind(visitId).first();
  if(!visit||visit.user_id!==user.id||visit.status!=='ACTIVE')
    throw Error('Wizyta nie jest aktywna.');
  if(visit.warehouse_id!==clean(data.idMagazynu))throw Error('Nieprawidłowy magazyn.');
  if(!await canUseFrWarehouse(db,user,visit.warehouse_id))throw Error('Brak dostępu do tego magazynu.');
  if((data.pobranie||[]).length&&user.features?.wz===false)throw Error('Brak uprawnień do wydań.');
  if((data.zwrot||[]).length&&user.features?.pz===false)throw Error('Brak uprawnień do przyjęć.');
  // An already open visit cannot write to a deactivated or archived warehouse.
  const enabled=await db.prepare('SELECT active FROM warehouses WHERE id=?')
    .bind(visit.warehouse_id).first();
  if(!enabled||Number(enabled.active)!==1)
    throw Error('Magazyn jest nieaktywny lub zarchiwizowany. Nie można zapisać operacji.');
  const activeCar=await operationalVehicle(db,user);
  if(!activeCar||activeCar.id!==visit.vehicle_id)throw Error('Samochód zmienił się w trakcie wizyty. Sprawdź przypisanie.');
  const pob=await resolveParts(db,data.pobranie||[],visit.warehouse_id);
  const zwr=await resolveParts(db,data.zwrot||[],visit.warehouse_id);
  if(!pob.size&&!zwr.size)throw Error('Brak części do zapisania.');
  const serial=m=>[...m.entries()].map(([id,x])=>[id,x.qty]).sort((a,b)=>a[0].localeCompare(b[0]));
  const hash=await fingerprint({visitId,pob:serial(pob),zwr:serial(zwr),comment:clean(data.komentarz)});
  const old=await db.prepare('SELECT content_hash FROM fr_sessions WHERE id=?').bind(sessionId).first();
  if(old){
    if(old.content_hash!==hash)throw Error('Sesja była zapisana z inną zawartością.');
    return {ok:true,duplicate:true,idSesji:sessionId,status:'ZAPISANA'};
  }
  if(user.role!=='ADMIN'&&!await hasCrewVehicleInventory(db,user.id,activeCar.id))
    throw Error('Najpierw wykonaj inwentaryzację samochodu.');
  const deltas=new Map();
  for(const [id,x] of pob)deltas.set(id,(deltas.get(id)||0)-x.qty);
  for(const [id,x] of zwr)deltas.set(id,(deltas.get(id)||0)+x.qty);
  // A physical pickup must not be blocked by an outdated warehouse count.
  // Record the shortage in the SAME D1 transaction as the session and stock.
  // Existing warehouse quantities remain nonnegative.
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS fr_stock_discrepancies ('+
    'session_id TEXT NOT NULL REFERENCES fr_sessions(id),'+
    'warehouse_id TEXT NOT NULL REFERENCES warehouses(id),'+
    'part_id TEXT NOT NULL REFERENCES parts(id),'+
    'stock_before INTEGER NOT NULL CHECK(stock_before>=0),'+
    'picked_qty INTEGER NOT NULL CHECK(picked_qty>0),'+
    'returned_qty INTEGER NOT NULL DEFAULT 0 CHECK(returned_qty>=0),'+
    'shortage_qty INTEGER NOT NULL CHECK(shortage_qty>0),'+
    "status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','RESOLVED')),"+
    'created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,'+
    'PRIMARY KEY(session_id,part_id))'
  ).run();
  const vehiclePartIds=new Set((await getVehicleCatalogue(db)).parts.filter(p=>p.id).map(p=>p.id));
  const statements=[
    db.prepare(
      'INSERT INTO fr_sessions(id,visit_id,user_id,vehicle_id,warehouse_id,content_hash,comment) '+
      'VALUES(?,?,?,?,?,?,?)'
    ).bind(sessionId,visitId,user.id,visit.vehicle_id,visit.warehouse_id,hash,clean(data.komentarz))
  ];
  for(const [direction,items] of [['POBRANIE',pob],['ZWROT',zwr]]){
    for(const [id,x] of items)
      statements.push(db.prepare(
        'INSERT INTO fr_session_lines(session_id,direction,part_id,quantity) VALUES(?,?,?,?)'
      ).bind(sessionId,direction,id,x.qty));
  }
  for(const [id,delta] of deltas){
    if(delta===0)continue;
    if(delta<0){
      const needed=-delta;
      // Read the actual D1 quantity at the time of this atomic batch,
      // rather than relying on an earlier non-transactional stock check.
      statements.push(db.prepare(
        'INSERT INTO fr_stock_discrepancies ('+
        'session_id,warehouse_id,part_id,stock_before,picked_qty,returned_qty,shortage_qty) '+
        'SELECT ?,?,?,COALESCE(stock.quantity,0),?,?,?-COALESCE(stock.quantity,0) '+
        'FROM (SELECT 1) AS source '+
        'LEFT JOIN warehouse_stock stock ON stock.warehouse_id=? AND stock.part_id=? '+
        'WHERE ? > COALESCE(stock.quantity,0)'
      ).bind(sessionId,visit.warehouse_id,id,pob.get(id)?.qty||0,
        zwr.get(id)?.qty||0,needed,visit.warehouse_id,id,needed));
    }
    // Both pickups and returns are saved. Missing physical stock is kept at
    // zero; its difference is reported separately, never as a negative balance.
    statements.push(db.prepare(
      'INSERT INTO warehouse_stock(warehouse_id,part_id,quantity,updated_at) '+
      'VALUES(?,?,MAX(0,?),CURRENT_TIMESTAMP) '+
      'ON CONFLICT(warehouse_id,part_id) DO UPDATE SET '+
      'quantity=MAX(0,warehouse_stock.quantity+?),updated_at=CURRENT_TIMESTAMP'
    ).bind(visit.warehouse_id,id,delta,delta));
    // French mobile parts belong to the crew, never to a shared plate.
    if(vehiclePartIds.has(id))statements.push(db.prepare(
      'INSERT INTO fr_crew_stock(user_id,part_id,quantity,updated_at) '+
      'VALUES(?,?,MAX(0,?),CURRENT_TIMESTAMP) '+
      'ON CONFLICT(user_id,part_id) DO UPDATE SET '+
      'quantity=MAX(0,fr_crew_stock.quantity+?),updated_at=CURRENT_TIMESTAMP'
    ).bind(user.id,id,-delta,-delta));
  }
  if([...deltas].some(([id,delta])=>delta!==0&&vehiclePartIds.has(id)))
    statements.push(db.prepare(
      'INSERT INTO fr_crew_stock_revisions(user_id,revision,updated_at) '+
      'VALUES(?,1,CURRENT_TIMESTAMP) '+
      'ON CONFLICT(user_id) DO UPDATE SET '+
      'revision=fr_crew_stock_revisions.revision+1,updated_at=CURRENT_TIMESTAMP'
    ).bind(user.id));
  await db.batch(statements);
  const shortages=(await db.prepare(
    'SELECT part_id AS partId,shortage_qty AS missingQty '+
    'FROM fr_stock_discrepancies WHERE session_id=?'
  ).bind(sessionId).all()).results||[];
  return {ok:true,idSesji:sessionId,idWizyty:visitId,status:'ZAPISANA',
    wersjaStanuAuta:await crewStockVersion(db,user.id),
    discrepancies:shortages.map(x=>({partId:x.partId,missingQty:Number(x.missingQty)}))};
}
async function vehicleStock(db,user){
  const car=await operationalVehicle(db,user);
  if(!car)throw Error('Najpierw przypisz samochód.');
  const catalogue=await getVehicleCatalogue(db);
  const balances=(await db.prepare(
    'SELECT part_id,quantity FROM fr_crew_stock WHERE user_id=?'
  ).bind(user.id).all()).results||[];
  const stock=new Map(balances.map(row=>[row.part_id,Number(row.quantity)]));
  const last=await db.prepare(
    "SELECT MAX(event_at) AS last_at FROM fr_vehicle_events "+
    "WHERE user_id=? AND type='INWENTARYZACJA'"
  ).bind(user.id).first();
  const lastAt=last?.last_at||'';
  const inventoryDone=await hasCrewVehicleInventory(db,user.id,car.id);
  return {ok:true,wersjaStanu:await crewStockVersion(db,user.id),
    wersjaListy:'D1',ekipa:{id:user.id,nazwa:user.nickname},
    samochod:car.registration_number,
    oczekujeNaZatwierdzenie:false,inwentaryzacjaWykonana:inventoryDone,
    ostatniaInwentaryzacja:lastAt,
    czesci:catalogue.parts.filter((x,i,all)=>x.id&&all.findIndex(p=>p.id===x.id)===i).map(x=>({
      kod:x.source_code||x.old_index||x.part_number||x.id,
      numerIndeksu:x.part_number||'',nazwa:x.name,
      stanDocelowy:x.required_quantity,
      stanAktualny:stock.has(x.id)?stock.get(x.id):(inventoryDone?0:null),
      wymagany:Number(x.required_quantity)>0
    }))};
}
async function updateVehicleStock(db,user,data){
  const car=await operationalVehicle(db,user);
  if(!car)throw Error('Najpierw przypisz samochód.');
  const eventId=clean(data.idZmiany);
  if(!validId(eventId))throw Error('Brak identyfikatora zmiany.');
  const inventory=entryCode(data.typZmiany).includes('INWENT');
  const changes=Array.isArray(data.zmiany)?data.zmiany:[];
  if(!changes.length||changes.length>1000)throw Error('Brak poprawnej listy części.');
  const catalogue=await parts(db);
  const map=new Map();
  for(const p of catalogue)
    for(const x of [p.id,p.source_code,p.old_index,p.new_index,p.part_number,p.sap_number])
      if(x&&!map.has(entryCode(x)))map.set(entryCode(x),p.id);
  const allowed=new Set((await getVehicleCatalogue(db)).parts.filter(p=>p.id).map(p=>p.id));
  const byId=new Map();
  for(const row of changes){
    const id=map.get(entryCode(row.kod));
    if(!id||!allowed.has(id)||byId.has(id))
      throw Error('Nieznana część samochodowa lub powtórzona pozycja.');
    const absolute=row.stan!==undefined;
    const value=Number(absolute?row.stan:row.delta);
    if(!Number.isSafeInteger(value)||(absolute&&value<0)||(!absolute&&value===0))
      throw Error('Nieprawidłowa ilość części.');
    byId.set(id,{absolute,value});
  }
  const firstDone=await hasCrewVehicleInventory(db,user.id,car.id);
  if(!firstDone){
    if(!inventory)throw Error('Najpierw wykonaj inwentaryzację części ekipy.');
    if(byId.size!==allowed.size||[...byId.values()].some(x=>!x.absolute))
      throw Error('Wpisz stan każdej części ekipy, również 0.');
  }
  // The crew owns the inventory. A plate change never changes the event hash.
  const hash=await fingerprint({crew:user.id,inventory,
    changes:[...byId.entries()].map(([id,v])=>[id,v.absolute,v.value])
      .sort((a,b)=>a[0].localeCompare(b[0]))});
  const previous=await db.prepare(
    'SELECT f.content_hash FROM fr_vehicle_event_fingerprints f WHERE f.event_id=?'
  ).bind(eventId).first();
  if(previous){
    if(previous.content_hash!==hash)
      throw Error('Operacja została wcześniej zapisana z inną zawartością.');
    return {ok:true,duplicate:true,inwentaryzacjaWykonana:inventory?true:undefined,
      wersjaStanuAuta:await crewStockVersion(db,user.id)};
  }
  const statements=[db.prepare(
    'INSERT INTO fr_vehicle_events(id,user_id,vehicle_id,type) VALUES(?,?,?,?)'
  ).bind(eventId,user.id,car.id,inventory?'INWENTARYZACJA':'RECZNA'),
    db.prepare(
      'INSERT INTO fr_vehicle_event_fingerprints(event_id,content_hash) VALUES(?,?)'
    ).bind(eventId,hash)];
  for(const [id,x] of byId){
    const current=await db.prepare(
      'SELECT quantity FROM fr_crew_stock WHERE user_id=? AND part_id=?'
    ).bind(user.id,id).first();
    const before=current?Number(current.quantity):null;
    const after=x.absolute?x.value:Math.max(0,Number(before||0)+x.value);
    statements.push(db.prepare(
      'INSERT INTO fr_vehicle_event_lines(event_id,part_id,quantity_before,quantity_after) VALUES(?,?,?,?)'
    ).bind(eventId,id,before,after));
    statements.push(db.prepare(
      'INSERT INTO fr_crew_stock(user_id,part_id,quantity,updated_at) '+
      'VALUES(?,?,?,CURRENT_TIMESTAMP) '+
      'ON CONFLICT(user_id,part_id) DO UPDATE SET '+
      'quantity=excluded.quantity,updated_at=CURRENT_TIMESTAMP'
    ).bind(user.id,id,after));
  }
  if(inventory)statements.push(db.prepare(
    'INSERT OR IGNORE INTO fr_crew_first_inventory(user_id,event_id) VALUES(?,?)'
  ).bind(user.id,eventId));
  statements.push(db.prepare(
    'INSERT INTO fr_crew_stock_revisions(user_id,revision,updated_at) '+
    'VALUES(?,1,CURRENT_TIMESTAMP) '+
    'ON CONFLICT(user_id) DO UPDATE SET '+
    'revision=fr_crew_stock_revisions.revision+1,updated_at=CURRENT_TIMESTAMP'
  ).bind(user.id));
  await db.batch(statements);
  return {ok:true,inwentaryzacjaWykonana:inventory?true:undefined,
    ostatniaInwentaryzacja:inventory?new Date().toISOString():undefined,
    wersjaStanuAuta:await crewStockVersion(db,user.id)};
}
// Warehouse employees use their real D1 grants. Crews retain the shared BOX workflow.
async function mobileWarehouses(db,user){
 const owner=isOwnerAdmin(user),crew=user.role==='EKIPA';
 const sql="SELECT w.id,w.name,q.code FROM warehouses w LEFT JOIN fr_warehouse_qr q ON q.warehouse_id=w.id WHERE w.country_code='FR' AND w.active=1";
 const rows=owner||crew?await db.prepare(sql).all():await db.prepare(sql+" AND EXISTS (SELECT 1 FROM user_warehouse_access a WHERE a.warehouse_id=w.id AND a.user_id=?)").bind(user.id).all();
 return (rows.results||[]).filter(w=>!crew||BOX_WAREHOUSES.has(w.id)).map(w=>({id:w.id,nazwa:w.name,kodQr:w.code||'',aktywny:true,gotowy:Boolean(w.code)||String(w.name).toLowerCase().includes('belleville')}));
}
async function canUseFrWarehouse(db,user,id){
 if(isOwnerAdmin(user))return true;
 if(user.role==='EKIPA')return BOX_WAREHOUSES.has(id);
 return !!await db.prepare("SELECT 1 FROM user_warehouse_access a JOIN warehouses w ON w.id=a.warehouse_id WHERE a.user_id=? AND w.id=? AND w.active=1 AND w.country_code='FR'").bind(user.id,id).first();
}
function mobileIdentity(user){return {id:user.id,nazwa:user.nickname,rola:user.role,features:user.features};}
async function action(db,user,body){
  const type=entryCode(body.action),data=body.payload||{};
  if(type==='LOGIN'){
    const car=await vehicle(db,user.id);
    return {ok:true,ekipa:mobileIdentity(user),
      samochod:car?.registration_number||'',
      inwentaryzacjaWykonana:car?await hasCrewVehicleInventory(db,user.id,car.id):false};
  }
  if(type==='POBIERZ_DANE_STARTOWE'){
    const catalog=await parts(db);
    const byId=new Map(catalog.map(p=>[p.id,p]));
    // Additions from Admin are available to every BOX and to the scanner.
    const activeBoxItems=await activeBoxCatalogItems(db);
    const boxList=activeBoxItems.map(box=>{
      const p=byId.get(box.part_id);
      if(!p)return null;
      const kody=[p.id,p.part_number,p.sap_number,p.source_code,p.old_index,
        p.new_index,box.source_code,box.legacy_index,box.sap]
        .filter(Boolean).map(entryCode);
      return {kod:codeForPart(p),nazwa:p.name,kody:[...new Set(kody)]};
    });
    if(boxList.some(x=>!x)||boxList.length!==activeBoxItems.length)
      throw Error('Lista części BOX jest niekompletna. Skontaktuj się z administratorem.');
    const car=await vehicle(db,user.id);
    const warehouses=await mobileWarehouses(db,user);
    const bellevilleAccess=user.role!=='EKIPA'&&(user.features?.pz!==false||user.features?.wz!==false)&&
      (isOwnerAdmin(user)||warehouses.some(w=>String(w.nazwa||'').toLowerCase().includes('belleville')));
    const inventoryAccess=user.role!=='EKIPA'&&user.features?.inventory!==false&&(isOwnerAdmin(user)||warehouses.some(w=>String(w.nazwa||'').toLowerCase().includes('belleville')));
    const moduleScannerCatalog=(inventoryAccess||bellevilleAccess)?await readModuleScannerCatalog(db):{};
    const bellevilleParts=bellevilleAccess?[...new Map(catalog.map(p=>[p.id,p])).values()].map(p=>({
      id:p.id,nazwa:p.name,indeks:p.new_index||p.part_number||p.id,sap:p.sap_number||'',
      kody:[...new Set([p.id,p.part_number,p.sap_number,p.source_code,p.old_index,p.new_index].filter(Boolean).map(entryCode))]
    })):undefined;
    return {ok:true,ekipa:mobileIdentity(user),
      samochod:car?.registration_number||'',
      ...(bellevilleAccess?{czesciBelleville:bellevilleParts}:{}),
      ...moduleScannerCatalog,
      wersjaKataloguBox:BOX_CATALOG_VERSION+'-'+(()=>{
        let hash=2166136261;
        const ids=activeBoxItems.map(x=>x.part_id).sort().join('|');
        for(let i=0;i<ids.length;i++){
          hash^=ids.charCodeAt(i);
          hash=Math.imul(hash,16777619)>>>0;
        }
        return hash.toString(16);
      })(),
      czesci:boxList,
      magazyny:warehouses,
      ustawienia:{logowanieOfflineDni:0,autoSynchronizacja:true,whatsappAlert:false}};
  }
  if(type==='POBIERZ_STANY_BOX'){
    const boxId=clean(data.magazynId);
    if(user.features?.stocks===false||!await canUseFrWarehouse(db,user,boxId))throw Error('Brak dostępu do stanów tego magazynu.');
    if(!BOX_WAREHOUSES.has(boxId))
      throw Error('Wybierz Box Paryż lub Box Tuluza.');
    const enabled=await db.prepare(
      "SELECT id FROM warehouses WHERE id=? AND country_code='FR' AND active=1"
    ).bind(boxId).first();
    if(!enabled)throw Error('Wybrany BOX jest nieaktywny lub niedostępny.');
    // Same active BOX catalogue as Office. Only confirmed D1 quantities are
    // displayed: never substitute an import snapshot for live inventory.
    const result=await readFrBoxOfficeParts(db,boxId);
    return {ok:true,magazynId:boxId,magazyn:BOX_WAREHOUSES.get(boxId),
      czesci:result.parts.map(part=>({
        id:part.id,nazwa:part.name,
        stan:part.stock_source==='D1'&&
          part.quantity!==null&&Number.isFinite(Number(part.quantity))
            ?Number(part.quantity):null
      }))};
  }
  if(type==='USTAW_SAMOCHOD'){
    const car=await assignVehicle(db,user,data.numerRejestracyjny);
    return {ok:true,samochod:car,
      inwentaryzacjaWykonana:await hasCrewVehicleInventory(db,user.id,car.id)};
  }
  if(type==='SKAN_MAGAZYNU')return startVisit(db,user,data);
  if(type==='ZAKONCZ_WIZYTE')return endVisit(db,user,data);
  if(type==='ZAPISZ_SESJE')return saveSession(db,user,data);
  if(type==='POBIERZ_STAN_AUTA')return vehicleStock(db,user);
  if(type==='SPRAWDZ_SYNC_AUTA'){
    const car=await vehicle(db,user.id);
    return {ok:true,wersjaStanu:await crewStockVersion(db,user.id),wersjaListy:'D1',samochod:car?.registration_number||'',
      inwentaryzacjaWykonana:car?await hasCrewVehicleInventory(db,user.id,car.id):false};
  }
  if(type==='AKTUALIZUJ_STAN_AUTA')return updateVehicleStock(db,user,data);
  if(type==='PING')return {ok:true,service:'FR-D1'};
  throw Error('Nieznana operacja.');
}
export async function onRequestPost({request,env}){
  const url=new URL(request.url);
  if(request.headers.get('Origin')!==url.origin)return fail('Niedozwolona domena.',403);
  if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
    return fail('Wymagany format JSON.',415);
  if(!env?.DB)return fail('Baza D1 jest niedostępna.',503);
  let body;
  try{
    const text=await request.text();
    if(text.length>65000)return fail('Zbyt duża operacja.',413);
    body=JSON.parse(text);
    if(!body||typeof body!=='object'||Array.isArray(body))return fail('Błędne dane.',400);
  }catch{return fail('Błędne dane JSON.',400);}
  try{
    const user=await verifyWorkerSession(request,env);
    if(!user)return fail('Sesja wygasła. Zaloguj się ponownie.',401);
    if(!user.apps?.mobile||!user.markets?.FR)return fail('Brak dostępu do aplikacji mobilnej lub rynku francuskiego.',403);
    const operation=entryCode(body.action);
    if(operation==='ODBLOKUJ_INWENTARYZACJE_BELLEVILLE'){
      if(user.role==='EKIPA'||user.features?.inventory===false)return fail('Brak uprawnień do inwentaryzacji.',403);
      if(!isOwnerAdmin(user)&&!(await mobileWarehouses(env.DB,user)).some(w=>String(w.nazwa||'').toLowerCase().includes('belleville')))return fail('Brak dostępu do Belleville.',403);
      try{
        // Only the protected owner identified by the verified worker session
        // is exempt from the separate warehouse inventory PIN.
        if(isOwnerAdmin(user))return workerJson({ok:true});
        const result=await verifyInventoryPin(env,user.id,body.payload?.pin);
        return result.ok?workerJson({ok:true}):fail(result.error,result.status);
      }catch(error){console.error('Inventory PIN verify failed',error?.name||'Error');return fail('Nie można zweryfikować PIN-u. Spróbuj ponownie.',503);}
    }
    if(operation==='POBIERZ_PREFIKSY_MODULOW'){
      if(user.role==='EKIPA'||(user.features?.inventory===false&&user.features?.pz===false&&user.features?.wz===false))return fail('Brak uprawnień do obsługi modułów.',403);
      if(!isOwnerAdmin(user)&&!(await mobileWarehouses(env.DB,user)).some(w=>String(w.nazwa||'').toLowerCase().includes('belleville')))return fail('Brak dostępu do Belleville.',403);
      const moduleScannerCatalog=await readModuleScannerCatalog(env.DB);
      return workerJson({ok:true,...moduleScannerCatalog});
    }
    // The existing vehicle-based write API is a different workflow from the
    // future warehouse employee transport API. Never write fictitious car stock.
    if(user.role!=='EKIPA'&&!isOwnerAdmin(user)&&!['LOGIN','POBIERZ_DANE_STARTOWE','POBIERZ_STANY_BOX','PING'].includes(operation))
      return fail('Ta operacja należy do trybu samochodowego. Obsługa magazyniera jest przygotowywana.',403);
    await ensureSchema(env.DB);
    if(['POBIERZ_DANE_STARTOWE','SKAN_MAGAZYNU'].includes(entryCode(body.action)))
      await ensureFrenchBoxSetup(env.DB);
    await ensureFrCarClaims(env.DB);
    return workerJson(await action(env.DB,user,body));
  }catch(err){
    console.error('FR D1 action failed',err?.name||'Error');
    const msg=String(err?.message||'Nie udało się zapisać operacji.');
    if(/constraint|foreign key|not null|UNIQUE/i.test(msg))
      return fail('Nie zapisano operacji. Sprawdź stan części i spróbuj ponownie.',409);
    return fail(msg,400);
  }
}
