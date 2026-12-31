import { addFacts, FACT_KINDS, isLive, LIMITS } from "@focal-ai/lens";
import { z } from "zod";
import { signInRequired, websiteCaller } from "@/lib/server/auth/caller";
import { briefStoreFor } from "@/lib/server/brief/store";
import { errorResponse } from "@/lib/server/errors";
import { badRequest, profileErrorResponse, readJson } from "@/lib/server/profile/errors";

const bodySchema = z.object({
  source: z.enum(["manual", "import"]).default("manual"),
  facts: z
    .array(
      z.object({
        kind: z.enum(FACT_KINDS),
        text: z.string().max(LIMITS.factText),
        private: z.boolean().optional(),
        expiresAt: z.string().max(40).nullable().optional(),
      }),
    )
    .min(1)
    .max(LIMITS.facts),
});

/** The brief as the user sees it: expired facts are listed too, so they can be renewed. */
export async function GET(): Promise<Response> {
  const caller = await websiteCaller();
  if (!caller) return signInRequired();
  const store = briefStoreFor(caller.userId, caller.persisted);
  const [facts, removed] = await Promise.all([store.list(), store.list({ removed: true })]);
  // Expired ones last.
  const sorted = [...facts.filter((f) => isLive(f)), ...facts.filter((f) => !isLive(f))];
  return Response.json({ facts: sorted, removed }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request): Promise<Response> {
  const caller = await websiteCaller();
  if (!caller) return signInRequired();
  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest();
  try {
    const { added, known } = await addFacts(briefStoreFor(caller.userId, caller.persisted), parsed.data.facts, parsed.data.source);
    return Response.json({ added: added.length, known: known.length }, { status: 201 });
  } catch (e) {
    return profileErrorResponse(e) ?? errorResponse(e);
  }
}
