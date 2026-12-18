-- The six stall games (src/games). Games are played on the phone (solo or against a friend)
-- or at a table, where staff enter the score. Each game counts once per player, and a
-- player's score is the average of the games they have played.

ALTER TABLE games ADD COLUMN slug text UNIQUE;            -- links a row to src/games/data/games.json
ALTER TABLE games ADD COLUMN table_open boolean NOT NULL DEFAULT false;

ALTER TABLE players ADD COLUMN stream text NOT NULL DEFAULT '';
ALTER TABLE players ADD COLUMN consent boolean NOT NULL DEFAULT false;
ALTER TABLE players ADD COLUMN source text NOT NULL DEFAULT 'QR';
ALTER TABLE players ADD COLUMN hidden boolean NOT NULL DEFAULT false;   -- kept off the TV
ALTER TABLE players ADD COLUMN gift_claimed boolean NOT NULL DEFAULT false;

ALTER TABLE plays ALTER COLUMN recorded_by DROP NOT NULL;   -- phone games have no staff member
ALTER TABLE plays ADD COLUMN mode text NOT NULL DEFAULT 'table' CHECK (mode IN ('phone', 'table'));
ALTER TABLE plays ADD COLUMN result text NOT NULL DEFAULT 'solo' CHECK (result IN ('solo', 'won', 'lost', 'tie'));
ALTER TABLE plays ADD COLUMN opponent_id int REFERENCES players(id);
ALTER TABLE plays ADD COLUMN seconds numeric(7,1);
ALTER TABLE plays ADD COLUMN match_id text;

-- Each game counts once. Older duplicates (from before this rule) keep only the best score.
UPDATE plays y SET voided_at = now() WHERE voided_at IS NULL AND EXISTS (
  SELECT 1 FROM plays b WHERE b.player_id = y.player_id AND b.game_id = y.game_id AND b.voided_at IS NULL
    AND (b.points > y.points OR (b.points = y.points AND b.id < y.id)));
CREATE UNIQUE INDEX plays_once_idx ON plays (player_id, game_id) WHERE voided_at IS NULL;

-- A phone match. `state` is the whole match (see src/games/engine.js); the questions are
-- rebuilt from its seed, so the answers are never stored where a phone can read them.
CREATE TABLE matches (
  id         text PRIMARY KEY,
  join_code  text,
  game_slug  text NOT NULL,
  phase      text NOT NULL,
  player_ids int[] NOT NULL,
  state      jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX matches_lobby_code_idx ON matches (join_code) WHERE phase = 'lobby';
CREATE INDEX matches_players_idx ON matches USING gin (player_ids);

-- Questions a player has already seen, so a replay of the queue doesn't give away answers.
CREATE TABLE seen_questions (
  player_id int NOT NULL REFERENCES players(id),
  game_slug text NOT NULL,
  qid       text NOT NULL,
  PRIMARY KEY (player_id, game_slug, qid)
);

-- Players waiting at a table.
CREATE TABLE table_queue (
  id         int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id  int NOT NULL REFERENCES players(id),
  game_slug  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (player_id, game_slug)
);

CREATE TABLE settings (
  id           int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  announcement text NOT NULL DEFAULT '',
  join_url     text NOT NULL DEFAULT '',
  sheet_read_at timestamptz             -- last time the Google Sheet read the feed
);
INSERT INTO settings DEFAULT VALUES;

-- Ranked by the average of the games played (out of 100). Ties: more games played, then
-- whoever reached it first.
DROP VIEW leaderboard;
CREATE VIEW leaderboard AS
WITH per AS (
  SELECT player_id, round(avg(points), 1) AS points, count(*)::int AS games, sum(points) AS total, max(created_at) AS last_at
  FROM plays WHERE voided_at IS NULL GROUP BY player_id
)
SELECT row_number() OVER (ORDER BY per.points DESC, per.games DESC, per.last_at, p.id)::int AS rank,
       p.id AS player_id, p.code, p.name, per.points::float8 AS points, per.games, per.total::float8 AS total
FROM per JOIN players p ON p.id = per.player_id
WHERE p.removed_at IS NULL AND NOT p.hidden;
