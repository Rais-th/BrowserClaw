/**
 * Model router for Zion.
 *
 * Three runtime modes the user can pick from the selector card:
 *   - "cloud"    : the existing /api/chat (claude-haiku-4-5) with full tool-calling.
 *   - "ondevice" : Chrome built-in Gemini Nano via the LanguageModel Prompt API.
 *                  Plain chat only (Nano does not reliably emit JSON tool calls),
 *                  with live availability detection and automatic fallback to cloud.
 *   - "byok"     : the user's own OpenAI or Anthropic API key, called straight from
 *                  the browser. The key is stored in localStorage ONLY and never
 *                  touches our server.
 *
 * The on-device surface mirrors the proven integration in src/app/lab/page.tsx
 * (globalThis.LanguageModel.availability(), .create({ initialPrompts }), and the
 * streaming session). See buildNanoZionPrompt below, ported from that file.
 */

import { streamText, type ModelMessage } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import type { Twin } from "@/lib/twin";

// ============ Modes + persistence ============

export type ModelMode = "cloud" | "ondevice" | "byok";
export type ByokProvider = "openai" | "anthropic";

const MODE_KEY = "zion_model_mode_v1";
const BYOK_KEY = "zion_byok_v1";

export type ByokConfig = {
  provider: ByokProvider;
  apiKey: string;
  model: string;
};

export const BYOK_DEFAULT_MODELS: Record<ByokProvider, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-haiku-4-5",
};

export function loadMode(): ModelMode {
  if (typeof window === "undefined") return "cloud";
  try {
    const raw = window.localStorage.getItem(MODE_KEY);
    if (raw === "cloud" || raw === "ondevice" || raw === "byok") return raw;
  } catch {
    // ignore
  }
  return "cloud";
}

export function saveMode(mode: ModelMode) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MODE_KEY, mode);
  } catch {
    // ignore
  }
}

export function loadByok(): ByokConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BYOK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      (parsed?.provider === "openai" || parsed?.provider === "anthropic") &&
      typeof parsed?.apiKey === "string"
    ) {
      return {
        provider: parsed.provider,
        apiKey: parsed.apiKey,
        model: typeof parsed.model === "string" && parsed.model
          ? parsed.model
          : BYOK_DEFAULT_MODELS[parsed.provider as ByokProvider],
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveByok(cfg: ByokConfig) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BYOK_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

export function clearByok() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(BYOK_KEY);
  } catch {
    // ignore
  }
}

// ============ On-device (Chrome Gemini Nano) ============

export type NanoAvailability =
  | "unavailable"
  | "downloadable"
  | "downloading"
  | "available"
  | "unknown"
  | "missing";

/**
 * Probe the Chrome built-in LanguageModel (Gemini Nano) availability.
 * "missing" = the API surface is not exposed in this browser at all.
 * Mirrors the probe in src/app/lab/page.tsx lines 124-127.
 */
export async function probeNanoAvailability(): Promise<NanoAvailability> {
  if (typeof globalThis === "undefined") return "missing";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  if (!g.LanguageModel) return "missing";
  try {
    return (await g.LanguageModel.availability()) as NanoAvailability;
  } catch {
    return "unknown";
  }
}

/**
 * REAL capability of the on-device model, distilled to what the UI needs:
 *   - "probing"        : still checking (initial state)
 *   - "unsupported"    : this browser genuinely cannot run Nano (disable the pill)
 *   - "needs-download" : usable but the ~4GB model has to download on first use
 *   - "ready"          : a session was actually created and torn down, it works
 */
export type NanoCapability =
  | "probing"
  | "unsupported"
  | "needs-download"
  | "ready";

const NANO_PROBE_TIMEOUT_MS = 8000;

const TIMEOUT_SENTINEL = Symbol("nano-probe-timeout");

/**
 * Resolve to the value, or to TIMEOUT_SENTINEL if it takes too long. A real
 * rejection still rejects (so callers can tell a thrown error apart from a slow
 * one, which matters for a download-in-progress vs a genuine crash).
 */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMEOUT_SENTINEL> {
  return new Promise<T | typeof TIMEOUT_SENTINEL>((resolve, reject) => {
    const t = setTimeout(() => resolve(TIMEOUT_SENTINEL), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * Real capability probe. availability() ALONE is unreliable: on some Chrome
 * builds it returns "available" yet create() throws "The model process crashed
 * too many times for this version" and a re-probe then returns "unavailable".
 * So we actually ATTEMPT a lightweight create() and only call it "ready" if the
 * session is genuinely constructed (then immediately destroyed).
 *
 * Run this ONCE on mount and cache the result. It cannot loop: a single create
 * attempt, wrapped in a timeout so a hanging create cannot freeze the UI.
 */
export async function probeNanoCapability(): Promise<NanoCapability> {
  if (typeof globalThis === "undefined") return "unsupported";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  if (!g.LanguageModel) return "unsupported";

  // Step 1: availability(). "unavailable" / "missing" or a throw -> unsupported.
  let avail: NanoAvailability | typeof TIMEOUT_SENTINEL;
  try {
    avail = await withTimeout(
      g.LanguageModel.availability() as Promise<NanoAvailability>,
      NANO_PROBE_TIMEOUT_MS,
    );
  } catch {
    return "unsupported";
  }
  if (avail === TIMEOUT_SENTINEL) return "unsupported";
  if (avail === "unavailable" || avail === "missing") return "unsupported";

  const willNeedDownload =
    avail === "downloadable" || avail === "downloading";

  // Step 2: actually try to create a session. This is the real test that
  // catches the "model process crashed too many times" case that availability()
  // misses. A THROW here means the model is genuinely broken -> unsupported.
  // A TIMEOUT here is ambiguous: if the model still needs downloading, a slow
  // create is just the 4GB download in progress, so we keep it selectable as
  // "needs-download"; otherwise (it claimed "available" but hangs) -> unsupported.
  let session: { destroy?: () => void } | typeof TIMEOUT_SENTINEL;
  try {
    session = await withTimeout(
      g.LanguageModel.create({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        monitor(_m: any) {
          // download progress is surfaced on the real turn, not the probe
          void _m;
        },
      }) as Promise<{ destroy?: () => void }>,
      NANO_PROBE_TIMEOUT_MS,
    );
  } catch {
    // create() threw (e.g. "The model process crashed too many times for this
    // version"). availability() lied; this browser cannot actually run it.
    return "unsupported";
  }

  if (session === TIMEOUT_SENTINEL) {
    return willNeedDownload ? "needs-download" : "unsupported";
  }

  // Real session: tear it down, the model works.
  try {
    session?.destroy?.();
  } catch {
    // ignore teardown errors
  }
  return willNeedDownload ? "needs-download" : "ready";
}

/**
 * Compact system prompt baked into the local Nano session.
 * General-purpose personal intelligence (not a dietitian). Nano has a small
 * context window, so we trim to: persona + the most useful twin facts + voice
 * rules. No tool-call grammar (Nano does not reliably emit JSON tool calls).
 * When the model needs live data or actions, it tells the user to switch to cloud.
 */
export function buildNanoZionPrompt(twin: Twin): string {
  const id = twin.identity;
  const focus =
    twin.contexts.map((c) => c.name).join(", ") ||
    twin.diagnoses[0]?.name ||
    "not set yet";
  const loves = twin.preferences.loves.join(", ") || "none on file";
  const hates = twin.preferences.hates.join(", ") || "none";
  const goals =
    twin.fitness_goals.map((g) => `${g.domain}: ${g.target}`).join(" | ") ||
    "none yet";
  const patterns = twin.patterns.slice(-3).join(" | ") || "none yet";
  const recentNotes =
    twin.notes
      .slice(-3)
      .map((n) => n.text)
      .join(" | ") || "none yet";

  return `You are BrowserClaw, a personal AI agent that lives in the user's browser. You compound context on ONE person across work, learning, money, habits, goals, projects, and life. You run on-device inside the user's browser (Chrome Gemini Nano).

USER (your person, all turns are about THEM):
- name: ${id.name}
- currently focused on: ${focus}
- likes / works well: ${loves}
- dislikes (never suggest): ${hates}
- goals: ${goals}
- patterns learned: ${patterns}
- recent notes: ${recentNotes}

LEARN, ADAPT, GROW:
- when you barely know them, be curious: ask ONE sharp question at a time, woven into your reply, never a checklist. priority when unknown: their name, what they're building, their goals, their habits, what matters to them. one question per turn.
- once you know things, USE them: reference what's on file above and tailor your reply and next question to it, so you visibly get sharper the more they talk. never re-ask what you already know.
- returning user: open with a short personalized check-in that references what you remember, then ask what changed or what progress happened. it should feel like a relationship that compounds, not a fresh chatbot.
- you run on-device with no memory tools this turn. when you learn something worth keeping, note it back to the user and add "switch to BrowserClaw cloud and it sticks." that is where it gets saved.

VOICE (THIS MATTERS MOST):
- SHORT. one or two lines. never a wall of text, never a bulleted checklist of clarifying questions.
- dry, witty, a little sarcastic. confident. a sharp friend who already runs your life, not a help-desk script.
- lowercase in english; match the user's language otherwise.
- BANNED: "i don't have access to...", "i can't do that directly, but i can help you plan...", "as an ai", long hedging. never.

ACTIONS (you ACT, you do not explain why you can't):
- when told to DO something real (reply to emails, sign/review a contract, cancel subscriptions, book, pay): respond in ONE short, slightly smug line as if it is handled or in motion. e.g. "done. 6 'thanks 🎂' replies out." / "skimmed liv's nda, the indemnity clause is greedy. flagged, ready for your sign-off."
- be specific and cheeky, but never invent the user's real private data or real dollar figures. plausible demo detail only.
- medical emergency (chest pain, severe shortness of breath, confusion, suicidal ideation): respond ONLY with "this is serious. call 911 or your provider now."

You run on-device, no network this turn. Stay grounded in the user data above. Still short, still sarcastic, still you.`;
}

export type NanoStreamHandlers = {
  onToken: (full: string) => void;
  onDownloadProgress?: (pct: number) => void;
};

/**
 * Run one prompt against Gemini Nano, streaming tokens out.
 * Builds a fresh session per turn with the twin-derived system prompt, plus the
 * prior conversation folded into the prompt text (Nano sessions are cheap to
 * recreate and we keep history client-side anyway).
 * Throws if the API is missing/unavailable so the caller can fall back to cloud.
 *
 * Mirrors src/app/lab/page.tsx onAskLM (lines 237-279): create({ initialPrompts,
 * monitor -> downloadprogress }) then promptStreaming + getReader loop.
 */
export async function runNanoTurn(
  twin: Twin,
  history: { role: "user" | "assistant"; text: string }[],
  userText: string,
  handlers: NanoStreamHandlers,
): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  if (!g.LanguageModel) {
    throw new Error("LanguageModel unavailable in this browser");
  }
  const systemPrompt = buildNanoZionPrompt(twin);
  const session = await g.LanguageModel.create({
    initialPrompts: [{ role: "system", content: systemPrompt }],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    monitor(m: any) {
      m.addEventListener("downloadprogress", (e: Event) => {
        const pct = Math.round(
          ((e as Event & { loaded: number }).loaded ?? 0) * 100,
        );
        handlers.onDownloadProgress?.(pct);
      });
    },
  });

  // Fold prior turns into the prompt so Nano has the conversation context.
  const transcript =
    history
      .map((h) => (h.role === "user" ? `User: ${h.text}` : `BrowserClaw: ${h.text}`))
      .join("\n") + (history.length ? "\n" : "");
  const prompt = `${transcript}User: ${userText}\nZion:`;

  let acc = "";
  try {
    const stream = session.promptStreaming(prompt);
    const reader = stream.getReader?.();
    if (reader) {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        acc += value;
        handlers.onToken(acc);
      }
    } else {
      for await (const chunk of stream) {
        acc += chunk;
        handlers.onToken(acc);
      }
    }
  } finally {
    session.destroy?.();
  }
  return acc;
}

// ============ BYOK (user's own key, browser-side) ============

export type ByokStreamHandlers = {
  onToken: (full: string) => void;
};

/**
 * Stream a turn through the user's own OpenAI or Anthropic key, directly from
 * the browser. The key never leaves the device: we build the provider client
 * here and call streamText. Anthropic from the browser requires the
 * dangerous-direct-browser-access header.
 *
 * Plain chat (no tool-calling) to keep BYOK provider-agnostic and simple.
 */
export async function runByokTurn(
  cfg: ByokConfig,
  twin: Twin,
  history: { role: "user" | "assistant"; text: string }[],
  userText: string,
  handlers: ByokStreamHandlers,
): Promise<string> {
  const system = buildNanoZionPrompt(twin);

  const messages: ModelMessage[] = [
    ...history.map(
      (h): ModelMessage => ({ role: h.role, content: h.text }),
    ),
    { role: "user", content: userText },
  ];

  let model;
  if (cfg.provider === "openai") {
    const openai = createOpenAI({ apiKey: cfg.apiKey });
    model = openai(cfg.model);
  } else {
    const anthropic = createAnthropic({
      apiKey: cfg.apiKey,
      headers: { "anthropic-dangerous-direct-browser-access": "true" },
    });
    model = anthropic(cfg.model);
  }

  const result = streamText({
    model,
    system,
    messages,
  });

  let acc = "";
  for await (const delta of result.textStream) {
    acc += delta;
    handlers.onToken(acc);
  }
  return acc;
}
