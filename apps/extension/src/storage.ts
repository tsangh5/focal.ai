import { DEFAULT_SETTINGS, parseSettings, type Settings } from "./settings";

export interface Session {
  token: string;
  email?: string;
  savedAt: string;
}

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get("settings");
  return settings ? parseSettings(settings) : DEFAULT_SETTINGS;
}

export async function setSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ settings });
}

export async function getSession(): Promise<Session | null> {
  const { session } = await chrome.storage.local.get("session");
  return session && typeof (session as Session).token === "string" ? (session as Session) : null;
}

export async function setSession(session: Session | null): Promise<void> {
  if (session) await chrome.storage.local.set({ session });
  else await chrome.storage.local.remove("session");
}

/**
 * The user's own Anthropic key, kept in this browser only. It is attached to
 * the request that needs it and never stored on focal's servers.
 */
export async function getOwnKey(): Promise<string> {
  const { anthropicKey } = await chrome.storage.local.get("anthropicKey");
  return typeof anthropicKey === "string" ? anthropicKey : "";
}

export async function setOwnKey(key: string): Promise<void> {
  if (key) await chrome.storage.local.set({ anthropicKey: key });
  else await chrome.storage.local.remove("anthropicKey");
}
