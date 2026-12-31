import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect as baseExpect, chromium, type BrowserContext, type Page } from "@playwright/test";
import { openDb, type Db } from "@focal-ai/db";
import { DATABASE_URL, EXT_DIR, EXTENSION_ID, SITES_PORT, WEB_PORT } from "../servers";

export const WEB = `http://localhost:${WEB_PORT}`;
export const SITES = "http://www.flats.example";
/** A flat to rent, with details a reader could miss. */
export const FLAT = `${SITES}/flat`;
/** Any token that isn't an fx_ session is the dev@localhost account in dev mode. */
export const DEV_TOKEN = "dev-token";

/** Fixture hostnames, served by sites/server.mjs. */
const HOSTS = ["www.flats.example", "example.org", "www.mybank.example"];

/** Count request lines in the Next dev log, e.g. "POST /api/page/identify". */
export function logCount(pattern: string): number {
  const log = process.env.WEB_LOG;
  if (!log || !existsSync(log)) return 0;
  return readFileSync(log, "utf8").split("\n").filter((l) => l.includes(pattern)).length;
}

export function database(): Db {
  return openDb(DATABASE_URL, { max: 2 });
}

type Fixtures = { ext: BrowserContext; extPage: Page; extensionId: string };

/** A Chromium with the unpacked extension loaded and the fixture sites mapped to localhost. */
export const test = base.extend<Fixtures>({
  ext: async ({}, use, testInfo) => {
    const context = await chromium.launchPersistentContext(join(testInfo.outputDir, "profile"), {
      channel: "chromium",
      headless: true,
      args: [
        "--no-proxy-server",
        `--disable-extensions-except=${EXT_DIR}`,
        `--load-extension=${EXT_DIR}`,
        `--host-resolver-rules=${HOSTS.map((h) => `MAP ${h} 127.0.0.1:${SITES_PORT}`).join(", ")}`,
      ],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({}, use) => {
    await use(EXTENSION_ID);
  },
  // An extension page has the worker's chrome.* APIs and, unlike the worker, doesn't restart under us.
  extPage: async ({ ext, extensionId }, use) => {
    const page = await ext.newPage();
    await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);
    await use(page);
    await page.close().catch(() => {});
  },
});

export const expect = baseExpect;

export async function signIn(extPage: Page, token = DEV_TOKEN, email = "dev@localhost"): Promise<void> {
  await extPage.evaluate(
    ([t, e]) => chrome.storage.local.set({ session: { token: t, email: e, savedAt: new Date().toISOString() } }),
    [token, email],
  );
}

export async function setSettings(extPage: Page, settings: Record<string, unknown>): Promise<void> {
  await extPage.evaluate((s) => chrome.storage.local.set({ settings: s }), settings);
}

/**
 * One press on a tab, sent the way the popup sends it. A test can't click the
 * toolbar, so the test build is granted its fixture sites instead of activeTab.
 */
export async function pressButton(extPage: Page, url: string): Promise<{ ok: boolean; error?: string }> {
  return extPage.evaluate(async (u) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u));
    if (!tab) throw new Error(`no tab at ${u}`);
    return chrome.runtime.sendMessage({ type: "read-page", tabId: tab.id });
  }, url);
}

export async function storage(extPage: Page): Promise<Record<string, unknown>> {
  return extPage.evaluate(() => chrome.storage.local.get(null));
}

/** The demo profile the dev account starts with (mock Qloo ids): loves Fugazi, likes Rintaro. */
const DEV_ENTRIES = [
  { id: "dev-fugazi", kind: "thing", qlooId: "7F2A9C05-4E81-4D3B-9A6F-B2C7E013D948", name: "Fugazi", type: "urn:entity:artist", strength: "love", source: "manual", createdAt: "2026-10-20T00:00:00.000Z" },
  { id: "dev-rintaro", kind: "thing", qlooId: "3A8F2C41-7B6D-4E92-8A55-1F0C9D2E6A01", name: "Rintaro", type: "urn:entity:place", strength: "like", source: "manual", createdAt: "2026-10-20T00:00:00.000Z" },
];

/**
 * Puts dev@localhost back to the demo profile with no activity or site
 * settings, and an empty brief, so each test starts from the same place. Returns the account id.
 */
export async function resetDevAccount(db: Db): Promise<string> {
  const user = await db.users.upsert("dev@localhost", { workos: "dev" });
  await db.sql`DELETE FROM activity_events WHERE user_id = ${user.id}`;
  await db.sql`DELETE FROM profile_entries WHERE user_id = ${user.id}`;
  await db.sql`DELETE FROM usage_counters WHERE user_id = ${user.id}`;
  await db.sql`DELETE FROM brief_facts WHERE user_id = ${user.id}`;
  await db.sql`DELETE FROM site_settings WHERE user_id = ${user.id}`;
  for (const entry of DEV_ENTRIES) {
    await db.profile.commit(user.id, { id: crypto.randomUUID(), actor: "system", action: "add", entryId: entry.id, after: entry as never, at: new Date().toISOString() });
  }
  await db.sql`DELETE FROM activity_events WHERE user_id = ${user.id}`;
  return user.id;
}

export { WEB_PORT };
