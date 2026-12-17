import {warehouseMovements,validMovementRange,warehouseNokTotal,warehouseNokStock,warehouseFullStock,stockThrough,closingTime} from "../lib/belleville-report-movements.js";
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
async function readReportData(db){
  // Read only: avoid catalogue initialization/migrations and repair reconciliation.
  // Read ledger and catalogue together; do not mutate inventory or use a cached ledger.
  const [ledger,groups,types,prefixes,aliases]=await db.batch([
   db.prepare('SELECT seq,owner,request_id,payload FROM belleville_operations ORDER BY seq'),
   db.prepare('SELECT id,name FROM module_catalog_groups ORDER BY sort_order,name'),
   db.prepare('SELECT t.id,t.group_id AS groupId,t.name,t.scanner_label AS scannerLabel,t.active,g.name AS groupName FROM module_catalog_types t JOIN module_catalog_groups g ON g.id=t.group_id ORDER BY g.sort_order,t.sort_order,t.name'),
   db.prepare('SELECT prefix,type_id AS typeId FROM module_catalog_prefix_assignments WHERE type_id<>\'\''),
   db.prepare('SELECT type_id AS typeId,label FROM module_catalog_type_aliases')
  ]);
  if(!Array.isArray(ledger.results)||!groups.results?.length||!types.results?.length)throw Error("Warehouse catalogue unavailable");
  return {rows:ledger.results,catalogue:{groups:groups.results,types:types.results,prefixes:prefixes.results||[],aliases:aliases.results||[]}};
}
export class RepairStock extends WorkerEntrypoint{
 async getMovements(from,to){
  if(!this.env.DB||!validMovementRange(from,to))throw Error("Invalid movement query");
  // Explicit report requests must read the current production ledger, not the
  // incremental repair cache (which can retain rows across a database restore).
  const {rows,catalogue}=await readReportData(this.env.DB);
  const projection=projectBelleville(rows);
  return {movements:warehouseMovements(projection.documents,from,to,catalogue),nokTotal:warehouseNokTotal(rows,to,projection)};
 }
 async getNokStock(){
  if(!this.env.DB)throw Error("Warehouse unavailable");
  const {rows,catalogue}=await readReportData(this.env.DB);
  return {modules:warehouseNokStock(projectBelleville(rows),catalogue)};
 }
 async getStock(through){
  const cutoff=through===undefined?null:closingTime(through);
  if(!this.env.DB)throw Error("Warehouse unavailable");
  const {rows,catalogue}=await readReportData(this.env.DB);
  if(!rows.length)throw Error("Warehouse stock unavailable");
  const projection=cutoff===null?projectBelleville(rows):stockThrough(rows,through);
  const stock=warehouseFullStock(projection,catalogue,cutoff??Date.now());
  return cutoff===null?stock:{...stock,through};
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
