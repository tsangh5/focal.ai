import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { cleanText, isLive } from "./facts";
import { checkMoves, type CheckedMoves, type RawMove } from "./moves";
import { IMPORT_SYSTEM, lensPrompt, unescape } from "./prompt";
import { FACT_KINDS, LIMITS, type Fact, type FactInput, type PageInput } from "./types";

export const DEFAULT_MODEL = "claude-opus-5-6";

export const rawMovesSchema = z.object({
  moves: z.array(
    z.object({
      type: z.enum(["note", "mark", "fold"]),
      passage: z.string().describe("Passage id, e.g. p12. For a fold, the first passage."),
      through: z.string().nullable().describe("Fold only: the last passage id. Otherwise null."),
      quote: z.string().nullable().describe("Mark only: the exact words to highlight. Otherwise null."),
      fact: z.string().describe("Fact id, e.g. f3."),
      text: z.string().describe("What to tell the person, one sentence."),
    }),
  ),
});

const factsSchema = z.object({
  facts: z.array(
    z.object({
      kind: z.enum(FACT_KINDS),
      text: z.string(),
      private: z.boolean(),
      expires_on: z.string().nullable().describe("YYYY-MM-DD, or null when the text gives no end date."),
    }),
  ),
});

export type LensErrorCode = "AUTH" | "RATE_LIMIT" | "REFUSED" | "UNAVAILABLE";

export class LensError extends Error {
  constructor(
    readonly code: LensErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "LensError";
  }
}

export interface ModelOptions {
  apiKey?: string;
  model?: string;
  client?: Anthropic;
  effort?: "low" | "medium" | "high";
}

/** One structured answer from Claude. Swap models with `model`; nothing else changes. */
export async function ask<T>(schema: z.ZodType<T>, system: string, user: string, opts: ModelOptions = {}): Promise<T> {
  const model = opts.model ?? DEFAULT_MODEL;
  // The SDK's own retries cover blips; the reader is waiting, so not for long.
  const client = opts.client ?? new Anthropic({ ...(opts.apiKey ? { apiKey: opts.apiKey } : {}), timeout: 50_000, maxRetries: 1 });
  // Haiku has no server-side fallback for a declined request.
  const fallback = model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };
  let res;
  try {
    res = await client.beta.messages.parse({
      model,
      max_tokens: 16_000,
      system,
      messages: [{ role: "user", content: user }],
      output_config: { effort: opts.effort ?? "low", format: betaZodOutputFormat(schema) },
      ...fallback,
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new LensError("AUTH", "the Anthropic key was not accepted");
    if (e instanceof Anthropic.RateLimitError) throw new LensError("RATE_LIMIT", "the model is busy; try again shortly");
    if (e instanceof Anthropic.APIError) throw new LensError("UNAVAILABLE", `the model call failed (${e.status ?? "network"})`);
    // parse() throws a plain error on JSON that is cut off or off-schema.
    throw new LensError("UNAVAILABLE", "the model gave no usable answer");
  }
  if (res.stop_reason === "refusal") throw new LensError("REFUSED", "the model declined to read this page");
  if (res.stop_reason !== "end_turn" || !res.parsed_output) throw new LensError("UNAVAILABLE", "the model gave no usable answer");
  return res.parsed_output;
}

/** Turns the prompt's short fact ids back into real ones, then checks every move. */
export function settle(raw: RawMove[], factIds: Map<string, string>, page: PageInput, facts: Fact[], now = new Date()): CheckedMoves {
  return checkMoves(
    raw.map((m) => ({ ...m, fact: factIds.get(m.fact) ?? "", quote: m.quote === null ? null : unescape(m.quote), text: unescape(m.text) })),
    page.passages,
    facts,
    now,
  );
}

/** Reads one page through one brief. */
export async function runLens(page: PageInput, facts: Fact[], opts: ModelOptions = {}, now = new Date()): Promise<CheckedMoves> {
  const live = facts.filter((f) => isLive(f, now));
  if (live.length === 0 || page.passages.length === 0) return { moves: [], dropped: [] };
  const { system, user, factIds } = lensPrompt(page, live, now);
  const { moves } = await ask(rawMovesSchema, system, user, opts);
  return settle(moves, factIds, page, live, now);
}

/** Proposes facts from a pasted memory export. Nothing is saved here. */
export async function factsFromMemory(text: string, opts: ModelOptions = {}, now = new Date()): Promise<FactInput[]> {
  const { facts } = await ask(factsSchema, IMPORT_SYSTEM, `Today is ${now.toISOString().slice(0, 10)}.\n<memory>\n${text}\n</memory>`, { effort: "low", ...opts });
  return facts
    .map((f) => ({
      kind: f.kind,
      text: cleanText(f.text).slice(0, LIMITS.factText),
      private: f.private,
      ...(f.expires_on && /^\d{4}-\d{2}-\d{2}$/.test(f.expires_on) ? { expiresAt: f.expires_on } : {}),
    }))
    .filter((f) => f.text)
    .slice(0, LIMITS.facts);
}
