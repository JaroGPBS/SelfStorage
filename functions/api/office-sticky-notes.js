import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';

const fail=(error,status=400)=>workerJson({ok:false,error},status);
const roles=new Set(['ADMIN','KIEROWNIK','KOORDYNATOR','MAGAZYNIER']);
const markets=['PL','FR'];
const validId=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
async function owner(request,env){
 if(!workerAuthReady(env))return null;
 const u=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
 return u?.apps?.office&&roles.has(u.role)?u:null;
}
async function ensure(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS office_sticky_notes (user_id TEXT NOT NULL,market TEXT NOT NULL CHECK(market IN ('PL','FR')),id TEXT NOT NULL,note TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,done_at TEXT,revision INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(user_id,market,id))").run();
}
const fields='id,market,note,created_at,updated_at,done_at,revision';
export async function onRequestGet({request,env}){
 try{
  const user=await owner(request,env);if(!user)return fail('Brak dostępu do karteczek.',403);
  const allowed=markets.filter(m=>user.markets?.[m]);
  if(!allowed.length)return workerJson({ok:true,ownerId:user.id,notes:[]});
  // No schema write during ordinary reads. A new database starts empty.
  let rows;
  try{
   rows=await env.DB.prepare('SELECT '+fields+' FROM office_sticky_notes WHERE user_id=? AND market IN (?,?) ORDER BY created_at DESC,id DESC').bind(user.id,allowed[0],allowed[1]||allowed[0]).all();
  }catch(e){if(!/no such table:\s*office_sticky_notes\b/i.test(String(e?.message)))throw e;rows={results:[]};}
  return workerJson({ok:true,ownerId:user.id,notes:rows.results||[]});
 }catch(error){console.error('office sticky read',error?.name||'Error');return fail('Nie udało się odczytać karteczek.',503);}
}
export async function onRequestPost({request,env}){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return fail('Niedozwolona domena.',403);
 if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return fail('Wymagany JSON.',415);
 try{
  const user=await owner(request,env);if(!user)return fail('Brak dostępu do karteczek.',403);
  if(Number(request.headers.get('Content-Length')||0)>20000)return fail('Zbyt długie dane.',413);
  const raw=await request.text();if(raw.length>20000)return fail('Zbyt długie dane.',413);
  let body;try{body=JSON.parse(raw);}catch{return fail('Nieprawidłowe dane.');}
  const {action,market,id,note,revision,expectedOwner}=body||{};
  if(expectedOwner!==user.id)return fail('Zmieniono zalogowane konto. Odśwież Office.',409);
  if(!markets.includes(market)||!user.markets?.[market])return fail('Brak dostępu do rynku.',403);
  if(!validId(id)||!['add','edit','done','delete'].includes(action))return fail('Nieprawidłowa karteczka.');
  if((action==='add'||action==='edit')&&(typeof note!=='string'||!note.trim()||note.trim().length>2000))return fail('Wpisz od 1 do 2000 znaków.');
  if(action!=='add'&&(!Number.isSafeInteger(revision)||revision<1))return fail('Nieprawidłowa wersja karteczki.');
  const db=env.DB,now=new Date().toISOString();
  let row;
  if(action==='add'){
   await ensure(db);
   row=await db.prepare('INSERT INTO office_sticky_notes(user_id,market,id,note,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,market,id) DO NOTHING RETURNING '+fields).bind(user.id,market,id,note.trim(),now,now).first();
   if(!row)row=await db.prepare('SELECT '+fields+' FROM office_sticky_notes WHERE user_id=? AND market=? AND id=?').bind(user.id,market,id).first();
  }else if(action==='edit'){
   row=await db.prepare('UPDATE office_sticky_notes SET note=?,updated_at=?,revision=revision+1 WHERE user_id=? AND market=? AND id=? AND revision=? AND done_at IS NULL RETURNING '+fields).bind(note.trim(),now,user.id,market,id,revision).first();
  }else if(action==='done'){
   row=await db.prepare('UPDATE office_sticky_notes SET done_at=?,updated_at=?,revision=revision+1 WHERE user_id=? AND market=? AND id=? AND revision=? AND done_at IS NULL RETURNING '+fields).bind(now,now,user.id,market,id,revision).first();
  }else{
   row=await db.prepare('DELETE FROM office_sticky_notes WHERE user_id=? AND market=? AND id=? AND revision=? RETURNING '+fields).bind(user.id,market,id,revision).first();
  }
  if(!row)return fail('Karteczka nie istnieje lub została zmieniona na innym urządzeniu. Zsynchronizuj Office.',409);
  return workerJson({ok:true,ownerId:user.id,note:row,deleted:action==='delete'});
 }catch(error){console.error('office sticky write',error?.name||'Error');return fail('Nie udało się zapisać karteczki.',503);}
}
