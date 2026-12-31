"use client";

import { useState } from "react";
import type { FactInput } from "@focal-ai/lens";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { readMemoryExport } from "@/lib/client/account";
import { KIND_LABEL } from "./FactForm";

const MAX = 100_000;

/** Turns a pasted or uploaded memory export into facts; the user picks which to keep. */
export function ImportMemory({ busy, onSave, onError }: { busy: boolean; onSave: (facts: FactInput[]) => Promise<boolean>; onError: (message: string | null) => void }) {
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [found, setFound] = useState<{ fact: FactInput; keep: boolean }[] | null>(null);

  async function load(files: FileList | null) {
    const parts = await Promise.all([...(files ?? [])].map((f) => f.text()));
    if (parts.length > 0) setText((t) => [t, ...parts].filter(Boolean).join("\n\n"));
  }

  async function read() {
    setReading(true);
    onError(null);
    try {
      const { facts } = await readMemoryExport(text);
      setFound(facts.map((fact) => ({ fact, keep: true })));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not read that");
    } finally {
      setReading(false);
    }
  }

  async function save() {
    const facts = (found ?? []).filter((f) => f.keep).map((f) => f.fact);
    if (facts.length === 0 || (await onSave(facts))) {
      setFound(null);
      setText("");
    }
  }

  const keeping = found?.filter((f) => f.keep).length ?? 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bring what your assistant already knows</CardTitle>
        <CardDescription>
          Paste a memory export from Claude, ChatGPT or another assistant, or choose text files such as CLAUDE.md. The text goes to Anthropic&apos;s
          Claude once to be split into facts, and nothing is saved until you pick what to keep.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {found ? (
          <>
            {found.length === 0 ? <p className="text-sm text-muted">There were no lasting facts in that text.</p> : null}
            <ul className="flex flex-col gap-1">
              {found.map(({ fact, keep }, i) => (
                <li key={i}>
                  <label className="flex items-start gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={keep}
                      onChange={(e) => setFound(found.map((f, j) => (j === i ? { ...f, keep: e.target.checked } : f)))}
                    />
                    <span>
                      {fact.text}{" "}
                      <span className="text-xs text-muted">
                        {KIND_LABEL[fact.kind]}
                        {fact.private ? " · private" : ""}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button size="sm" disabled={busy || keeping === 0} onClick={() => void save()}>
                Keep {keeping} {keeping === 1 ? "fact" : "facts"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setFound(null)}>
                Back
              </Button>
            </div>
          </>
        ) : (
          <>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              aria-label="Memory export"
              placeholder="Paste here"
              className="w-full rounded-md border border-line bg-surface-2 px-3 py-2 text-base text-ink placeholder:text-muted md:text-sm"
            />
            {text.length > MAX ? <p className="text-sm text-muted">That is over 100,000 characters. Paste it in parts.</p> : null}
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" disabled={reading || !text.trim() || text.length > MAX} onClick={() => void read()}>
                {reading ? "Reading…" : "Find facts"}
              </Button>
              <input type="file" multiple accept=".md,.txt,.json,text/*" aria-label="Memory files" onChange={(e) => void load(e.target.files)} className="max-w-full text-xs text-muted" />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
