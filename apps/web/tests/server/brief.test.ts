import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Fact } from "@focal-ai/lens";
import { briefStoreFor, clearMemoryBrief } from "@/lib/server/brief/store";
import { __setDbForTests } from "@/lib/server/db";
import { __resetRateLimitForTests } from "@/lib/server/rateLimit";

vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), connection: async () => {} }));

const model = vi.hoisted(() => ({ runLens: vi.fn(), factsFromMemory: vi.fn() }));
vi.mock("@focal-ai/lens/model", async (importOriginal) => ({ ...(await importOriginal<typeof import("@focal-ai/lens/model")>()), ...model }));

process.env.QLOO_MOCK = "1";
process.env.FOCAL_DEV_SESSION = "1";

type Handler = (req: Request, ctx?: { params: Promise<{ id: string }> }) => Promise<Response>;
type Routes = Record<"GET" | "POST" | "PATCH" | "DELETE", Handler>;
let brief: Routes, one: Routes, importer: Routes, lens: Routes, account: Routes;

beforeAll(async () => {
  __setDbForTests(null);
  brief = (await import("@/app/api/brief/route")) as unknown as Routes;
  one = (await import("@/app/api/brief/[id]/route")) as unknown as Routes;
  importer = (await import("@/app/api/brief/import/route")) as unknown as Routes;
  lens = (await import("@/app/api/lens/route")) as unknown as Routes;
  account = (await import("@/app/api/account/route")) as unknown as Routes;
});
beforeEach(() => {
  __resetRateLimitForTests();
  clearMemoryBrief("dev");
  model.runLens.mockReset().mockResolvedValue({ moves: [], dropped: [] });
  model.factsFromMemory.mockReset().mockResolvedValue([{ kind: "limit", text: "Budget is $900", private: false }]);
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-project");
});
afterEach(() => vi.unstubAllEnvs());

const req = (body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/x", { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const read = async () => (await (await brief.GET(req())).json()) as { facts: Fact[]; removed: Fact[] };
const add = (text: string, extra = {}) => brief.POST(req({ facts: [{ kind: "limit", text, ...extra }] }));

describe("brief routes", () => {
  it("adds, edits, restores and erases facts", async () => {
    expect((await add("Budget is $900")).status).toBe(201);
    expect(await (await add("budget is $900.")).json()).toEqual({ added: 0, known: 1 });
    const [fact] = (await read()).facts;
    expect((await one.PATCH(req({ text: "Budget is $1,000", private: true, expiresAt: "2099-01-31" }), at(fact!.id))).status).toBe(200);
    expect((await read()).facts[0]).toMatchObject({ text: "Budget is $1,000", private: true, expiresAt: "2099-01-31T23:59:59.999Z" });

    await briefStoreFor("dev", false).remove(fact!.id);
    expect((await read()).removed).toHaveLength(1);
    expect((await one.PATCH(req({ restore: true }), at(fact!.id))).status).toBe(200);
    expect((await read()).facts).toHaveLength(1);
    expect((await one.DELETE(req(), at(fact!.id))).status).toBe(204);
    expect(await read()).toEqual({ facts: [], removed: [] });
    expect((await one.DELETE(req(), at(fact!.id))).status).toBe(404);
  });

  it("rejects bad input", async () => {
    expect((await brief.POST(req({ facts: [{ kind: "secret", text: "x" }] }))).status).toBe(400);
    expect((await add("x", { expiresAt: "soon" })).status).toBe(400);
    expect((await one.PATCH(req({ restore: true }), at("not-an-id"))).status).toBe(404);
  });

  it("proposes facts from a memory export without saving them", async () => {
    const res = await importer.POST(req({ text: "The user has $900 for a laptop" }));
    expect(await res.json()).toEqual({ facts: [{ kind: "limit", text: "Budget is $900", private: false }] });
    expect((await read()).facts).toEqual([]);
  });

  it("is part of the account export and deletion", async () => {
    await add("Budget is $900");
    expect(JSON.stringify(await (await account.GET(req())).json())).toContain("Budget is $900");
    await account.DELETE(req());
    expect((await read()).facts).toEqual([]);
  });
});

describe("POST /api/lens", () => {
  const auth = { authorization: "Bearer dev-token" };
  const page = { host: "shop.example", title: "Laptops", passages: [{ id: "p0", kind: "x", text: "Costs $1,100" }] };

  it("needs a session", async () => {
    expect((await lens.POST(req(page))).status).toBe(401);
    expect(model.runLens).not.toHaveBeenCalled();
  });

  it("returns moves with only the facts they cite", async () => {
    await add("Budget is $900");
    await add("Allergic to peanuts", { private: true });
    const cited = (await read()).facts.find((f) => f.text.startsWith("Budget"))!;
    const move = { type: "note", passage: "p0", fact: cited.id, text: "This is $200 over your budget." };
    model.runLens.mockResolvedValue({ moves: [move], dropped: [] });
    const res = await lens.POST(req(page, auth));
    expect(await res.json()).toEqual({ status: "found", moves: [move], facts: [{ id: cited.id, text: "Budget is $900" }] });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("asks no model when the brief is empty or everything in it ran out", async () => {
    expect(await (await lens.POST(req(page, auth))).json()).toMatchObject({ status: "empty_brief" });
    await add("Trip to Lisbon", { expiresAt: "2020-01-01" });
    expect(await (await lens.POST(req(page, auth))).json()).toMatchObject({ status: "empty_brief" });
    expect(model.runLens).not.toHaveBeenCalled();
  });

  it.each(["www.chase.com", "mail.google.com", "www.nhs.uk", "accounts.google.com", "localhost"])("refuses %s even if the extension didn't", async (host) => {
    await add("Budget is $900");
    expect((await lens.POST(req({ ...page, host }, auth))).status).toBe(403);
    expect(model.runLens).not.toHaveBeenCalled();
  });

  it("rejects pages over the limits", async () => {
    const passages = Array.from({ length: 401 }, (_, i) => ({ id: `p${i}`, kind: "x", text: "a" }));
    expect((await lens.POST(req({ ...page, passages }, auth))).status).toBe(400);
    expect((await lens.POST(req({ ...page, passages: [...page.passages, ...page.passages] }, auth))).status).toBe(400);
  });

  it("uses the caller's own key when given, and says so when there is none", async () => {
    await add("Budget is $900");
    await lens.POST(req(page, { ...auth, "x-focal-anthropic-key": "sk-ant-mine-0123456789" }));
    expect(model.runLens.mock.calls[0]![2]).toMatchObject({ apiKey: "sk-ant-mine-0123456789", ownKey: true });
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect((await lens.POST(req(page, auth))).status).toBe(503);
  });

  it("never logs page text, even when the model fails", async () => {
    await add("Budget is $900");
    const { LensError } = await import("@focal-ai/lens/model");
    const logs = (["log", "warn", "error", "info"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    model.runLens.mockRejectedValueOnce(new LensError("UNAVAILABLE", "the model gave no usable answer"));
    expect((await lens.POST(req(page, auth))).status).toBe(502);
    model.runLens.mockRejectedValueOnce(new Error("boom"));
    expect((await lens.POST(req(page, auth))).status).toBe(500);
    expect(JSON.stringify(logs.map((l) => l.mock.calls))).not.toContain("Costs $1,100");
  });
});
