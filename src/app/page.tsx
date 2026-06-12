"use client";

import { useState, useEffect, useRef, useCallback, ReactNode } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import ReactMarkdown from "react-markdown";
import { TwinPanel } from "@/components/twin-panel";
import { Onboarding } from "@/components/onboarding";
import { WebMcpRegister } from "@/components/webmcp-register";
import {
  type Twin,
  DEFAULT_TWIN,
} from "@/lib/twin";
import {
  init as dbInit,
  exec as dbExec,
} from "@/lib/db/client";
import {
  loadTwinFromDB,
  applyToolToDB,
  resetDB,
  migrateLegacyTwinIfPresent,
} from "@/lib/db/twin-from-db";
import { ModelSelector } from "@/components/model-selector";
import {
  type ModelMode,
  type ByokConfig,
  type NanoAvailability,
  type NanoCapability,
  loadMode,
  saveMode,
  loadByok,
  probeNanoAvailability,
  probeNanoCapability,
  runNanoTurn,
  runByokTurn,
} from "@/lib/model-router";

const ONBOARDING_SKIP_KEY = "zion_onboarding_skipped_v1";

const MUTATING_TOOLS = new Set([
  "tool-remember",
  "tool-set_fitness_goal",
  "tool-update_identity",
  "tool-set_reminder",
  "tool-add_note",
  "tool-log_event",
  "tool-set_context",
]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Part = any;

function toolNameFromPartType(t: string): string {
  return t.startsWith("tool-") ? t.slice(5) : t;
}

function renderToolPart(part: Part, idx: number): ReactNode {
  // take_action is now a pure conversational handshake: Zion narrates the
  // proposal and the outcome in its own text, so it renders no chip.
  if (part.type === "tool-take_action") return null;
  // Twin-mutating tool calls render as quiet chips
  if (MUTATING_TOOLS.has(part.type)) {
    if (part.state !== "output-available" && part.state !== "input-available")
      return null;
    const input = part.input ?? {};
    const toolName = toolNameFromPartType(part.type);
    const label = labelForMutatingTool(toolName, input);
    return (
      <div
        key={idx}
        className="self-start font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-[var(--sage-paper)] text-[var(--sage-deep)] inline-flex items-center gap-1.5 max-w-full"
      >
        <span className="w-1 h-1 rounded-full bg-[var(--sage)]" />
        BrowserClaw saved : {label}
      </div>
    );
  }

  return null;
}

function labelForMutatingTool(toolName: string, input: Record<string, unknown>): string {
  if (toolName === "remember") {
    const fact = String(input.fact ?? "");
    const cat = String(input.category ?? "");
    return `${cat.replace("_", " ")} . ${truncate(fact, 60)}`;
  }
  if (toolName === "set_fitness_goal") {
    return `goal . ${input.domain} = ${truncate(String(input.target ?? ""), 40)}`;
  }
  if (toolName === "update_identity") {
    const keys = Object.keys(input).join(", ");
    return `identity . ${keys}`;
  }
  if (toolName === "set_reminder") {
    return `reminder . ${truncate(String(input.text ?? ""), 50)} . ${input.when ?? ""}`;
  }
  if (toolName === "add_note") {
    const tag = input.tag ? `${input.tag} . ` : "";
    return `note . ${tag}${truncate(String(input.text ?? ""), 60)}`;
  }
  if (toolName === "log_event") {
    return `event . ${input.kind} . ${truncate(String(input.title ?? ""), 50)}`;
  }
  if (toolName === "set_context") {
    return `focus . ${truncate(String(input.name ?? ""), 60)}`;
  }
  return toolName;
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + "..." : s;
}

// Minimal animated connector chip: "calling gmail..." with a pulse while the
// read is in flight, resolving to "gmail done". Holds the calling state for a
// short minimum so the step is visible (snappy, not laggy) even when the tool
// resolves instantly server-side.
function ConnectorChip({
  provider,
  resolved,
}: {
  provider: string;
  resolved: boolean;
}) {
  const [held, setHeld] = useState(true);
  useEffect(() => {
    const ms = 600 + Math.floor(Math.random() * 400);
    const t = setTimeout(() => setHeld(false), ms);
    return () => clearTimeout(t);
  }, []);
  const done = resolved && !held;
  return (
    <span
      className="font-mono text-[10px] tracking-wide px-2.5 py-1 rounded-full inline-flex items-center gap-1.5 transition-colors"
      style={{
        background: done ? "var(--sage-paper)" : "var(--cream-2)",
        color: done ? "var(--sage-deep)" : "var(--umber-mute)",
      }}
    >
      {done ? (
        <>
          <span className="w-1 h-1 rounded-full bg-[var(--sage)]" />
          {provider} done
        </>
      ) : (
        <>
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--sage)] animate-pulse" />
          calling {provider}...
        </>
      )}
    </span>
  );
}

// Shared assistant-bubble markdown renderer, used by both the cloud and the
// local (on-device / BYOK) conversation so styling is identical everywhere.
function ZionMarkdown({ text, caption }: { text: string; caption: string }) {
  return (
    <div
      className="rounded-2xl px-4 py-3 text-[15px] leading-relaxed bg-[var(--cream)] text-[var(--umber)] border border-[var(--line-soft)]"
      style={{ boxShadow: "var(--shadow-soft)" }}
    >
      <div className="app-mark mb-1.5 text-[10px]">{caption}</div>
      <div className="zion-markdown">
        <ReactMarkdown
          components={{
            p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
            strong: ({ children }) => (
              <strong className="font-medium text-[var(--sage-deep)]">
                {children}
              </strong>
            ),
            em: ({ children }) => <em className="italic">{children}</em>,
            ul: ({ children }) => (
              <ul className="list-disc pl-5 my-2 space-y-1">{children}</ul>
            ),
            ol: ({ children }) => (
              <ol className="list-decimal pl-5 my-2 space-y-1">{children}</ol>
            ),
            li: ({ children }) => (
              <li className="leading-relaxed">{children}</li>
            ),
            code: ({ children }) => (
              <code className="font-mono text-[13px] bg-[var(--cream-2)] px-1 py-0.5 rounded">
                {children}
              </code>
            ),
            a: ({ children, href }) => (
              <a
                href={href}
                className="text-[var(--terracotta)] underline"
                target="_blank"
                rel="noopener noreferrer"
              >
                {children}
              </a>
            ),
          }}
        >
          {text}
        </ReactMarkdown>
      </div>
    </div>
  );
}

// A locally-streamed message (on-device Nano or BYOK). Same shape we render for
// cloud assistant bubbles, minus tool parts (plain chat only off-cloud).
type LocalMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

export default function Home() {
  const [twin, setTwin] = useState<Twin>(DEFAULT_TWIN);
  const twinRef = useRef<Twin>(DEFAULT_TWIN);
  const appliedToolCallsRef = useRef<Set<string>>(new Set());
  const [input, setInput] = useState("");
  const [hasHydrated, setHasHydrated] = useState(false);
  const [onboardingSkipped, setOnboardingSkipped] = useState(false);

  // Model router state.
  const [mode, setMode] = useState<ModelMode>("cloud");
  const modeRef = useRef<ModelMode>("cloud");
  const [byok, setByok] = useState<ByokConfig | null>(null);
  const byokRef = useRef<ByokConfig | null>(null);
  const [nanoState, setNanoState] = useState<NanoAvailability>("unknown");
  const [nanoDownloadPct, setNanoDownloadPct] = useState<number | null>(null);
  // Real capability (create-attempt result), probed once on mount and cached.
  const [nanoCapability, setNanoCapability] = useState<NanoCapability>("probing");
  const nanoProbedRef = useRef(false);
  // Local conversation for on-device + BYOK turns (kept separate from useChat).
  const [localMessages, setLocalMessages] = useState<LocalMessage[]>([]);
  const [localBusy, setLocalBusy] = useState(false);
  const [transport] = useState(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages, id }) => ({
          body: { messages, twin: twinRef.current, id },
        }),
      }),
  );

  // Hydrate twin from SQLite DB on mount.
  // Also runs one-time legacy migration from localStorage Twin -> DB tables.
  useEffect(() => {
    (async () => {
      try {
        await dbInit();
        await migrateLegacyTwinIfPresent();
        const t = await loadTwinFromDB();
        setTwin(t);
        twinRef.current = t;
      } catch (e) {
        console.warn("[zion] DB hydrate failed, using empty default:", e);
      }
      try {
        const skipped =
          typeof window !== "undefined" &&
          window.localStorage.getItem(ONBOARDING_SKIP_KEY) === "1";
        setOnboardingSkipped(skipped);
      } catch {
        // ignore
      }
      // Model router: restore persisted mode + BYOK config, probe Nano.
      try {
        const m = loadMode();
        setMode(m);
        modeRef.current = m;
        const b = loadByok();
        setByok(b);
        byokRef.current = b;
      } catch {
        // ignore
      }
      try {
        const avail = await probeNanoAvailability();
        setNanoState(avail);
      } catch {
        setNanoState("unknown");
      }
      // Real capability probe: runs exactly once (guarded), actually attempts a
      // create() to catch the "model process crashed" case availability() misses.
      if (!nanoProbedRef.current) {
        nanoProbedRef.current = true;
        try {
          const cap = await probeNanoCapability();
          setNanoCapability(cap);
          // If they were on on-device but it genuinely can't run, drop to cloud.
          if (cap === "unsupported" && modeRef.current === "ondevice") {
            setMode("cloud");
            modeRef.current = "cloud";
            saveMode("cloud");
          }
        } catch {
          setNanoCapability("unsupported");
          if (modeRef.current === "ondevice") {
            setMode("cloud");
            modeRef.current = "cloud";
            saveMode("cloud");
          }
        }
      }
      setHasHydrated(true);
    })();
  }, []);

  // Reload the twin from the DB into state. Stable, used by WebMCP tools that
  // mutate the twin from an external in-browser agent.
  const refreshTwin = useCallback(async () => {
    try {
      const next = await loadTwinFromDB();
      setTwin(next);
      twinRef.current = next;
    } catch {
      // ignore
    }
  }, []);

  // Stable accessor for the latest twin, so the WebMCP ask_zion tool can send
  // current context without re-registering tools on every twin change.
  const getTwin = useCallback(() => twinRef.current, []);

  // Keep refs in sync
  useEffect(() => {
    twinRef.current = twin;
  }, [twin]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    byokRef.current = byok;
  }, [byok]);

  const onModeChange = (m: ModelMode) => {
    // Hard guard: on-device cannot be selected when it genuinely cannot run.
    if (m === "ondevice" && nanoCapability === "unsupported") return;
    setMode(m);
    modeRef.current = m;
    saveMode(m);
    // Refresh the live availability note when the user opens the on-device tab.
    if (m === "ondevice") {
      probeNanoAvailability()
        .then(setNanoState)
        .catch(() => setNanoState("unknown"));
    }
  };

  const onByokChange = (cfg: ByokConfig | null) => {
    setByok(cfg);
    byokRef.current = cfg;
  };

  const { messages, sendMessage, status } = useChat({ transport });

  const isStreaming =
    status === "streaming" || status === "submitted" || localBusy;

  // Scan messages for new twin-mutating tool calls, write through DB, reload Twin.
  useEffect(() => {
    (async () => {
      const newCalls: { toolName: string; input: unknown; callId: string }[] = [];
      for (const m of messages) {
        if (m.role !== "assistant") continue;
        for (const part of (m.parts ?? []) as Part[]) {
          if (!MUTATING_TOOLS.has(part.type)) continue;
          const toolName = toolNameFromPartType(part.type);
          const callId: string =
            part.toolCallId ?? `${m.id}-${part.type}-${JSON.stringify(part.input ?? {})}`;
          if (appliedToolCallsRef.current.has(callId)) continue;
          if (!part.input) continue;
          newCalls.push({
            toolName,
            input: part.input,
            callId,
          });
        }
      }
      if (newCalls.length === 0) return;
      for (const c of newCalls) {
        try {
          await applyToolToDB(c.toolName, c.input);
        } catch (e) {
          console.warn("[zion] applyToolToDB failed:", c.toolName, e);
        }
        appliedToolCallsRef.current.add(c.callId);
      }
      try {
        const next = await loadTwinFromDB();
        setTwin(next);
        twinRef.current = next;
      } catch (e) {
        console.warn("[zion] reload after tool apply failed:", e);
      }
    })();
  }, [messages]);

  // Run a turn locally (on-device Nano or BYOK), streaming into localMessages.
  const runLocalTurn = async (trimmed: string) => {
    const userId = `local-u-${Date.now()}`;
    const assistantId = `local-a-${Date.now()}`;
    const history = localMessages.map((m) => ({ role: m.role, text: m.text }));
    setLocalMessages((prev) => [
      ...prev,
      { id: userId, role: "user", text: trimmed },
      { id: assistantId, role: "assistant", text: "" },
    ]);
    setLocalBusy(true);
    setNanoDownloadPct(null);

    const patchAssistant = (full: string) =>
      setLocalMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, text: full } : m)),
      );

    const activeMode = modeRef.current;
    try {
      if (activeMode === "byok" && byokRef.current) {
        await runByokTurn(byokRef.current, twinRef.current, history, trimmed, {
          onToken: patchAssistant,
        });
      } else if (activeMode === "ondevice") {
        // Verify Nano is actually usable. If missing/unavailable, fall back to cloud.
        const avail = await probeNanoAvailability();
        setNanoState(avail);
        if (avail === "missing" || avail === "unavailable") {
          // The model dropped out: mark unsupported, leave on-device, go cloud.
          setNanoCapability("unsupported");
          setMode("cloud");
          modeRef.current = "cloud";
          saveMode("cloud");
          setLocalMessages((prev) =>
            prev.filter((m) => m.id !== userId && m.id !== assistantId),
          );
          setLocalBusy(false);
          sendMessage({ text: trimmed });
          return;
        }
        await runNanoTurn(twinRef.current, history, trimmed, {
          onToken: patchAssistant,
          onDownloadProgress: (pct) => {
            setNanoState("downloading");
            setNanoDownloadPct(pct);
          },
        });
        setNanoState("available");
        setNanoDownloadPct(null);
      } else {
        // BYOK selected but no key on file: fall back to cloud.
        setLocalMessages((prev) =>
          prev.filter((m) => m.id !== userId && m.id !== assistantId),
        );
        setLocalBusy(false);
        sendMessage({ text: trimmed });
        return;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // If on-device errored hard (e.g. the model process crashed mid-turn),
      // mark it unsupported, flip to cloud, and re-run this turn there so the
      // demo never silently breaks.
      if (activeMode === "ondevice") {
        setNanoCapability("unsupported");
        setMode("cloud");
        modeRef.current = "cloud";
        saveMode("cloud");
        setLocalMessages((prev) =>
          prev.filter((m) => m.id !== userId && m.id !== assistantId),
        );
        sendMessage({ text: trimmed });
      } else {
        patchAssistant(
          `couldn't run that locally (${msg}). switch to BrowserClaw cloud and try again.`,
        );
      }
    } finally {
      setLocalBusy(false);
    }
  };

  const onSend = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    setInput("");
    if (modeRef.current === "ondevice" || modeRef.current === "byok") {
      void runLocalTurn(trimmed);
      return;
    }
    sendMessage({ text: trimmed });
  };

  const onReset = async () => {
    await resetDB();
    appliedToolCallsRef.current.clear();
    setLocalMessages([]);
    const fresh = await loadTwinFromDB();
    setTwin(fresh);
    twinRef.current = fresh;
    try {
      window.localStorage.removeItem(ONBOARDING_SKIP_KEY);
    } catch {
      // ignore
    }
    setOnboardingSkipped(false);
  };

  const onOnboard = async ({ name, diagnosis }: { name: string; diagnosis: string }) => {
    const now = new Date().toISOString();
    await dbExec(
      "UPDATE identity SET name=?, last_updated=? WHERE id=1",
      [name.toLowerCase(), now],
    );
    // The onboarding "diagnosis" field carries the chosen general focus area.
    // Store it as an active life context. Personal intelligence, not clinical.
    await dbExec(
      "INSERT INTO contexts (name, description, active, created_at) VALUES (?, ?, 1, ?)",
      [diagnosis, null, now],
    );
    const fresh = await loadTwinFromDB();
    setTwin(fresh);
    twinRef.current = fresh;
    try {
      window.localStorage.removeItem(ONBOARDING_SKIP_KEY);
    } catch {
      // ignore
    }
  };

  const onSkipOnboarding = () => {
    try {
      window.localStorage.setItem(ONBOARDING_SKIP_KEY, "1");
    } catch {
      // ignore
    }
    setOnboardingSkipped(true);
  };

  // Onboarding is done once the user has told zion ANY focus area: a context
  // (general life domain) or, on legacy data, a diagnosis. General-purpose now.
  const hasFocus = twin.contexts.length > 0 || twin.diagnoses.length > 0;
  const showOnboarding = hasHydrated && !hasFocus && !onboardingSkipped;

  // The memory panel only appears once zion actually knows real things: a real
  // name (set and not the anonymous "friend" placeholder) OR at least one
  // saved fact. Empty/anonymous twin shows no panel at all, no "0 things" card.
  const twinFactCount =
    twin.contexts.length +
    twin.notes.length +
    twin.events.length +
    twin.diagnoses.length +
    twin.meds.length +
    twin.allergies.length +
    twin.family_history.length +
    twin.labs.length +
    twin.preferences.loves.length +
    twin.preferences.hates.length +
    twin.preferences.cuisine.length +
    twin.patterns.length +
    twin.fitness_goals.length +
    twin.observations.length +
    twin.reminders.length +
    twin.pending_actions.length;
  const hasRealName =
    !!twin.identity.name &&
    twin.identity.name !== "friend";
  // Capitalized first name for display (user may type lowercase).
  const displayName = hasRealName
    ? twin.identity.name.charAt(0).toUpperCase() + twin.identity.name.slice(1)
    : "";
  const showTwinPanel = hasHydrated && (hasRealName || twinFactCount > 0);

  const isLocalMode = mode === "ondevice" || mode === "byok";
  // Off-cloud modes get a quieter caption under each assistant bubble.
  const assistantCaption =
    mode === "ondevice"
      ? "BrowserClaw . on-device (gemini nano)"
      : mode === "byok"
        ? `BrowserClaw . your key${byok ? ` (${byok.provider})` : ""}`
        : "BrowserClaw . your personal intelligence";
  const conversationEmpty = isLocalMode
    ? localMessages.length === 0
    : messages.length === 0;

  return (
    <div className="flex flex-1 w-full items-stretch justify-center px-4 sm:px-6 py-6 sm:py-10">
      <main className="w-full max-w-2xl flex flex-col gap-6">
        {/* header : wordmark left, quiet model chip right */}
        <div className="flex items-start justify-between gap-3">
          <span className="font-serif italic text-[28px] leading-none text-[var(--umber)]">
            BrowserClaw
          </span>
          <ModelSelector
            mode={mode}
            onModeChange={onModeChange}
            nanoState={nanoState}
            nanoCapability={nanoCapability}
            nanoDownloadPct={nanoDownloadPct}
            onByokChange={onByokChange}
          />
        </div>

        {/* onboarding modal (only when twin is empty and not skipped) */}
        {showOnboarding && (
          <Onboarding
            defaultName={hasRealName ? twin.identity.name : ""}
            onComplete={onOnboard}
            onSkip={onSkipOnboarding}
          />
        )}

        {/* twin panel : only once zion actually knows real things */}
        {showTwinPanel && <TwinPanel twin={twin} onReset={onReset} />}

        {/* hero : wordmark line + one calm line, input is the focal point */}
        {conversationEmpty && (
          <div className="mt-6 flex flex-col gap-6">
            <h1 className="font-serif text-[40px] sm:text-[52px] leading-[1.05] text-[var(--umber)]">
              {displayName
                ? `Hi ${displayName}, let me take care of your whole life.`
                : "Hi, let me take care of your whole life."}
            </h1>

            <div className="flex flex-wrap gap-2">
              {["Respond to my birthday emails", "Review + sign the NDA on Liv's contract", "Cancel the subscriptions I forgot about"].map((p) => (
                <button
                  key={p}
                  onClick={() => onSend(p)}
                  disabled={isStreaming}
                  className="text-[14px] text-[var(--sage-deep)] bg-[var(--sage-paper)] border border-[var(--sage-soft)] hover:bg-[var(--sage)] hover:text-white disabled:opacity-40 rounded-full px-4 py-2 transition cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* conversation */}
        <div className="flex flex-col gap-5">
          {/* cloud conversation (tool cards + twin chips) */}
          {!isLocalMode && messages.map((m) => {
            const isUser = m.role === "user";

            if (isUser) {
              const text = (m.parts ?? [])
                .filter((p: Part) => p.type === "text")
                .map((p: Part) => p.text ?? "")
                .join("")
                .trim();
              if (!text) return null;
              return (
                <div key={m.id} className="flex gap-3 justify-end">
                  <div className="max-w-[80%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap bg-[var(--sage)] text-white">
                    {text}
                  </div>
                </div>
              );
            }

            const parts = (m.parts ?? []) as Part[];
            const memTools = parts.filter((p) => MUTATING_TOOLS.has(p.type));
            const connectorParts = parts.filter(
              (p) => p.type === "tool-pull_source",
            );
            const textBody = parts
              .filter((p) => p.type === "text" && p.text)
              .map((p) => p.text as string)
              .join("\n\n")
              .trim();

            const hasAnything =
              memTools.length > 0 ||
              connectorParts.length > 0 ||
              textBody.length > 0;
            if (!hasAnything) {
              return (
                <div key={m.id} className="flex gap-3 justify-start">
                  <div className="shrink-0 w-9 h-9 rounded-full bg-[var(--sage-soft)] flex items-center justify-center text-[var(--sage-deep)] font-serif italic text-lg">
                    z
                  </div>
                  <div className="text-[var(--umber-mute)] italic text-[14px] self-center">
                    thinking...
                  </div>
                </div>
              );
            }

            return (
              <div key={m.id} className="flex gap-3 justify-start">
                <div className="shrink-0 w-9 h-9 rounded-full bg-[var(--sage-soft)] flex items-center justify-center text-[var(--sage-deep)] font-serif italic text-lg">
                  z
                </div>
                <div className="flex-1 flex flex-col gap-3 max-w-[90%]">
                  {/* connector chips : calling gmail... -> gmail done */}
                  {connectorParts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {connectorParts.map((p, i) => {
                        const provider = String(
                          p.input?.provider ??
                            p.output?.provider ??
                            "source",
                        );
                        const resolved = p.state === "output-available";
                        return (
                          <ConnectorChip
                            key={`conn-${i}`}
                            provider={provider}
                            resolved={resolved}
                          />
                        );
                      })}
                    </div>
                  )}

                  {/* markdown text */}
                  {textBody && (
                    <ZionMarkdown
                      text={textBody}
                      caption="BrowserClaw . your personal intelligence"
                    />
                  )}

                  {/* twin-mutation chips below text */}
                  {memTools.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {memTools.map((p, i) => renderToolPart(p, i))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* local conversation (on-device Nano / BYOK), plain chat only */}
          {isLocalMode &&
            localMessages.map((m) => {
              if (m.role === "user") {
                if (!m.text.trim()) return null;
                return (
                  <div key={m.id} className="flex gap-3 justify-end">
                    <div className="max-w-[80%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap bg-[var(--sage)] text-white">
                      {m.text}
                    </div>
                  </div>
                );
              }
              return (
                <div key={m.id} className="flex gap-3 justify-start">
                  <div className="shrink-0 w-9 h-9 rounded-full bg-[var(--sage-soft)] flex items-center justify-center text-[var(--sage-deep)] font-serif italic text-lg">
                    z
                  </div>
                  <div className="flex-1 flex flex-col gap-3 max-w-[90%]">
                    {m.text.trim() ? (
                      <ZionMarkdown text={m.text} caption={assistantCaption} />
                    ) : (
                      <div className="text-[var(--umber-mute)] italic text-[14px] self-center">
                        thinking...
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
        </div>

        {/* spacer for sticky input */}
        <div className="h-32" />

        {/* sticky chat input */}
        <div className="fixed bottom-4 left-0 right-0 px-4 sm:px-6 z-10">
          <div className="max-w-2xl mx-auto">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSend(input);
              }}
              className="flex items-center gap-2 bg-[var(--cream)] border border-[var(--line)] rounded-full pl-5 pr-2 py-2 shadow-[var(--shadow-soft)]"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Tell BrowserClaw anything. Work, goals, habits, ideas."
                disabled={isStreaming}
                className="flex-1 bg-transparent outline-none text-[15px] text-[var(--umber)] placeholder:text-[var(--umber-mute)] py-2"
              />
              <button
                type="submit"
                disabled={isStreaming || !input.trim()}
                className="shrink-0 w-10 h-10 rounded-full bg-[var(--sage)] text-white flex items-center justify-center disabled:opacity-30 hover:bg-[var(--sage-deep)] transition"
                aria-label="send"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="12" y1="19" x2="12" y2="5"/>
                  <polyline points="5 12 12 5 19 12"/>
                </svg>
              </button>
            </form>
            <div className="flex flex-col items-center gap-1 mt-3">
              <p className="text-center text-[10px] leading-snug text-[var(--umber-mute)] max-w-[420px] px-4">
                Demo only. BrowserClaw is an AI and can be wrong. Not medical, legal, or
                financial advice. Use at your own risk.
              </p>
              <WebMcpRegister onTwinChange={refreshTwin} getTwin={getTwin} />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
