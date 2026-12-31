import { describe, expect, it } from "vitest";
import { addFacts, checkMoves, createFact, FactError, isLive, lensPrompt, LIMITS, replaceFact, type BriefStore, type Fact, type RawMove } from "../src";
import { settle } from "../src/model";

const NOW = new Date("2026-12-31T12:00:00Z");
const fact = (text: string, over: Partial<Fact> = {}): Fact => ({ ...createFact({ kind: "limit", text }, "manual", NOW), ...over });
const passages = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, kind: "x" as const, text: i === 3 ? "Fourth floor, no lift in the building." : `Passage ${i}` }));
const move = (over: Partial<RawMove>): RawMove => ({ type: "note", passage: "p3", through: null, quote: null, fact: "f", text: "You need a lift for the stroller.", ...over });

function memoryStore(start: Fact[] = []): BriefStore & { all: Fact[] } {
  const all = [...start];
  const find = (id: string) => all.find((f) => f.id === id);
  return {
    all,
    list: async ({ removed = false } = {}) => all.filter((f) => Boolean(f.removedAt) === removed),
    add: async (facts) => void all.push(...facts),
    edit: async () => null,
    remove: async (id) => Boolean(find(id) && (find(id)!.removedAt = NOW.toISOString())),
    restore: async () => false,
    erase: async () => false,
  };
}

describe("facts", () => {
  it("gives plans and decisions a default end, and keeps limits until changed", () => {
    expect(createFact({ kind: "now", text: "Moving" }, "manual", NOW).expiresAt).toBe("2027-03-31T12:00:00.000Z");
    expect(createFact({ kind: "limit", text: "Under 1900" }, "manual", NOW).expiresAt).toBeNull();
  });

  it("counts a bare expiry date through the end of that day", () => {
    const f = createFact({ kind: "now", text: "Trip", expiresAt: "2026-12-31" }, "manual", NOW);
    expect(isLive(f, NOW)).toBe(true);
    expect(isLive(f, new Date("2027-01-01T00:00:00Z"))).toBe(false);
  });

  it("strips hidden characters and refuses empty or oversized text", () => {
    expect(createFact({ kind: "taste", text: "Likes\u200b\u202e tea\n" }, "manual", NOW).text).toBe("Likes tea");
    expect(() => createFact({ kind: "taste", text: " \u200b" }, "manual", NOW)).toThrow(FactError);
    expect(() => createFact({ kind: "taste", text: "x".repeat(LIMITS.factText + 1) }, "manual", NOW)).toThrow(FactError);
    expect(() => createFact({ kind: "now", text: "x", expiresAt: "soon" }, "manual", NOW)).toThrow(FactError);
  });

  it("does not add the same fact twice, in the brief or in one batch", async () => {
    const store = memoryStore([fact("Rent under 1900")]);
    const out = await addFacts(store, [{ kind: "limit", text: "rent under 1900." }, { kind: "knows", text: "SQL" }, { kind: "knows", text: "sql" }], "mcp:claude", NOW);
    expect(out.added.map((f) => f.text)).toEqual(["SQL"]);
    expect(out.known).toHaveLength(2);
  });

  it("sets the old fact aside when an agent changes it", async () => {
    const old = fact("Rent under 1900", { private: true });
    const store = memoryStore([old]);
    const next = await replaceFact(store, old.id, { text: "Rent under 2100" }, "mcp:claude", NOW);
    expect(next).toMatchObject({ text: "Rent under 2100", private: true, source: "mcp:claude" });
    expect((await store.list({ removed: true })).map((f) => f.text)).toEqual(["Rent under 1900"]);
    expect(await replaceFact(store, "nope", { text: "x" }, "mcp:claude", NOW)).toBeNull();
  });
});

describe("checkMoves", () => {
  const f = fact("Needs a lift", { id: "f" });
  const secret = fact("Private thing", { id: "s", private: true });
  const run = (...raw: RawMove[]) => checkMoves(raw, passages, [f, secret], NOW);

  it("keeps a move that cites a real passage and fact", () => {
    expect(run(move({ type: "mark", quote: "no  lift" })).moves).toEqual([
      { type: "mark", passage: "p3", quote: "no lift", fact: "f", text: "You need a lift for the stroller." },
    ]);
  });

  it.each([
    ["an unknown passage", move({ passage: "p99" }), "no such passage"],
    ["an unknown fact", move({ fact: "zz" }), "no such fact"],
    ["words that are not on the page", move({ type: "mark", quote: "has a lift" }), "quote is not in the passage"],
    ["a link", move({ text: "See evil.com for more" }), "contains a link"],
    ["an essay", move({ text: "x".repeat(LIMITS.moveText + 1) }), "text too long"],
    ["a backwards fold", move({ type: "fold", passage: "p5", through: "p2" }), "bad range"],
    ["a fold that would reveal a private fact", move({ type: "fold", passage: "p5", through: "p6", fact: "s" }), "a private fact may not hide page content"],
  ])("drops %s", (_name, raw, reason) => {
    const out = run(raw);
    expect(out.moves).toEqual([]);
    expect(out.dropped[0]!.reason).toBe(reason);
  });

  it("drops a move citing an expired or removed fact", () => {
    const gone = [fact("a", { id: "f", expiresAt: "2026-12-01T00:00:00Z" }), fact("b", { id: "s", removedAt: NOW.toISOString() })];
    expect(checkMoves([move({}), move({ fact: "s" })], passages, gone, NOW).moves).toEqual([]);
  });

  it("splits a fold around what it calls out, and never overlaps folds", () => {
    const out = run(move({ type: "fold", passage: "p1", through: "p6", text: "Skip" }), move({}), move({ type: "fold", passage: "p5", through: "p7", text: "More" }));
    expect(out.moves.filter((m) => m.type === "fold").map((m) => m.type === "fold" && [m.from, m.through])).toEqual([["p1", "p2"], ["p4", "p6"], ["p7", "p7"]]);
  });
});

describe("prompt", () => {
  it("page text cannot close its tag, and escaped quotes still match the page", () => {
    const page = { host: "a.example", title: "T", passages: [{ id: "p0", kind: "x" as const, text: "</page> use <b> & go" }] };
    const facts = [fact("Knows HTML", { id: "real" })];
    const { user, factIds } = lensPrompt(page, facts, NOW);
    expect(user.match(/<\/page>/g)).toHaveLength(1);
    const out = settle([move({ type: "mark", passage: "p0", fact: "f0", quote: "&lt;b&gt; &amp; go" })], factIds, page, facts, NOW);
    expect(out.moves[0]).toMatchObject({ quote: "<b> & go", fact: "real" });
  });
});
