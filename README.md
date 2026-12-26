# SSEI at Umang 2026

Sign-up page for SSEI's stall at Umang, Bhawanipur College's fest (last night: 29 December 2026).
Node.js, Express and PostgreSQL. The repository is still called career-utsav, after its first event.

1. A visitor scans the QR code and gives name, phone and email, and (if switched on) taps what they
   plan to do next.
2. They tap Follow for both Instagram pages. Each tap ticks its checkbox. Instagram doesn't tell a
   website whether someone really followed, so a tick is only their word.
3. Before codes open they join the waitlist. Once codes open, the same page shows their four-digit code.
4. Staff type the code in the admin and press Enter. It works once. The visitor's phone changes by
   itself within a few seconds to "You're in" and the story contest card.

| Page | Address |
|---|---|
| Sign-up (the QR code goes here) | `/` |
| A visitor's own page | `/p/<private token>` |
| Staff admin (logins): enter codes, see everyone, settings, download the list | `/admin` |

Every page is `noindex`. Old career fair addresses (`/play`, `/leaderboard`) lead to `/`.

## Admin settings

- **What people get after signing up:** waitlist then codes at a set time (starts as 29 December,
  12:00 am India time), waitlist only, or codes now. The pages say "29 December" in words: if the
  date changes, change `src/content.js` and `views/pass.njk` too.
- **Ask about future plans:** shows or hides that question.
- **Show the story contest:** shows or hides the end card.

## Run it locally

```
npm install
npm run dev
```

This starts its own database in `.career-utsav-dev` in your home folder, adds a demo login and
prints the addresses. `npm test` runs the tests on a separate database.

## Change the content

- **Wording, plan choices, Instagram pages, contest text:** `src/content.js`.
- **Colours and layout:** `public/css/site.css`.

## How it behaves

- **One code per phone number.** Signing up again with the same phone and email brings back the same
  page, on any phone. The same number with another email is refused.
- **The code stays on the server** until the person has finished the steps and codes are open.
- **Live updates.** A page showing a code asks every 8 s whether staff have confirmed it; the
  waitlist asks once a minute; the admin every 2.5 s. Only while on screen.
- **Two staff entering the same code at once:** only one is accepted. A confirmation can be undone.
- **Removing** someone hides them; the row stays in the database, and they can sign up again.

## The career fair's data and Google Sheet

The career fair of 19 December 2026 used this same site. Its players and scores are still in the
database (`players`, `plays`, `games` and the tables around them) and its Google Sheet still works.
Umang sign-ups are in `signups` and are **not** in that sheet: use Download list in the admin.
The six games were removed; they are in git history (commit ea8fedd).

`google-sheet/Code.gs` runs inside the team's sheet and copies players and scores into it every
minute. It is one way: the sheet never changes the site.

1. Set `SHEET_KEY` on the host and deploy.
2. In the sheet: Extensions, Apps Script, paste `Code.gs`, save, and reload the sheet.
3. Career Utsav menu, Connect to the site. Enter the address and the key.

Add your own columns for automations ("Email sent") anywhere; they stay with their row and are
never overwritten. Removed players and scores stay in the sheet with the status "Removed".
The sheet holds phone numbers and emails, so share it only with people who need it.

## Deploy (Netlify)

`main` on GitHub deploys to Netlify by itself. `netlify.toml` sends every request to one function
(`netlify/functions/app.mjs`, a modern function wrapping the Express app); on its first request it
creates or updates the tables and adds the staff logins from `ADMIN_USERS`, so there
is no separate migrate step. Files in `public/` are served by Netlify directly, with the security
headers set in `netlify.toml`.

The database is Netlify Database. Having `@netlify/database` in `package.json` makes each build
connect it: production gets the main database, deploy previews get their own branch of it. Netlify
hands the connection to the function at run time (`NETLIFY_DB_URL`); the production database can't
be written from outside Netlify (it only gives out a read-only connection string for it).

Environment variables on Netlify (set as secrets):

| Name | What |
|---|---|
| `SESSION_SECRET` | 40+ random characters. |
| `ADMIN_USERS` | The complete list of staff logins for `/admin` (a login not on it stops working), one per line: `username\|Display name\|bcrypt hash`. Make a line with `npm run admin:create -- --env kavya "Kavya"` (asks for the password, prints the line; only the hash is stored). |
| `SHEET_KEY` | The key the career fair's Google Sheet uses (see above), 32+ characters. |
| `DATABASE_URL` | Only to use a different Postgres (e.g. Supabase) instead of Netlify Database. |

Elsewhere (`npm start`, Vercel), staff logins can be added straight into the database:
`npm run admin:create -- kavya "Kavya"` with `DATABASE_URL` set.

`vercel.json` and `api/index.js` are the earlier Vercel setup; Netlify ignores them.
