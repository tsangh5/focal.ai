"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FACT_KINDS, type Fact, type FactInput } from "@focal-ai/lens";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { addFacts, editFact, eraseFact, getBrief, restoreFact, type Brief } from "@/lib/client/account";
import { FactForm, KIND_LABEL } from "./FactForm";
import { ImportMemory } from "./ImportMemory";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

function writer(source: string): string {
  if (source === "manual") return "you";
  if (source === "import") return "your import";
  const client = source.replace(/^mcp:/, "");
  return client.charAt(0).toUpperCase() + client.slice(1);
}

export function BriefEditor() {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const next = await getBrief();
    setBrief(next);
    setLoadedAt(Date.now());
  }, []);

  useEffect(() => {
    getBrief()
      .then((b) => {
        setBrief(b);
        setLoadedAt(Date.now());
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load your brief"));
  }, []);

  // A note's "Not true any more" links to one fact, which only exists once loaded.
  const ready = brief !== null;
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [ready]);

  async function run(change: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await change();
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const alert = error ? (
    <Alert variant="destructive">
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  ) : null;
  if (!brief) return alert ?? <Skeleton className="h-64 w-full rounded-xl" />;

  const expired = (f: Fact) => f.expiresAt !== null && Date.parse(f.expiresAt) <= loadedAt;

  const row = (f: Fact) => (
    <li key={f.id} id={f.id} data-fact={f.id} className="scroll-mt-28 border-b border-line py-2.5 last:border-0 target:bg-surface-2">
      {editing === f.id ? (
        <FactForm
          initial={f}
          busy={busy}
          submitLabel="Save"
          onCancel={() => setEditing(null)}
          onSubmit={async (next) => {
            const saved = await run(() => editFact(f.id, next));
            if (saved) setEditing(null);
            return saved;
          }}
        />
      ) : (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-sm text-ink [overflow-wrap:anywhere]">{f.text}</p>
            <p className="text-xs text-muted">
              {f.private ? <Badge variant="secondary">Private</Badge> : null} From {writer(f.source)}, {day(f.updatedAt)}
              {f.expiresAt ? (expired(f) ? ` · ran out ${day(f.expiresAt)}, not used` : ` · until ${day(f.expiresAt)}`) : ""}
            </p>
          </div>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(f.id)} aria-label={`Edit ${f.text}`}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => eraseFact(f.id))} aria-label={`Delete ${f.text}`}>
            Delete
          </Button>
        </div>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      {alert}
      <Card>
        <CardHeader>
          <CardTitle>Add a fact</CardTitle>
          <CardDescription>
            Something true about you that could change what a page means. Private facts can still appear in your notes, but never decide what is hidden on a page,
            because the site could notice that.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FactForm busy={busy} submitLabel="Add" onSubmit={(fact) => run(() => addFacts([fact]))} />
        </CardContent>
      </Card>

      {brief.facts.length === 0 ? (
        <p className="text-sm text-muted">
          Your brief is empty, so focal has nothing to go on yet. Add a fact above, import some below, or{" "}
          <Link className="underline" href="/connect#assistants">
            connect your assistant
          </Link>{" "}
          and ask it to fill in your focal brief.
        </p>
      ) : null}
      {FACT_KINDS.map((kind) => {
        const facts = brief.facts.filter((f) => f.kind === kind);
        return facts.length > 0 ? (
          <Card key={kind} data-kind={kind}>
            <CardHeader>
              <CardTitle>{KIND_LABEL[kind]}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul>{facts.map(row)}</ul>
            </CardContent>
          </Card>
        ) : null;
      })}

      <ImportMemory busy={busy} onError={setError} onSave={(facts: FactInput[]) => run(() => addFacts(facts, "import"))} />

      {brief.removed.length > 0 ? (
        <Card data-kind="removed">
          <CardHeader>
            <CardTitle>Set aside by your assistant</CardTitle>
            <CardDescription>Lines it replaced or removed. focal doesn&apos;t use them.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul>
              {brief.removed.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-3 border-b border-line py-2 last:border-0">
                  <span className="min-w-0 flex-1 basis-60 text-sm text-muted [overflow-wrap:anywhere]">{f.text}</span>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => restoreFact(f.id))} aria-label={`Put back ${f.text}`}>
                    Put back
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => eraseFact(f.id))} aria-label={`Delete ${f.text}`}>
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
