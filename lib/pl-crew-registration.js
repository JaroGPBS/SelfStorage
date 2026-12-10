// Public registration is disabled until explicitly enabled after the D1 migration.
// No plaintext PIN or registration token is persisted. Account creation is one atomic D1 batch.
import {workerAuthReady,workerJson,verifyWorkerSession,workerCookie} from './pl-worker-auth.js';
import {serializeUserAccess} from './user-access-settings.js';
const enc=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
const now=()=>Math.floor(Date.now()/1000);
const validToken=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
const forbidden=new Set(['JJ','ADMIN','ADMINISTRATOR','0000']);
const weak=new Set(['0000','1111','2222','3333','4444','5555','6666','7777','8888','9999','1234','4321','0123','9876']);
const fail=(error,status=400)=>workerJson({ok:false,error},status);
export const registrationEnabled=env=>env.PL_CREW_REGISTRATION_ENABLED==='true'&&workerAuthReady(env);
async function hmac(secret,value){
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return await crypto.subtle.sign('HMAC',key,enc.encode(value));
}
const tokenHash=async t=>hex(await crypto.subtle.digest('SHA-256',enc.encode('GPBS:PL:REG:v1:'+t)));
const pinDigest=async (env,pin)=>hex(await hmac(env.PIN_PEPPER,'GPBS:D1:PIN:v1:'+pin));
async function initialPin(env,nonce){
 const bytes=await hmac(env.PANEL_SESSION_SECRET,'GPBS:PL:REG:PIN:v1:'+nonce);
 return String(new DataView(bytes).getUint32(0)%10000).padStart(4,'0');
}
function cleanName(value,max){return typeof value==='string'?value.trim().normalize('NFC').slice(0,max+1):'';}
export function normalizeRegistration(body){
 const symbol=cleanName(body.symbol,20).toUpperCase();
 const first=cleanName(body.firstName,60),last=cleanName(body.lastName,80);
 const phone=typeof body.phone==='string'?body.phone.trim().replace(/[\s()-]/g,''):'';
 if(!/^[A-Z0-9][A-Z0-9_-]{0,19}$/.test(symbol)||forbidden.has(symbol)||
 !/^\p{L}[\p{L}\p{M} .'-]{0,59}$/u.test(first)||
 !/^\p{L}[\p{L}\p{M} .'-]{0,79}$/u.test(last)||! /^\+?[0-9]{7,15}$/.test(phone))return null;
 return {symbol,first,last,phone};
}
async function reserve(db,key,limit,seconds){
 const t=now();
 const row=await db.prepare(
 'INSERT INTO pl_login_rate_limits(identifier,attempts,window_expires,locked_until,updated_at) VALUES(?,1,?,0,?) '+
 'ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_expires<=? THEN 1 ELSE attempts+1 END,'+
 'window_expires=CASE WHEN window_expires<=? THEN excluded.window_expires ELSE window_expires END,updated_at=excluded.updated_at RETURNING attempts'
 ).bind(key,t+seconds,t,t,t).first();
 return Number(row?.attempts||0)<=limit;
}
async function occupied(db,symbol){
 return Boolean(await db.prepare('SELECT u.id FROM users u LEFT JOIN user_private_profiles p ON p.user_id=u.id WHERE u.name=? COLLATE NOCASE OR p.display_code=? COLLATE NOCASE LIMIT 1').bind(symbol,symbol).first());
}
async function lookup(db,hash){
 return db.prepare('SELECT id,symbol,status,user_id,pin_nonce,decided_at FROM pl_crew_registrations WHERE token_hash=?').bind(hash).first();
}
function publicStatus(row){return workerJson({ok:true,status:row.status});}
export async function publicRegistration(request,env){
 if(!registrationEnabled(env))return fail('Rejestracja jest obecnie niedostępna.',503);
 if(request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin||!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return fail('Niedozwolone żądanie.',403);
 let body;
 try{const raw=await request.text();if(raw.length>2048)return fail('Zbyt dużo danych.',413);body=JSON.parse(raw);}
 catch{return fail('Nieprawidłowy formularz.');}
 if(!body||!validToken(body.token))return fail('Nieprawidłowy identyfikator zgłoszenia.');
 const db=env.DB;
 try{
  const hash=await tokenHash(body.token), row=await lookup(db,hash);
  if(body.action==='register'){
   if(row)return publicStatus(row);
   const fields=normalizeRegistration(body);
   if(!fields)return fail('Sprawdź symbol, imię, nazwisko lub inicjał oraz numer telefonu.');
   const ip=request.headers.get('CF-Connecting-IP');
   if(!ip||ip.length>64)return fail('Nie można zweryfikować połączenia.',503);
   const ipKey='reg:ip:'+hex(await hmac(env.PANEL_SESSION_SECRET,'GPBS:PL:REG:RATE:'+ip));
   if(!await reserve(db,ipKey,15,1800)||!await reserve(db,'reg:global',100,1800))return fail('Zbyt wiele zgłoszeń. Spróbuj później.',429);
   if(await occupied(db,fields.symbol))return fail('Nie można zarejestrować tego symbolu. Skontaktuj się z administratorem.',409);
   try{
    await db.prepare('INSERT INTO pl_crew_registrations(id,token_hash,symbol,first_name,last_name,phone,created_at) VALUES(?,?,?,?,?,?,?)')
     .bind(crypto.randomUUID(),hash,fields.symbol,fields.first,fields.last,fields.phone,now()).run();
   }catch(e){
    if(await lookup(db,hash))return publicStatus(await lookup(db,hash));
    if(String(e.message).toLowerCase().includes('constraint'))return fail('Nie można zarejestrować tego symbolu. Skontaktuj się z administratorem.',409);
    throw e;
   }
   return workerJson({ok:true,status:'PENDING'});
  }
  if(!row)return fail('Nie znaleziono zgłoszenia.',404);
  if(body.action==='status'){
   if(row.status==='APPROVED'&&row.pin_nonce&&now()-Number(row.decided_at)>14*86400){
    await db.prepare("UPDATE pl_crew_registrations SET pin_nonce=NULL WHERE id=? AND status='APPROVED' AND decided_at=?").bind(row.id,row.decided_at).run();
   }
   return publicStatus(row);
  }
  if(body.action==='claim'){
   if(row.status!=='APPROVED'||!row.pin_nonce||now()-Number(row.decided_at)>14*86400)
    return fail('PIN nie jest dostępny. Skontaktuj się z administratorem.',409);
   const pin=await initialPin(env,row.pin_nonce);
   const credential=await db.prepare("SELECT c.pin_digest FROM user_pin_credentials c JOIN users u ON u.id=c.user_id LEFT JOIN user_archives a ON a.user_id=u.id WHERE c.user_id=? AND u.active=1 AND u.role_code='EKIPA' AND a.user_id IS NULL").bind(row.user_id).first();
   if(!credential||credential.pin_digest!==await pinDigest(env,pin))return fail('PIN został zmieniony lub konto nie jest aktywne. Skontaktuj się z administratorem.',409);
   return workerJson({ok:true,status:'APPROVED',pin});
  }
  if(body.action==='ack'){
   if(row.status==='COLLECTED')return publicStatus(row);
   if(row.status!=='APPROVED')return fail('Nie można potwierdzić odbioru PIN-u.',409);
   await db.prepare("UPDATE pl_crew_registrations SET status='COLLECTED',pin_nonce=NULL,collected_at=? WHERE id=? AND token_hash=? AND status='APPROVED'").bind(now(),row.id,hash).run();
   return workerJson({ok:true,status:'COLLECTED'});
  }
  return fail('Nieznana czynność.');
 }catch(e){console.error('PL registration',e?.name||'Error');return fail('Nie można teraz wykonać operacji. Spróbuj ponownie.',503);}
}
export async function listRegistrations(env){
 if(!registrationEnabled(env))return {enabled:false,rows:[],count:0};
 const rows=(await env.DB.prepare("SELECT id,symbol,first_name,last_name,phone,created_at,COUNT(*) OVER() AS total FROM pl_crew_registrations WHERE status='PENDING' ORDER BY created_at LIMIT 100").all()).results||[];
 return {enabled:true,rows,count:Number(rows[0]?.total||0)};
}
export async function decideRegistration(env,body,actor){
 if(!registrationEnabled(env))return fail('Rejestracja jest wyłączona.',503);
 const id=String(body.id||'');
 if(!/^[a-f0-9-]{36}$/.test(id)||!['crewRegistrationApprove','crewRegistrationReject'].includes(body.action))return fail('Nieprawidłowe zgłoszenie.');
 const db=env.DB;
 const row=await db.prepare('SELECT id,symbol,first_name,last_name,phone,status FROM pl_crew_registrations WHERE id=?').bind(id).first();
 if(!row)return fail('Nie znaleziono zgłoszenia.',404);
 if(row.status!=='PENDING')return fail('Zgłoszenie zostało już rozpatrzone.',409);
 if(body.action==='crewRegistrationReject'){
  const r=await db.prepare("UPDATE pl_crew_registrations SET status='REJECTED',first_name='',last_name='',phone='',decided_at=? WHERE id=? AND status='PENDING'").bind(now(),id).run();
  if(Number(r.meta?.changes)!==1)return fail('Zgłoszenie zostało już rozpatrzone.',409);
  return workerJson({ok:true});
 }
 if(forbidden.has(row.symbol)||await occupied(db,row.symbol))return fail('Symbol jest zajęty. Nie utworzono konta.',409);
 const uid='GPBS-U-'+id;
 const access=serializeUserAccess({stocks:true,pz:true,wz:true,inventory:true,labels:true,bovis:false},{mobile:true,office:false});
 for(let i=0;i<80;i++){
  const nonce=crypto.randomUUID(),pin=await initialPin(env,nonce);
  if(weak.has(pin))continue;
  const digest=await pinDigest(env,pin);
  try{
   // Inserting the same deterministic user id twice or a duplicate display_code/digest
   // aborts the whole batch. A rejected request cannot create a user.
   const pending="SELECT 1 FROM pl_crew_registrations WHERE id=? AND status='PENDING'";
   const steps=[
    db.prepare("INSERT INTO users(id,name,role_code,active) SELECT ?,?,'EKIPA',1 WHERE EXISTS ("+pending+")").bind(uid,row.symbol,id),
    db.prepare("INSERT INTO user_private_profiles(user_id,first_name,last_name,phone,display_code) SELECT ?,?,?,?,? WHERE EXISTS ("+pending+")").bind(uid,row.first_name,row.last_name,row.phone,row.symbol,id),
    db.prepare("INSERT INTO user_access_settings(user_id,pl_enabled,fr_enabled,extra_permissions) SELECT ?,1,0,? WHERE EXISTS ("+pending+")").bind(uid,access,id),
    db.prepare("INSERT INTO user_pin_credentials(user_id,pin_digest) SELECT ?,? WHERE EXISTS ("+pending+")").bind(uid,digest,id),
    db.prepare("INSERT INTO panel_audit_log(id,actor_id,action,target_type,target_id,details) SELECT ?,?,'STAFF_CREATE','USER',?,? WHERE EXISTS ("+pending+")").bind(crypto.randomUUID(),actor,uid,JSON.stringify({nickname:row.symbol,role:'EKIPA',source:'SELF_REGISTRATION'}),id),
    db.prepare("UPDATE pl_crew_registrations SET status='APPROVED',user_id=?,pin_nonce=?,first_name='',last_name='',phone='',decided_at=? WHERE id=? AND status='PENDING'").bind(uid,nonce,now(),id)
   ];
   const result=await db.batch(steps);
   if(result.some(x=>Number(x.meta?.changes)!==1))return fail('Zgłoszenie zostało już rozpatrzone. Odśwież listę.',409);
   return workerJson({ok:true,userId:uid});
  }catch(e){
   if(!String(e.message).toLowerCase().includes('constraint'))throw e;
   if(await occupied(db,row.symbol))return fail('Symbol jest zajęty lub zgłoszenie już zaakceptowano. Odśwież listę.',409);
  }
 }
 return fail('Nie udało się przydzielić wolnego PIN-u.',503);
}
export async function changeCrewPin(request,env){
 if(!registrationEnabled(env))return fail('Zmiana PIN-u jest obecnie niedostępna.',503);
 if(request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin||!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return fail('Niedozwolone żądanie.',403);
 try{
  const user=await verifyWorkerSession(request,env);
  if(!user||user.role!=='EKIPA'||!user.markets?.PL||user.markets?.FR||!user.apps?.mobile)return fail('Zaloguj się jako ekipa PL.',401);
  const raw=await request.text();if(raw.length>300)return fail('Nieprawidłowe dane.');
  let body;try{body=JSON.parse(raw);}catch{return fail('Nieprawidłowe dane.');}
  if(!/^\d{4}$/.test(body?.currentPin||'')||! /^\d{4}$/.test(body?.newPin||'')||body.newPin!==body.repeatPin||typeof body.currentPin!=='string'||typeof body.newPin!=='string'||weak.has(body.newPin)||body.currentPin===body.newPin)
   return fail('Podaj aktualny PIN i nowy, czterocyfrowy PIN (dwukrotnie). Unikaj prostych kombinacji.');
  const db=env.DB;
  if(!await reserve(db,'reg:change:'+user.id,5,900))return fail('Zbyt wiele prób. Spróbuj później.',429);
  const old=await pinDigest(env,body.currentPin), next=await pinDigest(env,body.newPin);
  const current=await db.prepare('SELECT pin_digest FROM user_pin_credentials WHERE user_id=?').bind(user.id).first();
  if(current?.pin_digest!==old)return fail('Aktualny PIN jest nieprawidłowy.',403);
  try{
   const result=await db.prepare('UPDATE user_pin_credentials SET pin_digest=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND pin_digest=?').bind(next,user.id,old).run();
   if(Number(result.meta?.changes)!==1)return fail('PIN został już zmieniony. Zaloguj się ponownie.',409);
  }catch(e){if(String(e.message).toLowerCase().includes('constraint'))return fail('Ten PIN jest niedostępny. Wybierz inny.',409);throw e;}
  return workerJson({ok:true},200,{'Set-Cookie':workerCookie('',0)});
 }catch(e){console.error('PL crew PIN change',e?.name||'Error');return fail('Nie można teraz zmienić PIN-u.',503);}
}
