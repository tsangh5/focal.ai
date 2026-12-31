import { matchNeverRun } from "@focal-ai/core/neverRun";
import { isLive, LIMITS } from "@focal-ai/lens";
import { runLens } from "@focal-ai/lens/model";
import { z } from "zod";
import { extensionCaller } from "@/lib/server/auth/caller";
import { briefStoreFor } from "@/lib/server/brief/store";
import { errorResponse } from "@/lib/server/errors";
import { lensErrorResponse, lensNotConfigured, lensOptions } from "@/lib/server/lens/config";
import { unauthorizedResponse } from "@/lib/server/page/session";
import { badRequest, readJson } from "@/lib/server/profile/errors";
import { checkQuota, quotaExceeded, spendQuota } from "@/lib/server/quota";
import { checkRateLimit } from "@/lib/server/rateLimit";

export const maxDuration = 120;

const bodySchema = z
  .object({
    host: z.string().min(1).max(253),
    title: z.string().max(300),
    passages: z
      .array(z.object({ id: z.string().regex(/^p\d{1,4}$/), kind: z.enum(["h", "t", "li", "x"]), text: z.string().min(1).max(LIMITS.passageText) }))
      .min(1)
      .max(LIMITS.passages),
  })
  .refine((b) => b.passages.reduce((n, p) => n + p.text.length, 0) <= LIMITS.pageText)
  .refine((b) => new Set(b.passages.map((p) => p.id)).size === b.passages.length);

/**
 * One press of the button: the page's text in, checked moves out. The page
 * text is used for this one model call and never stored or logged.
 */
export async function POST(req: Request): Promise<Response> {
  const caller = await extensionCaller(req);
  if (!caller) return unauthorizedResponse();
  if (!checkRateLimit(`lens:${caller.userId}`, { limit: 20, windowMs: 60_000 }).ok) {
    return Response.json({ error: { code: "RATE_LIMIT", message: "Too many pages at once. Try again in a minute." } }, { status: 429 });
  }
  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest();
  const page = parsed.data;

  // The extension already refuses these; this stops an old or altered one.
  let url: URL;
  try {
    url = new URL(`https://${page.host}/`);
  } catch {
    return badRequest();
  }
  if (matchNeverRun(url)) return Response.json({ error: { code: "BLOCKED_SITE", message: "focal never reads this kind of site." } }, { status: 403 });

  try {
    const facts = (await briefStoreFor(caller.userId, caller.persisted).list()).filter((f) => isLive(f));
    if (facts.length === 0) return Response.json({ status: "empty_brief", moves: [], facts: [] });

    const options = lensOptions(req);
    if (!options) return lensNotConfigured();
    const quota = await checkQuota(caller.userId, "lens", options.ownKey);
    if (!quota.allowed) return quotaExceeded("lens", quota);

    const { moves } = await runLens(page, facts, options);
    await spendQuota(caller.userId, "lens", options.ownKey);
    const cited = new Set(moves.map((m) => m.fact));
    return Response.json(
      { status: moves.length > 0 ? "found" : "nothing", moves, facts: facts.filter((f) => cited.has(f.id)).map(({ id, text }) => ({ id, text })) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return lensErrorResponse(e) ?? errorResponse(e);
  }
}
