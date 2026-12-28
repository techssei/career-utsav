-- Phone check by OTP. Only adds: people who signed up before this keep their rows, links and codes.
CREATE TABLE otps (
  phone      text PRIMARY KEY,          -- the newest OTP only
  hash       text NOT NULL,
  tries      int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL
);
ALTER TABLE signups ADD COLUMN phone_verified_at timestamptz;  -- null: signed up without an OTP
ALTER TABLE settings ADD COLUMN ask_otp boolean NOT NULL DEFAULT false;
