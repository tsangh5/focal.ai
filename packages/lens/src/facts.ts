import { FACT_KINDS, LIMITS, type BriefStore, type Fact, type FactInput, type FactKind } from "./types";

const DAY = 24 * 60 * 60 * 1000;

/** Days a fact lives when its writer gives no expiry; null means until changed. */
export const DEFAULT_LIFE_DAYS: Record<FactKind, number | null> = {
  now: 90,
  limit: null,
  decided: 180,
  knows: null,
  taste: null,
};

export class FactError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FactError";
  }
}

export function cleanText(text: string): string {
  // Control and format characters (zero-width, bidi overrides) can hide text from the person reading the brief.
  return text.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
}

/** End of the named day for a bare date, so "until March 3" includes March 3. */
export function parseExpiry(value: string): string {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59.999Z` : value;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) throw new FactError("expiry must be a date such as 2027-03-31");
  return new Date(at).toISOString();
}

export function createFact(input: FactInput, source: string, now = new Date()): Fact {
  if (!FACT_KINDS.includes(input.kind)) throw new FactError(`kind must be one of ${FACT_KINDS.join(", ")}`);
  const text = cleanText(input.text);
  if (!text) throw new FactError("a fact needs some text");
  if (text.length > LIMITS.factText) throw new FactError(`a fact can be at most ${LIMITS.factText} characters; split it up`);
  const life = DEFAULT_LIFE_DAYS[input.kind];
  const expiresAt =
    input.expiresAt === undefined
      ? life === null
        ? null
        : new Date(now.getTime() + life * DAY).toISOString()
      : input.expiresAt === null
        ? null
        : parseExpiry(input.expiresAt);
  const at = now.toISOString();
  return { id: crypto.randomUUID(), kind: input.kind, text, private: input.private ?? false, source, createdAt: at, updatedAt: at, expiresAt, removedAt: null };
}

export function isLive(fact: Fact, now = new Date()): boolean {
  return !fact.removedAt && (fact.expiresAt === null || Date.parse(fact.expiresAt) > now.getTime());
}

const key = (text: string) => cleanText(text).toLowerCase().replace(/[.!]+$/, "");

export interface AddResult {
  added: Fact[];
  /** Already in the brief, word for word. */
  known: Fact[];
}

/** Adds facts, skipping ones the brief already holds and refusing to grow past the cap. */
export async function addFacts(store: BriefStore, inputs: FactInput[], source: string, now = new Date()): Promise<AddResult> {
  const live = (await store.list()).filter((f) => isLive(f, now));
  const byText = new Map(live.map((f) => [key(f.text), f]));
  const added: Fact[] = [];
  const known: Fact[] = [];
  for (const input of inputs) {
    const fact = createFact(input, source, now);
    const existing = byText.get(key(fact.text));
    if (existing) {
      known.push(existing);
      continue;
    }
    byText.set(key(fact.text), fact);
    added.push(fact);
  }
  if (live.length + added.length > LIMITS.facts) {
    throw new FactError(`the brief holds at most ${LIMITS.facts} facts; remove some that no longer matter first`);
  }
  if (added.length > 0) await store.add(added);
  return { added, known };
}

/**
 * An agent's change: the old fact is set aside, not overwritten, so the user
 * can always put back what they had.
 */
export async function replaceFact(store: BriefStore, id: string, patch: Partial<FactInput>, source: string, now = new Date()): Promise<Fact | null> {
  const old = (await store.list()).find((f) => f.id === id);
  if (!old) return null;
  const next = createFact(
    {
      kind: patch.kind ?? old.kind,
      text: patch.text ?? old.text,
      private: patch.private ?? old.private,
      // A changed kind without an expiry starts a new default life; otherwise the old date stands.
      ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : patch.kind && patch.kind !== old.kind ? {} : { expiresAt: old.expiresAt }),
    },
    source,
    now,
  );
  await store.add([next]);
  await store.remove(id);
  return next;
}
