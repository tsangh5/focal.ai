import { cleanText, FACT_KINDS, LIMITS, parseExpiry } from "@focal-ai/lens";
import { z } from "zod";
import { signInRequired, websiteCaller } from "@/lib/server/auth/caller";
import { briefStoreFor } from "@/lib/server/brief/store";
import { errorResponse } from "@/lib/server/errors";
import { badRequest, profileErrorResponse, readJson } from "@/lib/server/profile/errors";

const patchSchema = z.union([
  z.object({ restore: z.literal(true) }).strict(),
  z
    .object({
      kind: z.enum(FACT_KINDS),
      text: z.string().max(LIMITS.factText).transform(cleanText).pipe(z.string().min(1)),
      private: z.boolean(),
      expiresAt: z.string().max(40).nullable(),
    })
    .partial()
    .strict(),
]);

type Ctx = { params: Promise<{ id: string }> };

const missing = () => Response.json({ error: { code: "NOT_FOUND", message: "That fact is no longer in your brief." } }, { status: 404 });
const isId = (id: string) => z.uuid().safeParse(id).success;

export async function PATCH(req: Request, ctx: Ctx): Promise<Response> {
  const caller = await websiteCaller();
  if (!caller) return signInRequired();
  const { id } = await ctx.params;
  if (!isId(id)) return missing();
  const parsed = patchSchema.safeParse(await readJson(req));
  if (!parsed.success) return badRequest();
  const store = briefStoreFor(caller.userId, caller.persisted);
  const body = parsed.data;
  try {
    if ("restore" in body) return (await store.restore(id)) ? Response.json({ restored: true }) : missing();
    const fact = await store.edit(id, { ...body, ...(body.expiresAt ? { expiresAt: parseExpiry(body.expiresAt) } : {}) });
    return fact ? Response.json({ fact }) : missing();
  } catch (e) {
    return profileErrorResponse(e) ?? errorResponse(e);
  }
}

/** The user's own delete is final. */
export async function DELETE(_req: Request, ctx: Ctx): Promise<Response> {
  const caller = await websiteCaller();
  if (!caller) return signInRequired();
  const { id } = await ctx.params;
  if (!isId(id) || !(await briefStoreFor(caller.userId, caller.persisted).erase(id))) return missing();
  return new Response(null, { status: 204 });
}
