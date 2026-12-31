/** Settings cached in chrome.storage so the blocked-site check never needs the network. */
export interface Settings {
  /** Hosts the user never wants read, on top of the built-in list. */
  skipSites: string[];
}

export const DEFAULT_SETTINGS: Settings = { skipSites: [] };

/** Lower-cases a host or URL-ish string and drops `www.`, port and path. */
export function normalizeHost(input: string): string {
  let s = input.trim().toLowerCase();
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  s = s.split(/[/?#]/)[0] ?? "";
  s = s.replace(/:\d+$/, "").replace(/\.$/, "");
  return s.replace(/^www\./, "");
}

/** True when `host` equals `site` or is a subdomain of it. */
export function hostMatches(host: string, site: string): boolean {
  const h = normalizeHost(host);
  const s = normalizeHost(site);
  if (!s) return false;
  return h === s || h.endsWith(`.${s}`);
}

export function parseSettings(raw: unknown): Settings {
  const list = raw && typeof raw === "object" ? (raw as Record<string, unknown>).skipSites : undefined;
  if (!Array.isArray(list)) return DEFAULT_SETTINGS;
  return { skipSites: [...new Set(list.filter((x): x is string => typeof x === "string").map(normalizeHost).filter(Boolean))] };
}
