-- Attempts counted in the database, not in memory: on serverless hosting each copy of the site
-- has its own memory, so an in-memory limit is easy to get around.
CREATE TABLE rate_hits (
  key text NOT NULL,
  at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_hits_key_at_idx ON rate_hits (key, at);

-- When unfinished matches were last tidied up (see src/games/index.js maybeSweep).
ALTER TABLE settings ADD COLUMN swept_at timestamptz;
