// Separate shared PIN for Belleville warehouse inventory, never returned by APIs.
// The existing PIN_PEPPER stays server-side; domain separation and salt protect the digest.
const enc=new TextEncoder(),WINDOW=15*60*1000,LIMIT=5;
const valid=pin=>typeof pin==='string'&&/^[0-9]{4}$/.test(pin);
async function key(env){
 if(typeof env.PIN_PEPPER!=='string'||env.PIN_PEPPER.length<32)throw Error('Brak konfiguracji zabezpieczeń PIN.');
 return crypto.subtle.importKey('raw',enc.encode('GPBS:BELLEVILLE:INVENTORY:PIN:v1:'+env.PIN_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const bytes=str=>Uint8Array.from(str.match(/.{2}/g)||[],s=>parseInt(s,16));
const message=(salt,pin)=>enc.encode(salt+':'+pin);
async function ensure(db){
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS fr_belleville_inventory_pin (id TEXT PRIMARY KEY CHECK(id='main'),salt TEXT NOT NULL,digest TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
  db.prepare("CREATE TABLE IF NOT EXISTS fr_belleville_inventory_pin_attempts (user_id TEXT PRIMARY KEY,window_start INTEGER NOT NULL,attempts INTEGER NOT NULL)")
 ]);
}
export async function readInventoryPinStatus(env){
 await ensure(env.DB);const row=await env.DB.prepare("SELECT updated_at FROM fr_belleville_inventory_pin WHERE id='main'").first();
 return {configured:!!row,updatedAt:row?.updated_at||null,ready:typeof env.PIN_PEPPER==='string'&&env.PIN_PEPPER.length>=32};
}
export async function saveInventoryPin(env,pin,actor){
 if(!valid(pin))return {ok:false,status:400,error:'PIN musi zawierać dokładnie cztery cyfry.'};
 const k=await key(env);await ensure(env.DB);
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
 const digest=hex(await crypto.subtle.sign('HMAC',k,message(salt,pin)));
 await env.DB.batch([
  env.DB.prepare("INSERT INTO fr_belleville_inventory_pin(id,salt,digest) VALUES('main',?,?) ON CONFLICT(id) DO UPDATE SET salt=excluded.salt,digest=excluded.digest,updated_at=CURRENT_TIMESTAMP").bind(salt,digest),
  env.DB.prepare("DELETE FROM fr_belleville_inventory_pin_attempts"),
  env.DB.prepare("INSERT INTO panel_audit_log(id,actor_id,action,target_type,target_id,details) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),actor,'BELLEVILLE_INVENTORY_PIN_CHANGE','CONFIG','BELLEVILLE_INVENTORY','{}')
 ]);
 return {ok:true};
}
export async function verifyInventoryPin(env,userId,pin){
 if(!valid(pin))return {ok:false,status:400,error:'Wpisz czterocyfrowy PIN.'};
 const k=await key(env);const db=env.DB;await ensure(db);
 const row=await db.prepare("SELECT salt,digest FROM fr_belleville_inventory_pin WHERE id='main'").first();
 if(!row)return {ok:false,status:403,error:'PIN inwentaryzacji nie został jeszcze ustawiony przez administratora.'};
 const now=Date.now(),cutoff=now-WINDOW;
 // Atomic reservation before comparing the PIN; concurrent guesses cannot bypass the limit.
 const reserved=await db.prepare("INSERT INTO fr_belleville_inventory_pin_attempts(user_id,window_start,attempts) VALUES(?,?,1) ON CONFLICT(user_id) DO UPDATE SET window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END,attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END WHERE window_start<=? OR attempts<? RETURNING attempts,window_start").bind(userId,now,cutoff,cutoff,cutoff,LIMIT).first();
 if(!reserved)return {ok:false,status:429,error:'Za dużo prób. Spróbuj ponownie za 15 minut lub skontaktuj się z administratorem.'};
 if(!await crypto.subtle.verify('HMAC',k,bytes(row.digest),message(row.salt,pin))){
  return {ok:false,status:403,error:'Nieprawidłowy PIN inwentaryzacji.'};
 }
 // A PIN changed during verification must not authorize entry.
 const current=await db.prepare("SELECT salt FROM fr_belleville_inventory_pin WHERE id='main'").first();
 if(current?.salt!==row.salt)return {ok:false,status:409,error:'PIN został zmieniony. Wpisz aktualny kod.'};
 await db.prepare("DELETE FROM fr_belleville_inventory_pin_attempts WHERE user_id=? AND window_start=? AND attempts=?").bind(userId,reserved.window_start,reserved.attempts).run();
 return {ok:true};
}
