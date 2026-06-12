"use client";

import { useEffect, useState } from "react";

export type OnboardingResult = {
  name: string;
  diagnosis: string;
};

// General life domains zion can help across. The field name "diagnosis" is kept
// for the existing onComplete contract; it just carries the chosen focus area.
const CONDITIONS = [
  "Fitness + nutrition",
  "Productivity + work",
  "Learning a new skill",
  "Money + saving",
  "Relationships",
  "Side project",
  "Other",
];

type Props = {
  defaultName?: string;
  onComplete: (r: OnboardingResult) => void;
  onSkip: () => void;
};

export function Onboarding({
  defaultName = "",
  onComplete,
  onSkip,
}: Props) {
  const [name, setName] = useState(defaultName);
  const [diagnosis, setDiagnosis] = useState<string | null>(null);
  const [otherText, setOtherText] = useState("");

  const isOther = diagnosis === "Other";
  const finalDiagnosis = isOther ? otherText.trim() : diagnosis ?? "";
  const canSubmit = name.trim().length > 0 && finalDiagnosis.length > 0;

  // Escape closes the modal (same as skip).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--umber)]/20 backdrop-blur-sm"
      onClick={onSkip}
      role="dialog"
      aria-modal="true"
    >
      <section
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[400px] rounded-3xl border border-[var(--line-soft)] bg-[var(--cream)] p-6 flex flex-col gap-4"
        style={{ boxShadow: "var(--shadow-soft)" }}
      >
        {/* close */}
        <button
          type="button"
          onClick={onSkip}
          aria-label="close"
          className="absolute top-3.5 right-3.5 w-7 h-7 rounded-full flex items-center justify-center text-[var(--umber-mute)] hover:text-[var(--umber)] hover:bg-[var(--cream-2)] transition cursor-pointer"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <header className="flex flex-col gap-1.5 pr-6">
          <h2 className="font-serif italic text-[24px] text-[var(--umber)] leading-tight">
            Set up BrowserClaw
          </h2>
          <p className="text-[13px] text-[var(--umber-soft)]">
            Two quick things, then it learns the rest as you talk.
          </p>
        </header>

        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Type your first name"
          autoFocus
          className="bg-[var(--ivory)] border border-[var(--line-soft)] rounded-xl px-3.5 py-2.5 text-[15px] text-[var(--umber)] placeholder:text-[var(--umber-mute)] outline-none focus:border-[var(--sage)] transition"
        />

        <div className="flex flex-col gap-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)]">
            What should I help with?
          </span>
          <div className="flex flex-wrap gap-1.5">
            {CONDITIONS.map((c) => {
              const selected = diagnosis === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDiagnosis(c)}
                  className={`font-serif italic text-[13px] rounded-full px-3.5 py-1.5 border transition cursor-pointer ${
                    selected
                      ? "bg-[var(--sage)] text-white border-[var(--sage)] shadow-[var(--shadow-soft)]"
                      : "bg-[var(--cream-2)] text-[var(--umber-soft)] border-[var(--line-soft)] hover:bg-[var(--sage-paper)] hover:text-[var(--sage-deep)] hover:border-[var(--sage-soft)]"
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
          {isOther && (
            <input
              type="text"
              value={otherText}
              onChange={(e) => setOtherText(e.target.value)}
              placeholder="Describe what you want help with"
              className="bg-[var(--ivory)] border border-[var(--line-soft)] rounded-xl px-3 py-2 text-[14px] text-[var(--umber)] placeholder:text-[var(--umber-mute)] outline-none focus:border-[var(--sage)] transition mt-1"
            />
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={onSkip}
            className="font-mono text-[10px] uppercase tracking-wider text-[var(--umber-mute)] hover:text-[var(--terracotta)] cursor-pointer"
          >
            Skip for now
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              onComplete({ name: name.trim(), diagnosis: finalDiagnosis })
            }
            className="font-serif italic text-[15px] rounded-full px-6 py-2 bg-[var(--sage)] hover:bg-[var(--sage-deep)] text-white disabled:opacity-40 transition cursor-pointer"
          >
            Start
          </button>
        </div>
      </section>
    </div>
  );
}

// Focus-aware starter prompts. Used by page.tsx after onboarding.
export function starterPromptsFor(diagnosis: string): string[] {
  const d = diagnosis.toLowerCase();
  if (d.includes("fitness") || d.includes("nutrition")) {
    return [
      "build me a workout plan",
      "log today's training",
      "set a weight goal",
      "what's a high-protein lunch idea?",
    ];
  }
  if (d.includes("productivity") || d.includes("work")) {
    return [
      "plan my week",
      "log what i shipped today",
      "set a deep-work block goal",
      "remind me to ship a commit at 7pm",
    ];
  }
  if (d.includes("learning") || d.includes("skill")) {
    return [
      "set a 30-day learning sprint",
      "track today's study session",
      "remind me to review tomorrow morning",
      "what should i focus on next?",
    ];
  }
  if (d.includes("money") || d.includes("saving") || d.includes("finance")) {
    return [
      "log today's spending",
      "set a savings goal",
      "remind me to review my budget weekly",
      "what's a smart cash move this week?",
    ];
  }
  if (d.includes("relationship")) {
    return [
      "log how a date went",
      "remind me to check in tomorrow",
      "track what they care about",
      "set a connection goal",
    ];
  }
  if (d.includes("side project") || d.includes("project")) {
    return [
      "log what i built today",
      "set a launch deadline",
      "remind me to ship a commit at 7pm",
      "summarize this week's progress",
    ];
  }
  return [
    "what should i focus on today?",
    "remember : ...",
    "set a goal",
    "log what i did today",
  ];
}
