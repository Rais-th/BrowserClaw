/**
 * Zion DB schema, versioned migrations.
 * Each migration is idempotent and runs in order. Track applied versions
 * in the `_meta` table.
 */

export const SCHEMA_VERSION = 1;

export const MIGRATIONS: Record<number, string> = {
  1: `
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
  `,
};

/** Whitelist of tables the LLM is allowed to read via query_twin. */
export const READABLE_TABLES = [
  "identity",
  "diagnoses",
  "meds",
  "allergies",
  "family_history",
  "labs",
  "meals",
  "observations",
  "patterns",
  "reminders",
  "pending_actions",
  "fitness_goals",
  "preferences_loves",
  "preferences_hates",
  "preferences_cuisine",
  "cgm_readings",
];
