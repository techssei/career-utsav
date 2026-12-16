-- One row holding a revision number that goes up on every change. Screens poll with the
-- last revision they saw. Taking the next number locks this row until commit, so revisions
-- become visible in order and a poller can never skip a change.
CREATE TABLE app_state (
  id  int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  rev bigint NOT NULL DEFAULT 1
);
INSERT INTO app_state DEFAULT VALUES;

CREATE FUNCTION set_rev() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app_state SET rev = rev + 1 WHERE id = 1 RETURNING rev INTO NEW.rev;
  RETURN NEW;
END $$;

CREATE TABLE admins (
  id            int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      text NOT NULL UNIQUE CHECK (username = lower(username)),
  name          text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_sessions (
  sid    varchar PRIMARY KEY,
  sess   json NOT NULL,
  expire timestamp(6) NOT NULL
);
CREATE INDEX admin_sessions_expire_idx ON admin_sessions (expire);

CREATE TABLE games (
  id          int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  -- Shown only after the game has been played (this is where the course link is revealed).
  after_text  text NOT NULL DEFAULT '',
  max_score   numeric(8,2) NOT NULL DEFAULT 100 CHECK (max_score > 0),
  position    int NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  rev         bigint NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER games_rev BEFORE INSERT OR UPDATE ON games FOR EACH ROW EXECUTE FUNCTION set_rev();

CREATE TABLE players (
  id               int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token            text NOT NULL UNIQUE,
  code             text NOT NULL UNIQUE,
  name             text NOT NULL,
  phone            text NOT NULL,
  email            text NOT NULL,
  role             text NOT NULL CHECK (role IN ('student', 'parent')),
  selected_game_id int REFERENCES games(id),
  removed_at       timestamptz,
  rev              bigint NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX players_rev_idx ON players (rev);
-- The same person filling the form twice gets the same code back. A parent and child
-- sharing a phone and email still get one each.
CREATE UNIQUE INDEX players_person_idx ON players (phone, lower(email), lower(name)) WHERE removed_at IS NULL;
CREATE TRIGGER players_rev BEFORE INSERT OR UPDATE ON players FOR EACH ROW EXECUTE FUNCTION set_rev();

CREATE TABLE plays (
  id          int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  uuid NOT NULL UNIQUE,  -- a retried save is recorded once
  player_id   int NOT NULL REFERENCES players(id),
  game_id     int NOT NULL REFERENCES games(id),
  score       numeric(8,2) NOT NULL CHECK (score >= 0),
  points      numeric(5,1) NOT NULL CHECK (points BETWEEN 0 AND 100),
  recorded_by int NOT NULL REFERENCES admins(id),
  voided_at   timestamptz,
  voided_by   int REFERENCES admins(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX plays_player_idx ON plays (player_id) WHERE voided_at IS NULL;
CREATE INDEX plays_game_idx ON plays (game_id);

CREATE FUNCTION touch_player() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE players SET rev = rev WHERE id = NEW.player_id;
  RETURN NULL;
END $$;
CREATE TRIGGER plays_touch AFTER INSERT OR UPDATE ON plays FOR EACH ROW EXECUTE FUNCTION touch_player();

-- Ranked by best single game, out of 100. Ties go to whoever got there first.
CREATE VIEW leaderboard AS
WITH best AS (
  SELECT DISTINCT ON (player_id) player_id, points, created_at
  FROM plays WHERE voided_at IS NULL
  ORDER BY player_id, points DESC, created_at
)
SELECT row_number() OVER (ORDER BY b.points DESC, b.created_at, p.id)::int AS rank,
       p.id AS player_id, p.name, b.points::float8 AS points
FROM best b JOIN players p ON p.id = b.player_id
WHERE p.removed_at IS NULL;
