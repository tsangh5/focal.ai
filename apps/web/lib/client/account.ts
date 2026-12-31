import type { Fact, FactInput } from "@focal-ai/lens";
import type { ActivityEvent, ProfileEntry, Strength } from "@focal-ai/core";

export interface ActivityItem extends ActivityEvent {
  undoneBy: string | null;
}

export interface SiteLists {
  /** Hosts focal is enabled on. Ranking is opt-in, so this is the allowlist. */
  siteOn: string[];
  skipSites: string[];
  siteOff: string[];
}

export class AccountApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new AccountApiError(res.status, body?.error?.message ?? `Request failed (${res.status})`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const getProfile = () => call<{ entries: ProfileEntry[] }>("/api/profile");
export const setStrength = (id: string, strength: Strength) =>
  call(`/api/profile/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ strength }) });
export const approveRule = (id: string) =>
  call(`/api/profile/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ approve: true }) });
export const removeEntry = (id: string) => call(`/api/profile/${encodeURIComponent(id)}`, { method: "DELETE" });

export interface Brief {
  facts: Fact[];
  /** Set aside by an agent; the user can restore or erase them. */
  removed: Fact[];
}
export type FactPatch = Partial<Pick<Fact, "kind" | "text" | "private" | "expiresAt">>;
export const getBrief = () => call<Brief>("/api/brief");
export const addFacts = (facts: FactInput[], source: "manual" | "import" = "manual") => call<{ added: number; known: number }>("/api/brief", { method: "POST", body: JSON.stringify({ facts, source }) });
export const editFact = (id: string, patch: FactPatch) => call(`/api/brief/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
export const restoreFact = (id: string) => call(`/api/brief/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ restore: true }) });
export const eraseFact = (id: string) => call<void>(`/api/brief/${encodeURIComponent(id)}`, { method: "DELETE" });
export const readMemoryExport = (text: string) => call<{ facts: FactInput[] }>("/api/brief/import", { method: "POST", body: JSON.stringify({ text }) });

export const getActivity = () => call<{ events: ActivityItem[] }>("/api/activity");
export const undoActivity = (id: string) => call(`/api/activity/${encodeURIComponent(id)}/undo`, { method: "POST" });

export const getSites = () => call<SiteLists>("/api/settings");
export const saveSites = (next: Partial<SiteLists>) => call<SiteLists>("/api/settings", { method: "PUT", body: JSON.stringify(next) });

export const deleteAccount = () => call<void>("/api/account", { method: "DELETE" });
