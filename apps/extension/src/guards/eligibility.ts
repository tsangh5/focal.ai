import { matchNeverRun, type NeverRunCategory } from "@focal-ai/core/neverRun";
import { hostMatches, type Settings } from "../settings";

export type BlockedReason = { kind: "scheme" } | { kind: "never-run"; category: NeverRunCategory } | { kind: "skipped"; site: string };

/**
 * Whether focal may read this URL when asked to. Checked before any script
 * enters the page; the page script then checks for password and payment fields.
 */
export function blockedReason(href: string, settings: Settings, focalHosts?: string[]): BlockedReason | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { kind: "scheme" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { kind: "scheme" };
  const category = matchNeverRun(url, focalHosts);
  if (category) return { kind: "never-run", category };
  const site = settings.skipSites.find((s) => hostMatches(url.hostname, s));
  return site ? { kind: "skipped", site } : null;
}
