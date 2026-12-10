
-- Additive migration; existing accounts and PIN credentials are unchanged.
CREATE TABLE IF NOT EXISTS pl_crew_registrations (
 id TEXT PRIMARY KEY NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 symbol TEXT NOT NULL COLLATE NOCASE,
 first_name TEXT NOT NULL,
 last_name TEXT NOT NULL,
 phone TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','COLLECTED')),
 user_id TEXT,
 pin_nonce TEXT,
 created_at INTEGER NOT NULL,
 decided_at INTEGER,
 collected_at INTEGER,
 FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS pl_crew_registration_pending_symbol
 ON pl_crew_registrations(symbol COLLATE NOCASE) WHERE status='PENDING';
CREATE INDEX IF NOT EXISTS pl_crew_registration_status
 ON pl_crew_registrations(status,created_at);
