"use client";

import { useEffect, useState } from "react";
import { init, exec, query, one, writeRecord, getBackendMode } from "@/lib/db/client";

type Identity = {
  id: number;
  name: string;
  age: number | null;
  sex: string | null;
  city: string | null;
  language: string;
  last_updated: string | null;
};

type Meal = {
  id: number;
  name: string;
  ate_at: string | null;
  carbs_g: number | null;
  glycemic_load: number | null;
  sodium_mg: number | null;
};

export default function DbLabPage() {
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<string>("?");
  const [error, setError] = useState<string | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [sql, setSql] = useState<string>("SELECT name, age, city, language FROM identity");
  const [sqlOut, setSqlOut] = useState<string>("");
  const [busy, setBusy] = useState(false);

  // Init
  useEffect(() => {
    (async () => {
      try {
        const { mode } = await init();
        setMode(mode);
        await refresh();
        setReady(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  async function refresh() {
    const id = await one<Identity>("SELECT * FROM identity WHERE id = 1");
    setIdentity(id);
    const m = await query<Meal>(
      "SELECT id, name, ate_at, carbs_g, glycemic_load, sodium_mg FROM meals ORDER BY id DESC LIMIT 20",
    );
    setMeals(m);
  }

  async function onUpdateIdentity() {
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await exec(
        "UPDATE identity SET name=?, age=?, city=?, language=?, last_updated=? WHERE id=1",
        ["alex", 30, "austin", "en", now],
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function onLogSampleMeal() {
    setBusy(true);
    try {
      const samples = [
        { name: "oatmeal, cinnamon, walnut", carbs_g: 32, glycemic_load: 9, sodium_mg: 4, kcal: 280 },
        { name: "pasta marinara", carbs_g: 47, glycemic_load: 22, sodium_mg: 540, kcal: 480 },
        { name: "grilled salmon, sweet potato", carbs_g: 35, glycemic_load: 11, sodium_mg: 320, kcal: 520 },
        { name: "white rice + chicken curry", carbs_g: 62, glycemic_load: 28, sodium_mg: 780, kcal: 610 },
      ];
      const m = samples[Math.floor(Math.random() * samples.length)];
      const now = new Date().toISOString();
      await writeRecord({
        table: "meals",
        fields: { ...m, ate_at: now },
        source: "lab/db manual button",
      });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function onResetDb() {
    if (!confirm("Wipe ALL Zion DB tables? OPFS file stays but contents clear.")) return;
    setBusy(true);
    try {
      const tables = [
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
        "audit_log",
      ];
      for (const t of tables) await exec(`DELETE FROM ${t}`);
      await exec("UPDATE identity SET name='friend', age=NULL, sex=NULL, city=NULL, language='en' WHERE id=1");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function onRunSql() {
    setBusy(true);
    setSqlOut("");
    try {
      const isSelect = sql.trim().toLowerCase().startsWith("select");
      if (isSelect) {
        const rows = await query(sql);
        setSqlOut(JSON.stringify(rows, null, 2));
      } else {
        await exec(sql);
        setSqlOut("OK (no rows returned)");
        await refresh();
      }
    } catch (e) {
      setSqlOut("ERROR: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 w-full items-stretch justify-center px-4 sm:px-6 py-6 sm:py-10">
      <main className="w-full max-w-3xl flex flex-col gap-5">
        <div className="flex items-baseline justify-between flex-wrap gap-2">
          <div className="flex items-baseline gap-3">
            <span className="font-serif italic text-[28px] leading-none text-[var(--umber)]">
              zion db
            </span>
            <span className="app-mark">
              <span className="dot" />sqlite wasm . opfs sandbox
            </span>
          </div>
          <span className="app-mark">
            backend : {mode} {ready ? "ready" : "loading"}
          </span>
        </div>

        {error && (
          <div className="rounded-xl border border-[var(--terracotta-soft)] bg-[var(--terracotta-soft)]/30 px-3 py-2 text-[13px] text-[var(--umber)]">
            INIT ERROR: {error}
          </div>
        )}

        {/* Identity row */}
        <section className="rounded-2xl border border-[var(--line-soft)] bg-[var(--cream)] p-4 flex flex-col gap-3">
          <span className="font-serif italic text-[20px] text-[var(--umber)]">
            identity table
          </span>
          {identity ? (
            <pre className="font-mono text-[12px] text-[var(--umber)] bg-[var(--ivory)] rounded-xl p-3 overflow-x-auto">
              {JSON.stringify(identity, null, 2)}
            </pre>
          ) : (
            <span className="text-[13px] text-[var(--umber-mute)]">
              no row yet
            </span>
          )}
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={onUpdateIdentity}
              disabled={busy || !ready}
              className="font-serif italic text-[14px] rounded-full px-4 py-1.5 bg-[var(--sage)] hover:bg-[var(--sage-deep)] text-white disabled:opacity-40 transition"
            >
              write identity (alex, 30, austin)
            </button>
            <button
              type="button"
              onClick={onLogSampleMeal}
              disabled={busy || !ready}
              className="font-serif italic text-[14px] rounded-full px-4 py-1.5 bg-[var(--terracotta)] hover:opacity-90 text-white disabled:opacity-40 transition"
            >
              log random meal
            </button>
            <button
              type="button"
              onClick={onResetDb}
              disabled={busy || !ready}
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)] hover:text-[var(--terracotta)] ml-auto"
            >
              reset all tables
            </button>
          </div>
        </section>

        {/* Meals */}
        <section className="rounded-2xl border border-[var(--line-soft)] bg-[var(--cream)] p-4 flex flex-col gap-3">
          <span className="font-serif italic text-[20px] text-[var(--umber)]">
            meals ({meals.length})
          </span>
          {meals.length === 0 ? (
            <span className="text-[13px] text-[var(--umber-mute)]">
              no meals logged yet. click &quot;log random meal&quot; above.
            </span>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {meals.map((m) => (
                <li
                  key={m.id}
                  className="flex items-baseline justify-between text-[13px] text-[var(--umber)]"
                >
                  <span>
                    <span className="font-mono text-[10px] text-[var(--umber-mute)] mr-2">
                      #{m.id}
                    </span>
                    {m.name}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--umber-mute)]">
                    {m.carbs_g ?? 0}g carbs . GL {m.glycemic_load ?? 0} . Na {m.sodium_mg ?? 0}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Raw SQL */}
        <section className="rounded-2xl border border-[var(--line-soft)] bg-[var(--cream)] p-4 flex flex-col gap-3">
          <span className="font-serif italic text-[20px] text-[var(--umber)]">
            raw sql . write any select
          </span>
          <textarea
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            rows={3}
            className="bg-[var(--ivory)] border border-[var(--line-soft)] rounded-xl px-3 py-2 text-[14px] font-mono text-[var(--umber)] outline-none focus:border-[var(--sage)] transition resize-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRunSql}
              disabled={busy || !ready}
              className="font-serif italic text-[14px] rounded-full px-4 py-1.5 bg-[var(--sage)] hover:bg-[var(--sage-deep)] text-white disabled:opacity-40 transition"
            >
              run sql
            </button>
            <button
              type="button"
              onClick={() => setSql("SELECT name, COUNT(*) AS n FROM meals GROUP BY name ORDER BY n DESC")}
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)] hover:text-[var(--terracotta)]"
            >
              example: top meals
            </button>
            <button
              type="button"
              onClick={() => setSql("SELECT AVG(carbs_g) AS avg_carbs, AVG(glycemic_load) AS avg_gl, AVG(sodium_mg) AS avg_na FROM meals WHERE ate_at >= datetime('now', '-7 days')")}
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)] hover:text-[var(--terracotta)]"
            >
              example: 7d aggregates
            </button>
            <button
              type="button"
              onClick={() => setSql("SELECT * FROM audit_log ORDER BY id DESC LIMIT 10")}
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)] hover:text-[var(--terracotta)]"
            >
              example: audit log
            </button>
          </div>
          {sqlOut && (
            <pre className="font-mono text-[12px] text-[var(--umber)] bg-[var(--ivory)] rounded-xl p-3 overflow-x-auto max-h-[400px]">
              {sqlOut}
            </pre>
          )}
        </section>

        <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)] text-center">
          {getBackendMode() === "opfs"
            ? "opfs persistent storage . survives refresh . zero server"
            : "in-memory fallback . will not survive refresh"}
        </p>
      </main>
    </div>
  );
}
