-- The brief: dated facts a user's agents keep about them, which the lens
-- applies to a page. An agent's change or removal sets the old fact aside
-- (removed_at) so the user can put it back; the user's own delete is final.
CREATE TABLE brief_facts (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('now', 'limit', 'decided', 'knows', 'taste')),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 300),
  private boolean NOT NULL DEFAULT false,
  source text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  removed_at timestamptz
);
CREATE INDEX brief_facts_user ON brief_facts (user_id, updated_at DESC);

-- 'lens': pages read on the project's own Anthropic key.
ALTER TABLE usage_counters DROP CONSTRAINT usage_counters_kind_check;
ALTER TABLE usage_counters ADD CONSTRAINT usage_counters_kind_check CHECK (kind IN ('rank', 'chat', 'lens'));
