import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {publicRegistration,decideRegistration,listRegistrations,changeCrewPin,normalizeRegistration} from '../lib/pl-crew-registration.js';
import {onRequestPost as login} from '../functions/api/pl/auth.js';
const origin='https://test.example';
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,role_code TEXT NOT NULL,active INTEGER NOT NULL); CREATE TABLE user_pin_credentials(user_id TEXT PRIMARY KEY REFERENCES users(id),pin_digest TEXT UNIQUE NOT NULL,updated_at TEXT DEFAULT CURRENT_TIMESTAMP); CREATE TABLE warehouses(id TEXT PRIMARY KEY,name TEXT,country_code TEXT,active INT); CREATE TABLE user_warehouse_access(user_id TEXT,warehouse_id TEXT);");
 for(const f of ['04-panel-audit','05-user-private-profiles','06-user-archive','07-pl-login-limits','17-user-access-settings','20-pl-crew-registration']){
  sql.exec(readFileSync(new URL('../db/'+f+'.sql',import.meta.url),'utf8'));
 }
 const db={
  prepare(text){return {bind(...values){return stmt(text,values);},...stmt(text,[])};},
  async batch(steps){sql.exec('BEGIN');try{const result=[];for(const s of steps)result.push(await s.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}
 };
 function stmt(text,values){return {
  async first(){return sql.prepare(text).get(...values)||null;},
  async all(){return {results:sql.prepare(text).all(...values)};},
  async run(){return {meta:{changes:Number(sql.prepare(text).run(...values).changes)}};}
 };}
 const env={DB:db,PL_CREW_REGISTRATION_ENABLED:'true',PIN_PEPPER:'p'.repeat(48),PANEL_SESSION_SECRET:'s'.repeat(48)};
 return {sql,env};
}
function req(path,body,cookie='',ip='192.0.2.1',src=origin){
 return new Request(origin+path,{method:'POST',headers:{Origin:src,'Content-Type':'application/json','CF-Connecting-IP':ip,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
}
const token=(n)=>n.toString(16).padStart(64,'0');
const form=(t,symbol='AB')=>({action:'register',token:t,symbol,firstName:'Jan',lastName:'K.',phone:'+48 600 000 000'});
const register=(env,body)=>publicRegistration(req('/api/pl/crew-registration',body),env);
const decision=(env,id,action='crewRegistrationApprove')=>decideRegistration(env,{id,action},'ADMIN');
test('register, retry, approve, claim twice until acknowledged, login, change PIN',async()=>{
 const {env,sql}=fixture(),t=token(1);
 assert.ok(normalizeRegistration(form(t)));
 assert.equal((await register(env,form(t))).status,200);
 assert.equal((await register(env,form(t))).status,200);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM users').get().n,0);
 assert.equal((await register(env,{action:'claim',token:t})).status,409);
 const pending=await listRegistrations(env);assert.equal(pending.count,1);
 assert.equal((await decision(env,pending.rows[0].id)).status,200);
 assert.equal((await decision(env,pending.rows[0].id)).status,409);
 assert.equal((await listRegistrations(env)).count,0);
 assert.equal((await register(env,{action:'status',token:t})).status,200);
 const pin=(await (await register(env,{action:'claim',token:t})).json()).pin;
 assert.match(pin,/^\d{4}$/);
 assert.equal((await (await register(env,{action:'claim',token:t})).json()).pin,pin);
 assert.equal((await register(env,{action:'claim',token:token(99)})).status,404);
 assert.equal((await register(env,{action:'ack',token:t})).status,200);
 assert.equal((await register(env,{action:'claim',token:t})).status,409);
 assert.equal(sql.prepare('SELECT pin_nonce FROM pl_crew_registrations').get().pin_nonce,null);
 const logged=await login({request:req('/api/pl/auth',{action:'login',pin}),env});
 assert.equal(logged.status,200,await logged.clone().text());
 const account=(await logged.json()).user;
 assert.equal(account.displayCode,'AB');assert.equal(account.role,'EKIPA');
 assert.deepEqual(account.apps,{mobile:true,office:false});assert.deepEqual(account.markets,{PL:true,FR:false});
 assert.equal(account.warehouses.length,0);
 const cookie=logged.headers.get('set-cookie').split(';')[0];
 const next=pin==='8642'?'7531':'8642';
 const change=await changeCrewPin(req('/api/pl/crew-pin',{currentPin:pin,newPin:next,repeatPin:next},cookie),env);
 assert.equal(change.status,200,await change.clone().text());
 assert.equal((await login({request:req('/api/pl/auth',{action:'login',pin}),env})).status,401);
 assert.equal((await login({request:req('/api/pl/auth',{action:'login',pin:next}),env})).status,200);
 assert.equal((await changeCrewPin(req('/api/pl/crew-pin',{currentPin:next,newPin:'9875',repeatPin:'9875'},cookie),env)).status,401);
});
test('reserved symbol, wrong origin, collision and rejection never grant access',async()=>{
 const {env,sql}=fixture();
 assert.equal((await register(env,form(token(1),'JJ'))).status,400);
 assert.equal((await publicRegistration(req('/api/pl/crew-registration',form(token(2)),'','192.0.2.1','https://other.example'),env)).status,403);
 assert.equal((await register(env,form(token(3)))).status,200);
 assert.equal((await register(env,form(token(4)))).status,409);
 const id=(await listRegistrations(env)).rows[0].id;
 assert.equal((await decision(env,id,'crewRegistrationReject')).status,200);
 assert.equal((await decision(env,id)).status,409);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM users').get().n,0);
 assert.equal((await register(env,form(token(4)))).status,200);
 const nextId=(await listRegistrations(env)).rows[0].id;
 assert.equal((await decision(env,nextId)).status,200);
 assert.equal((await register(env,form(token(5),'AB'))).status,409);
 assert.equal((await changeCrewPin(req('/api/pl/crew-pin',{currentPin:'8642',newPin:'7531',repeatPin:'7531'}),env)).status,401);
});
test('disabled flag leaves the existing login path untouched and rejects registration',async()=>{
 const {env}=fixture();env.PL_CREW_REGISTRATION_ENABLED='false';
 assert.equal((await register(env,form(token(1)))).status,503);
 assert.deepEqual(await listRegistrations(env),{enabled:false,rows:[],count:0});
 assert.equal((await changeCrewPin(req('/api/pl/crew-pin',{}),env)).status,503);
});