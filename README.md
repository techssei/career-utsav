# Career Utsav

The Secret Santa page for SSEI's stall. Node.js, Express and PostgreSQL.

1. A visitor scans the QR code and fills in the gift tag (name, phone, email, student or parent).
2. They pick a game, shown as a wrapped present. Opening it reveals their four-digit play code.
3. They show the code at the stall. Staff type it into the admin, enter the score and save.
4. Their phone shows the score, their rank, what the game was about, and the courses.

| Page | Address |
|---|---|
| Landing page (the QR code goes here) | `/` |
| A player's own page | `/p/<private token>` |
| Leaderboard for the stall TV | `/leaderboard` |
| Staff | `/admin` |

Every page is `noindex`. Nothing on the main site needs to link here.

## Run it locally

```
npm install
npm run dev
```

The server restarts itself when a file in `src/` changes. If the port is taken, an older copy is still running: stop that one first.

This starts its own database in `.career-utsav-dev` in your home folder, adds placeholder games and a demo login, and prints
the addresses. Delete that folder to start clean. `npm test` runs the tests on a separate database.

## Change the content

- **Games:** in the admin, under Games. No code needed. Course links stay hidden from players
  until they have played.
- **All other wording, and the course list:** `src/content.js`.
- **Colours and layout:** `public/css/site.css`.

## How it behaves

- **Live updates.** Screens ask for changes every 2.5 s (admin), 4 s (leaderboard) or 5 s (phones),
  and only while they are on screen. Each request sends the last revision seen and gets back only
  what changed. This is polling rather than an open connection because it works on Vercel and
  recovers by itself on poor venue Wi-Fi.
- **Scores.** Each game has its own highest score. Scores are converted to points out of 100, and
  the leaderboard uses each player's best game, so playing more never hurts. Ties go to whoever
  got there first. A game's highest score locks once it has scores.
- **Codes.** The same name, phone and email always gets the same code back. A parent and child
  sharing a phone each get their own.
- **Animations** live in `public/js/fx.js` and the CSS. They are decoration only, and are switched
  off for anyone whose device asks for reduced motion.
- **Privacy.** Public screens show "Aarav S.", never a full name, phone or email.
- **Retries.** Pressing Save again after a dropped connection does not count a score twice.
- **Removing** a player or score hides it; the row stays in the database.

## Deploy (Vercel and Supabase)

Not deployed yet.

1. Create a Postgres database. On Supabase, put the tables in their own schema with their own
   role (`search_path` set to it), so they stay out of the public API.
2. Set `DATABASE_URL`, `DATABASE_SSL=true`, `PG_POOL_MAX=3`, `SESSION_SECRET`, `TRUST_PROXY=1` and
   `NODE_ENV=production` (see `.env.example`).
3. Run `npm run migrate` against it, using the session pooler (port 5432).
4. Add a login for each staff member: `npm run admin:create -- kavya "Kavya"`.
   Running it again for the same username resets the password.
5. Deploy, then add the games in the admin.

## Not built

Email and WhatsApp reports, sending leads to LeadSquared, and the QR code (it needs the final
address). "Download list" in the admin gives everyone's details, scores and ranks as a CSV.
