// PL route mobile stages, comments and final-report receipts.
// No warehouse or car stock is changed by this module.
export async function plRouteTableExists(db,name){
  return Boolean(await db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name=?"
  ).bind(name).first());
}
export async function ensurePlCrewRouteSchema(db){
  await db.batch([
    db.prepare(
      'CREATE TABLE IF NOT EXISTS pl_route_crew_notes ('+
        'route_id TEXT NOT NULL,stage TEXT NOT NULL CHECK(stage IN (\'PICKUP\',\'REPORT\')),'+
        'actor_id TEXT NOT NULL,comment TEXT NOT NULL,'+
        'created_at TEXT NOT NULL DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\')),'+
        'PRIMARY KEY(route_id,stage),'+
        'FOREIGN KEY(route_id) REFERENCES pl_routes(id) ON DELETE CASCADE)'
    ),
    db.prepare(
      'CREATE TABLE IF NOT EXISTS pl_route_reports ('+
        'route_id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,'+
        'details_json TEXT NOT NULL,'+
        'submitted_at TEXT NOT NULL DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\')),'+
        'FOREIGN KEY(route_id) REFERENCES pl_routes(id) ON DELETE CASCADE)'
    )
  ]);
}
export async function getPlRouteCrewNotes(db,id){
  if(!await plRouteTableExists(db,'pl_route_crew_notes'))return [];
  const records=(await db.prepare(
    'SELECT n.stage,n.comment,n.created_at AS createdAt,n.actor_id AS actorId,'+
    "COALESCE(NULLIF(TRIM(p.display_code),''),u.name,'Ekipa') AS actor "+
    'FROM pl_route_crew_notes n LEFT JOIN users u ON u.id=n.actor_id '+
    'LEFT JOIN user_private_profiles p ON p.user_id=n.actor_id '+
    'WHERE n.route_id=? ORDER BY n.created_at,n.stage'
  ).bind(id).all()).results||[];
  return records.map(({actorId,...entry})=>entry);
}
export const normalizePlRouteComment=value=>{
  if(value===null||value===undefined)return '';
  if(typeof value!=='string')return null;
  const comment=value.trim().replace(/\r\n?/g,'\n');
  return comment.length<=1000?comment:null;
};

// Location usage is a declaration, distinct from the original allocation.
export function validateLocationUsage(plan,locations,lines,aggregate){
  const groups=(plan?.locations||[]).filter(g=>Number(g.position)>0);
  if(!groups.length){
    if(locations!=null)throw Error('Unexpected location report');
    return null;
  }
  if(!Array.isArray(locations)||locations.length!==groups.length)throw Error('Confirm every location');
  const expected=new Map(groups.map(g=>[Number(g.position),g]));
  const validLines=new Set(lines.map(l=>Number(l.position)));
  const seen=new Set(),totals=new Map(),output=[];
  // Staged reports are rebuilt server-side from immutable declarations.
  // A shared part may legitimately occur once at every stop.
  const limit=plan?.pickups?.length?groups.length*validLines.size:1000;
  let count=0;
  for(const g of locations){
    const p=g?.position;
    if(!expected.has(p)||seen.has(p)||!Array.isArray(g.parts))throw Error('Invalid location');
    seen.add(p);const used=new Set(),parts=[];
    for(const item of g.parts){
      const pos=item?.linePosition,q=item?.quantity;
      if(++count>limit||!validLines.has(pos)||used.has(pos)||!Number.isSafeInteger(q)||q<0||q>999999)throw Error('Invalid location quantity');
      used.add(pos);totals.set(pos,(totals.get(pos)||0)+q);
      parts.push({linePosition:pos,quantity:q});
    }
    output.push({position:p,locationCode:expected.get(p).locationCode,parts});
  }
  for(const l of lines){
    const p=Number(l.position),total=totals.get(p)||0,received=Number(l.verifiedQuantity??l.confirmedQuantity);
    if(!Number.isSafeInteger(received)||received<0||total>received||aggregate.get(p)?.used!==total)throw Error('Location totals differ from report');
  }
  return output.sort((a,b)=>a.position-b.position);
}
export function readLocationUsage(raw){
  try{const data=JSON.parse(raw||'null');return data?.version===2&&Array.isArray(data.locations)?data.locations:null;}catch{return null;}
}
