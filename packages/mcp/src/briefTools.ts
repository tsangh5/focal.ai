import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { addFacts, FACT_KINDS, FactError, isLive, LIMITS, replaceFact, type BriefStore, type Fact } from "@focal-ai/lens";
import { z } from "zod";

const shown = (f: Fact) => ({ id: f.id, kind: f.kind, text: f.text, ...(f.private ? { private: true } : {}), ...(f.expiresAt ? { expires: f.expiresAt.slice(0, 10) } : {}), source: f.source });

async function answer(run: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await run()) }] };
  } catch (e) {
    if (e instanceof FactError) return { content: [{ type: "text" as const, text: JSON.stringify({ error: e.message }) }], isError: true };
    throw e;
  }
}

/** The brief, for agents: they can add, replace and set aside facts, never erase them. */
export function registerBriefTools(server: McpServer, brief: BriefStore, actor: string): void {
  const kind = z
    .enum(FACT_KINDS)
    .describe("now: a current plan or project. limit: a budget, size, allergy or deadline. decided: a choice made or rejected, with why. knows: expertise, tools and setup. taste: likes and dislikes.");
  const text = z.string().min(1).max(LIMITS.factText).describe("One fact that makes sense on its own, without a name.");
  const isPrivate = z.boolean().describe("True for health, family, money and other sensitive facts.");
  const expires = z.string().describe("YYYY-MM-DD when it stops being true, e.g. the end of a trip.");

  server.registerTool(
    "read_brief",
    { title: "Read the brief", description: "Read the facts focal holds about the user, with ids.", inputSchema: {}, annotations: { readOnlyHint: true, openWorldHint: false } },
    () => answer(async () => ({ facts: (await brief.list()).filter((f) => isLive(f)).map(shown) })),
  );
  server.registerTool(
    "add_facts",
    {
      title: "Add facts to the brief",
      description: "Save facts that could change what a web page means for the user. Facts already in the brief are skipped.",
      inputSchema: { facts: z.array(z.object({ kind, text, private: isPrivate.optional(), expires: expires.optional() })).min(1).max(20) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ facts }) =>
      answer(async () => {
        const out = await addFacts(
          brief,
          facts.map((f) => ({ kind: f.kind, text: f.text, private: f.private, ...(f.expires ? { expiresAt: f.expires } : {}) })),
          actor,
        );
        return { added: out.added.map(shown), already_known: out.known.length };
      }),
  );
  server.registerTool(
    "update_fact",
    {
      title: "Update a fact",
      description: "Replace a fact that has changed. The user can restore the old one.",
      inputSchema: { id: z.uuid(), text: text.optional(), kind: kind.optional(), private: isPrivate.optional(), expires: expires.nullable().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ id, expires: until, ...patch }) =>
      answer(async () => {
        const next = await replaceFact(brief, id, { ...patch, ...(until !== undefined ? { expiresAt: until } : {}) }, actor);
        return next ? { updated: shown(next) } : { updated: null, note: "No such fact. Call read_brief for current ids." };
      }),
  );
  server.registerTool(
    "remove_fact",
    {
      title: "Remove a fact",
      description: "Take out a fact that is no longer true. The user can restore it.",
      inputSchema: { id: z.uuid() },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ id }) => answer(async () => ({ removed: await brief.remove(id) })),
  );
}
