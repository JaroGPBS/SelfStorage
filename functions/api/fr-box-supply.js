// Warehouse staff only. The shared BOX supply PIN is separate from Belleville.
import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyBoxSupplyPin} from '../../lib/box-supply-pin.js';
import {activeBoxCatalogItems} from '../../lib/fr-box-office-stock.js';
const fail=(message,status=400)=>workerJson({ok:false,error:message},status);
const boxes=new Set(['FR-PARIS','FR-TOULOUSE']);
async function canUse(db,u,id){
 if(!u?.apps?.mobile||!u.markets?.FR||!['ADMIN','MAGAZYNIER','KOORDYNATOR','KIEROWNIK'].includes(u.role)||!boxes.has(id))return false;
 const active=await db.prepare("SELECT 1 FROM warehouses WHERE id=? AND active=1 AND country_code='FR'").bind(id).first();
 if(!active)return false;
 return u.role==='ADMIN'&&String(u.nickname||'').trim().toUpperCase()==='JJ'||!!await db.prepare('SELECT 1 FROM user_warehouse_access WHERE user_id=? AND warehouse_id=?').bind(u.id,id).first();
}
export async function onRequestPost({request,env}){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return fail('Niedozwolona domena.',403);
 if(!(request.headers.get('Content-Type')||'').startsWith('application/json'))return fail('Wymagany JSON.',415);
 try{
  if(!workerAuthReady(env))return fail('D1 niedostępne.',503);
  const raw=await request.text();if(raw.length>3000)return fail('Za duże żądanie.',413);
  const b=JSON.parse(raw),u=await verifyWorkerSession(request,env),id=b.warehouse;
  if(!await canUse(env.DB,u,id))return fail('Brak dostępu do tego boxu.',403);
  if(u.features?.stocks===false||u.features?.pz===false&&u.features?.wz===false)return fail('Brak uprawnień do zaopatrzenia.',403);
  const pin=await verifyBoxSupplyPin(env,u.id,b.pin);if(!pin.ok)return fail(pin.error,pin.status);
  if(b.action==='UNLOCK')return workerJson({ok:true});
  if(b.action!=='ADJUST')return fail('Nieznana operacja.');
  const qty=b.qty,dir=b.direction,part=b.partId,req=b.requestId;
  if(!['ADD','SUB'].includes(dir)||!Number.isSafeInteger(qty)||qty<1||qty>100000||typeof part!=='string'||!part||part.length>120||typeof req!=='string'||!/^[0-9a-f-]{36}$/i.test(req))return fail('Nieprawidłowa część lub ilość.');
  if(u.features?.[dir==='ADD'?'pz':'wz']===false)return fail('Brak uprawnień do operacji.',403);
  const db=env.DB;
  if(!(await activeBoxCatalogItems(db)).some(x=>x.part_id===part)||!await db.prepare('SELECT 1 FROM parts WHERE id=? AND active=1').bind(part).first())return fail('Część nie należy do katalogu BOX.');
  await db.prepare('CREATE TABLE IF NOT EXISTS fr_box_supply_operations (id TEXT PRIMARY KEY,warehouse_id TEXT NOT NULL,part_id TEXT NOT NULL,user_id TEXT NOT NULL,delta INTEGER NOT NULL,stock_before INTEGER NOT NULL,stock_after INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
  const delta=dir==='ADD'?qty:-qty;
  const replay=async()=>{
   const r=await db.prepare('SELECT * FROM fr_box_supply_operations WHERE id=?').bind(req).first();
   if(!r)return null;
   if(r.warehouse_id!==id||r.part_id!==part||r.user_id!==u.id||r.delta!==delta)return fail('Identyfikator operacji jest już użyty.',409);
   return workerJson({ok:true,replayed:true,quantity:r.stock_after});
  };
  const existing=await replay();if(existing)return existing;
  try{
   const result=await db.batch([
    db.prepare('INSERT INTO fr_box_supply_operations(id,warehouse_id,part_id,user_id,delta,stock_before,stock_after) SELECT ?,warehouse_id,part_id,?,?,quantity,quantity+? FROM warehouse_stock WHERE warehouse_id=? AND part_id=? AND quantity IS NOT NULL AND quantity+?>=0').bind(req,u.id,delta,delta,id,part,delta),
    db.prepare('UPDATE warehouse_stock SET quantity=(SELECT stock_after FROM fr_box_supply_operations WHERE id=?),updated_at=CURRENT_TIMESTAMP WHERE warehouse_id=? AND part_id=? AND EXISTS(SELECT 1 FROM fr_box_supply_operations WHERE id=?)').bind(req,id,part,req),
    db.prepare("INSERT INTO panel_audit_log(id,actor_id,action,target_type,target_id,details) SELECT ?,user_id,'BOX_SUPPLY_ADJUST','WAREHOUSE',warehouse_id,json_object('operationId',id,'partId',part_id,'delta',delta,'before',stock_before,'after',stock_after) FROM fr_box_supply_operations WHERE id=?").bind(crypto.randomUUID(),req)
   ]);
   if(!result[0].meta?.changes)return fail('Brak potwierdzonego stanu D1 albo za mało części do odjęcia.',409);
  }catch(error){const old=await replay();if(old)return old;throw error;}
  return await replay()||fail('Nie udało się potwierdzić zapisu.',503);
 }catch(error){console.error('Box supply failed',error?.name||'Error');return fail('Nie udało się zapisać zaopatrzenia BOX.',503);}
}
