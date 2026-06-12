/**
 * Main-thread client for the Zion SQLite worker.
 * Async API : await db.query<T>("SELECT ..."), await db.exec("INSERT ...").
 *
 * Lazy-init : the worker is constructed on first use, not at module load,
 * so SSR builds don't reach for `Worker`/`window`.
 */

type Pending = {
  resolve: (v: { rows?: Record<string, unknown>[]; mode?: string }) => void;
  reject: (e: Error) => void;
};

type IncomingFromWorker =
  | { id: number; ok: true; rows?: Record<string, unknown>[]; mode?: string }
  | { id: number; ok: false; error: string };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
let initPromise: Promise<{ mode: string }> | null = null;
let backendMode: string = "unknown";

function getWorker(): Worker {
  if (typeof window === "undefined") {
    throw new Error("Zion DB client can only run in the browser");
  }
  if (worker) return worker;
  // Load the worker as a module from /public, bypassing Next bundling.
  worker = new Worker("/zion-db-worker.js", { type: "module" });
  worker.onmessage = (e: MessageEvent<IncomingFromWorker>) => {
    const msg = e.data;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) {
      if (msg.mode) backendMode = msg.mode;
      p.resolve({ rows: msg.rows, mode: msg.mode });
    } else {
      p.reject(new Error(msg.error));
    }
  };
  worker.onerror = (e) => {
    console.error("[zion-db worker error]", e);
  };
  return worker;
}

function send<T>(payload: { type: "exec" | "query" | "init"; sql?: string; params?: unknown[] }): Promise<T> {
  const w = getWorker();
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as Pending["resolve"], reject });
    w.postMessage({ id, ...payload });
  });
}

export async function init(): Promise<{ mode: string }> {
  if (initPromise) return initPromise;
  initPromise = send<{ mode: string }>({ type: "init" }).then((r) => ({
    mode: r.mode ?? "unknown",
  }));
  return initPromise;
}

export function getBackendMode(): string {
  return backendMode;
}

export async function exec(sql: string, params: unknown[] = []): Promise<void> {
  await init();
  await send({ type: "exec", sql, params });
}

export async function query<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  await init();
  const r = await send<{ rows: T[] }>({ type: "query", sql, params });
  return r.rows ?? [];
}

export async function one<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

/**
 * SAFETY: write helper that auto-logs the action to audit_log.
 * Use for any LLM-authored mutation.
 */
export async function writeRecord(opts: {
  table: string;
  fields: Record<string, unknown>;
  source: string;
}): Promise<{ rowId: number }> {
  await init();
  const now = new Date().toISOString();
  const cols: string[] = Object.keys(opts.fields);
  const vals: unknown[] = cols.map((k) => opts.fields[k]);
  if (!cols.includes("created_at")) {
    cols.push("created_at");
    vals.push(now);
  }
  const placeholders = cols.map(() => "?").join(", ");
  const sql = `INSERT INTO ${opts.table} (${cols.join(", ")}) VALUES (${placeholders})`;
  await exec(sql, vals);

  // Get the inserted rowid
  const r = await one<{ id: number }>("SELECT last_insert_rowid() AS id");
  const rowId = r?.id ?? 0;

  // Audit log
  await exec(
    `INSERT INTO audit_log (action, table_name, row_id, before_json, after_json, source, ts)
     VALUES (?, ?, ?, NULL, ?, ?, ?)`,
    ["insert", opts.table, rowId, JSON.stringify(opts.fields), opts.source, now],
  );

  return { rowId };
}
