import { factsFromMemory } from "@focal-ai/lens/model";
import { z } from "zod";
import { signInRequired, websiteCaller } from "@/lib/server/auth/caller";
import { errorResponse } from "@/lib/server/errors";
import { lensErrorResponse, lensNotConfigured, lensOptions } from "@/lib/server/lens/config";
import { badRequest, readJson } from "@/lib/server/profile/errors";
import { checkRateLimit } from "@/lib/server/rateLimit";

export const maxDuration = 120;

const bodySchema = z.object({ text: z.string().trim().min(1).max(100_000) });

/** Proposes facts from a memory export. Saves nothing: the user picks what to keep. */
export async function POST(req: Request): Promise<Response> {
  const caller = await websiteCaller();
  if (!caller) return signInRequired();
  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest("Paste up to 100,000 characters of text.");
  if (!checkRateLimit(`brief-import:${caller.userId}`, { limit: 5, windowMs: 60_000 }).ok) {
    return Response.json({ error: { code: "RATE_LIMIT", message: "Too many imports. Try again in a minute." } }, { status: 429 });
  }
  const options = lensOptions(req);
  if (!options) return lensNotConfigured();
  try {
    return Response.json({ facts: await factsFromMemory(parsed.data.text, options) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return lensErrorResponse(e) ?? errorResponse(e);
  }
}
