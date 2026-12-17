import {catalogueModuleView} from './module-catalog.js';
import {projectBelleville} from './belleville-ledger.js';
const parisDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
export const dailyReportDate=(now=Date.now())=>parisDay.format(now);
export function dailyReport(rows,date=dailyReportDate(),catalogue=null){
 const display=catalogue?catalogueModuleView(catalogue).display:m=>m;
 const projection=projectBelleville(rows,{statusChangesDay:date});
 const documents=projection.documents.filter(d=>!d.test&&d.date===date&&['PZ','WZ'].includes(d.direction)).map(d=>({
  id:d.id,number:d.number||d.id,direction:d.direction,date:d.date,time:d.time||'',route:d.route||'',worker:d.worker||'',driver:d.driver||'',
  carrier:d.carrier||'',truck:d.truck||'',trailer:d.trailer||'',week:d.week||'',comment:d.comment||'',
  modules:(d.modules||[]).map(display).map(({serial,type,status})=>({serial,type,status}))
 })).sort((a,b)=>a.direction.localeCompare(b.direction)||a.time.localeCompare(b.time)||a.number.localeCompare(b.number,undefined,{numeric:true}));
 return {date,documents,statusChanges:projection.statusChanges.map(display).map(({typeId,...row})=>row)};
}
