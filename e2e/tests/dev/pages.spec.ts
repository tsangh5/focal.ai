// Website pages in local-dev mode (the dev@localhost account, no sign-in).
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Db } from "@focal-ai/db";
import { database, expect, resetDevAccount, FLAT, pressButton, signIn, storage, test, WEB } from "../support";

let db: Db;
let devId = "";
test.beforeAll(() => {
  db = database();
});
test.afterAll(async () => db.close());
test.beforeEach(async () => {
  devId = await resetDevAccount(db);
});

/** An assistant connected over MCP with a real session for the dev account. */
async function assistant() {
  const { token } = await db.extensionSessions.issue(devId);
  const client = new Client({ name: "e2e-assistant", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${WEB}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return client;
}

test.describe("landing and header", () => {
  test("landing explains focal and starts onboarding", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The web, rendered for you.");
    await expect(page.getByRole("link", { name: "Get started" })).toHaveAttribute("href", "/onboarding");
  });

  test("header links reach every account page", async ({ page }) => {
    await page.goto("/chat");
    for (const [name, path, heading] of [
      ["Brief", "/brief", "Your brief"],
      ["Profile", "/profile", "Your taste"],
      ["Activity", "/activity", "Activity"],
      ["Settings", "/settings", "Settings"],
      ["Chat", "/chat", "Tell Iris what you like"],
    ] as const) {
      await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL(`${WEB}${path}`);
      await expect(page.getByText(heading, { exact: true }).first()).toBeVisible();
    }
  });

  test("account menu shows the account and its pages", async ({ page }) => {
    await page.goto("/chat");
    await page.getByRole("button", { name: "Account menu" }).click();
    const menu = page.getByRole("menu");
    await expect(menu).toContainText("dev@localhost");
    await expect(menu.getByRole("menuitem", { name: "Your taste" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Settings" })).toBeVisible();
  });

  test("unknown explanations and failed sign-ins get friendly pages", async ({ page }) => {
    await page.goto("/why/00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This explanation isn't available");
    await page.goto("/sign-in/failed");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign-in didn't finish");
  });

  // Known issue: pages stream their shell first (partial prerendering), so notFound() inside it still answers 200.
  test.fixme("not-found pages answer with HTTP 404", async ({ request }) => {
    expect((await request.get("/why/00000000-0000-4000-8000-000000000000")).status()).toBe(404);
  });
});

test.describe("chat", () => {
  test("controls are labelled, and a missing model is reported", async ({ page }) => {
    await page.goto("/chat");
    await expect(page.getByRole("textbox", { name: "Tell Iris what you like" })).toBeVisible();
    await page.getByRole("button", { name: "I love Fugazi" }).click();
    await expect(page.getByText("Chat isn't configured on this server yet.")).toBeVisible();
  });

  test("shows the agent's reply (model response stubbed)", async ({ page }) => {
    await page.route("**/api/chat", (route) =>
      route.fulfill({ json: { reply: "Saved Fugazi as a love.", events: [], provider: "groq" } }),
    );
    await page.goto("/chat");
    await page.getByRole("textbox", { name: "Tell Iris what you like" }).fill("I love Fugazi");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.locator('[data-role="assistant"]').filter({ hasText: "Saved Fugazi as a love." })).toBeVisible();
  });
});

test.describe("profile, activity and settings", () => {
  test("approve a rule an assistant proposed; it becomes a hard rule", async ({ page }) => {
    const mcp = await assistant();
    await mcp.callTool({ name: "propose_rule", arguments: { rule: "natural wine", tag_id: "urn:tag:cuisine:natural_wine" } });
    await mcp.close();

    await page.goto("/profile");
    const pending = page.locator('[data-section="Rules waiting for you"]');
    await expect(pending.locator('[data-kind="rule"]')).toContainText("Never Natural Wine");
    await expect(pending.locator('[data-kind="rule"]')).toContainText("added via assistant");
    await pending.getByRole("button", { name: "Approve" }).click();
    await expect(pending).toHaveCount(0);
    await expect(page.locator('[data-section="Hard rules"]')).toContainText("Never Natural Wine");
    const { entries } = await db.profile.load(devId);
    expect(entries.find((e) => e.kind === "rule")).toMatchObject({ status: "active" });
  });

  test("change strength and remove from the profile, then undo from activity", async ({ page }) => {
    await page.goto("/profile");
    await page.getByRole("combobox", { name: "How much you like Rintaro" }).selectOption("love");
    await expect(page.getByRole("combobox", { name: "How much you like Rintaro" })).toHaveValue("love");
    await page.getByRole("button", { name: "Remove Fugazi" }).click();
    await expect(page.locator('[data-entry="Fugazi"]')).toHaveCount(0);

    await page.goto("/activity");
    const removed = page.locator('[data-event="remove"]');
    await expect(removed).toContainText("Removed Fugazi");
    await expect(removed).toContainText("you");
    await removed.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator('[data-event="remove"]').getByText("Undone")).toBeVisible();
    await expect(page.locator('[data-event="undo"]').first()).toContainText("Fugazi");

    await page.goto("/profile");
    await expect(page.locator('[data-entry="Fugazi"]')).toBeVisible();
  });

  test("assistant changes are attributed in the activity feed", async ({ page }) => {
    const mcp = await assistant();
    await mcp.callTool({ name: "add_thing", arguments: { name: "Zuni Café", type: "place", strength: "like", city: "San Francisco" } });
    await mcp.close();
    await page.goto("/activity");
    await expect(page.locator('[data-event="add"]').first()).toContainText("Saved Zuni Café · like");
    await expect(page.locator('[data-event="add"]').first()).toContainText("via assistant");
  });

  test("sites to skip reach the extension straight away", async ({ ext, extPage }) => {
    await signIn(extPage);
    const settings = await ext.newPage();
    await settings.goto(`${WEB}/settings`);
    await settings.getByRole("textbox", { name: "Site to skip" }).fill("https://www.flats.example/flat");
    await settings.getByRole("button", { name: "Add", exact: true }).click();
    await expect(settings.locator('[data-host="flats.example"]')).toBeVisible();
    await expect.poll(async () => ((await storage(extPage)).settings as { skipSites?: string[] } | undefined)?.skipSites).toEqual(["flats.example"]);

    const page = await ext.newPage();
    await page.goto(FLAT);
    expect(await pressButton(extPage, FLAT)).toEqual({ ok: false, error: "BLOCKED_SITE" });
    await expect(page.locator("[data-focal]")).toHaveCount(0);

    await settings.getByRole("button", { name: "Remove flats.example" }).click();
    await expect(settings.getByText("You aren't skipping any sites.")).toBeVisible();
  });

  test("download my data", async ({ page }) => {
    await page.goto("/settings");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download my data" }).click()]);
    const data = JSON.parse(readFileSync(await download.path(), "utf8"));
    expect(data.user.email).toBe("dev@localhost");
    expect(data.profile.entries.map((e: { name: string }) => e.name).sort()).toEqual(["Fugazi", "Rintaro"]);
  });
});

test.describe("onboarding", () => {
  test("walks through the brief, sites to skip, extension and first press", async ({ page }) => {
    await page.goto("/onboarding");
    const steps = page.getByRole("navigation", { name: "Onboarding steps" });
    await expect(steps.getByRole("button", { name: "1. Your brief" })).toHaveAttribute("aria-current", "step");
    await expect(page.getByText("Add a fact", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("Sites to skip", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("Connect the extension")).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("Read this page for me")).toBeVisible();
    await page.getByRole("link", { name: "Done" }).click();
    await expect(page).toHaveURL(`${WEB}/brief`);
  });
});

test.describe("brief", () => {
  test("add, edit and delete a fact", async ({ page }) => {
    await page.goto("/brief");
    await page.getByRole("textbox", { name: "Fact" }).fill("Moving with a 28 kg dog");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const fact = page.locator("[data-fact]");
    await expect(fact).toContainText("Moving with a 28 kg dog");
    await fact.getByRole("button", { name: /^Edit/ }).click();
    await fact.getByRole("textbox", { name: "Fact" }).fill("Moving with a 30 kg dog");
    await fact.getByRole("checkbox", { name: "Private" }).check();
    await fact.getByRole("button", { name: "Save" }).click();
    await expect(fact).toContainText("Moving with a 30 kg dog");
    await expect(fact).toContainText("Private");
    await fact.getByRole("button", { name: /^Delete/ }).click();
    await expect(page.getByText("Your brief is empty")).toBeVisible();
    expect(await db.brief.list(devId, false)).toEqual([]);
  });

  test("what an assistant writes shows up, and what it removes can be put back", async ({ page }) => {
    const mcp = await assistant();
    await mcp.callTool({ name: "add_facts", arguments: { facts: [{ kind: "limit", text: "Rent up to 1,500 euros" }] } });
    const [fact] = await db.brief.list(devId, false);
    await mcp.callTool({ name: "remove_fact", arguments: { id: fact!.id } });
    await mcp.close();
    await page.goto("/brief");
    await page.getByRole("button", { name: "Put back Rent up to 1,500 euros" }).click();
    await expect(page.locator("[data-fact]")).toContainText("Rent up to 1,500 euros");
    await expect(page.locator("[data-fact]")).toContainText("From Assistant");
  });

  test("import: pick which facts to keep", async ({ page }) => {
    await page.goto("/brief");
    await page.getByRole("textbox", { name: "Memory export" }).fill("The user is moving to Lisbon in March and has asthma.");
    await page.getByRole("button", { name: "Find facts" }).click();
    await page.getByRole("checkbox", { name: /Has asthma/ }).uncheck();
    await page.getByRole("button", { name: "Keep 1 fact" }).click();
    await expect(page.locator("[data-fact]")).toContainText("Moving to Lisbon in March");
    expect((await db.brief.list(devId, false)).map((f) => f.text)).toEqual(["Moving to Lisbon in March"]);
  });
});
