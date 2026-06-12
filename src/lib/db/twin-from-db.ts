/**
 * Build a Twin object (shape consumed by TwinPanel + system prompt + presets)
 * by querying the SQLite DB. Same shape as the legacy localStorage Twin so
 * downstream consumers don't change.
 */

import { type Twin, DEFAULT_TWIN } from "@/lib/twin";
import { query, one, exec, writeRecord } from "@/lib/db/client";

type Row = Record<string, unknown>;

function s(v: unknown): string | undefined {
  if (v === null || v === undefined) return undefined;
  return String(v);
}
function n(v: unknown): number | undefined {
  if (v === null || v === undefined) return undefined;
  const x = Number(v);
  return Number.isFinite(x) ? x : undefined;
}

export async function loadTwinFromDB(): Promise<Twin> {
  const identity = await one<Row>("SELECT * FROM identity WHERE id = 1");
  const diagnoses = await query<Row>("SELECT name, since, note FROM diagnoses WHERE active = 1 ORDER BY id");
  const meds = await query<Row>("SELECT name, dose, timing FROM meds WHERE stopped_at IS NULL ORDER BY id");
  const allergies = await query<Row>("SELECT name FROM allergies ORDER BY id");
  const familyHx = await query<Row>("SELECT relation, condition, note FROM family_history ORDER BY id");
  const labs = await query<Row>("SELECT name, value, taken_at FROM labs ORDER BY id");
  const meals = await query<Row>(
    "SELECT name, carbs_g, glycemic_load, sodium_mg, kcal, jf_product_name, ate_at, note FROM meals ORDER BY id DESC LIMIT 50",
  );
  const observations = await query<Row>(
    "SELECT text, ts FROM observations ORDER BY id DESC LIMIT 50",
  );
  const patterns = await query<Row>("SELECT text FROM patterns ORDER BY id DESC LIMIT 30");
  const reminders = await query<Row>(
    "SELECT text, when_at, category, fired, created_at FROM reminders ORDER BY id DESC LIMIT 30",
  );
  const pendingActions = await query<Row>(
    "SELECT category, summary, params_json, status, created_at FROM pending_actions ORDER BY id DESC LIMIT 30",
  );
  const goals = await query<Row>(
    "SELECT domain, target, deadline, note FROM goals WHERE achieved = 0 ORDER BY id",
  );
  const loves = await query<Row>("SELECT text FROM preferences_loves ORDER BY id");
  const hates = await query<Row>("SELECT text FROM preferences_hates ORDER BY id");
  const cuisine = await query<Row>("SELECT text FROM preferences_cuisine ORDER BY id");
  const contexts = await query<Row>(
    "SELECT name, description FROM contexts WHERE active = 1 ORDER BY id",
  ).catch(() => [] as Row[]);
  const notes = await query<Row>(
    "SELECT text, tag, ts FROM notes ORDER BY id DESC LIMIT 30",
  ).catch(() => [] as Row[]);
  const events = await query<Row>(
    "SELECT kind, title, ts, note FROM events ORDER BY id DESC LIMIT 30",
  ).catch(() => [] as Row[]);

  const idRow = identity ?? { name: "friend", language: "en" };

  return {
    schemaVersion: 1,
    identity: {
      name: s(idRow.name) ?? "friend",
      age: n(idRow.age),
      sex: s(idRow.sex),
      city: s(idRow.city),
      language: s(idRow.language) ?? "en",
    },
    diagnoses: diagnoses.map((d) => ({
      name: String(d.name),
      since: s(d.since),
      note: s(d.note),
    })),
    meds: meds.map((m) => ({
      name: String(m.name),
      dose: s(m.dose),
      timing: s(m.timing),
    })),
    allergies: allergies.map((a) => String(a.name)),
    family_history: familyHx.map((h) =>
      [h.relation, h.condition, h.note].filter(Boolean).join(": "),
    ),
    labs: labs.map((l) => ({
      name: String(l.name),
      value: String(l.value),
      date: s(l.taken_at),
    })),
    preferences: {
      loves: loves.map((l) => String(l.text)),
      hates: hates.map((h) => String(h.text)),
      cuisine: cuisine.map((c) => String(c.text)),
    },
    patterns: patterns.map((p) => String(p.text)),
    fitness_goals: goals.map((g) => ({
      domain: String(g.domain),
      target: String(g.target),
      deadline: s(g.deadline),
      note: s(g.note),
    })),
    meals_log: meals.map((m) => ({
      name: String(m.name),
      carbs_g: n(m.carbs_g),
      glycemic_load: n(m.glycemic_load),
      sodium_mg: n(m.sodium_mg),
      kcal: n(m.kcal),
      jf_product_name: s(m.jf_product_name),
      when: s(m.ate_at) ?? "",
      note: s(m.note),
    })),
    observations: observations.map((o) => ({
      text: String(o.text),
      ts: s(o.ts) ?? "",
    })),
    budget: {},
    contexts: contexts.map((c) => ({
      name: String(c.name),
      description: s(c.description),
    })),
    notes: notes.map((n) => ({
      text: String(n.text),
      tag: s(n.tag),
      ts: s(n.ts) ?? "",
    })),
    events: events.map((e) => ({
      kind: String(e.kind),
      title: String(e.title),
      ts: s(e.ts) ?? "",
      note: s(e.note),
    })),
    reminders: reminders.map((r) => ({
      text: String(r.text),
      when: String(r.when_at),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      category: String(r.category) as any,
      created: s(r.created_at) ?? "",
      fired: Number(r.fired) === 1,
    })),
    pending_actions: pendingActions.map((p) => {
      const raw = JSON.parse(String(p.params_json || "{}")) as Record<
        string,
        unknown
      >;
      const tier = raw._tier as string | undefined;
      const reason = raw._reason as string | undefined;
      const result = raw._result as string | undefined;
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (k === "_tier" || k === "_reason" || k === "_result") continue;
        params[k] = String(v);
      }
      return {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        category: String(p.category) as any,
        summary: String(p.summary),
        params,
        created: s(p.created_at) ?? "",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        status: String(p.status) as any,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        tier: tier as any,
        reason,
        result,
      };
    }),
    last_updated: s(idRow.last_updated) ?? "",
  };
}

/**
 * Apply a tool call to the DB, then return the freshly-loaded Twin.
 * Counterpart to the old applyToolToTwin localStorage merger.
 */
export async function applyToolToDB(
  toolName: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  input: any,
): Promise<void> {
  const now = new Date().toISOString();
  switch (toolName) {
    case "remember": {
      const { category, fact, why } = input;
      const text = why ? `${fact} (why: ${why})` : fact;
      switch (category) {
        case "preferences_loves":
          await exec(
            "INSERT OR IGNORE INTO preferences_loves (text, created_at) VALUES (?, ?)",
            [fact, now],
          );
          break;
        case "preferences_hates":
          await exec(
            "INSERT OR IGNORE INTO preferences_hates (text, created_at) VALUES (?, ?)",
            [fact, now],
          );
          break;
        case "preferences_cuisine":
          await exec(
            "INSERT OR IGNORE INTO preferences_cuisine (text, created_at) VALUES (?, ?)",
            [fact, now],
          );
          break;
        case "patterns":
          await writeRecord({
            table: "patterns",
            fields: { text, learned_at: now, confidence: 0.6, evidence_count: 1 },
            source: "tool:remember",
          });
          break;
        case "family_history": {
          // Split "relation: rest" if possible
          const m = String(fact).match(/^([^:]+):\s*(.+)$/);
          await writeRecord({
            table: "family_history",
            fields: m
              ? { relation: m[1].trim(), condition: m[2].trim(), note: why ?? null }
              : { relation: null, condition: fact, note: why ?? null },
            source: "tool:remember",
          });
          break;
        }
        case "allergies":
          await exec(
            "INSERT INTO allergies (name, severity, created_at) VALUES (?, NULL, ?)",
            [fact, now],
          );
          break;
        case "observations":
          await writeRecord({
            table: "observations",
            fields: { text, source_message_id: null, ts: now },
            source: "tool:remember",
          });
          break;
      }
      return;
    }
    case "log_meal": {
      await writeRecord({
        table: "meals",
        fields: {
          name: input.name,
          ate_at: input.when ?? now,
          carbs_g: input.carbs_g ?? null,
          glycemic_load: input.glycemic_load ?? null,
          sodium_mg: input.sodium_mg ?? null,
          kcal: input.kcal ?? null,
          jf_product_name: input.jf_product_name ?? null,
          note: input.note ?? null,
        },
        source: "tool:log_meal",
      });
      return;
    }
    case "set_fitness_goal": {
      // Replace existing goal in same domain
      await exec("DELETE FROM goals WHERE domain = ?", [input.domain]);
      await writeRecord({
        table: "goals",
        fields: {
          domain: input.domain,
          target: input.target,
          deadline: input.deadline ?? null,
          note: input.note ?? null,
        },
        source: "tool:set_fitness_goal",
      });
      return;
    }
    case "update_identity": {
      const fields: Record<string, unknown> = {};
      if (input.name !== undefined) fields.name = String(input.name).toLowerCase();
      if (input.age !== undefined) fields.age = input.age;
      if (input.sex !== undefined) fields.sex = input.sex;
      if (input.city !== undefined) fields.city = input.city;
      if (input.language !== undefined) fields.language = input.language;
      if (Object.keys(fields).length === 0) return;
      const setSql = Object.keys(fields).map((k) => `${k} = ?`).join(", ");
      await exec(
        `UPDATE identity SET ${setSql}, last_updated = ? WHERE id = 1`,
        [...Object.values(fields), now],
      );
      return;
    }
    case "set_reminder": {
      await writeRecord({
        table: "reminders",
        fields: {
          text: input.text,
          when_at: input.when,
          category: input.category ?? "other",
          fired: 0,
        },
        source: "tool:set_reminder",
      });
      return;
    }
    case "take_action": {
      // Harness metadata (tier/reason/result) rides inside params_json under
      // reserved underscore keys, so the existing schema needs no migration.
      const params = { ...(input.params ?? {}) } as Record<string, unknown>;
      if (input.tier) params._tier = input.tier;
      if (input.reason) params._reason = input.reason;
      if (input.result) params._result = input.result;
      const status = input.status ?? "queued";
      await writeRecord({
        table: "pending_actions",
        fields: {
          category: input.category,
          summary: input.summary,
          params_json: JSON.stringify(params),
          status,
        },
        source: "tool:take_action",
      });
      return;
    }
    case "add_note": {
      await writeRecord({
        table: "notes",
        fields: {
          text: input.text,
          tag: input.tag ?? null,
          ts: now,
        },
        source: "tool:add_note",
      });
      return;
    }
    case "log_event": {
      await writeRecord({
        table: "events",
        fields: {
          kind: input.kind,
          title: input.title,
          ts: input.ts ?? now,
          note: input.note ?? null,
        },
        source: "tool:log_event",
      });
      return;
    }
    case "set_context": {
      await writeRecord({
        table: "contexts",
        fields: {
          name: input.name,
          description: input.description ?? null,
          active: 1,
        },
        source: "tool:set_context",
      });
      return;
    }
    default:
      return;
  }
}

/**
 * Reset every table. Used by the "reset twin" button.
 */
export async function resetDB(): Promise<void> {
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
    "goals",
    "preferences_loves",
    "preferences_hates",
    "preferences_cuisine",
    "cgm_readings",
    "audit_log",
    "contexts",
    "notes",
    "events",
  ];
  for (const t of tables) {
    try {
      await exec(`DELETE FROM ${t}`);
    } catch {
      // table may not exist on older schema, skip
    }
  }
  await exec(
    "UPDATE identity SET name='friend', age=NULL, sex=NULL, city=NULL, language='en', last_updated=NULL WHERE id=1",
  );
}

/**
 * One-time legacy migration: if localStorage has the old Twin blob, ingest
 * into the new DB tables, then mark the migration done.
 */
export async function migrateLegacyTwinIfPresent(): Promise<{ migrated: boolean }> {
  if (typeof window === "undefined") return { migrated: false };
  const MIG_DONE_KEY = "zion_db_migrated_v1";
  if (window.localStorage.getItem(MIG_DONE_KEY) === "1") return { migrated: false };

  const raw = window.localStorage.getItem("zion_twin_v1");
  if (!raw) {
    window.localStorage.setItem(MIG_DONE_KEY, "1");
    return { migrated: false };
  }
  try {
    const t = JSON.parse(raw) as Twin;
    const now = new Date().toISOString();

    if (t.identity) {
      await exec(
        "UPDATE identity SET name=?, age=?, sex=?, city=?, language=?, last_updated=? WHERE id=1",
        [
          t.identity.name ?? "friend",
          t.identity.age ?? null,
          t.identity.sex ?? null,
          t.identity.city ?? null,
          t.identity.language ?? "en",
          now,
        ],
      );
    }
    for (const d of t.diagnoses ?? []) {
      await exec(
        "INSERT INTO diagnoses (name, since, note, active, created_at) VALUES (?,?,?,1,?)",
        [d.name, d.since ?? null, d.note ?? null, now],
      );
    }
    for (const m of t.meds ?? []) {
      await exec(
        "INSERT INTO meds (name, dose, timing, created_at) VALUES (?,?,?,?)",
        [m.name, m.dose ?? null, m.timing ?? null, now],
      );
    }
    for (const a of t.allergies ?? []) {
      await exec("INSERT INTO allergies (name, created_at) VALUES (?,?)", [a, now]);
    }
    for (const h of t.family_history ?? []) {
      const match = String(h).match(/^([^:]+):\s*(.+)$/);
      await exec(
        "INSERT INTO family_history (relation, condition, note, created_at) VALUES (?,?,?,?)",
        [match ? match[1].trim() : null, match ? match[2].trim() : String(h), null, now],
      );
    }
    for (const l of t.labs ?? []) {
      await exec(
        "INSERT INTO labs (name, value, taken_at, created_at) VALUES (?,?,?,?)",
        [l.name, l.value, l.date ?? null, now],
      );
    }
    for (const pref of t.preferences?.loves ?? []) {
      await exec("INSERT OR IGNORE INTO preferences_loves (text, created_at) VALUES (?,?)", [pref, now]);
    }
    for (const pref of t.preferences?.hates ?? []) {
      await exec("INSERT OR IGNORE INTO preferences_hates (text, created_at) VALUES (?,?)", [pref, now]);
    }
    for (const pref of t.preferences?.cuisine ?? []) {
      await exec("INSERT OR IGNORE INTO preferences_cuisine (text, created_at) VALUES (?,?)", [pref, now]);
    }
    for (const p of t.patterns ?? []) {
      await exec(
        "INSERT INTO patterns (text, learned_at, confidence, evidence_count) VALUES (?,?,0.5,1)",
        [p, now],
      );
    }
    for (const m of t.meals_log ?? []) {
      await exec(
        "INSERT INTO meals (name, ate_at, carbs_g, glycemic_load, sodium_mg, kcal, jf_product_name, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        [
          m.name,
          m.when ?? now,
          m.carbs_g ?? null,
          m.glycemic_load ?? null,
          m.sodium_mg ?? null,
          m.kcal ?? null,
          m.jf_product_name ?? null,
          m.note ?? null,
          now,
        ],
      );
    }
    for (const o of t.observations ?? []) {
      await exec("INSERT INTO observations (text, ts) VALUES (?,?)", [o.text, o.ts ?? now]);
    }
    for (const g of t.fitness_goals ?? []) {
      await exec(
        "INSERT INTO goals (domain, target, deadline, note, achieved, created_at) VALUES (?,?,?,?,0,?)",
        [g.domain, g.target, g.deadline ?? null, g.note ?? null, now],
      );
    }
    for (const r of t.reminders ?? []) {
      await exec(
        "INSERT INTO reminders (text, when_at, category, fired, created_at) VALUES (?,?,?,?,?)",
        [r.text, r.when, r.category ?? "other", r.fired ? 1 : 0, r.created ?? now],
      );
    }
    for (const p of t.pending_actions ?? []) {
      await exec(
        "INSERT INTO pending_actions (category, summary, params_json, status, created_at) VALUES (?,?,?,?,?)",
        [p.category, p.summary, JSON.stringify(p.params ?? {}), p.status ?? "queued", p.created ?? now],
      );
    }
    window.localStorage.setItem(MIG_DONE_KEY, "1");
    return { migrated: true };
  } catch (e) {
    console.warn("[zion-db] legacy migration failed:", e);
    window.localStorage.setItem(MIG_DONE_KEY, "1");
    return { migrated: false };
  }
}

export { DEFAULT_TWIN };
