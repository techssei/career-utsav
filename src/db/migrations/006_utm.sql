-- Where a sign-up came from: utm_source, utm_medium and utm_campaign from the link they opened.
-- Only adds columns: people who signed up before this keep their rows, with these left blank (NULL).
ALTER TABLE signups ADD COLUMN utm_source text;
ALTER TABLE signups ADD COLUMN utm_medium text;
ALTER TABLE signups ADD COLUMN utm_campaign text;
