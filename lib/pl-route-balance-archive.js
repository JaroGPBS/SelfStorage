// Immutable monthly snapshots; separate demo and live histories.
import {readCurrentRouteBalance} from './pl-route-balance-read.js';
const exists=async(db,name)=>Boolean(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(name).first());
export function polishBalanceDate(date=new Date()){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
  return {date:p.year+'-'+p.month+'-'+p.day,hour:Number(p.hour),minute:Number(p.minute)};
}
export async function balanceDemoMode(db){
  if(!await exists(db,'pl_route_settings'))return true;
  const row=await db.prepare('SELECT presentation_mode FROM pl_route_settings WHERE id=1').first();
  return !row||Number(row.presentation_mode)!==0;
}
export async function balanceArchiveList(db,demo){
  if(!await exists(db,'pl_route_balance_archives'))return [];
  return (await db.prepare('SELECT month,captured_at AS capturedAt FROM pl_route_balance_archives WHERE demo=? ORDER BY month DESC').bind(demo?1:0).all()).results||[];
}
export async function balanceArchiveRead(db,demo,month){
  if(!await exists(db,'pl_route_balance_archives'))return null;
  const row=await db.prepare('SELECT captured_at AS capturedAt,snapshot_json AS snapshot FROM pl_route_balance_archives WHERE demo=? AND month=?').bind(demo?1:0,month).first();
  return row?{...JSON.parse(row.snapshot),archive:{month,capturedAt:row.capturedAt,demo}}:null;
}
export async function captureBalanceArchive(db,demo,now=new Date()){
  const local=polishBalanceDate(now),month=local.date.slice(0,7);
  if(await balanceDemoMode(db)!==demo)throw Error('Zmienił się tryb pracy.');
  if(!demo){
    const tomorrow=new Date(local.date+'T12:00:00Z');tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
    if(local.hour!==23||local.minute!==59||tomorrow.toISOString().slice(0,7)===month)return {saved:false,reason:'outside-month-end'};
  }
  await db.prepare('CREATE TABLE IF NOT EXISTS pl_route_balance_archives (demo INTEGER NOT NULL CHECK(demo IN (0,1)),month TEXT NOT NULL,captured_at TEXT NOT NULL,snapshot_json TEXT NOT NULL,PRIMARY KEY(demo,month))').run();
  const prior=await db.prepare('SELECT captured_at FROM pl_route_balance_archives WHERE demo=? AND month=?').bind(demo?1:0,month).first();
  if(prior)return {saved:false,month,capturedAt:prior.captured_at};
  const data=await readCurrentRouteBalance(db,local.date,true);
  const capturedAt=new Date().toISOString();
  if(await balanceDemoMode(db)!==demo)throw Error('Zmienił się tryb pracy.');
  // Never label a late capture as an exact historical month-end.
  if(!demo){const actual=polishBalanceDate(new Date(capturedAt));if(actual.date!==local.date||actual.hour!==23||actual.minute!==59)return {saved:false,reason:'late-capture'};}
  const result=await db.prepare('INSERT INTO pl_route_balance_archives(demo,month,captured_at,snapshot_json) VALUES(?,?,?,?) ON CONFLICT(demo,month) DO NOTHING').bind(demo?1:0,month,capturedAt,JSON.stringify(data)).run();
  return {saved:Number(result.meta?.changes||0)===1,month,capturedAt};
}
export async function balanceLastGoodDate(db,demo,partId,before){
  if(!await exists(db,'pl_route_balance_archives'))return '';
  const row=await db.prepare("SELECT json_extract(a.snapshot_json,'$.period.asOf') AS day FROM pl_route_balance_archives a, json_each(a.snapshot_json,'$.parts') p WHERE a.demo=? AND a.month<? AND json_extract(a.snapshot_json,'$.differenceScope')='companyOk' AND json_extract(p.value,'$.partId')=? AND json_extract(p.value,'$.difference')=0 ORDER BY a.month DESC LIMIT 1").bind(demo?1:0,before,partId).first();
  return row?.day||'';
}
