import { LensError, type ModelOptions } from "@focal-ai/lens/model";
import { callerKey } from "../quota";

export const OWN_KEY_HEADER = "x-focal-anthropic-key";

/** The caller's own Anthropic key wins; else the project's. Null when there is neither. */
export function lensOptions(req: Request): (ModelOptions & { ownKey: boolean }) | null {
  const own = callerKey(req, OWN_KEY_HEADER);
  const apiKey = own ?? process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return null;
  const model = process.env.FOCAL_LENS_MODEL?.trim();
  return { apiKey, ...(model ? { model } : {}), ownKey: own !== undefined };
}

export function lensNotConfigured(): Response {
  return Response.json({ error: { code: "NOT_CONFIGURED", message: "focal has no Anthropic key. Add your own in the extension's menu." } }, { status: 503 });
}

const STATUS: Record<LensError["code"], number> = { AUTH: 502, RATE_LIMIT: 429, REFUSED: 422, UNAVAILABLE: 502 };

export function lensErrorResponse(e: unknown): Response | undefined {
  if (!(e instanceof LensError)) return undefined;
  return Response.json({ error: { code: e.code, message: e.message } }, { status: STATUS[e.code] });
}
