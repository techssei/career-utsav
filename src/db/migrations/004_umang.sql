-- Umang 2026. Its sign-ups live in their own table: the career fair's players, scores and Google
-- Sheet feed stay exactly as they were, and career fair messages can never reach Umang people.
CREATE TABLE signups (
  id            int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token         text NOT NULL UNIQUE,
  code          text NOT NULL UNIQUE,
  name          text NOT NULL,
  phone         text NOT NULL,
  email         text NOT NULL,
  plan          text,                    -- null when the question was not shown
  followed      text[] NOT NULL DEFAULT '{}',  -- Instagram pages they ticked as followed (their word: Instagram can't tell us)
  joined_at     timestamptz,             -- finished both steps: on the waitlist, or shown the code
  confirmed_at  timestamptz,             -- staff entered the code
  confirmed_by  int REFERENCES admins(id),
  removed_at    timestamptz,
  rev           bigint NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signups_rev_idx ON signups (rev);
-- One sign-up, so one code, per phone number.
CREATE UNIQUE INDEX signups_phone_idx ON signups (phone) WHERE removed_at IS NULL;
CREATE TRIGGER signups_rev BEFORE INSERT OR UPDATE ON signups FOR EACH ROW EXECUTE FUNCTION set_rev();

ALTER TABLE settings ADD COLUMN ask_plan boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN show_contest boolean NOT NULL DEFAULT true;
-- auto: waitlist until opens_at, then codes. The other two override the date.
ALTER TABLE settings ADD COLUMN phase text NOT NULL DEFAULT 'auto' CHECK (phase IN ('auto', 'waitlist', 'open'));
ALTER TABLE settings ADD COLUMN opens_at timestamptz NOT NULL DEFAULT '2026-12-29 00:00:00+05:30';
