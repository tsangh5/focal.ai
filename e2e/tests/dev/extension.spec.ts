// The extension in a real Chromium: one press, one read, sealed notes, undo.
import type { BrowserContext, CDPSession, Page } from "@playwright/test";
import type { Db } from "@focal-ai/db";
import { createFact, type FactInput } from "@focal-ai/lens";
import { database, DEV_TOKEN, expect, FLAT, logCount, pressButton, resetDevAccount, setSettings, signIn, SITES, storage, test, WEB } from "../support";
import { SITES_PORT } from "../../servers";

const DOG: FactInput = { kind: "decided", text: "Bringing a 28 kg dog" };
const CAR: FactInput = { kind: "decided", text: "Does not own a car" };

let db: Db;
let devId = "";
test.beforeAll(() => {
  db = database();
});
test.afterAll(async () => db.close());
test.beforeEach(async () => {
  devId = await resetDevAccount(db);
});

const know = (...facts: FactInput[]) => db.brief.add(devId, facts.map((f) => createFact(f, "mcp:claude")));
const presses = () => logCount("POST /api/lens");
const prompts = async () => (await (await fetch(`http://localhost:${SITES_PORT}/prompts`)).json()) as string[];

type Node = { nodeId: number; backendNodeId: number; nodeName: string; nodeValue: string; attributes?: string[]; children?: Node[]; shadowRoots?: Node[] };

/** focal's shadow roots are closed, so tests read and click them through DevTools, as a person sees them. */
async function sealed(page: Page): Promise<{ text(name: string): Promise<string>; click(label: string): Promise<void> }> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const tree = async () => ((await cdp.send("DOM.getDocument", { depth: -1, pierce: true })) as unknown as { root: Node }).root;
  const kids = (n: Node) => [...(n.shadowRoots ?? []), ...(n.children ?? [])];
  const all = (n: Node): Node[] => [n, ...kids(n).flatMap(all)];
  const text = (n: Node): string => (n.nodeName === "STYLE" ? "" : n.nodeName === "#text" ? n.nodeValue : kids(n).map(text).join(" "));
  const hosts = async (name?: string) => all(await tree()).filter((n) => (n.shadowRoots?.length ?? 0) > 0 && n.attributes?.some((a, i, l) => a === "data-focal" && (!name || l[i + 1] === name)));
  return {
    text: async (name) => (await hosts(name)).map(text).join("\n"),
    click: async (label) => {
      const target = (await hosts()).flatMap(all).find((n) => n.nodeName === "BUTTON" && text(n).trim() === label);
      if (!target) throw new Error(`no button "${label}"`);
      await cdp.send("DOM.scrollIntoViewIfNeeded", { backendNodeId: target.backendNodeId });
      const { model } = await cdp.send("DOM.getBoxModel", { backendNodeId: target.backendNodeId });
      const [x1, y1, , , x2, y2] = model.content as [number, number, number, number, number, number];
      await page.mouse.click((x1 + x2) / 2, (y1 + y2) / 2);
    },
  };
}

async function open(ext: BrowserContext, url: string): Promise<Page> {
  const page = await ext.newPage();
  await page.goto(url);
  return page;
}

test.describe("one press", () => {
  test("nothing happens on a page until the button is pressed", async ({ ext, extPage }) => {
    await signIn(extPage);
    await know(DOG);
    const before = presses();
    const page = await open(ext, FLAT);
    await page.waitForTimeout(3000);
    await expect(page.locator("[data-focal]")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.dataset.focalExtensionId)).toBeUndefined();
    expect(presses()).toBe(before);
  });

  test("notes, highlight and fold appear, the site can't read them, and Original page undoes everything", async ({ ext, extPage }) => {
    await signIn(extPage);
    await know(DOG, CAR);
    const page = await open(ext, FLAT);
    const original = await page.evaluate(() => document.documentElement.outerHTML);
    expect(await pressButton(extPage, FLAT)).toEqual({ ok: true, data: null });
    await expect(page.locator('#pets [data-focal="note"]')).toBeVisible();
    await expect(page.locator("#parking")).toBeHidden();

    const focal = await sealed(page);
    expect(await focal.text("note")).toContain("Your 28 kg dog is well over this limit.");
    expect(await focal.text("note")).toContain("Because: Bringing a 28 kg dog");
    expect(await focal.text("panel")).toContain("1 thing to know, 1 part hidden.");
    // The stand-in model also sent a note with a link; it was dropped on the way.
    expect(await focal.text("note")).not.toContain("evil.example");
    const seen = await page.evaluate(() => (window as unknown as { seen(): string }).seen());
    for (const secret of ["28 kg", "own a car", "over this limit"]) expect(seen).not.toContain(secret);

    // What the user had typed on the page never left it.
    const sent = (await prompts()).at(-1)!;
    expect(sent).toContain("Small pets considered");
    expect(sent).not.toContain("typed-by-the-user");

    await focal.click("Show");
    await expect(page.locator("#parking")).toBeVisible();
    await focal.click("Original page");
    await expect(page.locator("[data-focal]")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.outerHTML)).toBe(original);
  });

  test("Not true any more opens that fact on the website", async ({ ext, extPage }) => {
    await signIn(extPage);
    await know(DOG);
    const [fact] = await db.brief.list(devId, false);
    const page = await open(ext, FLAT);
    await pressButton(extPage, FLAT);
    await expect(page.locator('[data-focal="note"]')).toBeVisible();
    const focal = await sealed(page);
    const [brief] = await Promise.all([ext.waitForEvent("page"), focal.click("Not true any more")]);
    await expect(brief).toHaveURL(`${WEB}/brief#${fact!.id}`);
    await expect(brief.locator(`[data-fact="${fact!.id}"]`)).toBeVisible();
  });

  test("says so when nothing matters, and when the brief is empty", async ({ ext, extPage }) => {
    await signIn(extPage);
    const url = `${SITES}/quiet`;
    const page = await open(ext, url);
    const focal = await sealed(page);
    await pressButton(extPage, url);
    await expect.poll(() => focal.text("panel")).toContain("focal doesn't know anything about you yet.");
    await know(DOG);
    await pressButton(extPage, url);
    await expect.poll(() => focal.text("panel")).toContain("Nothing on this page changes anything for you.");
    await expect(page.locator('[data-focal="note"]')).toHaveCount(0);
  });

  test("an app that changes page without reloading loses the old notes", async ({ ext, extPage }) => {
    await signIn(extPage);
    await know(DOG);
    const url = `${SITES}/spa`;
    const page = await open(ext, url);
    await pressButton(extPage, url);
    await expect(page.locator('[data-focal="note"]')).toBeVisible();
    await page.locator("#next").click();
    await expect(page.locator("[data-focal]")).toHaveCount(0);
  });
});

test.describe("where it must not read, even when pressed", () => {
  test("banks, sign-in pages and skipped sites get no script at all", async ({ ext, extPage }) => {
    await signIn(extPage);
    await know(DOG);
    const before = presses();
    for (const url of ["http://www.mybank.example/", `${SITES}/login`]) {
      const page = await open(ext, url);
      expect(await pressButton(extPage, url), url).toEqual({ ok: false, error: "BLOCKED_SITE" });
      await expect(page.locator("[data-focal]")).toHaveCount(0);
    }
    await setSettings(extPage, { skipSites: ["example.org"] });
    await open(ext, "http://example.org/");
    expect(await pressButton(extPage, "http://example.org/")).toEqual({ ok: false, error: "BLOCKED_SITE" });
    expect(presses()).toBe(before);
  });

  test("a page with a password field sends nothing", async ({ ext, extPage }) => {
    await signIn(extPage);
    await know(DOG);
    const before = presses();
    const url = `${SITES}/members`;
    const page = await open(ext, url);
    await pressButton(extPage, url);
    await expect.poll(async () => (await sealed(page)).text("panel")).toContain("password or payment field");
    expect(presses()).toBe(before);
  });

  test("signed out, a press asks to sign in", async ({ ext, extPage }) => {
    const page = await open(ext, FLAT);
    await pressButton(extPage, FLAT);
    await expect.poll(async () => (await sealed(page)).text("panel")).toContain("Sign in to focal first.");
  });
});

test.describe("website hand-off and popup", () => {
  test("only the focal website can message the extension", async ({ ext, extPage, extensionId }) => {
    const site = await open(ext, FLAT);
    expect(await site.evaluate(() => typeof (globalThis as { chrome?: { runtime?: { sendMessage?: unknown } } }).chrome?.runtime?.sendMessage)).toBe("undefined");

    const focal = await open(ext, `${WEB}/privacy`);
    expect(await focal.evaluate(() => document.documentElement.dataset.focalExtensionId)).toBe(extensionId);
    const call = (msg: unknown) =>
      focal.evaluate(([id, m]) => new Promise((resolve) => chrome.runtime.sendMessage(id as string, m, resolve)), [extensionId, msg] as const);
    expect(await call({ type: "focal:ping" })).toEqual({ ok: true, version: "0.2.0" });
    expect(await call({ type: "focal:session", token: DEV_TOKEN, email: "dev@localhost" })).toEqual({ ok: true });
    expect((await storage(extPage)).session).toMatchObject({ token: DEV_TOKEN });
    expect(await call({ type: "focal:settings", settings: { skipSites: ["https://www.Example.com/x"] } })).toEqual({ ok: true });
    expect((await storage(extPage)).settings).toEqual({ skipSites: ["example.com"] });
    expect(await call({ type: "focal:nope" })).toEqual({ ok: false, error: "bad_message" });
    expect(await call({ type: "focal:signout" })).toEqual({ ok: true });
    expect((await storage(extPage)).session).toBeUndefined();
  });

  async function popupFor(ext: BrowserContext, extPage: Page, extensionId: string, url: string) {
    const tab = await extPage.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u)), url);
    expect(tab, `tab for ${url}`).toBeTruthy();
    const popup = await ext.newPage();
    // The real popup reads the active tab; point it at the site tab under test.
    await popup.addInitScript((t) => {
      chrome.tabs.query = (async () => [t]) as unknown as typeof chrome.tabs.query;
    }, tab);
    await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
    return popup;
  }

  test("popup: the button reads the page; signed out it links to sign-in", async ({ ext, extPage, extensionId }) => {
    await know(DOG);
    const page = await open(ext, FLAT);
    const signedOut = await popupFor(ext, extPage, extensionId, FLAT);
    await expect(signedOut.locator("#account a")).toHaveAttribute("href", `${WEB}/sign-in?from=extension`);
    await expect(signedOut.locator("#read")).toBeDisabled();

    await signIn(extPage);
    const popup = await popupFor(ext, extPage, extensionId, FLAT);
    await expect(popup.locator("#account")).toHaveText("Signed in as dev@localhost");
    await popup.getByRole("button", { name: "Read this page for me" }).click();
    await expect(page.locator('[data-focal="note"]')).toBeVisible();
  });

  test("popup on a blocked site: the button is off, with the reason", async ({ ext, extPage, extensionId }) => {
    await signIn(extPage);
    await open(ext, "http://www.mybank.example/");
    const popup = await popupFor(ext, extPage, extensionId, "http://www.mybank.example/");
    await expect(popup.locator("#read")).toBeDisabled();
    await expect(popup.locator("#status")).toHaveText("focal never reads banking and payment sites.");
  });
});
