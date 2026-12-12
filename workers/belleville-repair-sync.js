import {warehouseMovements,validMovementRange,warehouseNokTotal,warehouseNokStock} from "../lib/belleville-report-movements.js";
import {projectBelleville} from "../lib/belleville-ledger.js";
import {WorkerEntrypoint} from 'cloudflare:workers';
import {reconcileServiceRepairs,validRepair} from '../lib/belleville-repair-sync.js';
// Bind this Worker to the same production Storage D1 database. It has no
// public HTTP write endpoint; only the named Service Binding calls this RPC.
const caches=new WeakMap();
async function readLedger(db){
 const cached=caches.get(db);
 const tail=(cached?await db.prepare('SELECT seq,owner,request_id,payload FROM belleville_operations WHERE seq>? ORDER BY seq').bind(cached.last).all():await db.prepare('SELECT seq,owner,request_id,payload FROM belleville_operations ORDER BY seq').all()).results||[];
 const rows=cached?[...cached.rows,...tail]:tail,last=rows.at(-1)?.seq||0;
 const chars=(cached?.chars||0)+tail.reduce((n,r)=>n+String(r.payload).length,0);
 if(last>=(caches.get(db)?.last||0)){
  if(chars<=4000000&&rows.length<=10000)caches.set(db,{rows,last,chars});
  else caches.delete(db);
 }
 return rows;
}
export class RepairStock extends WorkerEntrypoint{
 async getMovements(from,to){
  if(!this.env.DB||!validMovementRange(from,to))throw Error("Invalid movement query");
  // Explicit report requests must read the current production ledger, not the
  // incremental repair cache (which can retain rows across a database restore).
  const rows=(await this.env.DB.prepare('SELECT seq,owner,request_id,payload FROM belleville_operations ORDER BY seq').all()).results||[];
  const projection=projectBelleville(rows);
  return {movements:warehouseMovements(projection.documents,from,to),nokTotal:warehouseNokTotal(rows,to,projection)};
 }
 async getNokStock(){
  if(!this.env.DB)throw Error("Warehouse unavailable");
  const rows=(await this.env.DB.prepare('SELECT seq,owner,request_id,payload FROM belleville_operations ORDER BY seq').all()).results||[];
  return {modules:warehouseNokStock(projectBelleville(rows))};
 }
 async applyRepair(ref){
  if(!validRepair(ref)||!this.env.DB)return {state:'pending'};
  try{
   const rows=await readLedger(this.env.DB);
   const result=await reconcileServiceRepairs(this.env.DB,rows,[ref],()=>readLedger(this.env.DB));
   return {state:result.states.get(ref.id)||'pending'};
  }catch{return {state:'pending'};}
 }
}
export default {fetch(){return new Response('Not found',{status:404});}};
