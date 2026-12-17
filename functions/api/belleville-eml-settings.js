// Read existing recipient settings without Microsoft authorization or tokens.
import {verifyWorkerSession,workerJson} from '../../lib/pl-worker-auth.js';
import {verifyRememberSession} from '../../lib/pl-office-remember.js';
import {ownerContext} from '../../lib/super-admin-security.js';
import {readDocumentRecipients,readDailyRecipients,saveDailyRecipients} from '../../lib/belleville-document-mail-settings.js';
export async function onRequestGet({request,env}){
 try{
  const user=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
  if(!user?.apps?.office||!user.markets?.FR||user.role!=='ADMIN')return workerJson({ok:false,error:'Brak uprawnień.'},403);
  const owner=await ownerContext(env);
  if(!owner||owner.owner.id!==user.id)return workerJson({ok:false,error:'Brak uprawnień.'},403);
  if(new URL(request.url).searchParams.get('daily')==='1')return workerJson({ok:true,recipients:await readDailyRecipients(env.DB)});
  return workerJson({ok:true,recipients:await readDocumentRecipients(env.DB)});
 }catch(e){return workerJson({ok:false,error:'Nie udało się pobrać odbiorców.'},503);}
}

export async function onRequestPost({request,env}){
 try{
  if(new URL(request.url).searchParams.get('daily')!=='1')return workerJson({ok:false,error:'Nieprawidłowa operacja.'},400);
  const user=await verifyWorkerSession(request,env)||await verifyRememberSession(request,env);
  if(!user?.apps?.office||!user.markets?.FR||user.role!=='ADMIN')return workerJson({ok:false,error:'Brak uprawnień.'},403);
  const owner=await ownerContext(env);
  if(!owner||owner.owner.id!==user.id)return workerJson({ok:false,error:'Brak uprawnień.'},403);
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return workerJson({ok:false,error:'Nieprawidłowe dane.'},400);
  const body=await request.json();
  return workerJson({ok:true,recipients:await saveDailyRecipients(env.DB,body.recipients)});
 }catch(e){return workerJson({ok:false,error:e.status===400?e.message:'Nie udało się zapisać odbiorcy.'},e.status===400?400:503);}
}
