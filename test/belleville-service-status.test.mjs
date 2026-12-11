import assert from "node:assert/strict";
import { test } from "node:test";
import { readBellevilleServiceStatuses } from "../lib/belleville-service-status.js";
import "../office/belleville-service-status.js";
const ui=globalThis.GPBSBellevilleServiceStatus;
const stock=[{serial:"26/AAA111",status:"NOK"},{serial:"26/BBB111",status:"NOK"},{serial:"26/CCC111",status:"NOK"},{serial:"26/DDD111",status:"NOK"},{serial:"26/EEE111",status:"NOK"},{serial:"26/FFF111",status:"OK"}];
test("one read of physical NOK full serials; no writes; missing data is unknown",async()=>{
 const calls=[],env={FSERWIS_STATUS:{getStatuses:async serials=>{calls.push(serials);return [{serial:serials[0],status:"standby"},{serial:serials[1],status:"decision"},{serial:serials[2],status:"scrap"},{serial:serials[3],status:"unmarked"}];}}};
 const info=await readBellevilleServiceStatuses(env,stock);
 assert.equal(info.available,true);assert.equal(calls.length,1);assert.deepEqual(calls[0],stock.slice(0,5).map(m=>m.serial));
 const c=ui.count(stock.slice(0,5),ui.lookup(info));
 assert.deepEqual(c,{standby:1,decision:1,scrap:1,unmarked:1,unknown:1});
 assert.match(ui.header(c),/Poz. 1/);assert.match(ui.header(c),/\? 1/);
 assert.match(ui.icon("standby"),/klepsydr|viewBox="0 0 48 48"/);assert.match(ui.icon("decision"),/Mondial Relay/);assert.equal(ui.icon("unknown"),"");
});
test("absence of a binding or RPC error does not block stock",async()=>{
 assert.equal((await readBellevilleServiceStatuses({},stock)).available,false);
 const info=await readBellevilleServiceStatuses({FSERWIS_STATUS:{getStatuses:async()=>{throw Error("offline");}}},stock);
 assert.equal(info.available,false);assert.match(ui.legend(info),/niedostępne/);
 assert.equal(ui.lookup(info).size,0);
});
