/** What a fact is about; decides how long it lives when no expiry is given. */
export const FACT_KINDS = ["now", "limit", "decided", "knows", "taste"] as const;
export type FactKind = (typeof FACT_KINDS)[number];

/** One line of the user's brief. Written by their agent, editable by them. */
export interface Fact {
  id: string;
  kind: FactKind;
  text: string;
  /**
   * Private facts may be quoted in focal's sealed notes but never cause a
   * fold: the site can see that its own content was hidden.
   */
  private: boolean;
  /** `manual`, `import` or `mcp:<client>`. */
  source: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  /** Set when an agent removed or replaced it; the user can restore it. */
  removedAt: string | null;
}

export interface FactInput {
  kind: FactKind;
  text: string;
  private?: boolean;
  /** ISO date or date-time. Null means it never expires. */
  expiresAt?: string | null;
}

/** One user's brief. Every method is already bound to that user. */
export interface BriefStore {
  /** Current facts, newest first. `removed` lists what agents took out instead. */
  list(opts?: { removed?: boolean }): Promise<Fact[]>;
  add(facts: Fact[]): Promise<void>;
  /** The user's own edit, in place. Null when there is no such fact. */
  edit(id: string, patch: Partial<Pick<Fact, "kind" | "text" | "private" | "expiresAt">>): Promise<Fact | null>;
  /** Takes a fact out, keeping it restorable. */
  remove(id: string): Promise<boolean>;
  restore(id: string): Promise<boolean>;
  /** Gone for good. */
  erase(id: string): Promise<boolean>;
}

/** A numbered piece of page text. Ids are p0, p1, … in page order. */
export interface Passage {
  id: string;
  /** `h` heading, `t` table row, `li` list item, `x` anything else. */
  kind: "h" | "t" | "li" | "x";
  text: string;
}

export interface PageInput {
  host: string;
  title: string;
  passages: Passage[];
}

/** What the lens may do. There is no move that links, sends, or rewrites. */
export type Move =
  | { type: "note"; passage: string; fact: string; text: string }
  | { type: "mark"; passage: string; quote: string; fact: string; text: string }
  | { type: "fold"; from: string; through: string; fact: string; text: string };

export const LIMITS = {
  factText: 300,
  facts: 200,
  passages: 400,
  passageText: 700,
  /** Characters of page text per press; about 12,000 tokens. */
  pageText: 48_000,
  moveText: 180,
  callouts: 8,
  folds: 12,
} as const;
