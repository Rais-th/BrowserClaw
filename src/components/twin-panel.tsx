"use client";

import { useState, ReactNode } from "react";
import type { Twin } from "@/lib/twin";

type Props = {
  twin: Twin;
  onReset: () => void;
};

/**
 * A calm memory section: a quiet label with a small count, then its rows with
 * generous spacing. Renders nothing when empty, so the card only shows what
 * zion actually knows.
 */
function Section({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline gap-1.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--umber-mute)]">
          {label}
        </span>
        <span className="font-mono text-[9px] text-[var(--sage-deep)]">
          {count}
        </span>
      </div>
      {children}
    </section>
  );
}

/** One quiet row: an optional small tag, then soft body text. */
function Row({ tag, children }: { tag?: string; children: ReactNode }) {
  return (
    <li className="flex items-baseline gap-2 leading-snug">
      {tag && (
        <span className="font-mono text-[9px] uppercase tracking-wider text-[var(--sage-deep)] shrink-0 pt-px">
          {tag}
        </span>
      )}
      <span className="text-[13px] text-[var(--umber)]">{children}</span>
    </li>
  );
}

export function TwinPanel({ twin, onReset }: Props) {
  const [open, setOpen] = useState(false);

  const id = twin.identity;
  const rawName = id.name && id.name !== "friend" ? id.name : "you";
  const name =
    rawName === "you"
      ? "you"
      : rawName.charAt(0).toUpperCase() + rawName.slice(1);

  const prefCount =
    twin.preferences.loves.length +
    twin.preferences.hates.length +
    twin.preferences.cuisine.length;

  const factCount =
    twin.contexts.length +
    twin.notes.length +
    twin.events.length +
    twin.diagnoses.length +
    twin.meds.length +
    twin.allergies.length +
    twin.family_history.length +
    twin.labs.length +
    prefCount +
    twin.patterns.length +
    twin.fitness_goals.length +
    twin.observations.length +
    twin.reminders.length +
    twin.pending_actions.length;

  const idLine = [
    name !== "you" ? name : null,
    id.age ? `${id.age}` : null,
    id.city ?? null,
  ]
    .filter(Boolean)
    .join(" . ");

  const focus = twin.contexts[0];
  const medicalCount =
    twin.diagnoses.length +
    twin.meds.length +
    twin.allergies.length +
    twin.family_history.length +
    twin.labs.length;

  return (
    <aside
      className="rounded-[20px] border border-[var(--line-soft)] bg-[var(--cream)] p-4 sm:p-5"
      style={{ boxShadow: "var(--shadow-soft)" }}
    >
      {/* header : quiet one-liner, collapsed by default */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center justify-between w-full text-left cursor-pointer"
      >
        <div className="flex flex-col gap-1 min-w-0">
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--umber-mute)]">
            BrowserClaw knows
          </span>
          <span className="font-serif italic text-[19px] text-[var(--umber)] leading-tight">
            {factCount} {factCount === 1 ? "thing" : "things"} about {name}
          </span>
          {idLine && (
            <span className="font-mono text-[10px] tracking-wide text-[var(--umber-mute)]">
              {idLine}
            </span>
          )}
        </div>
        <span className="shrink-0 ml-3 font-mono text-[10px] uppercase tracking-wider text-[var(--sage-deep)]">
          {open ? "hide" : "show"}
        </span>
      </button>

      {open && (
        <div className="mt-5 flex flex-col gap-5">
          {/* focus : the one thing they are on right now */}
          {focus && (
            <div className="rounded-2xl bg-[var(--sage-paper)] px-4 py-3">
              <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-[var(--sage-deep)]">
                focus
              </span>
              <p className="text-[15px] text-[var(--umber)] leading-snug mt-0.5">
                {focus.name}
              </p>
              {focus.description && (
                <p className="text-[12px] text-[var(--umber-soft)] mt-0.5">
                  {focus.description}
                </p>
              )}
            </div>
          )}

          {/* now : goals, reminders, pending actions */}
          {(twin.fitness_goals.length +
            twin.reminders.length +
            twin.pending_actions.length) > 0 && (
            <div className="flex flex-col gap-4">
              <Section label="goals" count={twin.fitness_goals.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.fitness_goals.map((g, i) => (
                    <Row key={i} tag={g.domain}>
                      {g.target}
                      {g.deadline ? (
                        <span className="text-[var(--umber-soft)]">
                          {" "}
                          . by {g.deadline}
                        </span>
                      ) : null}
                    </Row>
                  ))}
                </ul>
              </Section>

              <Section label="reminders" count={twin.reminders.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.reminders.slice(0, 8).map((r, i) => (
                    <Row key={i} tag={r.category}>
                      {r.text}
                      <span className="text-[var(--umber-soft)]"> . {r.when}</span>
                    </Row>
                  ))}
                </ul>
              </Section>

              <Section
                label="queued actions"
                count={twin.pending_actions.length}
              >
                <ul className="flex flex-col gap-1.5">
                  {twin.pending_actions.slice(0, 8).map((a, i) => (
                    <Row key={i} tag={a.category.replace(/_/g, " ")}>
                      {a.summary}
                    </Row>
                  ))}
                </ul>
              </Section>
            </div>
          )}

          {/* memory : notes, events, patterns, observations */}
          {(twin.notes.length +
            twin.events.length +
            twin.patterns.length +
            twin.observations.length) > 0 && (
            <div className="flex flex-col gap-4 border-t border-[var(--line-soft)] pt-5">
              <Section label="notes" count={twin.notes.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.notes.slice(0, 8).map((n, i) => (
                    <Row key={i} tag={n.tag}>
                      {n.text}
                    </Row>
                  ))}
                </ul>
              </Section>

              <Section label="recent" count={twin.events.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.events.slice(0, 8).map((e, i) => (
                    <Row key={i} tag={e.kind}>
                      {e.title}
                    </Row>
                  ))}
                </ul>
              </Section>

              <Section label="patterns BrowserClaw learned" count={twin.patterns.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.patterns.slice(0, 8).map((p, i) => (
                    <Row key={i}>{p}</Row>
                  ))}
                </ul>
              </Section>

              <Section label="observations" count={twin.observations.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.observations.slice(0, 8).map((o, i) => (
                    <Row key={i}>{o.text}</Row>
                  ))}
                </ul>
              </Section>
            </div>
          )}

          {/* you : preferences */}
          {prefCount > 0 && (
            <div className="flex flex-col gap-3 border-t border-[var(--line-soft)] pt-5">
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--umber-mute)]">
                you
              </span>
              <div className="flex flex-wrap gap-1.5">
                {twin.preferences.loves.map((c, i) => (
                  <span
                    key={`l-${i}`}
                    className="text-[12px] px-2.5 py-1 rounded-full bg-[var(--sage-paper)] text-[var(--sage-deep)]"
                  >
                    {c}
                  </span>
                ))}
                {twin.preferences.cuisine.map((c, i) => (
                  <span
                    key={`c-${i}`}
                    className="text-[12px] px-2.5 py-1 rounded-full bg-[var(--sage-paper)] text-[var(--sage-deep)]"
                  >
                    {c}
                  </span>
                ))}
                {twin.preferences.hates.map((c, i) => (
                  <span
                    key={`h-${i}`}
                    className="text-[12px] px-2.5 py-1 rounded-full bg-[var(--terracotta-soft)] text-[var(--terracotta)]"
                  >
                    not {c}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* health : only when present (kept for non-demo medical twins) */}
          {medicalCount > 0 && (
            <div className="flex flex-col gap-4 border-t border-[var(--line-soft)] pt-5">
              <Section label="diagnoses" count={twin.diagnoses.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.diagnoses.map((d, i) => (
                    <Row key={i}>{d.name}</Row>
                  ))}
                </ul>
              </Section>
              <Section label="meds" count={twin.meds.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.meds.map((m, i) => (
                    <Row key={i}>
                      {m.name}
                      {m.dose ? ` ${m.dose}` : ""}
                      {m.timing ? (
                        <span className="text-[var(--umber-soft)]"> . {m.timing}</span>
                      ) : null}
                    </Row>
                  ))}
                </ul>
              </Section>
              <Section label="allergies" count={twin.allergies.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.allergies.map((a, i) => (
                    <Row key={i}>{a}</Row>
                  ))}
                </ul>
              </Section>
              <Section label="family history" count={twin.family_history.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.family_history.map((h, i) => (
                    <Row key={i}>{h}</Row>
                  ))}
                </ul>
              </Section>
              <Section label="labs" count={twin.labs.length}>
                <ul className="flex flex-col gap-1.5">
                  {twin.labs.map((l, i) => (
                    <Row key={i}>
                      {l.name}: {l.value}
                      {l.date ? (
                        <span className="text-[var(--umber-soft)]"> . {l.date}</span>
                      ) : null}
                    </Row>
                  ))}
                </ul>
              </Section>
            </div>
          )}

          <button
            type="button"
            onClick={onReset}
            className="self-end font-mono text-[9px] uppercase tracking-wider text-[var(--umber-mute)] hover:text-[var(--terracotta)] transition cursor-pointer pt-1"
          >
            reset browserclaw
          </button>
        </div>
      )}
    </aside>
  );
}
