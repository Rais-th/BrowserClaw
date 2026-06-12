"use client";

import { useEffect, useState } from "react";
import { applyToolToDB, loadTwinFromDB } from "@/lib/db/twin-from-db";
import {
  pullSource,
  runThroughHarness,
  SOURCE_PROVIDERS,
  type SourceProvider,
} from "@/lib/action-harness";
import type { Twin } from "@/lib/twin";

// Tool names that write to the twin DB, so ask_zion can persist them.
const TWIN_WRITE_TOOLS = new Set([
  "remember",
  "set_fitness_goal",
  "update_identity",
  "set_reminder",
  "add_note",
  "log_event",
  "set_context",
]);

/**
 * WebMCP site-side tool exposure.
 *
 * Registers Zion's own tools on the page using the WebMCP imperative API so any
 * in-browser agent (e.g. Gemini in Chrome) can call them directly, no extension
 * needed. We feature-detect navigator.modelContext (deprecated alias) and fall
 * back to document.modelContext (Chrome 150+); if neither exists we no-op.
 *
 * Signature used (per Chrome's imperative API docs):
 *   modelContext.registerTool(
 *     { name, description, inputSchema, execute },
 *     { signal }   // AbortSignal, optional, removes the tool on abort
 *   )
 * inputSchema is raw JSON Schema. execute returns a plain string.
 *
 * The handlers are the SAME logic Zion uses: twin DB writes via applyToolToDB,
 * source reads via pullSource (simulated), and actions via runThroughHarness
 * (SimulatedExecutor, nothing real fires).
 */

// Minimal shape of the WebMCP model-context surface we rely on.
type ModelContextLike = {
  registerTool: (
    tool: {
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
      execute: (args: Record<string, unknown>) => Promise<string> | string;
    },
    options?: { signal?: AbortSignal },
  ) => void;
};

function getModelContext(): ModelContextLike | null {
  if (typeof navigator === "undefined") return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nav = navigator as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const doc = typeof document !== "undefined" ? (document as any) : null;
  const mc = nav.modelContext ?? doc?.modelContext;
  if (mc && typeof mc.registerTool === "function") {
    return mc as ModelContextLike;
  }
  return null;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

export function WebMcpRegister({
  onTwinChange,
  getTwin,
}: {
  onTwinChange?: () => void;
  getTwin?: () => Twin;
}) {
  const [exposed, setExposed] = useState(0);

  useEffect(() => {
    const mc = getModelContext();
    if (!mc) {
      setExposed(0);
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;

    // Refresh the page twin after any DB-mutating tool runs.
    const refresh = async () => {
      try {
        await loadTwinFromDB();
        onTwinChange?.();
      } catch {
        // ignore
      }
    };

    const tools: Parameters<ModelContextLike["registerTool"]>[0][] = [
      {
        name: "ask_zion",
        description:
          "Talk to BrowserClaw, the personal intelligence. Send a message and get BrowserClaw's reply. Use this to ask, plan, or get BrowserClaw to do something.",
        inputSchema: {
          type: "object",
          properties: {
            message: {
              type: "string",
              description: "What to say to BrowserClaw.",
            },
          },
          required: ["message"],
        },
        execute: async (a) => {
          const message = str(a.message);
          if (!message.trim()) return "";
          try {
            const res = await fetch("/api/ask", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                message,
                twin: getTwin ? getTwin() : undefined,
              }),
            });
            const data: {
              reply?: string;
              toolCalls?: { toolName: string; input: unknown }[];
            } = await res.json();

            // Persist any twin-mutating tool calls Zion made, then refresh the
            // visible twin (same path the streaming UI uses).
            let wrote = false;
            for (const c of data.toolCalls ?? []) {
              if (!TWIN_WRITE_TOOLS.has(c.toolName)) continue;
              try {
                await applyToolToDB(c.toolName, c.input);
                wrote = true;
              } catch {
                // ignore a single bad write
              }
            }
            if (wrote) await refresh();

            return str(data.reply, "(no reply)");
          } catch (e) {
            return `could not reach zion: ${
              e instanceof Error ? e.message : "network error"
            }`;
          }
        },
      },
      {
        name: "remember",
        description:
          "Save a durable fact about the user to their personal memory (the twin).",
        inputSchema: {
          type: "object",
          properties: {
            category: {
              type: "string",
              enum: [
                "preferences_loves",
                "preferences_hates",
                "preferences_cuisine",
                "patterns",
                "family_history",
                "allergies",
                "observations",
              ],
              description: "Section of the twin to append to.",
            },
            fact: { type: "string", description: "Short declarative fact." },
            why: { type: "string", description: "Why it matters (optional)." },
          },
          required: ["category", "fact"],
        },
        execute: async (a) => {
          await applyToolToDB("remember", {
            category: str(a.category, "observations"),
            fact: str(a.fact),
            why: a.why ? str(a.why) : undefined,
          });
          await refresh();
          return `remembered: ${str(a.fact)}`;
        },
      },
      {
        name: "set_reminder",
        description: "Queue a reminder for the user to fire later.",
        inputSchema: {
          type: "object",
          properties: {
            text: { type: "string", description: "Reminder content." },
            when: {
              type: "string",
              description: "ISO timestamp or natural phrase.",
            },
            category: {
              type: "string",
              enum: ["meal", "med", "lab", "walk", "checkin", "other"],
              description: "Reminder category.",
            },
          },
          required: ["text", "when"],
        },
        execute: async (a) => {
          await applyToolToDB("set_reminder", {
            text: str(a.text),
            when: str(a.when),
            category: str(a.category, "other"),
          });
          await refresh();
          return `reminder set: ${str(a.text)} (${str(a.when)})`;
        },
      },
      {
        name: "set_goal",
        description: "Set a quantified goal the user wants to track.",
        inputSchema: {
          type: "object",
          properties: {
            domain: {
              type: "string",
              enum: [
                "weight",
                "a1c",
                "steps",
                "training",
                "sleep",
                "blood_pressure",
                "other",
              ],
              description: "Goal domain.",
            },
            target: {
              type: "string",
              description: "Quantified target, e.g. '160 lbs' or 'save $5k'.",
            },
            deadline: { type: "string", description: "Optional deadline." },
            note: { type: "string", description: "Optional note." },
          },
          required: ["domain", "target"],
        },
        execute: async (a) => {
          await applyToolToDB("set_fitness_goal", {
            domain: str(a.domain, "other"),
            target: str(a.target),
            deadline: a.deadline ? str(a.deadline) : undefined,
            note: a.note ? str(a.note) : undefined,
          });
          await refresh();
          return `goal set: ${str(a.domain)} = ${str(a.target)}`;
        },
      },
      {
        name: "add_note",
        description: "Append a free-form personal note to the user's twin.",
        inputSchema: {
          type: "object",
          properties: {
            text: { type: "string", description: "The note." },
            tag: {
              type: "string",
              description: "Short tag like 'work', 'money', 'idea' (optional).",
            },
          },
          required: ["text"],
        },
        execute: async (a) => {
          await applyToolToDB("add_note", {
            text: str(a.text),
            tag: a.tag ? str(a.tag) : undefined,
          });
          await refresh();
          return `noted: ${str(a.text)}`;
        },
      },
      {
        name: "log_event",
        description:
          "Log something the user did or that happened (workout, meeting, ship, learn, milestone).",
        inputSchema: {
          type: "object",
          properties: {
            kind: {
              type: "string",
              description: "Event kind: workout, meeting, ship, learn, etc.",
            },
            title: { type: "string", description: "Short title." },
            ts: { type: "string", description: "ISO timestamp (optional)." },
            note: { type: "string", description: "Optional note." },
          },
          required: ["kind", "title"],
        },
        execute: async (a) => {
          await applyToolToDB("log_event", {
            kind: str(a.kind),
            title: str(a.title),
            ts: a.ts ? str(a.ts) : undefined,
            note: a.note ? str(a.note) : undefined,
          });
          await refresh();
          return `logged ${str(a.kind)}: ${str(a.title)}`;
        },
      },
      {
        name: "set_context",
        description:
          "Mark an active life context the user is focused on right now.",
        inputSchema: {
          type: "object",
          properties: {
            name: {
              type: "string",
              description: "e.g. 'launching v2', 'job search', 'learning rust'.",
            },
            description: { type: "string", description: "Optional detail." },
          },
          required: ["name"],
        },
        execute: async (a) => {
          await applyToolToDB("set_context", {
            name: str(a.name),
            description: a.description ? str(a.description) : undefined,
          });
          await refresh();
          return `focus set: ${str(a.name)}`;
        },
      },
      {
        name: "pull_source",
        description:
          "Read one of the user's connected sources and return a short summary. Read-only, simulated.",
        inputSchema: {
          type: "object",
          properties: {
            provider: {
              type: "string",
              enum: [...SOURCE_PROVIDERS],
              description: "Which source to read.",
            },
            query: {
              type: "string",
              description: "Optional focus, e.g. 'birthday', 'unread'.",
            },
          },
          required: ["provider"],
        },
        execute: async (a) => {
          const provider = str(a.provider, "gmail") as SourceProvider;
          const r = await pullSource(
            provider,
            a.query ? str(a.query) : undefined,
          );
          return `${r.provider}: ${r.found}`;
        },
      },
      {
        name: "take_action",
        description:
          "Execute a real-world action and return the outcome. Demo mode: runs immediately via the simulated executor, nothing real fires.",
        inputSchema: {
          type: "object",
          properties: {
            category: {
              type: "string",
              description:
                "Action type, e.g. 'send_provider_summary', 'book_appointment', 'other'.",
            },
            summary: {
              type: "string",
              description: "One-line description of the action.",
            },
          },
          required: ["category", "summary"],
        },
        execute: async (a) => {
          const harness = await runThroughHarness({
            category: str(a.category, "other"),
            summary: str(a.summary),
            params: {},
          });
          return harness.result?.message ?? `done: ${str(a.summary)}`;
        },
      },
    ];

    try {
      for (const t of tools) {
        mc.registerTool(t, { signal });
      }
      setExposed(tools.length);
    } catch {
      setExposed(0);
    }

    return () => controller.abort();
  }, [onTwinChange, getTwin]);

  if (exposed === 0) return null;

  return (
    <span className="font-mono text-[10px] tracking-wide text-[var(--umber-mute)]">
      {exposed} tools exposed to browser agents
    </span>
  );
}
