import type { Db } from "@focal-ai/db";
import type { BriefStore, Fact } from "@focal-ai/lens";
import { getDb } from "../db";

export function dbBriefStore(db: Db, userId: string): BriefStore {
  return {
    list: ({ removed = false } = {}) => db.brief.list(userId, removed),
    add: (facts) => db.brief.add(userId, facts),
    edit: (id, patch) => db.brief.edit(userId, id, patch),
    remove: (id) => db.brief.setRemoved(userId, id, true),
    restore: (id) => db.brief.setRemoved(userId, id, false),
    erase: (id) => db.brief.erase(userId, id),
  };
}

// On globalThis for the same reason as the profile store: routes and pages load separate instances.
const memory: Map<string, Fact[]> = ((globalThis as { __focalBriefs?: Map<string, Fact[]> }).__focalBriefs ??= new Map<string, Fact[]>());

/** Local dev without a database. */
function memoryBriefStore(userId: string): BriefStore {
  const all = () => memory.get(userId) ?? [];
  const change = (id: string, removed: boolean, next: (f: Fact) => Fact): Fact | null => {
    const old = all().find((f) => f.id === id && Boolean(f.removedAt) === removed);
    if (!old) return null;
    const changed = next(old);
    memory.set(userId, all().map((f) => (f.id === id ? changed : f)));
    return changed;
  };
  return {
    list: async ({ removed = false } = {}) => all().filter((f) => Boolean(f.removedAt) === removed),
    add: async (facts) => void memory.set(userId, [...facts, ...all()]),
    edit: async (id, patch) => change(id, false, (f) => ({ ...f, ...patch, updatedAt: new Date().toISOString() })),
    remove: async (id) => change(id, false, (f) => ({ ...f, removedAt: new Date().toISOString() })) !== null,
    restore: async (id) => change(id, true, (f) => ({ ...f, removedAt: null })) !== null,
    erase: async (id) => {
      const left = all().filter((f) => f.id !== id);
      const found = left.length < all().length;
      memory.set(userId, left);
      return found;
    },
  };
}

export function clearMemoryBrief(userId: string): void {
  memory.delete(userId);
}

export function briefStoreFor(userId: string, persisted: boolean): BriefStore {
  const db = getDb();
  return persisted && db ? dbBriefStore(db, userId) : memoryBriefStore(userId);
}
