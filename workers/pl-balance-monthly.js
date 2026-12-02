// Deploy as a separate Cloudflare Worker with D1 binding DB (same GPBS D1).
// Cron Trigger: 59 21,22 * * * (UTC). DST-safe local month-end guard.
// This worker does not accept HTTP commands and does not archive demo data.
import {polishBalanceDate,balanceDemoMode,captureBalanceArchive} from '../lib/pl-route-balance-archive.js';
export default {
  async scheduled(controller,env,ctx){
    if(!env.DB)throw Error('Missing DB binding');
    const local=polishBalanceDate(new Date(controller.scheduledTime));
    const actual=polishBalanceDate();
    if(local.hour!==23||local.minute!==59||actual.date!==local.date||actual.hour!==23||actual.minute!==59)return;
    const tomorrow=new Date(local.date+'T12:00:00Z');
    tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
    if(tomorrow.toISOString().slice(0,7)===local.date.slice(0,7))return;
    if(await balanceDemoMode(env.DB))return;
    await captureBalanceArchive(env.DB,false,new Date());
  },
  async fetch(){return new Response('Not found',{status:404});}
};
