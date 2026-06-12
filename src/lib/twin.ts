/**
 * Zion Twin. Client-side persistent personal-intelligence record.
 *
 * A single evolving record that compounds context on one person across
 * sessions. Persisted client-side (localStorage + browser SQLite) so the
 * twin survives a refresh and never leaves the device. Sent with every
 * chat request so the agent always answers grounded in what it knows.
 */

import { z } from "zod";

export const TwinSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  identity: z
    .object({
      name: z.string().default(""),
      age: z.number().optional(),
      sex: z.string().optional(),
      city: z.string().optional(),
      language: z.string().default("en"),
    })
    .default({ name: "", language: "en" }),
  diagnoses: z
    .array(
      z.object({
        name: z.string(),
        since: z.string().optional(),
        note: z.string().optional(),
      }),
    )
    .default([]),
  meds: z
    .array(
      z.object({
        name: z.string(),
        dose: z.string().optional(),
        timing: z.string().optional(),
      }),
    )
    .default([]),
  allergies: z.array(z.string()).default([]),
  family_history: z.array(z.string()).default([]),
  labs: z
    .array(
      z.object({
        name: z.string(),
        value: z.string(),
        date: z.string().optional(),
      }),
    )
    .default([]),
  preferences: z
    .object({
      loves: z.array(z.string()).default([]),
      hates: z.array(z.string()).default([]),
      cuisine: z.array(z.string()).default([]),
    })
    .default({ loves: [], hates: [], cuisine: [] }),
  patterns: z.array(z.string()).default([]),
  fitness_goals: z
    .array(
      z.object({
        domain: z.string(),
        target: z.string(),
        deadline: z.string().optional(),
        note: z.string().optional(),
      }),
    )
    .default([]),
  meals_log: z
    .array(
      z.object({
        name: z.string(),
        carbs_g: z.number().optional(),
        glycemic_load: z.number().optional(),
        sodium_mg: z.number().optional(),
        kcal: z.number().optional(),
        jf_product_name: z.string().optional(),
        when: z.string().default(""),
        note: z.string().optional(),
      }),
    )
    .default([]),
  observations: z
    .array(
      z.object({
        text: z.string(),
        ts: z.string().default(""),
      }),
    )
    .default([]),
  budget: z
    .object({
      weekly_usd: z.number().optional(),
    })
    .default({}),
  contexts: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().optional(),
      }),
    )
    .default([]),
  notes: z
    .array(
      z.object({
        text: z.string(),
        tag: z.string().optional(),
        ts: z.string().default(""),
      }),
    )
    .default([]),
  events: z
    .array(
      z.object({
        kind: z.string(),
        title: z.string(),
        ts: z.string().default(""),
        note: z.string().optional(),
      }),
    )
    .default([]),
  reminders: z
    .array(
      z.object({
        text: z.string(),
        when: z.string().describe("Natural language or ISO timestamp"),
        category: z
          .enum(["meal", "med", "lab", "walk", "checkin", "other"])
          .default("other"),
        created: z.string().default(""),
        fired: z.boolean().default(false),
      }),
    )
    .default([]),
  pending_actions: z
    .array(
      z.object({
        category: z.enum([
          "book_appointment",
          "order_groceries",
          "send_provider_summary",
          "request_lab",
          "request_refill",
          "log_to_apple_health",
          "pull_cgm_data",
          "other",
        ]),
        summary: z.string(),
        params: z.record(z.string(), z.string()).default({}),
        created: z.string().default(""),
        status: z
          .enum([
            "queued",
            "completed",
            "failed",
            "needs_confirmation",
            "done",
            "blocked",
          ])
          .default("queued"),
        // Action-harness metadata (optional; absent on legacy rows).
        tier: z.enum(["AUTO", "CONFIRM", "BLOCKED"]).optional(),
        reason: z.string().optional(),
        result: z.string().optional(),
      }),
    )
    .default([]),
  last_updated: z.string().default(""),
});

export type Twin = z.infer<typeof TwinSchema>;

const STORAGE_KEY = "zion_twin_v1";

export const DEFAULT_TWIN: Twin = {
  schemaVersion: 1,
  identity: {
    name: "",
    language: "en",
  },
  diagnoses: [],
  meds: [],
  allergies: [],
  family_history: [],
  labs: [],
  preferences: {
    loves: [],
    hates: [],
    cuisine: [],
  },
  patterns: [],
  fitness_goals: [],
  meals_log: [],
  observations: [],
  budget: {},
  contexts: [],
  notes: [],
  events: [],
  reminders: [],
  pending_actions: [],
  last_updated: "",
};

export function loadTwin(): Twin {
  if (typeof window === "undefined") return DEFAULT_TWIN;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_TWIN;
    const parsed = JSON.parse(raw);
    const result = TwinSchema.safeParse(parsed);
    return result.success ? result.data : DEFAULT_TWIN;
  } catch {
    return DEFAULT_TWIN;
  }
}

export function saveTwin(t: Twin) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(t));
  } catch {
    // localStorage quota or disabled, ignore
  }
}

export function resetTwin() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
}

/**
 * Compact JSON representation injected into Zion's system prompt every
 * turn. Trim large arrays to keep context tight.
 */
export function twinForPrompt(t: Twin): string {
  const trim = {
    ...t,
    meals_log: t.meals_log.slice(-15),
    observations: t.observations.slice(-20),
  };
  return JSON.stringify(trim);
}

/**
 * Tool input shapes for Zion to write back to the twin.
 */
export const RememberInputSchema = z.object({
  category: z
    .enum([
      "preferences_loves",
      "preferences_hates",
      "preferences_cuisine",
      "patterns",
      "family_history",
      "allergies",
      "observations",
    ])
    .describe("Section of the twin to append to."),
  fact: z.string().describe("Short, declarative fact about the user."),
  why: z
    .string()
    .optional()
    .describe(
      "Why this matters for future meal decisions or health planning.",
    ),
});

export const LogMealInputSchema = z.object({
  name: z.string().describe("Lowercase meal name."),
  carbs_g: z.number().optional(),
  glycemic_load: z.number().optional(),
  sodium_mg: z.number().optional(),
  kcal: z.number().optional(),
  jf_product_name: z
    .string()
    .optional()
    .describe("Journey Foods product name if matched."),
  when: z
    .string()
    .optional()
    .describe(
      "ISO timestamp or natural language ('breakfast monday'). Defaults to now.",
    ),
  note: z.string().optional(),
});

export const SetGoalInputSchema = z.object({
  domain: z
    .enum([
      "weight",
      "a1c",
      "steps",
      "training",
      "sleep",
      "blood_pressure",
      "other",
    ])
    .describe("Health domain the goal lives in."),
  target: z.string().describe("Quantified target, e.g. 'A1c 6.5' or '160 lbs'."),
  deadline: z.string().optional().describe("ISO date or natural phrase."),
  note: z.string().optional(),
});

export const UpdateIdentityInputSchema = z.object({
  name: z.string().optional(),
  age: z.number().optional(),
  sex: z.string().optional(),
  city: z.string().optional(),
  language: z.string().optional(),
});

export const SetReminderInputSchema = z.object({
  text: z
    .string()
    .describe(
      "The reminder content as Zion's internal note. e.g. 'remind me to log dinner at 7 PM' or 'ask about A1c follow-up in 30 days'.",
    ),
  when: z
    .string()
    .describe(
      "When this should fire. ISO timestamp or natural phrase ('in 30 days', 'every weekday 7pm').",
    ),
  category: z
    .enum(["meal", "med", "lab", "walk", "checkin", "other"])
    .default("other"),
});

export const AddNoteInputSchema = z.object({
  text: z.string().min(1).describe("Free-form personal note or fact, any domain."),
  tag: z
    .string()
    .optional()
    .describe("Short tag like 'work', 'money', 'idea', 'family'."),
});

export const LogEventInputSchema = z.object({
  kind: z
    .string()
    .describe("Event kind: workout, meeting, call, ship, learn, milestone, etc."),
  title: z.string().describe("Short title of what happened."),
  ts: z.string().optional().describe("ISO timestamp; defaults to now."),
  note: z.string().optional(),
});

export const SetContextInputSchema = z.object({
  name: z
    .string()
    .describe("Active life context: e.g. 'launching zion v2', 'job search', 'wife search', 'apartment hunt'."),
  description: z.string().optional(),
});

export const TakeActionInputSchema = z.object({
  category: z
    .enum([
      "book_appointment",
      "order_groceries",
      "send_provider_summary",
      "request_lab",
      "request_refill",
      "log_to_apple_health",
      "pull_cgm_data",
      "other",
    ])
    .describe("Type of real-world action queued for the user to confirm."),
  summary: z
    .string()
    .describe(
      "One-line description of what will happen, e.g. 'book endocrinologist follow-up in 30 days at grady' or 'add 7-day grocery list to instacart'.",
    ),
  params: z
    .record(z.string(), z.string())
    .default({})
    .describe(
      "Action parameters. e.g. for book_appointment: provider=dr_tran, when=2026-06-15, reason=A1c_review. Always include enough for a human to confirm.",
    ),
  confirmed: z
    .boolean()
    .optional()
    .describe(
      "Set true ONLY when the user has explicitly given the go-ahead in their message (go / yes / do it). For a CONFIRM-tier action this makes the harness actually execute it. Leave unset on the first proposal turn.",
    ),
});

export const PullSourceInputSchema = z.object({
  provider: z
    .enum(["gmail", "whatsapp", "calendar", "contracts", "subscriptions"])
    .describe(
      "Which of the user's sources to read. Read-only and always allowed.",
    ),
  query: z
    .string()
    .optional()
    .describe(
      "Optional focus for the read, e.g. 'birthday', 'unread', 'invoices'. Shapes what the connector returns.",
    ),
});

export type PullSourceInput = z.infer<typeof PullSourceInputSchema>;

export const SearchInputSchema = z.object({
  query: z
    .string()
    .describe(
      "What to search the web for, e.g. 'best phosphate binders 2026', 'flights MEM to LAX next week', 'is product X still in stock'.",
    ),
  scope: z
    .enum(["web", "news", "shopping", "local"])
    .optional()
    .describe("Search vertical. Defaults to web."),
});

export type SearchInput = z.infer<typeof SearchInputSchema>;

export type RememberInput = z.infer<typeof RememberInputSchema>;
export type LogMealInput = z.infer<typeof LogMealInputSchema>;
export type SetGoalInput = z.infer<typeof SetGoalInputSchema>;
export type UpdateIdentityInput = z.infer<typeof UpdateIdentityInputSchema>;
export type SetReminderInput = z.infer<typeof SetReminderInputSchema>;
export type TakeActionInput = z.infer<typeof TakeActionInputSchema>;
export type AddNoteInput = z.infer<typeof AddNoteInputSchema>;
export type LogEventInput = z.infer<typeof LogEventInputSchema>;
export type SetContextInput = z.infer<typeof SetContextInputSchema>;

/**
 * Apply a tool's input to the local twin and return the new twin.
 * Pure function. The client calls this after each tool call resolves.
 */
export function applyToolToTwin(
  twin: Twin,
  toolName: string,
  input: unknown,
): Twin {
  const now = new Date().toISOString();
  switch (toolName) {
    case "remember": {
      const parsed = RememberInputSchema.safeParse(input);
      if (!parsed.success) return twin;
      const { category, fact, why } = parsed.data;
      const next = { ...twin, last_updated: now };
      const tagged = why ? `${fact} (why: ${why})` : fact;
      switch (category) {
        case "preferences_loves":
          next.preferences = {
            ...twin.preferences,
            loves: dedupe([...twin.preferences.loves, fact]),
          };
          break;
        case "preferences_hates":
          next.preferences = {
            ...twin.preferences,
            hates: dedupe([...twin.preferences.hates, fact]),
          };
          break;
        case "preferences_cuisine":
          next.preferences = {
            ...twin.preferences,
            cuisine: dedupe([...twin.preferences.cuisine, fact]),
          };
          break;
        case "patterns":
          next.patterns = dedupe([...twin.patterns, tagged]);
          break;
        case "family_history":
          next.family_history = dedupe([...twin.family_history, tagged]);
          break;
        case "allergies":
          next.allergies = dedupe([...twin.allergies, fact]);
          break;
        case "observations":
          next.observations = [
            ...twin.observations,
            { text: tagged, ts: now },
          ].slice(-50);
          break;
      }
      return next;
    }
    case "log_meal": {
      const parsed = LogMealInputSchema.safeParse(input);
      if (!parsed.success) return twin;
      return {
        ...twin,
        last_updated: now,
        meals_log: [
          ...twin.meals_log,
          {
            name: parsed.data.name,
            carbs_g: parsed.data.carbs_g,
            glycemic_load: parsed.data.glycemic_load,
            sodium_mg: parsed.data.sodium_mg,
            kcal: parsed.data.kcal,
            jf_product_name: parsed.data.jf_product_name,
            when: parsed.data.when ?? now,
            note: parsed.data.note,
          },
        ].slice(-100),
      };
    }
    case "set_fitness_goal": {
      const parsed = SetGoalInputSchema.safeParse(input);
      if (!parsed.success) return twin;
      const next = { ...twin, last_updated: now };
      const filtered = twin.fitness_goals.filter(
        (g) => g.domain !== parsed.data.domain,
      );
      next.fitness_goals = [
        ...filtered,
        {
          domain: parsed.data.domain,
          target: parsed.data.target,
          deadline: parsed.data.deadline,
          note: parsed.data.note,
        },
      ];
      return next;
    }
    case "update_identity": {
      const parsed = UpdateIdentityInputSchema.safeParse(input);
      if (!parsed.success) return twin;
      return {
        ...twin,
        last_updated: now,
        identity: { ...twin.identity, ...parsed.data },
      };
    }
    case "set_reminder": {
      const parsed = SetReminderInputSchema.safeParse(input);
      if (!parsed.success) return twin;
      return {
        ...twin,
        last_updated: now,
        reminders: [
          ...twin.reminders,
          {
            text: parsed.data.text,
            when: parsed.data.when,
            category: parsed.data.category,
            created: now,
            fired: false,
          },
        ].slice(-30),
      };
    }
    case "take_action": {
      const parsed = TakeActionInputSchema.safeParse(input);
      if (!parsed.success) return twin;
      return {
        ...twin,
        last_updated: now,
        pending_actions: [
          ...twin.pending_actions,
          {
            category: parsed.data.category,
            summary: parsed.data.summary,
            params: parsed.data.params,
            created: now,
            status: "queued" as const,
          },
        ].slice(-30),
      };
    }
    default:
      return twin;
  }
}

function dedupe(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const k = item.toLowerCase().trim();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(item);
    }
  }
  return out;
}
