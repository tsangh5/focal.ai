"use client";

import { useState } from "react";
import { FACT_KINDS, LIMITS, type FactInput, type FactKind } from "@focal-ai/lens";
import { Button } from "@/components/ui/button";

export const KIND_LABEL: Record<FactKind, string> = {
  now: "Going on now",
  limit: "Limits",
  decided: "Decided",
  knows: "Knows and uses",
  taste: "Taste",
};

const FIELD = "h-9 rounded-md border border-line bg-surface-2 px-2 text-base text-ink placeholder:text-muted md:text-sm";

/** One fact's fields, for adding and for editing. */
export function FactForm({
  initial,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: FactInput;
  busy: boolean;
  submitLabel: string;
  /** Resolves true when saved, so the form can clear. */
  onSubmit: (fact: FactInput) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [text, setText] = useState(initial?.text ?? "");
  const [kind, setKind] = useState<FactKind>(initial?.kind ?? "now");
  const [until, setUntil] = useState(initial?.expiresAt?.slice(0, 10) ?? "");
  const [hidden, setHidden] = useState(initial?.private ?? false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // A new fact with no date gets its kind's usual life; an edited one keeps exactly what the form shows.
    const expiresAt = until || (initial ? null : undefined);
    const saved = await onSubmit({ text: text.trim(), kind, private: hidden, ...(expiresAt === undefined ? {} : { expiresAt }) });
    if (saved && !initial) {
      setText("");
      setUntil("");
      setHidden(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={LIMITS.factText}
        placeholder="e.g. Looking for a laptop under $900 with 32 GB of memory"
        aria-label="Fact"
        className={`${FIELD} w-full px-3`}
      />
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <select value={kind} onChange={(e) => setKind(e.target.value as FactKind)} aria-label="Kind" className={FIELD}>
          {FACT_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5">
          Until
          <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={FIELD} />
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
          Private
        </label>
        <span className="ml-auto flex gap-2">
          {onCancel ? (
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={busy || !text.trim()}>
            {submitLabel}
          </Button>
        </span>
      </div>
    </form>
  );
}
