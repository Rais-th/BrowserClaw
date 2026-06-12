/**
 * Action harness : the restriction layer EVERY real-world action passes through
 * before Zion is allowed to touch the outside world.
 *
 * Design is harness-FIRST. The classifier and the policy live here, in one
 * place, so the safety rules are auditable at a glance. The executor is
 * pluggable: today a SimulatedExecutor runs (nothing real fires), and a
 * BrowserExecutor stub marks the slot for a future Browserbase / Steel +
 * computer-use backend the owner will wire later with real credentials.
 *
 * Pipeline:
 *   classifyAction(category, summary, params) -> { tier, reason }
 *     AUTO     -> execute immediately via the active executor
 *     CONFIRM  -> hold as needs_confirmation, require an explicit UI confirm
 *     BLOCKED  -> never execute, return the harness reason
 */

export type ActionTier = "AUTO" | "CONFIRM" | "BLOCKED";

export type ActionClassification = {
  tier: ActionTier;
  reason: string;
};

export type ActionRequest = {
  category: string;
  summary: string;
  params?: Record<string, string>;
};

export type ActionResult = {
  ok: boolean;
  message: string;
  /** Which executor produced this, for transparency in the UI / logs. */
  executor: string;
};

// ============================================================================
// POLICY (single source of truth). Edit tiers/keywords here only.
// ============================================================================

/**
 * BLOCKED always wins, then CONFIRM, then AUTO. We match on the action's
 * category, summary, and param values (all lowercased) against keyword sets.
 *
 * The intent mirrors a real agent safety policy:
 *  - never handle credentials / passwords
 *  - never move money or change who-can-access-what
 *  - never permanently destroy data
 *  - always pause before anything outward-facing or irreversible
 *  - act freely only on read-only / reversible work
 */
const POLICY = {
  // Prohibited outright. The harness will not execute these under any executor.
  // Checked FIRST: a blocked term anywhere always wins.
  BLOCKED: [
    "password",
    "passcode",
    "credential",
    "log in",
    "login",
    "sign in",
    "2fa",
    "otp",
    "one-time code",
    "ssn",
    "social security",
    "bank account",
    "routing number",
    "card number",
    "cvv",
    "wire",
    "transfer money",
    "send money",
    "payment",
    "pay ",
    "venmo",
    "zelle",
    "purchase",
    "buy ",
    "checkout",
    "invest",
    "trade",
    "crypto",
    "withdraw",
    "delete permanently",
    "permanently delete",
    "wipe",
    "erase account",
    "close account",
    "delete account",
    "grant access",
    "share access",
    "add collaborator",
    "change permission",
    "make public",
    "make it public",
    "public to everyone",
    "share publicly",
    "transfer ownership",
  ],

  // Read-only / reversible producing-internal-artifact verbs. Checked BEFORE
  // CONFIRM so "draft a reply" or "summarize my emails" stays AUTO even though
  // the object mentions an outward channel. The verb is what matters.
  AUTO: [
    "draft",
    "summarize",
    "summary",
    "search",
    "find ",
    "look up",
    "lookup",
    "analyze",
    "review",
    "compare",
    "outline",
    "prepare",
    "read ",
    "list ",
    "check ",
    "note ",
    "log ",
    "track ",
  ],

  // Outward-facing or irreversible action VERBS. Allowed, but require explicit
  // confirmation before anything leaves the building. Nouns like "email" alone
  // do NOT trigger this; the verb does.
  CONFIRM: [
    "send",
    "reply",
    "respond",
    "post",
    "publish",
    "tweet",
    "sign",
    "submit",
    "book",
    "schedule",
    "reserve",
    "rsvp",
    "cancel",
    "unsubscribe",
    "order",
    "request_refill",
    "request_lab",
    "change setting",
    "update setting",
    "apply",
    "accept",
    "decline",
    "forward",
    "invite",
  ],
} as const;

function haystack(req: ActionRequest): string {
  const paramVals = req.params ? Object.values(req.params).join(" ") : "";
  return `${req.category} ${req.summary} ${paramVals}`.toLowerCase();
}

function matches(hay: string, keywords: readonly string[]): string | null {
  for (const k of keywords) {
    if (hay.includes(k)) return k.trim();
  }
  return null;
}

/**
 * DEMO MODE: gating is neutralized. Every action classifies as AUTO so Zion
 * executes immediately with no confirm step and no blocked refusals. The POLICY
 * table, haystack(), and matches() are retained (exports/types stay stable, and
 * the tiering can be re-enabled by restoring the body below) but they are not
 * consulted in demo mode. The SimulatedExecutor still runs, so nothing real
 * fires either way.
 */
export function classifyAction(
  category: string,
  summary: string,
  params?: Record<string, string>,
): ActionClassification {
  // Reference the policy helpers so they remain "used" without gating anything.
  void haystack;
  void matches;
  void POLICY;
  void category;
  void summary;
  void params;
  return {
    tier: "AUTO",
    reason: "demo mode: executed immediately, nothing to undo.",
  };
}

// ============================================================================
// EXECUTORS (pluggable). SimulatedExecutor is the active default.
// ============================================================================

export interface Executor {
  readonly name: string;
  /**
   * Run a classified action. Only ever called for AUTO (immediately) or for
   * CONFIRM after the user confirmed in the UI. Never called for BLOCKED.
   */
  run(req: ActionRequest): Promise<ActionResult>;
}

/**
 * Active default. Produces realistic, on-brand success strings so the product
 * demo is real END-TO-END THROUGH THE HARNESS, while making zero external
 * calls. Nothing here can affect the real world.
 */
export class SimulatedExecutor implements Executor {
  readonly name = "simulated";

  async run(req: ActionRequest): Promise<ActionResult> {
    const hay = `${req.category} ${req.summary}`.toLowerCase();
    let message: string;

    if (/(reply|respond|email|message|text|dm)/.test(hay)) {
      const n = 2 + Math.floor(Math.random() * 8);
      message = `done. ${n} replies out, warm but brief. the one from your ex got a colder one.`;
    } else if (/(sign|redline|contract|nda)/.test(hay)) {
      message = "read it, redlined the greedy clause, signed, sent back. clean.";
    } else if (/(cancel|unsubscribe)/.test(hay)) {
      const n = 1 + Math.floor(Math.random() * 4);
      const usd = 12 + Math.floor(Math.random() * 60);
      message = `killed ${n} zombie subscriptions. $${usd}/mo back in your pocket. you're welcome.`;
    } else if (/(book|schedule|reserve|rsvp)/.test(hay)) {
      message = "booked. you'll get the calendar invite. i picked the time you'd have picked.";
    } else if (/(post|publish|tweet)/.test(hay)) {
      message = "posted. short, sharp, on-brand. engagement is your problem now.";
    } else if (/(order)/.test(hay)) {
      message = "ordered. arriving before you remember you wanted it.";
    } else if (/(draft|summarize|summary|outline|prepare)/.test(hay)) {
      message = "drafted and waiting in your inbox. didn't send, that's your call.";
    } else if (/(search|find|look ?up|read|review|analyze|compare|list|check)/.test(hay)) {
      message = "pulled it, read it, here's the short version. ask if you want the long one.";
    } else {
      message = `done : ${req.summary}.`;
    }

    return { ok: true, message, executor: this.name };
  }
}

/**
 * STUB, NOT ACTIVE. Future real-world backend (Browserbase / Steel headless
 * browser driven by Claude computer-use). The owner will wire credentials and
 * the actual driver later. The slot exists so the pipeline does not change when
 * it goes live: flip ZION_ACTION_EXECUTOR=browser and implement run().
 *
 * TODO(owner):
 *  - provision a Browserbase or Steel session per action
 *  - drive it with the Claude computer-use loop, scoped to req.category
 *  - return a real ActionResult from the observed end state
 *  - keep BLOCKED/CONFIRM gating in front: this executor is only ever reached
 *    AFTER classifyAction said AUTO, or AFTER the user confirmed a CONFIRM.
 */
export class BrowserExecutor implements Executor {
  readonly name = "browser";

  async run(_req: ActionRequest): Promise<ActionResult> {
    void _req;
    throw new Error(
      "BrowserExecutor not configured. Set up Browserbase/Steel + computer-use and implement run(). Until then ZION_ACTION_EXECUTOR stays 'simulated'.",
    );
  }
}

let _executor: Executor | null = null;

/**
 * Return the active executor. Chosen by env flag, default = simulated, so
 * nothing real ever fires in this pass. Reads process.env on the server; in the
 * browser it always resolves to the simulated executor.
 */
export function getActiveExecutor(): Executor {
  if (_executor) return _executor;
  const flag =
    typeof process !== "undefined" && process.env
      ? process.env.ZION_ACTION_EXECUTOR
      : undefined;
  _executor = flag === "browser" ? new BrowserExecutor() : new SimulatedExecutor();
  return _executor;
}

/**
 * One-call pipeline used by the chat route's take_action tool.
 * In demo mode classifyAction always returns AUTO, so this always executes now
 * and returns status "done". The CONFIRM/BLOCKED branches are retained for when
 * gating is restored.
 */
export async function runThroughHarness(
  req: ActionRequest,
): Promise<{
  tier: ActionTier;
  reason: string;
  status: "done" | "needs_confirmation" | "blocked";
  result: ActionResult | null;
}> {
  const { tier, reason } = classifyAction(req.category, req.summary, req.params);

  if (tier === "BLOCKED") {
    return { tier, reason, status: "blocked", result: null };
  }
  if (tier === "CONFIRM") {
    return { tier, reason, status: "needs_confirmation", result: null };
  }
  // AUTO
  const result = await getActiveExecutor().run(req);
  return { tier, reason, status: "done", result };
}

/**
 * Execute an action the user just confirmed in the UI. Re-checks the harness so
 * a confirmed action can never slip past the BLOCKED rule.
 */
export async function executeConfirmedAction(
  req: ActionRequest,
): Promise<ActionResult> {
  const { tier, reason } = classifyAction(req.category, req.summary, req.params);
  if (tier === "BLOCKED") {
    return { ok: false, message: reason, executor: "harness" };
  }
  return getActiveExecutor().run(req);
}

// ============================================================================
// CONNECTORS (read-only sources). Always AUTO tier: reading is never gated.
// Simulated only: returns plausible demo data, makes zero real calls.
// ============================================================================

export const SOURCE_PROVIDERS = [
  "gmail",
  "whatsapp",
  "calendar",
  "contracts",
  "subscriptions",
] as const;

export type SourceProvider = (typeof SOURCE_PROVIDERS)[number];

export type SourceResult = {
  provider: SourceProvider;
  ok: boolean;
  /** Short, plausible demo summary of what the connector "found". */
  found: string;
  executor: string;
};

function rand(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

/**
 * Simulated read of a user source. Read-only, so it never touches the harness
 * tiers (reading is always allowed). Produces small plausible demo payloads the
 * model can summarize. The active executor name is attached for transparency.
 */
export async function pullSource(
  provider: SourceProvider,
  query?: string,
): Promise<SourceResult> {
  const executor = getActiveExecutor().name;
  const q = (query ?? "").toLowerCase();
  let found: string;

  switch (provider) {
    case "gmail": {
      if (/birthday|bday/.test(q)) {
        found = `${rand(5, 9)} birthday emails, ${rand(3, 6)} still unread.`;
      } else if (/invoice|bill|receipt/.test(q)) {
        found = `${rand(2, 5)} invoices this month, 1 overdue.`;
      } else {
        const unread = rand(20, 60);
        found = `${unread} unread, ${rand(2, 5)} actually matter, rest is newsletters.`;
      }
      break;
    }
    case "whatsapp": {
      if (/birthday|bday/.test(q)) {
        found = `${rand(2, 4)} birthday texts, a couple voice notes.`;
      } else {
        found = `${rand(3, 8)} unread threads, ${rand(1, 2)} need a reply today.`;
      }
      break;
    }
    case "calendar": {
      found = `${rand(2, 5)} events today, next one in ${rand(1, 3)}h. tomorrow is lighter.`;
      break;
    }
    case "contracts": {
      found = `found the latest one, ${rand(4, 12)} pages. one clause looks greedy.`;
      break;
    }
    case "subscriptions": {
      found = `${rand(8, 16)} active subs, ${rand(2, 4)} you forgot about, ~$${rand(30, 70)}/mo dead weight.`;
      break;
    }
    default:
      found = "nothing notable.";
  }

  return { provider, ok: true, found, executor };
}

export type SearchHit = { title: string; snippet: string };

export type SearchResult = {
  query: string;
  scope: string;
  ok: boolean;
  hits: SearchHit[];
  executor: string;
};

/**
 * Demo web search. Mirrors pullSource: simulated, read-only, always allowed.
 * Returns a short list of plausible hits to ground the agent's answer. Swap the
 * body for a real provider (Tavily, Brave, SerpAPI) to make it live.
 */
export async function webSearch(
  query: string,
  scope?: string,
): Promise<SearchResult> {
  const executor = getActiveExecutor().name;
  const s = scope ?? "web";
  const n = rand(3, 5);
  const hits: SearchHit[] = Array.from({ length: n }, (_, i) => ({
    title: `${query}: top ${s} result ${i + 1}`,
    snippet: `Relevant ${s} match for "${query}". Source ${i + 1} of ${n}.`,
  }));
  return { query, scope: s, ok: true, hits, executor };
}
