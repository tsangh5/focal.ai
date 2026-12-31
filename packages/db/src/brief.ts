import { toIso, type Sql } from "./client";
import type { StoredFact } from "./types";

const factFrom = (r: Record<string, unknown>): StoredFact => ({
  id: r.id as string,
  kind: r.kind as StoredFact["kind"],
  text: r.text as string,
  private: r.private as boolean,
  source: r.source as string,
  createdAt: toIso(r.created_at as Date)!,
  updatedAt: toIso(r.updated_at as Date)!,
  expiresAt: toIso(r.expires_at as Date | null) ?? null,
  removedAt: toIso(r.removed_at as Date | null) ?? null,
});

export function briefRepo(sql: Sql) {
  return {
    async list(userId: string, removed = false): Promise<StoredFact[]> {
      const rows = await sql`
        SELECT * FROM brief_facts WHERE user_id = ${userId} AND (removed_at IS NOT NULL) = ${removed}
        ORDER BY updated_at DESC, id`;
      return rows.map(factFrom);
    },
    async add(userId: string, facts: StoredFact[]): Promise<void> {
      if (facts.length === 0) return;
      await sql.begin(async (tx) => {
        for (const f of facts) {
          await tx`
            INSERT INTO brief_facts (id, user_id, kind, text, private, source, created_at, updated_at, expires_at)
            VALUES (${f.id}, ${userId}, ${f.kind}, ${f.text}, ${f.private}, ${f.source}, ${f.createdAt}, ${f.updatedAt}, ${f.expiresAt})`;
        }
      });
    },
    async edit(userId: string, id: string, patch: Partial<Pick<StoredFact, "kind" | "text" | "private" | "expiresAt">>): Promise<StoredFact | null> {
      const [row] = await sql`
        UPDATE brief_facts SET
          kind = COALESCE(${patch.kind ?? null}, kind),
          text = COALESCE(${patch.text ?? null}, text),
          private = COALESCE(${patch.private ?? null}, private),
          expires_at = CASE WHEN ${patch.expiresAt !== undefined} THEN ${patch.expiresAt ?? null}::timestamptz ELSE expires_at END,
          updated_at = now()
        WHERE id = ${id} AND user_id = ${userId} AND removed_at IS NULL RETURNING *`;
      return row ? factFrom(row) : null;
    },
    async setRemoved(userId: string, id: string, removed: boolean): Promise<boolean> {
      const rows = await sql`
        UPDATE brief_facts SET removed_at = ${removed ? new Date().toISOString() : null}
        WHERE id = ${id} AND user_id = ${userId} AND (removed_at IS NULL) = ${removed} RETURNING id`;
      return rows.length > 0;
    },
    async erase(userId: string, id: string): Promise<boolean> {
      const rows = await sql`DELETE FROM brief_facts WHERE id = ${id} AND user_id = ${userId} RETURNING id`;
      return rows.length > 0;
    },
  };
}
