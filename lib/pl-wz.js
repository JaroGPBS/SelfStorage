import {accessTableExists} from './user-access-settings.js';

// The crew symbol was verified at commit time. Never reinterpret old issues
// using today's user list. Legacy sessions can include a plate in the name.
export function tychIssueType(counterparty,crewSymbol){
  const name=String(counterparty||'').split(' | REJ:')[0].trim().toUpperCase();
  if(/^INPOST(?:$|[\s/])/.test(name))return 'INPOST';
  return name&&name===String(crewSymbol||'').trim().toUpperCase()?'CREW':'UNKNOWN';
}

export const cleanCrew=value=>String(value||'').trim().replace(/\s+/g,' ').toUpperCase();
export const validCrew=value=>/^[A-Z0-9]{2,12}$/.test(value)&&value!=='INPOST';

// Same PL fallback as readUserAccess for accounts without explicit settings.
async function directorySql(db){
  const settings=await accessTableExists(db);
  const fallback="EXISTS(SELECT 1 FROM user_warehouse_access a JOIN warehouses w ON w.id=a.warehouse_id WHERE a.user_id=u.id AND w.country_code='PL')";
  return "SELECT UPPER(TRIM(COALESCE(NULLIF(TRIM(p.display_code),''),u.name))) AS code "+
    "FROM users u LEFT JOIN user_private_profiles p ON p.user_id=u.id "+
    (settings?"LEFT JOIN user_access_settings s ON s.user_id=u.id ":"")+
    "WHERE u.active=1 AND u.role_code='EKIPA' AND NOT EXISTS(SELECT 1 FROM user_archives ar WHERE ar.user_id=u.id) AND "+
    (settings?"COALESCE(s.pl_enabled,"+fallback+")":fallback)+" GROUP BY code HAVING COUNT(*)=1";
}

export async function activePlCrews(db){
  const rows=(await db.prepare(await directorySql(db)).all()).results||[];
  return rows.map(r=>r.code).filter(validCrew).sort();
}

// Run inside either writer's batch. No stock movement is replayed. A settled
// symbol stays on the document even if the account is subsequently archived.
export async function bindConfirmedCrew(db,code,sessionId=null){
  const columns=(await db.prepare('PRAGMA table_info(pl_warehouse_sessions)').all()).results||[];
  if(!columns.some(c=>c.name==='route_vehicle_return'))return [];
  return [db.prepare("UPDATE pl_warehouse_sessions SET route_vehicle_return=json_set(route_vehicle_return,'$.symbol',?) "+
    "WHERE warehouse_id='PL-TYCHY' AND json_extract(route_vehicle_return,'$.confirmedSymbol')=? "+
    "AND json_extract(route_vehicle_return,'$.pendingSymbol') IS NOT NULL AND json_extract(route_vehicle_return,'$.symbol') IS NULL "+
    (sessionId===null?"":"AND id=? ")+
    "AND ? IN ("+await directorySql(db)+")").bind(code,code,...(sessionId===null?[]:[sessionId]),code)];
}
