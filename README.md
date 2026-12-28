# SSEI at Umang 2026

Sign-up page for SSEI's stall at Umang, Bhawanipur College's fest (last night: 29 December 2026).
Node.js, Express and PostgreSQL. The repository is still called career-utsav, after its first event.

1. A visitor scans the QR code and gives first and last name, phone and email, and (if switched on) taps what they
   plan to do next.
2. They tap Follow for both Instagram pages. Each tap ticks its checkbox. Instagram doesn't tell a
   website whether someone really followed, so a tick is only their word.
3. Before codes open they join the waitlist. Once codes open, the same page shows their four-digit code.
4. Staff type the code in the admin and press Enter. It works once. The visitor's phone changes by
   itself within a few seconds to "Band's yours" and the story contest card.

| Page | Address |
|---|---|
| Sign-up (the QR code goes here) | `/` |
| A visitor's own page | `/p/<private token>` |
| Staff admin (logins): enter codes, see everyone, settings, download the list | `/admin` |

Every page is `noindex`. Old career fair addresses (`/play`, `/leaderboard`) lead to `/`.

## Admin settings

- **What people get after signing up:** waitlist then codes at a set time (starts as 29 December,
  12:00 am India time), waitlist only, or codes now. The pages say "29 December" in words: if the
  date changes, change the `umang-*.njk` views and the share text in
  `public/js/umang-pass.js` too.
- **Ask about future plans:** shows or hides that question.
- **Check phone numbers with an OTP:** off to start with. When on, new sign-ups must enter a 6-digit
  OTP (10 minutes, 5 tries, 3 sends per number in 10 minutes). People who already signed up are not asked.
  The OTP goes by SMS through Exotel (sender SSEIED, the approved DLT template, word for word); if Exotel
  fails and Gupshup is set up, it goes on WhatsApp instead. If messages stop arriving, switch it off here:
  no deploy needed.
- **Show the story contest:** shows or hides the end card.

## Run it locally

```
npm install
npm run dev
```

This starts its own database in `.career-utsav-dev` in your home folder, adds a demo login and
prints the addresses. `npm test` runs the tests on a separate database.

## Change the content

- **Public pages:** `views/umang-home.njk` (first screen and form), `views/umang-pass.njk` (follow, waitlist,
  code, band given), `public/css/umang.css`, `public/js/umang-home.js` and `umang-pass.js`.
- **Phone number, Instagram pages, names of saved plan answers:** `src/content.js`.
- **Admin, login and error pages:** `public/css/site.css` and `admin.css`.
- The previous public design (`home.njk`, `pass.njk`, `home.js`, `pass.js`, `countdown.js`) is no longer
  used; delete it after the event.

## How it behaves

- **One code per phone number.** Signing up again with the same phone and email brings back the same
  page, on any phone. The same number with another email is refused.
- **The code stays on the server** until the person has finished the steps and codes are open.
- **Live updates.** A page showing a code asks every 8 s whether staff have confirmed it; the
  waitlist asks once a minute; the admin every 2.5 s. Only while on screen.
- **Two staff entering the same code at once:** only one is accepted. A confirmation can be undone.
- **Removing** someone hides them; the row stays in the database, and they can sign up again.
- **UTM tracking:** `utm_source`, `utm_medium` and `utm_campaign` from the page's link are saved with each new
  sign-up and show in Download list. People who signed up before this was added have them blank, and signing
  up again keeps the first values. They don't go to the Google Sheet.
- **Google Tag Manager and the Meta pixel:** the sign-up and pass pages load the website's GTM container
  (GTM-P26SHGQD) and Meta pixel (287813412088267), from `public/js/tracking.js`. A finished sign-up is sent as
  `generate_lead` (GTM) and `Lead` (Meta), with no name, phone or email. Those two pages let the container's
  tags run (any https source, inline code); the admin and everything else keep the strict policy.

## The Google Sheet, and the career fair's data

The career fair of 19 December 2026 used this same site. Its players and scores are still in the
database (`players`, `plays`, `games` and the tables around them) and its Google Sheet still works.
Umang sign-ups are in `signups` and go to the same sheet, on their own **Umang** tab. Their band codes are left out of
the sheet on purpose; Download list in the admin has them.
The six games were removed; they are in git history (commit ea8fedd).

`google-sheet/Code.gs` runs inside the team's sheet and copies players, scores and Umang sign-ups into it every
minute. It is one way: the sheet never changes the site.

1. Set `SHEET_KEY` on the host and deploy.
2. In the sheet: Extensions, Apps Script, paste `Code.gs`, save, and reload the sheet.
3. Career Utsav menu, Connect to the site. Enter the address and the key.

Add your own columns for automations ("Email sent") anywhere; they stay with their row and are
never overwritten. Removed players, scores and sign-ups stay in the sheet with the status "Removed".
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
| `SHEET_KEY` | The key the team's Google Sheet uses (see above), 32+ characters. |
| `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN` | For SMS OTPs: the Exotel API key made for Career Utsav only (SSEI_Career_Utsav_OTP, allowed to send SMS and nothing else). Account ssei62, sender SSEIED and the DLT entity and template ids are built in (`src/config.js`); `EXOTEL_ACCOUNT_SID`, `EXOTEL_SUBDOMAIN`, `EXOTEL_SENDER_ID`, `EXOTEL_DLT_ENTITY_ID`, `EXOTEL_DLT_TEMPLATE_ID` change them. |
| `GUPSHUP_API_KEY`, `GUPSHUP_APP_NAME`, `GUPSHUP_SOURCE`, `GUPSHUP_OTP_TEMPLATE_ID` | Optional, for WhatsApp OTPs: key, app name, sender number, approved Authentication template. With Exotel set up, WhatsApp is the backup. |
| `DATABASE_URL` | Only to use a different Postgres (e.g. Supabase) instead of Netlify Database. |

Elsewhere (`npm start`, Vercel), staff logins can be added straight into the database:
`npm run admin:create -- kavya "Kavya"` with `DATABASE_URL` set.

`vercel.json` and `api/index.js` are the earlier Vercel setup; Netlify ignores them.
