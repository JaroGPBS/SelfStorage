// GPBS: stable migration of existing warehouse labels to the new MG-000-000 series.
// Never re-number a mapped part. The old code remains usable until the admin retires it.
export const NEW_MG_FORMAT=/^MG-[0-9]{3}-[0-9]{3}$/;
export function formatMG(value){
  if(!Number.isSafeInteger(value)||value<1||value>999999)
    throw Error('Wyczerpano pulę numerów magazynowych MG.');
  const digits=String(value).padStart(6,'0');
  return 'MG-'+digits.slice(0,3)+'-'+digits.slice(3);
}
export async function ensurePartIndexTables(db){
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS pl_part_index_migrations ('+
    'part_id TEXT PRIMARY KEY REFERENCES parts(id),'+
    'old_index TEXT NOT NULL COLLATE NOCASE UNIQUE,'+
    'new_index TEXT NOT NULL COLLATE NOCASE UNIQUE,'+
    'toulouse_done INTEGER NOT NULL DEFAULT 0 CHECK(toulouse_done IN (0,1)),'+
    'paris_done INTEGER NOT NULL DEFAULT 0 CHECK(paris_done IN (0,1)),'+
    'old_active INTEGER NOT NULL DEFAULT 1 CHECK(old_active IN (0,1)),'+
    'updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)'
  ).run();
  // A new sequence ID avoids mixing old MG-000001 numbers with MG-000-001.
  await db.prepare(
    'CREATE TABLE IF NOT EXISTS pl_part_number_sequence ('+
    'id TEXT PRIMARY KEY,last_number INTEGER NOT NULL)'
  ).run();
}
export async function ensurePartIndexes(db){
  await ensurePartIndexTables(db);
  // Transactional backfill with deterministic order, only once per part.
  // Existing 199 (or the actual current count) are mapped in one SQL statement.
  await db.batch([
    db.prepare(
      "INSERT INTO pl_part_number_sequence(id,last_number) "+
      "SELECT 'MG2',MAX("+ 
        "COALESCE((SELECT MAX(CAST(SUBSTR(part_number,4,3)||SUBSTR(part_number,8,3) AS INTEGER)) "+
          "FROM parts WHERE part_number GLOB 'MG-[0-9][0-9][0-9]-[0-9][0-9][0-9]' AND part_number NOT GLOB 'MG-001-*'),0),"+
        "COALESCE((SELECT MAX(CAST(SUBSTR(new_index,4,3)||SUBSTR(new_index,8,3) AS INTEGER)) "+
          "FROM pl_part_index_migrations WHERE new_index NOT GLOB 'MG-001-*'),0)) "+
      "ON CONFLICT(id) DO UPDATE SET last_number=MAX(last_number,excluded.last_number)"
    ),
    db.prepare(
      'INSERT OR IGNORE INTO pl_part_index_migrations (part_id,old_index,new_index) '+
      "SELECT id,part_number,printf('MG-%03d-%03d',"+
        'CAST(next_number/1000 AS INTEGER),next_number%1000) FROM ('+
      'SELECT id,part_number,CASE WHEN base<1000 AND base+n>=1000 THEN base+n+1000 '+
      'WHEN base BETWEEN 1000 AND 1999 THEN 1999+n ELSE base+n END AS next_number FROM ('+
      'SELECT p.id,p.part_number,ROW_NUMBER() OVER(ORDER BY p.id) AS n,'+
        'seq.last_number AS base '+
      'FROM parts p CROSS JOIN pl_part_number_sequence seq '+
      "WHERE seq.id='MG2' AND p.active=1 AND "+
      "p.part_number NOT GLOB 'MG-[0-9][0-9][0-9]-[0-9][0-9][0-9]' "+
      'AND NOT EXISTS(SELECT 1 FROM pl_part_index_migrations m WHERE m.part_id=p.id)))'
    ),
    db.prepare(
      'UPDATE pl_part_number_sequence SET last_number=MAX(last_number,'+
      'COALESCE((SELECT MAX(CAST(SUBSTR(new_index,4,3)||SUBSTR(new_index,8,3) AS INTEGER)) '+
      "FROM pl_part_index_migrations WHERE new_index NOT GLOB 'MG-001-*'),0)) "+
      "WHERE id='MG2'"
    )
  ]);
}
export async function allocateMGIndex(db){
  // Always assign a new code AFTER backfilling legacy parts.
  await ensurePartIndexes(db);
  const result=await db.prepare(
    "INSERT INTO pl_part_number_sequence(id,last_number) VALUES ('MG2',1) "+
    'ON CONFLICT(id) DO UPDATE SET last_number=CASE WHEN last_number BETWEEN 999 AND 1999 THEN 2000 ELSE last_number+1 END RETURNING last_number'
  ).first();
  return formatMG(Number(result?.last_number));
}

// Reserve the MG-001-000 through MG-001-999 range for parts from Polish routes.
// Existing codes, including migration aliases, are never renumbered.
export async function allocatePLMGIndexes(db,count=1){
  if(!Number.isSafeInteger(count)||count<1||count>1000)throw Error('Nieprawidłowa liczba indeksów PL.');
  await ensurePartIndexTables(db);
  const row=await db.prepare(
    "INSERT INTO pl_part_number_sequence(id,last_number) "+
    "SELECT 'MG2-PL',MAX(999,"+
    "COALESCE((SELECT MAX(CAST(SUBSTR(part_number,4,3)||SUBSTR(part_number,8,3) AS INTEGER)) FROM parts WHERE part_number GLOB 'MG-001-[0-9][0-9][0-9]'),999),"+
    "COALESCE((SELECT MAX(CAST(SUBSTR(new_index,4,3)||SUBSTR(new_index,8,3) AS INTEGER)) FROM pl_part_index_migrations WHERE new_index GLOB 'MG-001-[0-9][0-9][0-9]'),999)) + ? "+
    "WHERE MAX(999,COALESCE((SELECT MAX(CAST(SUBSTR(part_number,4,3)||SUBSTR(part_number,8,3) AS INTEGER)) FROM parts WHERE part_number GLOB 'MG-001-[0-9][0-9][0-9]'),999),"+
    "COALESCE((SELECT MAX(CAST(SUBSTR(new_index,4,3)||SUBSTR(new_index,8,3) AS INTEGER)) FROM pl_part_index_migrations WHERE new_index GLOB 'MG-001-[0-9][0-9][0-9]'),999)) + ? <= 1999 "+
    "ON CONFLICT(id) DO UPDATE SET last_number=MAX(last_number+?,excluded.last_number) "+
    "WHERE MAX(last_number+?,excluded.last_number)<=1999 RETURNING last_number"
  ).bind(count,count,count,count).first();
  if(!row)throw Error('Wyczerpano pulę indeksów MG-001-xxx.');
  const last=Number(row.last_number);
  return Array.from({length:count},(_,i)=>formatMG(last-count+i+1));
}
