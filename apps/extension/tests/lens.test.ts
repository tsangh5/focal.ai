import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";
import type { Move } from "@focal-ai/lens";
import { extract, rangeOf } from "../src/lens/extract";
import { render } from "../src/lens/render";

let dom: JSDOM;
let roots: Map<Element, ShadowRoot>;

function page(html: string): Document {
  dom = new JSDOM(`<!doctype html><title>t</title><body>${html}</body>`, { pretendToBeVisual: true });
  const w = dom.window;
  // jsdom lays nothing out.
  w.Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  // Closed roots can't be reached from outside, so tests keep the ones focal makes.
  roots = new Map();
  const attach = w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow = function (init) {
    expect(init.mode).toBe("closed");
    const root = attach.call(this, init);
    roots.set(this, root);
    return root;
  };
  return w.document;
}
const texts = (doc: Document) => extract(doc).passages.map((p) => `${p.kind}:${p.text}`);
const press = (host: Element, label: string) => {
  const b = [...roots.get(host)!.querySelectorAll("button")].find((x) => x.textContent === label)!;
  b.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
};

describe("extract", () => {
  it("reads headings, text, rows and list items in order", () => {
    const doc = page(`<main><h1>Plans</h1><p>Pick   <b>one</b>
      today.</p><table><tr><th>Name</th><th>Price</th></tr><tr><td>Pro</td><td>$20</td></tr></table><ul><li>First</li><li>Second <a href="#">link</a></li></ul>
      <p>${"long enough ".repeat(40)}</p></main>`);
    expect(texts(doc).slice(0, 6)).toEqual(["h:Plans", "x:Pick one today.", "t:Name Price", "t:Pro $20", "li:First", "li:Second link"]);
  });

  it("never reads navigation, fields, editable text, hidden text or its own notes", () => {
    const doc = page(`<nav><p>Menu</p></nav><p>Seen</p><form><p>Label</p><input value="typed-secret"><textarea>typed-secret</textarea></form>
      <div contenteditable="true"><p>draft-secret</p></div><div role="textbox">draft-secret</div><p hidden>planted</p><p style="display:none">planted</p>
      <div data-focal="note">ours</div><script>code</script><footer><p>Legal</p></footer>`);
    expect(texts(doc)).toEqual(["x:Seen", "x:Label"]);
  });

  it("keeps an item's own text apart from the blocks inside it", () => {
    const doc = page(`<ul><li>Outer text<ul><li>Inner</li></ul></li></ul>`);
    const { passages } = extract(doc);
    expect(passages.map((p) => [p.text, p.whole])).toEqual([
      ["Outer text", false],
      ["Inner", true],
    ]);
  });

  it("says when a page is longer than one read covers", () => {
    const doc = page(Array.from({ length: 450 }, (_, i) => `<p>Item ${i}</p>`).join(""));
    const { passages, truncated } = extract(doc);
    expect(passages).toHaveLength(400);
    expect(truncated).toBe(true);
  });

  it("finds exact words again across tags and whitespace", () => {
    const doc = page(`<p>Refunds   within <b>14\n days</b> only.</p>`);
    const [p] = extract(doc).passages;
    expect(rangeOf(p!, "within 14 days")?.toString().replace(/\s+/g, " ")).toBe("within 14 days");
    expect(rangeOf(p!, "nowhere")).toBeNull();
  });
});

describe("render", () => {
  const facts = new Map([["f1", "Budget is $900"]]);
  const html = `<main><h1>Laptops</h1><p id="a">Costs $1,100.</p><ul><li id="b">One</li><li id="c">Two</li></ul><table><tbody><tr id="d"><td>Row</td><td>Cell</td></tr></tbody></table></main>`;
  const moves: Move[] = [
    { type: "mark", passage: "p1", quote: "$1,100", fact: "f1", text: "This is $200 over your budget." },
    { type: "fold", from: "p2", through: "p3", fact: "f1", text: "Models you ruled out" },
    { type: "note", passage: "p4", fact: "f1", text: "Within your budget." },
  ];

  it("adds sealed notes and folds, and undo puts the page back exactly", () => {
    const doc = page(html);
    const before = doc.documentElement.outerHTML;
    const shown = render(doc, extract(doc).passages, moves, facts, { onFact: () => {} });
    expect(shown.callouts).toHaveLength(2);
    expect(shown.folded).toBe(2);
    expect(doc.getElementById("b")!.style.display).toBe("none");
    // The page can see that something was added, but not a word of it.
    for (const secret of ["Budget", "over your budget", "ruled out"]) expect(doc.documentElement.outerHTML).not.toContain(secret);
    for (const host of doc.querySelectorAll("[data-focal]")) expect(host.shadowRoot).toBeNull();
    expect(roots.get(shown.callouts[0]!)!.textContent).toContain("Because: Budget is $900");
    // Lists and tables stay valid, so the site's layout holds.
    expect([...doc.querySelector("ul")!.children].every((c) => c.tagName === "LI")).toBe(true);
    expect(doc.querySelector("#d td [data-focal=note]")).not.toBeNull();
    shown.undo();
    expect(doc.documentElement.outerHTML).toBe(before);
  });

  it("keeps a page's own inline display through a fold", () => {
    const doc = page(`<p id="a" style="display: flex">One two</p>`);
    const shown = render(doc, extract(doc).passages, [{ type: "fold", from: "p0", through: "p0", fact: "f1", text: "x" }], facts, { onFact: () => {} });
    expect(doc.getElementById("a")!.style.display).toBe("none");
    shown.undo();
    expect(doc.getElementById("a")!.style.display).toBe("flex");
  });

  it("puts a note after a link rather than inside it, and ignores clicks scripts make up", () => {
    const doc = page(`<a href="#x"><p>Costs $1,100.</p></a>`);
    const onFact = vi.fn();
    const shown = render(doc, extract(doc).passages, [{ type: "note", passage: "p0", fact: "f1", text: "Over budget." }], facts, { onFact });
    expect(shown.callouts[0]!.closest("a")).toBeNull();
    press(shown.callouts[0]!, "Not true any more");
    expect(onFact).not.toHaveBeenCalled();
  });

  it("writes model text as text, never markup", () => {
    const doc = page(`<p>Hello there</p>`);
    const shown = render(doc, extract(doc).passages, [{ type: "note", passage: "p0", fact: "f1", text: "<img src=x onerror=alert(1)>" }], facts, { onFact: () => {} });
    expect(roots.get(shown.callouts[0]!)!.querySelector("img")).toBeNull();
  });
});

describe("background", () => {
  type Listener = (msg: unknown, sender: unknown, reply: (r: unknown) => void) => boolean;
  let onMessage: Listener;
  let onExternal: Listener;
  let store: Record<string, unknown>;
  const executeScript = vi.fn(async () => []);
  const popup = { url: "chrome-extension://me/popup/popup.html" };
  const inPage = { tab: { id: 7 }, frameId: 0, url: "https://shop.example/x" };
  const body = { host: "shop.example", title: "t", passages: [{ id: "p0", kind: "x", text: "hi" }] };
  const say = (listener: Listener, msg: unknown, sender: unknown) => new Promise<Record<string, unknown>>((r) => listener(msg, sender, (v) => r(v as Record<string, unknown>)));
  let tabUrl: string;
  const lensCalls = () => vi.mocked(fetch).mock.calls.filter(([u]) => String(u).endsWith("/api/lens"));

  beforeEach(async () => {
    vi.resetModules();
    executeScript.mockClear();
    tabUrl = "https://shop.example/x";
    store = { session: { token: "tok", savedAt: "" }, anthropicKey: "sk-ant-mine" };
    const event = (set?: (l: Listener) => void) => ({ addListener: (l: Listener) => set?.(l) });
    vi.stubGlobal("chrome", {
      runtime: { onMessage: event((l) => (onMessage = l)), onMessageExternal: event((l) => (onExternal = l)), getURL: (p: string) => `chrome-extension://me/${p}`, getManifest: () => ({ version: "1" }) },
      storage: { local: { get: async (k: string) => ({ [k]: store[k] }), set: async (v: object) => void Object.assign(store, v), remove: async (k: string) => void delete store[k] } },
      tabs: { get: async () => ({ id: 7, url: tabUrl }), create: vi.fn() },
      scripting: { executeScript },
      commands: { onCommand: event() },
    });
    vi.stubGlobal("fetch", vi.fn(async (u: string) => Response.json(u.endsWith("/api/settings") ? { skipSites: [] } : { status: "nothing", moves: [], facts: [] })));
    await import("../src/background");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("contacts focal with page text only after a press, and once per press", async () => {
    expect(await say(onMessage, { type: "lens", page: body }, inPage)).toEqual({ ok: false, error: "NOT_ASKED" });
    expect(lensCalls()).toHaveLength(0);
    expect(await say(onMessage, { type: "read-page", tabId: 7 }, popup)).toEqual({ ok: true, data: null });
    expect(executeScript).toHaveBeenCalledWith({ target: { tabId: 7 }, files: ["lens.js"] });
    expect(await say(onMessage, { type: "lens", page: body }, inPage)).toMatchObject({ ok: true });
    expect(await say(onMessage, { type: "lens", page: body }, inPage)).toMatchObject({ error: "NOT_ASKED" });
    expect(lensCalls()).toHaveLength(1);
    const headers = lensCalls()[0]![1]!.headers as Record<string, string>;
    expect(headers).toMatchObject({ authorization: "Bearer tok", "x-focal-anthropic-key": "sk-ant-mine" });
  });

  it.each(["https://www.chase.com/", "https://mail.google.com/", "https://shop.example/login", "https://www.nhs.uk/", "chrome://settings"])("puts no script into %s", async (url) => {
    tabUrl = url;
    expect(await say(onMessage, { type: "read-page", tabId: 7 }, popup)).toEqual({ ok: false, error: "BLOCKED_SITE" });
    expect(executeScript).not.toHaveBeenCalled();
  });

  it("puts no script into a site the user skips", async () => {
    store.settings = { skipSites: ["shop.example"] };
    expect(await say(onMessage, { type: "read-page", tabId: 7 }, popup)).toMatchObject({ error: "BLOCKED_SITE" });
    expect(executeScript).not.toHaveBeenCalled();
  });

  it("ignores a page script that asks to start a read", () => {
    expect(onMessage({ type: "read-page", tabId: 7 }, inPage, () => {})).toBe(false);
    expect(executeScript).not.toHaveBeenCalled();
  });

  it("takes a session only from focal's own site", async () => {
    expect(await say(onExternal, { type: "focal:session", token: "evil" }, { origin: "https://evil.example" })).toMatchObject({ ok: false });
    expect((store.session as { token: string }).token).toBe("tok");
    await say(onExternal, { type: "focal:session", token: "new" }, { origin: "https://focal.ai" });
    expect((store.session as { token: string }).token).toBe("new");
  });
});
