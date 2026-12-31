import type { ExtensionMessage, ExternalMessage, LensResponse, Reply } from "./api";
import { FOCAL_HOSTS, FOCAL_ORIGIN, isTrustedOrigin } from "./config";
import { blockedReason } from "./guards/eligibility";
import { parseSettings } from "./settings";
import { getOwnKey, getSession, getSettings, setSession, setSettings } from "./storage";

const FETCH_TIMEOUT_MS = 15_000;
/** Reading a long page takes the model a while. */
const LENS_TIMEOUT_MS = 110_000;

async function call<T>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = FETCH_TIMEOUT_MS): Promise<Reply<T>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "UNAUTHORIZED" };
  const key = method === "POST" ? await getOwnKey() : "";
  try {
    const res = await fetch(`${FOCAL_ORIGIN}${path}`, {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${session.token}`, ...(key ? { "x-focal-anthropic-key": key } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401) await setSession(null);
    if (!res.ok) {
      const { error } = ((await res.json().catch(() => null)) ?? {}) as { error?: { code?: string; message?: string } };
      return { ok: false, error: error?.code ?? `HTTP_${res.status}`, ...(error?.message ? { message: error.message } : {}) };
    }
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, error: "NETWORK" };
  }
}

/** Skipped sites are edited on the website; pick up changes without holding up a press. */
async function refreshSettings(): Promise<void> {
  const res = await call<{ skipSites: string[] }>("GET", "/api/settings");
  if (res.ok) await setSettings(parseSettings(res.data));
}

/**
 * Tabs whose user has just pressed the button. A page script is only answered
 * once per press, so nothing in a page can ask for the brief on its own.
 */
const pressed = new Set<number>();

/**
 * One press. Chrome grants access to this one tab because the user opened the
 * menu or used the shortcut on it; focal holds no standing access to any site.
 */
async function readPage(tabId: number): Promise<Reply<null>> {
  const tab = await chrome.tabs.get(tabId);
  const settings = await getSettings();
  if (!tab.url || blockedReason(tab.url, settings, FOCAL_HOSTS)) return { ok: false, error: "BLOCKED_SITE" };
  void refreshSettings();
  pressed.add(tabId);
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["lens.js"] });
    return { ok: true, data: null };
  } catch {
    pressed.delete(tabId);
    return { ok: false, error: "CANNOT_READ" };
  }
}

chrome.runtime.onMessage.addListener((msg: ExtensionMessage, sender, sendResponse) => {
  switch (msg.type) {
    case "read-page":
      // Only the popup, never a page script, can start a read.
      if (sender.tab && !sender.url?.startsWith(chrome.runtime.getURL(""))) return false;
      void readPage(msg.tabId).then(sendResponse);
      return true;
    case "lens": {
      const tabId = sender.tab?.id;
      if (tabId === undefined || sender.frameId !== 0 || !pressed.delete(tabId)) {
        sendResponse({ ok: false, error: "NOT_ASKED" } satisfies Reply<LensResponse>);
        return false;
      }
      void call<LensResponse>("POST", "/api/lens", msg.page, LENS_TIMEOUT_MS).then(sendResponse);
      return true;
    }
    case "open-fact":
      void chrome.tabs.create({ url: `${FOCAL_ORIGIN}/brief#${encodeURIComponent(msg.id)}` });
      return false;
    case "open-focal":
      void chrome.tabs.create({ url: `${FOCAL_ORIGIN}/${msg.to === "sign-in" ? "sign-in?from=extension" : "brief"}` });
      return false;
    default:
      return false;
  }
});

chrome.commands?.onCommand.addListener((command, tab) => {
  if (command === "read-page" && tab?.id !== undefined) void readPage(tab.id);
});

chrome.runtime.onMessageExternal.addListener((msg: ExternalMessage, sender, sendResponse) => {
  if (!isTrustedOrigin(sender.origin)) {
    sendResponse({ ok: false, error: "forbidden_origin" });
    return false;
  }
  switch (msg?.type) {
    case "focal:session":
      if (typeof msg.token !== "string" || !msg.token) break;
      void setSession({ token: msg.token, email: msg.email, savedAt: new Date().toISOString() })
        .then(refreshSettings)
        .then(() => sendResponse({ ok: true }));
      return true;
    case "focal:signout":
      void setSession(null).then(() => sendResponse({ ok: true }));
      return true;
    case "focal:settings":
      void setSettings(parseSettings(msg.settings)).then(() => sendResponse({ ok: true }));
      return true;
    case "focal:ping":
      sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
      return false;
  }
  sendResponse({ ok: false, error: "bad_message" });
  return false;
});
