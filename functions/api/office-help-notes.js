import {verifyWorkerSession,workerAuthReady,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';

const fail=(message,status=400)=>workerJson({ok:false,error:message},status);
// Store instructions separately from notes using a reserved internal key.
const instructionPrefix='__office_instruction__:';
const validKey=value=>typeof value==='string'&&value.length<=240&&/^[A-Za-z0-9:_-]+$/.test(value)&&!value.startsWith(instructionPrefix);
async function owner(request,env){
 if(!workerAuthReady(env))return null;
 const u=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
 return u?.apps?.office&&u.role==='ADMIN'&&String(u.nickname||'').trim().toUpperCase()==='JJ'?u:null;
}
async function ensure(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS office_help_notes (user_id TEXT NOT NULL,view_key TEXT NOT NULL,note TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(user_id,view_key))').run();
}
export async function onRequestGet({request,env}){
 try{
  const user=await owner(request,env);if(!user)return fail('Brak dostępu do prywatnych notatek.',403);
  const params=new URL(request.url).searchParams;
  if(params.get('mode')==='index'){
   await ensure(env.DB);
   const rows=await env.DB.prepare("SELECT view_key FROM office_help_notes WHERE user_id=? AND substr(view_key,1,?)<>? AND trim(note,char(9)||char(10)||char(13)||char(32)||char(160))<>''").bind(user.id,instructionPrefix.length,instructionPrefix).all();
   return workerJson({ok:true,views:(rows.results||[]).map(row=>row.view_key)});
  }
  const key=params.get('view');
  if(!validKey(key))return fail('Nieprawidłowa zakładka.');
  await ensure(env.DB);
  const rows=(await env.DB.prepare('SELECT view_key,note,revision FROM office_help_notes WHERE user_id=? AND view_key IN (?,?)').bind(user.id,key,instructionPrefix+key).all()).results||[];
  const row=rows.find(r=>r.view_key===key),instruction=rows.find(r=>r.view_key===instructionPrefix+key);
  return workerJson({ok:true,note:row?.note||'',revision:Number(row?.revision||0),instruction:instruction?.note??null,instructionRevision:Number(instruction?.revision||0)});
 }catch(error){console.error('office help note read',error?.name||'Error');return fail('Nie udało się odczytać notatki.',503);}
}
export async function onRequestPost({request,env}){
 if(request.headers.get('Origin')!==new URL(request.url).origin)return fail('Niedozwolona domena.',403);
 if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return fail('Wymagany JSON.',415);
 try{
  const user=await owner(request,env);if(!user)return fail('Brak dostępu do prywatnych notatek.',403);
  if(Number(request.headers.get('Content-Length')||0)>65000)return fail('Notatka jest zbyt długa.',413);
  const raw=await request.text();if(raw.length>65000)return fail('Notatka jest zbyt długa.',413);
  let body;try{body=JSON.parse(raw);}catch{return fail('Nieprawidłowe dane.');}
  const {view,note,revision,kind}=body||{};
  if(kind!==undefined&&kind!=='instruction')return fail('Nieprawidłowy rodzaj zapisu.');
  const isInstruction=kind==='instruction',key=isInstruction?instructionPrefix+view:view;
  if(!validKey(view)||typeof note!=='string'||note.length>10000||(isInstruction&&!note.trim())||!Number.isSafeInteger(revision)||revision<0)return fail(isInstruction?'Nieprawidłowe dane instrukcji.':'Nieprawidłowe dane notatki.');
  await ensure(env.DB);
  const row=revision===0
   ?await env.DB.prepare('INSERT INTO office_help_notes(user_id,view_key,note,revision) VALUES(?,?,?,1) ON CONFLICT(user_id,view_key) DO NOTHING RETURNING revision').bind(user.id,key,note).first()
   :await env.DB.prepare('UPDATE office_help_notes SET note=?,revision=revision+1 WHERE user_id=? AND view_key=? AND revision=? RETURNING revision').bind(note,user.id,key,revision).first();
  if(!row)return fail((isInstruction?'Instrukcja została zmieniona':'Notatka została zmieniona')+' na innym komputerze. Skopiuj swoje zmiany i otwórz kartę ponownie.',409);
  return workerJson({ok:true,revision:Number(row.revision)});
 }catch(error){console.error('office help note save',error?.name||'Error');return fail('Nie udało się zapisać notatki.',503);}
}
