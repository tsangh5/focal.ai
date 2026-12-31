import { cleanText, isLive } from "./facts";
import { LIMITS, type Fact, type Move, type Passage } from "./types";

/** The model's answer, flat so every field is always present. */
export interface RawMove {
  type: "note" | "mark" | "fold";
  passage: string;
  through: string | null;
  quote: string | null;
  fact: string;
  text: string;
}

export interface CheckedMoves {
  moves: Move[];
  dropped: { move: RawMove; reason: string }[];
}

const LINK = /https?:|www\.|\b[a-z0-9-]+\.(com|net|org|io|ai|co|app|dev|xyz)\b/i;

/**
 * The only path from a model's answer to a page. The page's text is untrusted
 * and may try to steer the model, so nothing is taken on trust: every move
 * must cite a real passage and a live fact, quote the page exactly, and carry
 * plain text with no links.
 */
export function checkMoves(raw: RawMove[], passages: Passage[], facts: Fact[], now = new Date()): CheckedMoves {
  const index = new Map(passages.map((p, i) => [p.id, i]));
  const live = new Map(facts.filter((f) => isLive(f, now)).map((f) => [f.id, f]));
  const moves: Move[] = [];
  const dropped: CheckedMoves["dropped"] = [];
  const called = new Set<number>();
  const folds: { from: number; to: number; raw: RawMove; text: string }[] = [];

  for (const move of raw) {
    const drop = (reason: string) => void dropped.push({ move, reason });
    const at = index.get(move.passage);
    const fact = live.get(move.fact);
    const text = cleanText(move.text);
    if (at === undefined) drop("no such passage");
    else if (!fact) drop("no such fact");
    else if (!text) drop("no text");
    else if (text.length > LIMITS.moveText) drop("text too long");
    else if (LINK.test(text)) drop("contains a link");
    else if (move.type === "fold") {
      const to = index.get(move.through ?? move.passage);
      if (to === undefined || to < at) drop("bad range");
      else if (fact.private) drop("a private fact may not hide page content");
      else folds.push({ from: at, to, raw: move, text });
    } else if (moves.length >= LIMITS.callouts) drop("too many notes and marks");
    else if (called.has(at)) drop("passage already has a note or mark");
    else if (move.type === "mark") {
      const quote = move.quote?.replace(/\s+/g, " ").trim() ?? "";
      if (quote.length < 2 || !passages[at]!.text.includes(quote)) drop("quote is not in the passage");
      else {
        called.add(at);
        moves.push({ type: "mark", passage: move.passage, quote, fact: fact.id, text });
      }
    } else {
      called.add(at);
      moves.push({ type: "note", passage: move.passage, fact: fact.id, text });
    }
  }

  // Folds go last: they split around anything called out, and never overlap.
  const taken = new Set(called);
  let count = 0;
  for (const fold of folds) {
    let start = -1;
    let placed = false;
    for (let i = fold.from; i <= fold.to + 1; i++) {
      const free = i <= fold.to && !taken.has(i);
      if (free && start < 0) start = i;
      if (free || start < 0) continue;
      if (count < LIMITS.folds) {
        moves.push({ type: "fold", from: passages[start]!.id, through: passages[i - 1]!.id, fact: fold.raw.fact, text: fold.text });
        for (let j = start; j < i; j++) taken.add(j);
        count++;
        placed = true;
      }
      start = -1;
    }
    if (!placed) dropped.push({ move: fold.raw, reason: "nothing left to fold" });
  }
  return { moves, dropped };
}
