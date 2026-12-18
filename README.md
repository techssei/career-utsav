# Career Utsav

The Secret Santa page for SSEI's stall. Node.js, Express and PostgreSQL.

1. A visitor scans the QR code and fills in the gift tag (name, phone, email, student or parent).
2. They open a present and Santa brings their four-digit player code.
3. "Play the games" takes them to six two-minute games. Each can be played once: alone on the
   phone, against a friend on two phones, or (some games) at the stall table, where the host
   enters the score.
4. Their score is the plain average of the games they have played, out of 100. The stall TV
   shows the top ten live.

The games came from the stall-games app (`career-utsav-games.zip`). Their content lives in
`src/games/data/*.json` and their pages in `public/play/`.

| Page | Address |
|---|---|
| Landing page (the QR code goes here) | `/` |
| A player's own page | `/p/<private token>` |
| The games | `/play/` |
| Scoreboard for the stall TV (QR code, top ten, latest scores) | `/play/tv` |
| Host console: table scores, queue, gifts, open or close tables (needs `HOST_PIN`) | `/play/host` |
| Simple leaderboard | `/leaderboard` |
| Staff admin (logins) | `/admin` |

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
- **Scores.** Every game is out of 100 and counts once per player (the database refuses a second
  score; remove the old one first to re-enter it). A player's score is the average of the games
  they have played, with no minimum. Ties go to whoever played more games, then whoever got
  there first. Every game played is kept, with where (phone or table), the result against a
  friend, and how long it took, for analysis.
- **Matches** (a game in progress) are saved in the database after every move, so the site can
  run as a serverless function. A match left alone for 90 seconds is closed and scored.
- **Codes.** The same name, phone and email always gets the same code back. A parent and child
  sharing a phone each get their own.
- **Animations** live in `public/js/fx.js`, `public/js/ride.js` (Santa brings the play code; a tap
  skips it; `CLIMB` and `CROSS` set how long it lasts) and the CSS. They are decoration only, and are switched
  off for anyone whose device asks for reduced motion.
- **Privacy.** Public screens show "Aarav S.", never a full name, phone or email.
- **Retries.** Pressing Save again after a dropped connection does not count a score twice.
- **Removing** a player or score hides it; the row stays in the database.

## Google Sheet

`google-sheet/Code.gs` runs inside the team's sheet and copies players and scores into it every
minute. It is one way: the sheet never changes the site.

1. Set `SHEET_KEY` on the host and deploy.
2. In the sheet: Extensions, Apps Script, paste `Code.gs`, save, and reload the sheet.
3. Career Utsav menu, Connect to the site. Enter the address and the key.

Add your own columns for automations ("Email sent") anywhere; they stay with their row and are
never overwritten. Removed players and scores stay in the sheet with the status "Removed".
The sheet holds phone numbers and emails, and its Results page links open without a login, so
share it only with people who need it.

## Deploy (Netlify)

`main` on GitHub deploys to Netlify by itself. `netlify.toml` sends every request to one function
(`netlify/functions/app.js`); on its first request it creates or updates the tables and adds
the six games, so there is no separate migrate step.

Environment variables on Netlify:

| Name | What |
|---|---|
| `NETLIFY_DATABASE_URL` or `DATABASE_URL` | The Postgres database. Netlify DB sets the first by itself. |
| `SESSION_SECRET` | 40+ random characters. |
| `HOST_PIN` | PIN for `/play/host`. The console is off without it. |
| `SHEET_KEY` | The key the Google Sheet uses (see above). |

Staff logins for `/admin`: run `npm run admin:create -- kavya "Kavya"` with `DATABASE_URL` set to the Netlify database. The host console only needs the PIN.

`vercel.json` and `api/index.js` are the earlier Vercel setup; Netlify ignores them.

## Not built

Email and WhatsApp reports, sending leads to LeadSquared, and the QR code (it needs the final
address). "Download list" in the admin gives everyone's details, scores and ranks as a CSV.
