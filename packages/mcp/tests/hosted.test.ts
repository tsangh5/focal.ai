import { describe, expect, it, vi } from "vitest";
import { createEmptyProfileV2, type ActivityEvent, type ProfileV2 } from "@focal-ai/core";
import type { BriefStore, Fact } from "@focal-ai/lens";
import type { QlooClient, QlooEntity } from "@focal-ai/qloo";
import { handleHostedRequest, type HostedDeps } from "../src/hosted.js";

const entity = (id: string, name: string, subtype: string, disambiguation?: string) =>
  ({ entityId: id, name, subtype, disambiguation, tagIds: [], tagNames: [], raw: null }) as QlooEntity;

const qloo = {
  search: async ({ query }: { query: string }) => ({
    entities:
      query.toLowerCase() === "rintaro"
        ? [entity("Q-rin", "Rintaro", "urn:entity:place", "San Francisco")]
        : query.toLowerCase() === "dune"
          ? [entity("Q1", "Dune", "urn:entity:movie", "2021"), entity("Q2", "Dune", "urn:entity:movie", "1984")]
          : [],
    durationMs: 1,
    raw: null,
  }),
  searchTags: async () => ({ tags: [{ id: "urn:tag:chain", name: "chain" }], raw: null }),
  insights: async () => ({
    entities: [
      { entity: entity("Q-rin", "Rintaro", "urn:entity:place"), affinity: 0.99, rankIndex: 0 },
      { entity: entity("Q-new", "Nopalito", "urn:entity:place"), affinity: 0.9, rankIndex: 1 },
    ],
    durationMs: 1,
    raw: null,
  }),
  getEntities: async () => ({ entities: [], raw: null }),
} as unknown as QlooClient;

function memoryBrief(): BriefStore {
  const all: Fact[] = [];
  const mark = (id: string, removedAt: string | null) => {
    const f = all.find((x) => x.id === id && Boolean(x.removedAt) !== Boolean(removedAt));
    if (f) f.removedAt = removedAt;
    return Boolean(f);
  };
  return {
    list: async ({ removed = false } = {}) => all.filter((f) => Boolean(f.removedAt) === removed),
    add: async (facts) => void all.push(...facts),
    edit: async () => null,
    remove: async (id) => mark(id, new Date().toISOString()),
    restore: async (id) => mark(id, null),
    erase: async () => false,
  };
}

function deps(start: ProfileV2 = createEmptyProfileV2()) {
  let profile = start;
  const commits: ActivityEvent[] = [];
  const brief = memoryBrief();
  const d: HostedDeps = {
    qloo,
    actor: "mcp:claude",
    loadProfile: async () => profile,
    commit: async (next, event) => {
      profile = next;
      commits.push(event);
    },
    brief,
    rankList: vi.fn(async ({ items }) => ({ status: "ranked", items: items.map((name: string, i: number) => ({ name, original_position: i + 1, lifted: false })) })),
  };
  return { d, commits, profile: () => profile };
}

let nextId = 1;
async function rpc(d: HostedDeps, method: string, params: Record<string, unknown> = {}) {
  const res = await handleHostedRequest(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    }),
    d,
  );
  expect(res.status).toBe(200);
  return (await res.json()) as { result: Record<string, unknown>; error?: unknown };
}
const call = async (d: HostedDeps, name: string, args: Record<string, unknown> = {}) => {
  const { result } = await rpc(d, "tools/call", { name, arguments: args });
  const content = result.content as { text: string }[];
  const text = content[0]!.text;
  return { isError: result.isError, value: (text.startsWith("{") ? JSON.parse(text) : { message: text }) as Record<string, unknown> };
};

describe("hosted MCP server", () => {
  it("initializes and lists the profile tools, with no settings tools", async () => {
    const { d } = deps();
    const init = await rpc(d, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(init.result.serverInfo).toMatchObject({ name: "focal" });
    const { result } = await rpc(d, "tools/list");
    const names = (result.tools as { name: string }[]).map((t) => t.name).sort();
    expect(names).toEqual(
      ["add_facts", "read_brief", "remove_fact", "update_fact", "add_thing", "add_vibe", "propose_rule", "rank_list", "read_profile", "recommend", "remove_entry", "search_entities", "taste_summary"].sort(),
    );
    expect(names.some((n) => /setting/.test(n))).toBe(false);
  });

  it("saves one clear match attributed to the assistant", async () => {
    const { d, commits, profile } = deps();
    const { value } = await call(d, "add_thing", { name: "rintaro", type: "place", strength: "love" });
    expect(value).toMatchObject({ saved: true, name: "Rintaro" });
    expect(commits[0]).toMatchObject({ actor: "mcp:claude", action: "add" });
    expect(profile().entries[0]).toMatchObject({ name: "Rintaro", source: "mcp:claude" });
  });

  it("refuses to save an ambiguous name and returns choices", async () => {
    const { d, commits } = deps();
    const { value } = await call(d, "add_thing", { name: "Dune", type: "movie", strength: "like" });
    expect(value).toMatchObject({ saved: false, reason: "ambiguous" });
    expect(value.choices).toHaveLength(2);
    expect(commits).toHaveLength(0);
    const picked = await call(d, "add_thing", { name: "Dune", type: "movie", strength: "like", entity_id: "Q2" });
    expect(picked.value).toMatchObject({ saved: true });
  });

  it("keeps proposed rules pending", async () => {
    const { d, profile } = deps();
    const { value } = await call(d, "propose_rule", { rule: "chain" });
    expect(value).toMatchObject({ saved: true, status: "pending" });
    expect(profile().entries[0]).toMatchObject({ kind: "rule", status: "pending", source: "mcp:claude" });
  });

  it("removes an entry by name and summarises the profile", async () => {
    const { d, commits } = deps();
    await call(d, "add_thing", { name: "rintaro", type: "place", strength: "like" });
    expect((await call(d, "taste_summary")).value).toMatchObject({ things: 1 });
    expect((await call(d, "remove_entry", { name: "Rintaro" })).value).toMatchObject({ removed: true });
    expect(commits.map((e) => e.action)).toEqual(["add", "remove"]);
  });

  it("asks for a kind when a vibe and a rule share a name, then removes the one picked", async () => {
    const { d, profile } = deps();
    await call(d, "add_vibe", { vibe: "chain", strength: "dislike" });
    await call(d, "propose_rule", { rule: "chain" });
    const ambiguous = await call(d, "remove_entry", { name: "chain" });
    expect(ambiguous.value).toMatchObject({ removed: false, choices: [{ kind: "vibe" }, { kind: "rule" }] });
    expect((await call(d, "remove_entry", { name: "chain", kind: "rule" })).value).toMatchObject({ removed: true });
    expect(profile().entries.map((e) => e.kind)).toEqual(["vibe"]);
  });

  it("recommends things not already saved", async () => {
    const { d } = deps();
    await call(d, "add_thing", { name: "rintaro", type: "place", strength: "love" });
    const { value } = await call(d, "recommend", { type: "place", city: "San Francisco" });
    expect((value.results as { name: string }[]).map((r) => r.name)).toEqual(["Nopalito"]);
  });

  it("validates tool input and forwards rank_list", async () => {
    const { d } = deps();
    const bad = await call(d, "add_thing", { name: "x", type: "restaurant", strength: "love" });
    expect(bad.isError).toBe(true);
    const ranked = await call(d, "rank_list", { type: "movie", items: ["Heat", "Dune"] });
    expect(ranked.value).toMatchObject({ status: "ranked" });
    expect(d.rankList).toHaveBeenCalledWith({ type: "movie", items: ["Heat", "Dune"] }, expect.anything());
  });
});

describe("brief tools", () => {
  it("adds once, replaces and removes, keeping the old lines for the user to put back", async () => {
    const { d } = deps();
    const added = await call(d, "add_facts", { facts: [{ kind: "limit", text: "Laptop budget is $900" }] });
    expect(added.value).toMatchObject({ added: [{ text: "Laptop budget is $900", source: "mcp:claude" }], already_known: 0 });
    expect((await call(d, "add_facts", { facts: [{ kind: "limit", text: "laptop budget is $900." }] })).value).toMatchObject({ added: [], already_known: 1 });

    const { id } = (added.value.added as { id: string }[])[0]!;
    const updated = await call(d, "update_fact", { id, text: "Laptop budget is $1,100" });
    const next = (updated.value.updated as { id: string }).id;
    expect((await call(d, "read_brief", {})).value).toMatchObject({ facts: [{ id: next, text: "Laptop budget is $1,100" }] });
    expect((await call(d, "remove_fact", { id: next })).value).toEqual({ removed: true });
    expect((await call(d, "read_brief", {})).value).toEqual({ facts: [] });
    expect((await d.brief.list({ removed: true })).map((f) => f.text).sort()).toEqual(["Laptop budget is $1,100", "Laptop budget is $900"]);
  });

  it("reports a bad date instead of saving", async () => {
    const { d } = deps();
    expect((await call(d, "add_facts", { facts: [{ kind: "now", text: "Trip", expires: "soon" }] })).isError).toBe(true);
    expect(await d.brief.list()).toEqual([]);
  });
});
