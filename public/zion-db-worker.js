/**
 * Zion DB worker (loaded as a static module from /public, not bundled by Next).
 * Imports @sqlite.org/sqlite-wasm from /sqlite-wasm/index.mjs.
 *
 * Tries OPFS SAH Pool first (no COOP/COEP headers needed), then direct OPFS,
 * then in-memory fallback.
 */

import sqlite3InitModule from "/sqlite-wasm/index.mjs";

const SCHEMA_VERSION = 2;

const MIGRATION_1 = `
  CREATE TABLE IF NOT EXISTS _meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS identity (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL DEFAULT 'friend',
    age INTEGER,
    sex TEXT,
    city TEXT,
    language TEXT NOT NULL DEFAULT 'en',
    last_updated TEXT
  );

  CREATE TABLE IF NOT EXISTS diagnoses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    since TEXT,
    note TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS meds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    dose TEXT,
    timing TEXT,
    started_at TEXT,
    stopped_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS allergies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    severity TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS family_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    relation TEXT,
    condition TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS labs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    value TEXT NOT NULL,
    unit TEXT,
    taken_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS meals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    ate_at TEXT,
    carbs_g REAL,
    glycemic_load REAL,
    sodium_mg REAL,
    kcal REAL,
    protein_g REAL,
    jf_product_name TEXT,
    condition_at_time TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_meals_ate_at ON meals(ate_at);

  CREATE TABLE IF NOT EXISTS observations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    source_message_id TEXT,
    embedding BLOB,
    ts TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_observations_ts ON observations(ts);

  CREATE TABLE IF NOT EXISTS patterns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    learned_at TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0.5,
    evidence_count INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    when_at TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    fired INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pending_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    summary TEXT NOT NULL,
    params_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'queued',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS fitness_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    domain TEXT NOT NULL,
    target TEXT NOT NULL,
    deadline TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS preferences_loves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS preferences_hates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS preferences_cuisine (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cgm_readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mg_dl REAL NOT NULL,
    ts TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cgm_ts ON cgm_readings(ts);

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    table_name TEXT NOT NULL,
    row_id INTEGER,
    before_json TEXT,
    after_json TEXT,
    source TEXT,
    ts TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts);

  INSERT OR IGNORE INTO identity (id, name, language) VALUES (1, 'friend', 'en');
`;

// Phase 2 + generalization beyond medical
const MIGRATION_2 = `
  -- General life contexts (work, learning, relationships, finance, projects)
  CREATE TABLE IF NOT EXISTS contexts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  -- Generic goals (replaces narrow fitness_goals)
  CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    domain TEXT NOT NULL,
    target TEXT NOT NULL,
    deadline TEXT,
    note TEXT,
    achieved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  -- Migrate existing fitness goals into the new generic table
  INSERT INTO goals (domain, target, deadline, note, achieved, created_at)
    SELECT domain, target, deadline, note, 0, COALESCE(created_at, datetime('now'))
    FROM fitness_goals;

  -- Free-form personal notes / facts not tied to medical
  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    tag TEXT,
    ts TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_notes_tag ON notes(tag);

  -- Generic events (workouts, meetings, calls, milestones)
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    ts TEXT NOT NULL,
    note TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);
`;

const MIGRATIONS = { 1: MIGRATION_1, 2: MIGRATION_2 };

let sqlite3 = null;
let db = null;
let backend = "memory";

async function ensureReady() {
  if (db) return;

  sqlite3 = await sqlite3InitModule({
    print: (m) => console.log("[sqlite]", m),
    printErr: (m) => console.warn("[sqlite-err]", m),
  });

  const oo1 = sqlite3.oo1;

  // 1) Try OPFS SAH Pool (no COOP/COEP needed)
  try {
    if (typeof sqlite3.installOpfsSAHPoolVfs === "function") {
      const poolUtil = await sqlite3.installOpfsSAHPoolVfs({ directory: "/zion-opfs" });
      db = new poolUtil.OpfsSAHPoolDb("/zion.sqlite3");
      backend = "opfs-sah";
    }
  } catch (err) {
    console.warn("[zion-db] OPFS SAH pool unavailable:", err);
  }

  // 2) Try direct OPFS DB (requires COOP+COEP)
  if (!db) {
    try {
      if (oo1?.OpfsDb) {
        db = new oo1.OpfsDb("zion.sqlite3");
        backend = "opfs";
      }
    } catch (err) {
      console.warn("[zion-db] OpfsDb unavailable:", err);
    }
  }

  // 3) In-memory fallback
  if (!db) {
    db = new oo1.DB(":memory:", "ct");
    backend = "memory";
    console.warn("[zion-db] in-memory fallback (data will NOT persist).");
  }

  // Run migrations
  const currentVersion = readCurrentVersion();
  for (let v = currentVersion + 1; v <= SCHEMA_VERSION; v++) {
    const sql = MIGRATIONS[v];
    if (!sql) continue;
    db.exec(sql);
    db.exec({
      sql: "INSERT OR REPLACE INTO _meta(key,value) VALUES('schema_version', ?)",
      bind: [String(v)],
    });
  }
}

function readCurrentVersion() {
  if (!db) return 0;
  try {
    const rows = [];
    db.exec({
      sql: "SELECT value FROM _meta WHERE key='schema_version'",
      rowMode: "object",
      callback: (row) => rows.push(row),
    });
    if (rows.length === 0) return 0;
    return Number(rows[0].value) || 0;
  } catch {
    return 0;
  }
}

function execSql(sql, params = []) {
  if (!db) throw new Error("db not ready");
  db.exec({ sql, bind: params });
}

function querySql(sql, params = []) {
  if (!db) throw new Error("db not ready");
  const rows = [];
  db.exec({
    sql,
    bind: params,
    rowMode: "object",
    callback: (row) => rows.push(row),
  });
  return rows;
}

self.onmessage = async (e) => {
  const msg = e.data;
  const id = msg.id;
  try {
    await ensureReady();
    if (msg.type === "init") {
      self.postMessage({ id, ok: true, mode: backend });
      return;
    }
    if (msg.type === "exec") {
      execSql(msg.sql, msg.params || []);
      self.postMessage({ id, ok: true, mode: backend });
      return;
    }
    if (msg.type === "query") {
      const rows = querySql(msg.sql, msg.params || []);
      self.postMessage({ id, ok: true, rows, mode: backend });
      return;
    }
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
