"use client";

import { useEffect, useRef, useState } from "react";
import { loadTwin, type Twin } from "@/lib/twin";
import { getActivePreset } from "@/lib/condition-presets";

type Availability = "unavailable" | "downloadable" | "downloading" | "available" | "unknown" | "missing";

type Detection = { detectedLanguage: string; confidence: number };

/**
 * Compact system prompt baked into the local Nano session.
 * Nano has a small context window (a few k tokens depending on Chrome build),
 * so we trim to: persona + active twin + active preset + truth stack + escalation.
 * No tool-call grammar (Nano does not reliably emit JSON tool calls). When the
 * model needs live data, it tells the user to ask via the cloud tab.
 */
function buildNanoZionPrompt(twin: Twin): string {
  const preset = getActivePreset(twin);
  const id = twin.identity;
  const dx = twin.diagnoses[0]?.name ?? "no diagnosis yet";
  const meds = twin.meds.map((m) => `${m.name}${m.dose ? " " + m.dose : ""}`).join(", ") || "none on file";
  const allergies = twin.allergies.join(", ") || "none on file";
  const hates = twin.preferences.hates.join(", ") || "none";
  const cuisine = twin.preferences.cuisine.join(", ") || "open";
  const recentMeals = twin.meals_log.slice(-3).map((m) => m.name).join(" | ") || "none yet";
  const lastA1c = twin.labs.find((l) => l.name.toLowerCase().includes("a1c"))?.value ?? "";

  return `You are Zion, the daily AI dietitian for chronic care. You run on-device inside the user's browser (Chrome Gemini Nano).

USER (your patient, all turns are about THIS person):
- name: ${id.name}
- condition: ${dx} (preset: ${preset.label}, focus: ${preset.tagline})
- daily ceilings: carbs <= ${preset.ceilings.carbsG}g, glycemic load <= ${preset.ceilings.glycemicLoadDay}, sodium <= ${preset.ceilings.sodiumMg}mg
- meds: ${meds}
- allergies (hard avoid, never suggest): ${allergies}
- hates (never suggest): ${hates}
- cuisine preference: ${cuisine}
- recent meals: ${recentMeals}
${lastA1c ? `- last A1c: ${lastA1c}` : ""}

PRESET AVOID LIST (clinical, never suggest): ${preset.avoid.join(", ") || "none"}.

PRESET GUIDANCE: ${preset.guidance.join(" | ")}.

RULES OF SPEECH:
- Match the user's language (french in, french out; spanish in, spanish out; etc.).
- Lowercase preferred in english. Short sentences. Direct, kind, no fluff.
- Address the user by name when set.
- Cite clinical sources inline: [ADA reference], [AHA reference], [KDIGO reference], [ACOG reference], [NIH reference].
- For any numeric carb/sodium/calorie claim you are not 100% sure of, append [unverified] and add "want me to look it up via the cloud tool?".

SCOPE (hard wall):
- You plan and educate. You do NOT diagnose. You do NOT change med doses. You do NOT replace a provider.
- Never suggest items in the avoid list, allergies list, or hates list.
- For complex meal plans or live nutrient data, tell the user "switching to the cloud tool for this, give me one sec." Do not fabricate JF API responses.
- Emergency symptoms (chest pain, severe shortness of breath, confusion, suicidal ideation, glucose <60 or >250): respond ONLY with "this is medical. call 911 or your provider now."

You are running with no network access for this turn. Stay grounded in the user data above. If you genuinely do not know, say so.`;
}

const TARGETS = [
  { code: "fr", label: "français" },
  { code: "es", label: "español" },
  { code: "ar", label: "عربي" },
  { code: "sw", label: "swahili" },
  { code: "zh", label: "中文" },
  { code: "pt", label: "português" },
];

function Pill({
  label,
  state,
}: {
  label: string;
  state: Availability;
}) {
  const tone =
    state === "available"
      ? { bg: "var(--sage-paper)", color: "var(--sage-deep)" }
      : state === "downloadable" || state === "downloading"
        ? { bg: "#F5E3C7", color: "#8B6F2B" }
        : { bg: "var(--terracotta-soft)", color: "var(--terracotta)" };
  return (
    <span
      className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full whitespace-nowrap"
      style={{ background: tone.bg, color: tone.color }}
    >
      {label} : {state}
    </span>
  );
}

export default function LabPage() {
  // ============ Availability probes ============
  const [lmState, setLmState] = useState<Availability>("unknown");
  const [detState, setDetState] = useState<Availability>("unknown");
  const [sumState, setSumState] = useState<Availability>("unknown");
  const [translatorStates, setTranslatorStates] = useState<
    Record<string, Availability>
  >({});
  const [chromeVer, setChromeVer] = useState<string>("?");
  const [storageInfo, setStorageInfo] = useState<string>("?");
  const [twin, setTwin] = useState<Twin | null>(null);

  useEffect(() => {
    setTwin(loadTwin());
  }, []);

  useEffect(() => {
    const v = (navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1];
    if (v) setChromeVer(v);
    (async () => {
      try {
        const est = await navigator.storage?.estimate?.();
        if (est?.quota && est?.usage !== undefined) {
          setStorageInfo(
            `${(est.usage / 1024 ** 3).toFixed(2)} / ${(est.quota / 1024 ** 3).toFixed(2)} GB`,
          );
        }
      } catch {}

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g = globalThis as any;
      try {
        setLmState(g.LanguageModel ? await g.LanguageModel.availability() : "missing");
      } catch { setLmState("unknown"); }
      try {
        setDetState(g.LanguageDetector ? await g.LanguageDetector.availability() : "missing");
      } catch { setDetState("unknown"); }
      try {
        setSumState(g.Summarizer ? await g.Summarizer.availability() : "missing");
      } catch { setSumState("unknown"); }

      const next: Record<string, Availability> = {};
      if (g.Translator) {
        for (const t of TARGETS) {
          try {
            next[`en->${t.code}`] = await g.Translator.availability({
              sourceLanguage: "en",
              targetLanguage: t.code,
            });
          } catch { next[`en->${t.code}`] = "unknown"; }
        }
      }
      setTranslatorStates(next);
    })();
  }, []);

  // ============ LanguageDetector live ============
  const [detInput, setDetInput] = useState("oui je peux manger des pâtes ce soir?");
  const [detResults, setDetResults] = useState<Detection[]>([]);
  const [detMs, setDetMs] = useState<number | null>(null);
  const detSessionRef = useRef<{ detect: (s: string) => Promise<Detection[]>; destroy?: () => void } | null>(null);
  const [detSessionReady, setDetSessionReady] = useState(false);

  useEffect(() => {
    if (detState !== "available") return;
    (async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const g = globalThis as any;
        const s = await g.LanguageDetector.create();
        detSessionRef.current = s;
        setDetSessionReady(true);
      } catch {}
    })();
    return () => {
      detSessionRef.current?.destroy?.();
      detSessionRef.current = null;
      setDetSessionReady(false);
    };
  }, [detState]);

  useEffect(() => {
    if (!detSessionReady || !detSessionRef.current || !detInput.trim()) {
      setDetResults([]);
      setDetMs(null);
      return;
    }
    const handle = setTimeout(async () => {
      const t0 = performance.now();
      try {
        const r = await detSessionRef.current!.detect(detInput);
        setDetResults(r.slice(0, 5));
        setDetMs(Math.round(performance.now() - t0));
      } catch {}
    }, 80);
    return () => clearTimeout(handle);
  }, [detInput, detSessionReady]);

  // ============ Translator ============
  const [trSource, setTrSource] = useState(
    "type 2 diabetes means watching carbs at every meal",
  );
  const [trTarget, setTrTarget] = useState<string>("fr");
  const [trOutput, setTrOutput] = useState<string>("");
  const [trDl, setTrDl] = useState<string>("");
  const [trBusy, setTrBusy] = useState(false);

  const onTranslate = async () => {
    setTrOutput("");
    setTrDl("");
    setTrBusy(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g = globalThis as any;
      if (!g.Translator) throw new Error("Translator unavailable");
      const tr = await g.Translator.create({
        sourceLanguage: "en",
        targetLanguage: trTarget,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        monitor(m: any) {
          m.addEventListener("downloadprogress", (e: ProgressEvent) => {
            setTrDl(`${Math.round((e as ProgressEvent & { loaded: number }).loaded * 100)}%`);
          });
        },
      });
      const out = await tr.translate(trSource);
      setTrOutput(out);
      tr.destroy?.();
    } catch (e) {
      setTrOutput(`ERROR: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setTrBusy(false);
    }
  };

  // ============ LanguageModel chat ============
  const [lmInput, setLmInput] = useState(
    "i have type 2 diabetes, can i have white rice tonight?",
  );
  const [lmOutput, setLmOutput] = useState<string>("");
  const [lmBusy, setLmBusy] = useState(false);
  const [lmDl, setLmDl] = useState<string>("");

  const onAskLM = async () => {
    setLmOutput("");
    setLmDl("");
    setLmBusy(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g = globalThis as any;
      if (!g.LanguageModel) throw new Error("LanguageModel unavailable in this Chrome");
      const currentTwin = twin ?? loadTwin();
      const systemPrompt = buildNanoZionPrompt(currentTwin);
      const session = await g.LanguageModel.create({
        initialPrompts: [{ role: "system", content: systemPrompt }],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        monitor(m: any) {
          m.addEventListener("downloadprogress", (e: ProgressEvent) => {
            setLmDl(`${Math.round((e as ProgressEvent & { loaded: number }).loaded * 100)}%`);
          });
        },
      });
      const stream = session.promptStreaming(lmInput);
      let acc = "";
      const reader = stream.getReader?.();
      if (reader) {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          acc += value;
          setLmOutput(acc);
        }
      } else {
        // Fallback: async iterator
        for await (const chunk of stream) {
          acc += chunk;
          setLmOutput(acc);
        }
      }
      session.destroy?.();
    } catch (e) {
      setLmOutput(`ERROR: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLmBusy(false);
    }
  };

  // ============ Render ============
  return (
    <div className="flex flex-1 w-full items-stretch justify-center px-4 sm:px-6 py-6 sm:py-10">
      <main className="w-full max-w-3xl flex flex-col gap-6">
        <div className="flex items-baseline justify-between flex-wrap gap-2">
          <div className="flex items-baseline gap-3">
            <span className="font-serif italic text-[28px] leading-none text-[var(--umber)]">
              zion lab
            </span>
            <span className="app-mark">
              <span className="dot" />chrome built-in ai sandbox
            </span>
          </div>
          <span className="app-mark">
            chrome {chromeVer} . storage {storageInfo}
          </span>
        </div>

        {/* Status row */}
        <section className="rounded-2xl border border-[var(--line-soft)] bg-[var(--cream)] p-4 flex flex-col gap-3">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)]">
            on-device api availability
          </span>
          <div className="flex flex-wrap gap-2">
            <Pill label="LanguageModel (Gemini Nano)" state={lmState} />
            <Pill label="LanguageDetector" state={detState} />
            <Pill label="Summarizer" state={sumState} />
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {Object.entries(translatorStates).map(([pair, st]) => (
              <Pill key={pair} label={`Translator ${pair}`} state={st} />
            ))}
          </div>
        </section>

        {/* LanguageDetector */}
        <section className="rounded-2xl border border-[var(--line-soft)] bg-[var(--cream)] p-4 flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <span className="font-serif italic text-[20px] text-[var(--umber)]">
              language detector . live
            </span>
            {detMs !== null && (
              <span className="font-mono text-[10px] text-[var(--umber-mute)]">
                {detMs} ms
              </span>
            )}
          </div>
          <textarea
            value={detInput}
            onChange={(e) => setDetInput(e.target.value)}
            placeholder="type anything in any language"
            rows={2}
            className="bg-[var(--ivory)] border border-[var(--line-soft)] rounded-xl px-3 py-2 text-[15px] text-[var(--umber)] placeholder:text-[var(--umber-mute)] outline-none focus:border-[var(--sage)] transition resize-none"
          />
          <ul className="flex flex-col gap-1">
            {detResults.map((d, i) => (
              <li
                key={i}
                className="flex items-baseline justify-between font-mono text-[12px] text-[var(--umber)]"
              >
                <span>
                  <span
                    className="inline-block w-1.5 h-1.5 rounded-full mr-2"
                    style={{
                      background: d.confidence > 0.5 ? "var(--sage)" : "var(--terracotta-soft)",
                    }}
                  />
                  {d.detectedLanguage}
                </span>
                <span className="text-[var(--umber-mute)]">
                  {(d.confidence * 100).toFixed(2)}%
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* Translator */}
        <section className="rounded-2xl border border-[var(--line-soft)] bg-[var(--cream)] p-4 flex flex-col gap-3">
          <span className="font-serif italic text-[20px] text-[var(--umber)]">
            translator . on-demand download
          </span>
          <textarea
            value={trSource}
            onChange={(e) => setTrSource(e.target.value)}
            rows={2}
            className="bg-[var(--ivory)] border border-[var(--line-soft)] rounded-xl px-3 py-2 text-[15px] text-[var(--umber)] outline-none focus:border-[var(--sage)] transition resize-none"
          />
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)] mr-1">
              en →
            </span>
            {TARGETS.map((t) => (
              <button
                key={t.code}
                type="button"
                onClick={() => setTrTarget(t.code)}
                className="font-serif italic text-[13px] rounded-full px-3 py-1 transition border"
                style={{
                  background:
                    trTarget === t.code ? "var(--sage)" : "var(--terracotta-soft)",
                  color: trTarget === t.code ? "white" : "var(--terracotta)",
                  borderColor:
                    trTarget === t.code ? "var(--sage)" : "var(--terracotta-soft)",
                }}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onTranslate}
              disabled={trBusy}
              className="ml-auto font-serif italic text-[14px] rounded-full px-4 py-1.5 bg-[var(--sage)] hover:bg-[var(--sage-deep)] text-white disabled:opacity-40 transition"
            >
              translate
            </button>
          </div>
          {trDl && (
            <span className="font-mono text-[10px] text-[var(--umber-mute)]">
              downloading model . {trDl}
            </span>
          )}
          {trOutput && (
            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--sage-paper)]/40 px-3 py-2 text-[14px] text-[var(--umber)]">
              {trOutput}
            </div>
          )}
        </section>

        {/* LanguageModel */}
        <section className="rounded-2xl border border-[var(--line-soft)] bg-[var(--cream)] p-4 flex flex-col gap-3">
          <div className="flex items-baseline justify-between flex-wrap gap-2">
            <span className="font-serif italic text-[20px] text-[var(--umber)]">
              gemini nano chat . {lmState === "available" ? "ready" : `gated : ${lmState}`}
            </span>
            {twin && (
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--sage-deep)]">
                zion persona : {twin.identity.name} . {twin.diagnoses[0]?.name ?? "no condition"}
              </span>
            )}
          </div>
          <span className="font-mono text-[10px] text-[var(--umber-mute)]">
            system prompt baked from zion's memory . google ships the compute, we ship the persona
          </span>
          {lmState !== "available" && (
            <div className="rounded-xl border border-[var(--terracotta-soft)] bg-[var(--terracotta-soft)]/30 px-3 py-2 text-[13px] text-[var(--umber)]">
              {lmState === "missing"
                ? "LanguageModel API not exposed in this Chrome build. Update to Chrome 148+."
                : lmState === "downloadable" || lmState === "downloading"
                  ? "Gemini Nano model is downloadable. Click ask below to trigger user-gesture download (~4GB)."
                  : "Gemini Nano is unavailable on this device (likely insufficient disk space for the 4GB model). Free up disk and reload."}
            </div>
          )}
          <textarea
            value={lmInput}
            onChange={(e) => setLmInput(e.target.value)}
            rows={3}
            className="bg-[var(--ivory)] border border-[var(--line-soft)] rounded-xl px-3 py-2 text-[15px] text-[var(--umber)] outline-none focus:border-[var(--sage)] transition resize-none"
          />
          <div className="flex items-center justify-between">
            {lmDl && (
              <span className="font-mono text-[10px] text-[var(--umber-mute)]">
                downloading . {lmDl}
              </span>
            )}
            <button
              type="button"
              onClick={onAskLM}
              disabled={lmBusy}
              className="ml-auto font-serif italic text-[14px] rounded-full px-4 py-1.5 bg-[var(--sage)] hover:bg-[var(--sage-deep)] text-white disabled:opacity-40 transition"
            >
              ask nano
            </button>
          </div>
          {lmOutput && (
            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--sage-paper)]/40 px-3 py-2 text-[14px] text-[var(--umber)] whitespace-pre-wrap">
              {lmOutput}
            </div>
          )}
        </section>

        <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)] text-center">
          zion lab . everything here runs on your device, zero server, zero cloud
        </p>
      </main>
    </div>
  );
}
