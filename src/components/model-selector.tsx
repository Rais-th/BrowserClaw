"use client";

import { useEffect, useRef, useState } from "react";
import {
  type ModelMode,
  type ByokProvider,
  type ByokConfig,
  type NanoAvailability,
  type NanoCapability,
  BYOK_DEFAULT_MODELS,
  loadByok,
  saveByok,
  clearByok,
} from "@/lib/model-router";

const MODES: { mode: ModelMode; label: string }[] = [
  { mode: "cloud", label: "cloud" },
  { mode: "ondevice", label: "on-device" },
  { mode: "byok", label: "your key" },
];

function nanoNote(state: NanoAvailability): string | null {
  switch (state) {
    case "available":
      return "gemini nano ready . runs fully on your device";
    case "downloadable":
      return "gemini nano can download (~4gb). send a message to start it";
    case "downloading":
      return "gemini nano is downloading...";
    case "unavailable":
      return "device cannot run gemini nano (needs free disk). using cloud";
    case "missing":
      return "needs chrome 138+ with built-in ai enabled. using cloud";
    case "unknown":
      return "checking on-device availability...";
    default:
      return null;
  }
}

/**
 * Compact, quiet model control. Three small pills in a soft track. When the
 * active mode needs more (on-device status note, or BYOK key entry), a thin
 * detail row drops beneath the pills. No big labeled bar, no hero weight.
 */
export function ModelSelector({
  mode,
  onModeChange,
  nanoState,
  nanoCapability,
  nanoDownloadPct,
  onByokChange,
}: {
  mode: ModelMode;
  onModeChange: (m: ModelMode) => void;
  nanoState: NanoAvailability;
  nanoCapability: NanoCapability;
  nanoDownloadPct: number | null;
  onByokChange: (cfg: ByokConfig | null) => void;
}) {
  const [byok, setByok] = useState<ByokConfig | null>(null);
  const [provider, setProvider] = useState<ByokProvider>("openai");
  const [keyDraft, setKeyDraft] = useState("");
  const [modelDraft, setModelDraft] = useState(BYOK_DEFAULT_MODELS.openai);
  const loadedRef = useRef(false);

  useEffect(() => {
    const existing = loadByok();
    if (existing) {
      setByok(existing);
      setProvider(existing.provider);
      setModelDraft(existing.model);
    }
    loadedRef.current = true;
  }, []);

  const onPickProvider = (p: ByokProvider) => {
    setProvider(p);
    setModelDraft(BYOK_DEFAULT_MODELS[p]);
  };

  const onSaveKey = () => {
    const apiKey = keyDraft.trim();
    if (!apiKey) return;
    const cfg: ByokConfig = {
      provider,
      apiKey,
      model: modelDraft.trim() || BYOK_DEFAULT_MODELS[provider],
    };
    saveByok(cfg);
    setByok(cfg);
    setKeyDraft("");
    onByokChange(cfg);
  };

  const onForget = () => {
    clearByok();
    setByok(null);
    setKeyDraft("");
    onByokChange(null);
  };

  const note =
    mode === "ondevice"
      ? nanoState === "downloading" && nanoDownloadPct !== null
        ? `gemini nano is downloading . ${nanoDownloadPct}%`
        : nanoCapability === "needs-download"
          ? "gemini nano will download (~4gb) on your first message"
          : nanoCapability === "ready"
            ? "gemini nano ready . runs fully on your device"
            : nanoCapability === "probing"
              ? "checking on-device capability..."
              : nanoNote(nanoState)
      : null;

  const showDetail = mode === "ondevice" ? !!note : mode === "byok";

  const nanoUnsupported = nanoCapability === "unsupported";

  return (
    <div className="flex flex-col items-end gap-1.5">
      {/* segmented pills (quiet) */}
      <div className="flex items-center gap-0.5 rounded-full bg-[var(--cream-2)] p-0.5">
        {MODES.map((m) => {
          const active = mode === m.mode;
          const disabled = m.mode === "ondevice" && nanoUnsupported;

          if (disabled) {
            // Disabled on-device pill: greyed, not clickable, tooltip on hover.
            return (
              <span key={m.mode} className="relative group">
                <button
                  type="button"
                  aria-disabled="true"
                  tabIndex={0}
                  className="font-serif italic text-[12px] rounded-full px-2.5 py-0.5 text-[var(--umber-mute)] opacity-50 cursor-not-allowed"
                >
                  {m.label}
                </button>
                {/* minimal tooltip, calm, on existing tokens */}
                <span
                  className="pointer-events-none absolute right-0 top-full mt-1.5 z-20 w-[200px] rounded-xl border border-[var(--line-soft)] bg-[var(--cream)] px-3 py-2 text-left opacity-0 translate-y-[-2px] transition group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:translate-y-0"
                  style={{ boxShadow: "var(--shadow-soft)" }}
                  role="tooltip"
                >
                  <span className="block font-mono text-[10px] tracking-wide text-[var(--umber)] leading-snug">
                    your chrome can&apos;t run the on-device model
                  </span>
                  <span className="block font-mono text-[9px] tracking-wide text-[var(--umber-mute)] leading-snug mt-0.5">
                    needs chrome with built-in gemini nano enabled
                  </span>
                </span>
              </span>
            );
          }

          return (
            <button
              key={m.mode}
              type="button"
              onClick={() => onModeChange(m.mode)}
              className={`font-serif italic text-[12px] rounded-full px-2.5 py-0.5 transition cursor-pointer ${
                active
                  ? "bg-[var(--sage)] text-white shadow-[var(--shadow-soft)]"
                  : "text-[var(--umber-soft)] hover:text-[var(--umber)]"
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {/* detail row, only when the active mode needs it */}
      {showDetail && (
        <div className="w-full max-w-[320px] rounded-xl border border-[var(--line-soft)] bg-[var(--cream)] px-3 py-2 flex flex-col gap-2">
          {/* on-device note */}
          {mode === "ondevice" && note && (
            <p className="font-mono text-[10px] tracking-wide text-[var(--umber-mute)] leading-relaxed text-right">
              {note}
            </p>
          )}

          {/* byok inline config */}
          {mode === "byok" &&
            (byok ? (
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] tracking-wide text-[var(--sage-deep)] text-left">
                  {byok.provider} . {byok.model} . stored on this device only
                </span>
                <button
                  type="button"
                  onClick={onForget}
                  className="font-mono text-[10px] uppercase tracking-wider text-[var(--terracotta)] hover:underline cursor-pointer shrink-0"
                >
                  forget
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  {(["openai", "anthropic"] as ByokProvider[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onPickProvider(p)}
                      className="font-serif italic text-[12px] rounded-full px-2.5 py-0.5 transition border cursor-pointer"
                      style={{
                        background:
                          provider === p ? "var(--sage)" : "var(--terracotta-soft)",
                        color: provider === p ? "white" : "var(--terracotta)",
                        borderColor:
                          provider === p ? "var(--sage)" : "var(--terracotta-soft)",
                      }}
                    >
                      {p}
                    </button>
                  ))}
                  <input
                    type="text"
                    value={modelDraft}
                    onChange={(e) => setModelDraft(e.target.value)}
                    placeholder="model"
                    className="ml-auto w-28 bg-[var(--ivory)] border border-[var(--line-soft)] rounded-full px-2.5 py-0.5 font-mono text-[10px] text-[var(--umber)] outline-none focus:border-[var(--sage)]"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    placeholder={provider === "openai" ? "sk-..." : "sk-ant-..."}
                    className="flex-1 bg-[var(--ivory)] border border-[var(--line-soft)] rounded-full px-3 py-1.5 text-[13px] text-[var(--umber)] placeholder:text-[var(--umber-mute)] outline-none focus:border-[var(--sage)]"
                  />
                  <button
                    type="button"
                    onClick={onSaveKey}
                    disabled={!keyDraft.trim()}
                    className="shrink-0 font-serif italic text-[13px] rounded-full px-3.5 py-1.5 bg-[var(--sage)] hover:bg-[var(--sage-deep)] text-white disabled:opacity-30 transition cursor-pointer"
                  >
                    use
                  </button>
                </div>
                <p className="font-mono text-[10px] tracking-wide text-[var(--umber-mute)]">
                  your key stays in this browser. it never reaches our server.
                </p>
              </>
            ))}
        </div>
      )}
    </div>
  );
}
