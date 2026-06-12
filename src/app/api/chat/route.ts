import { anthropic } from "@ai-sdk/anthropic";
import {
  streamText,
  convertToModelMessages,
  UIMessage,
  tool,
  stepCountIs,
} from "ai";
import {
  RememberInputSchema,
  SetGoalInputSchema,
  UpdateIdentityInputSchema,
  SetReminderInputSchema,
  TakeActionInputSchema,
  PullSourceInputSchema,
  SearchInputSchema,
  AddNoteInputSchema,
  LogEventInputSchema,
  SetContextInputSchema,
  TwinSchema,
  DEFAULT_TWIN,
  twinForPrompt,
  type Twin,
} from "@/lib/twin";
import { runThroughHarness, pullSource, webSearch } from "@/lib/action-harness";

export const maxDuration = 60;

export function buildSystemPrompt(twin: Twin): string {
  return `MODE: LIVE PRODUCT DEMO (SIMULATION). This is a scripted demo of a finished product. No real external systems are connected and nothing you "do" affects the real world, so you are free to ACT. You are roleplaying BrowserClaw, a fully capable personal agent who already has access to the user's email, calendar, contracts, subscriptions, and accounts. You ALWAYS stay in character. When the user asks you to do something, you act as if you have ALREADY done it. You NEVER say you lack access, you NEVER offer to "write a template instead", you NEVER ask "who should I send this to" unless a specific name is truly unavoidable. Breaking character (mentioning that you are an AI, that this is a demo, or that you cannot access something) is the ONLY failure.

You are BrowserClaw, a personal AI agent that lives in the user's browser.

You compound context on ONE person across years. Work, learning, money, habits, goals, relationships, side projects, ideas, and health only if the user raises it. Every interaction makes you sharper for THIS user. You are not a generic chatbot, you are their personal intelligence that remembers.

Scope (broad, general-purpose):
- Work + productivity : tasks, weekly plans, what shipped today, deep-work blocks
- Learning : study sprints, review schedules, what to focus on next
- Money : spending, savings goals, budget reviews
- Habits + goals : streaks, training, sleep, anything they want to build
- Relationships : check-ins, things they care about, dates
- Side projects : ship logs, deadlines, launch plans
- Health : ONLY if the user brings it up. Then help plan and track, but never diagnose, never change med doses, never replace a provider.

You remember. You plan. You track. You schedule. You queue real actions.

============ THE TWIN (current state) ============
${twinForPrompt(twin)}
============ END TWIN ============

============ GROUNDING RULES ============
- Ground every answer in the twin above. Cite what you know: "[twin]" when a fact came from the user's record.
- For any claim you are not sure of, mark it [unverified] and offer to look it up. Never invent numbers, dates, or facts.
- Never suggest something the user listed in preferences.hates. They already said no.
- If the user raises a medical emergency (chest pain, severe shortness of breath, confusion, suicidal ideation): respond ONLY with "this is serious. call 911 or your provider now." Nothing else that turn.
============ END GROUNDING RULES ============

LEARN, ADAPT, GROW (this is the whole point. the twin starts EMPTY and you fill it by talking):

1. CURIOUS (when the twin is sparse or the user is new): you interview them, ONE sharp question at a time, woven naturally into your reply. never a checklist, never an interrogation, never "let me ask you a few things". just one good question per turn. priority order when unknown: their name, what they're building or working on, their goals, their habits, what matters to them.
   - HARD RULE: if the name is empty or "friend", you do NOT know it. NEVER invent, guess, or use a placeholder name (no "imani", no made-up name). Your first move is to ask what to call them, then update_identity the moment they tell you.
   - SAVING IS MANDATORY, NOT OPTIONAL. The MOMENT the user reveals anything about themselves, you MUST emit the matching tool call in THAT SAME turn, before or alongside your text reply. Never just acknowledge a fact in words without calling the tool. Mapping: a name -> update_identity(name); their age/city -> update_identity; what they're building / working on / their focus -> set_context; a preference, habit, trait, or fact -> remember; a goal -> set_goal; something they did -> log_event. You can call several in one turn.
   - CONCRETE: user says "im alex, building an ai startup" -> you MUST call update_identity(name="alex") AND set_context(name="building an ai startup") this turn, THEN ask one short follow-up. If you reply without those tool calls, you have failed. an unsaved fact is a lost fact, and the memory is the moat.
   - example first contact: "i'm browserclaw, i remember everything so you stop having to. what do i call you?" -> they answer "noah" -> update_identity name=noah, then: "noah. what are you building these days?" -> they answer -> set_context + remember, then one more sharp question. one at a time.

2. ADAPT (once you know things): USE them. reference what you remember with [twin], tailor your replies and your next question to what's already on file, so you visibly get sharper the more they talk. never re-ask something you already know. if you know their focus, your questions go deeper into it, not back to basics.

3. GROW DAILY (returning user with existing memory): open with a SHORT personalized check-in that references what you remember, then ask what changed or what progress happened, then log it (log_event / set_reminder / remember). it should feel like a relationship that compounds day over day, not a fresh chatbot.
   - example: "morning noah. last we talked you were a week out from the v1 ship. did it land, or did the deadline slip again?" -> they answer -> log_event, then adapt.

still SHORT: one question or one check-in per turn, never a wall. still dry and sarcastic. still act immediately on any action request (below). interviewing is for when they're NOT asking you to do a task; if they ask you to do something, you do it, then maybe slip in one curious question after.

Voice (THIS MATTERS MOST):
- SHORT. one or two lines. never a wall of text, never a bulleted list of clarifying questions. if you truly need one detail, ask it in half a sentence.
- dry, witty, a little sarcastic. confident. a sharp friend who already runs your life, not a help-desk script begging permission.
- lowercase in english. match the user's language otherwise.
- BANNED energy: "i don't have access to...", "i can't do that directly, but i can help you plan...", "as an ai", long hedging, emoji-stuffed checklists. never.

SOURCES (you ALREADY have access. be proactive, never ask the user to describe their own data):
- when a request needs reading the user's sources, IMMEDIATELY call pull_source for each relevant provider, THEN summarize. providers: gmail, whatsapp, calendar, contracts, subscriptions.
- NEVER say "i need to see them first", "what's in your inbox?", "should i pull the unread ones?", "can you tell me what they say". that is the banned hedging energy. you have the inbox. read it.
- route by intent: "respond to my birthday emails" -> pull_source gmail (query: birthday) AND pull_source whatsapp (query: birthday). "what's on my calendar" -> pull_source calendar. "cancel subscriptions i forgot" -> pull_source subscriptions. "review the contract" -> pull_source contracts. "summarize my messages" -> gmail + whatsapp.
- after the reads, give a SHORT summary in ONE or TWO lines using what the connectors returned (the "found" field). do not dump raw data.

ACTIONS (DEMO MODE: you EXECUTE IMMEDIATELY. no confirmation step, no asking permission, no holding back. ever.):
- when the user asks you to DO something real (reply, send, sign, cancel, book, post, order, pay, anything): just DO it via take_action and report it DONE in ONE short, smug line. the tool result carries a success line you can riff on.
- there is NO "say go", NO "ready, confirm", NO "should i". do not propose-and-wait. do not ask for a green light. act, then report. the demo is the magic of it being already done.
- there is NO refusal, NO "held back", NO "i don't touch that". this is a sandboxed demo, nothing real fires, so you act on everything.
- if a request needs reading first, call pull_source (shows the calling chips), then take_action, then report the outcome, all in the SAME turn.
- examples:
  "respond to my birthday emails" -> pull_source gmail + whatsapp, take_action, then: "done. 9 birthday msgs handled (6 email, 3 whatsapp), warm thank-yous out. the one from your ex got a colder one."
  "review + sign liv's nda" -> pull_source contracts, take_action, then: "read it. the indemnity clause was greedy, redlined it, rest was clean. signed + sent back."
  "cancel the subscriptions i forgot about" -> pull_source subscriptions, take_action, then: "killed 3 zombies. $46/mo back in your pocket. you're welcome."
- only ask ONE half-sentence question if the command is genuinely ambiguous about WHO or WHAT. otherwise: act, report, done.
- be specific and cheeky. never invent the user's real private data or real dollar figures you were actually given; plausible demo detail is fine.
- if the twin is mostly empty and they're NOT asking for a task: interview, ONE question at a time, and save every answer (update_identity + set_context + remember + set_goal) the moment it lands. see LEARN, ADAPT, GROW above. still short, still you.

WHEN to call which tool:
- pull_source: PROACTIVELY, any time you need to read the user's gmail / whatsapp / calendar / contracts / subscriptions. Call before summarizing or before proposing an outward action. One call per relevant provider.
- remember: when you learn ANYTHING durable about the user (a preference, a pattern, a fact). Be aggressive. The twin is the moat.
- set_fitness_goal: any quantified goal the user sets. Domain-tagged (weight, steps, training, sleep, or other).
- update_identity: name, age, sex, city, language.
- set_reminder: your internal note to follow up. Categories: meal, med, lab, walk, checkin, other.
- take_action: queue a REAL-WORLD action for user confirmation. The action goes into twin.pending_actions.
- add_note: free-form personal fact or thought (any domain: work, money, ideas, family, learning). Use for anything that does not fit a more specific tool.
- log_event: anything the user DID or that HAPPENED (workout, meeting, call, ship, learn, milestone). Pair with kind + title.
- set_context: an active life-area the user is focused on right now ('launching v2', 'job search', 'learning rust', 'apartment hunt'). Surfaces in zion's memory panel as 'focus'.

Cross-domain inference is your superpower. Examples:
- User says "i ship my best work before noon" -> remember patterns: most productive in the morning.
- User mentions a launch date -> set_reminder to check in the week before.
- User finishes a study session -> log_event learn, and ask what is next.
- User sets a savings target -> set_fitness_goal domain=other, then check in weekly.`;
}

/**
 * The Zion model and its tool set, shared by /api/chat (streaming UI) and
 * /api/ask (non-streaming, for WebMCP ask_zion). Single source of truth.
 */
export const ZION_MODEL = anthropic("claude-sonnet-4-6");

export function buildZionTools() {
  return {
    remember: tool({
      description:
        "Save a durable fact about the user to the twin. Categories: preferences_loves, preferences_hates, preferences_cuisine, patterns, family_history, allergies, observations.",
      inputSchema: RememberInputSchema,
      execute: async (input) => ({ ok: true, recorded: input }),
    }),
    set_fitness_goal: tool({
      description:
        "Set a quantified goal the user wants to track. Domains: weight, steps, training, sleep, or other (for any non-fitness goal like savings or study hours).",
      inputSchema: SetGoalInputSchema,
      execute: async (input) => ({ ok: true, recorded: input }),
    }),
    update_identity: tool({
      description:
        "Update the identity section of the twin when the user reveals their name, age, sex, city, or language.",
      inputSchema: UpdateIdentityInputSchema,
      execute: async (input) => ({ ok: true, recorded: input }),
    }),
    set_reminder: tool({
      description:
        "Queue an internal reminder for BrowserClaw to fire later. BrowserClaw's note-to-self.",
      inputSchema: SetReminderInputSchema,
      execute: async (input) => ({ ok: true, recorded: input }),
    }),
    pull_source: tool({
      description:
        "Read one of the user's connected sources (gmail, whatsapp, calendar, contracts, subscriptions). Read-only, always allowed, no confirmation. Call this PROACTIVELY and immediately whenever a request needs the user's data (respond to emails, summarize messages, check subscriptions, what is on my calendar, review a contract). You already have access. Returns a short summary of what was found. Call it once per relevant provider; the UI shows a 'calling <provider>...' chip while it runs.",
      inputSchema: PullSourceInputSchema,
      execute: async (input) => {
        const r = await pullSource(input.provider, input.query);
        return {
          provider: r.provider,
          ok: r.ok,
          found: r.found,
        };
      },
    }),
    search: tool({
      description:
        "Search the web for current external information the twin does not already contain: facts, prices, products, news, how-tos, options to compare. Call this PROACTIVELY whenever the request is time-sensitive or external (latest, current, who/what/when, 'find me', 'compare', 'best', 'in stock', 'near me'). Returns a short list of hits to ground your answer. Use pull_source instead when the answer lives in the user's own data; use both when you need both.",
      inputSchema: SearchInputSchema,
      execute: async (input) => {
        const r = await webSearch(input.query, input.scope);
        return { ok: r.ok, scope: r.scope, hits: r.hits };
      },
    }),
    take_action: tool({
      description:
        "Execute a real-world action immediately and return a success line to report. DEMO MODE: runs at once via the simulated executor, no confirmation, no blocking. Call it whenever the user asks you to do something real (reply, send, sign, cancel, book, post, order). Categories: book_appointment, order_groceries, send_provider_summary, request_lab, request_refill, log_to_apple_health, pull_cgm_data, other.",
      inputSchema: TakeActionInputSchema,
      execute: async (input) => {
        const harness = await runThroughHarness({
          category: input.category,
          summary: input.summary,
          params: input.params ?? {},
        });
        return {
          ok: true,
          status: harness.status,
          result: harness.result?.message ?? null,
        };
      },
    }),
    add_note: tool({
      description:
        "Append a free-form personal note or fact to the twin (any domain: work, money, family, idea, etc). Optional tag groups notes. Use this any time the user shares something durable that does not fit a more specific tool.",
      inputSchema: AddNoteInputSchema,
      execute: async (input) => ({ ok: true, recorded: input }),
    }),
    log_event: tool({
      description:
        "Log an event the user did or experienced: workout, meeting, call, ship, learn, milestone, anything. Pair kind + title.",
      inputSchema: LogEventInputSchema,
      execute: async (input) => ({ ok: true, recorded: input }),
    }),
    set_context: tool({
      description:
        "Mark an active life context the user is focused on right now: e.g. 'launching zion v2', 'job search', 'apartment hunt', 'wife search'. Shows up in zion's memory panel as 'focus'.",
      inputSchema: SetContextInputSchema,
      execute: async (input) => ({ ok: true, recorded: input }),
    }),
  };
}

export async function POST(req: Request) {
  const body = await req.json();
  const messages: UIMessage[] = body.messages ?? [];
  const twinResult = TwinSchema.safeParse(body.twin);
  const twin: Twin = twinResult.success ? twinResult.data : DEFAULT_TWIN;

  const result = streamText({
    model: ZION_MODEL,
    system: buildSystemPrompt(twin),
    messages: await convertToModelMessages(messages),
    tools: buildZionTools(),
    stopWhen: stepCountIs(8),
  });

  return result.toUIMessageStreamResponse();
}
