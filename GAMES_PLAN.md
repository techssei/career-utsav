# Plan: adding the six stall games to Career Utsav

Source: `Downloads/career-utsav-games.zip` (18 Dec 2026). It is a complete, separate Node app with
its own sign-up form, player codes, leaderboard, TV page, host console and Google Sheet sync. Its
own tests pass (51 game checks, Sheet sync and restore).

Nothing has been built yet. This plan is waiting for the decisions in section 2.

## 1. What the zip contains

| # | Game | How it plays | Phone | Table | Course shown at the end |
|---|---|---|---|---|---|
| 1 | Brands in Disguise | A logo peels out from under stickers; name it fast. 10 logos, 14 s each | Yes | Yes (printed cards) | CFA |
| 2 | The Crisis Room | 5 disasters; pick the smartest move (screen shakes, floods). 25 s each | Yes | No | FRM |
| 3 | Around the World in Price Tags | Slide to guess a price in another country. 5 rounds plus a tie-breaker | Yes | No | ACCA |
| 4 | Too Good to Be True | Swipe TRUE or CAP. 10 cards, 10 s each | Yes | Yes | Financial Modelling |
| 5 | Read Between the Emojis | 3 emojis are a movie, brand or thing. 10 puzzles, 12 s each | Yes | Yes | Analyst Track |
| 6 | Rocket or Crash? | Company news: BUY or SELL? 10 flashes, 12 s each | Yes | Yes (open by default) | CFA |

The games are all scored out of 100 and played either solo or head-to-head with a 4-digit match
code. The server holds the questions, answers and timer, so a phone can't fake a score. Each match
draws fresh questions from pools of 12 to 26, and players aren't shown questions they've already
seen.

The app also includes:

- a 4-panel comic before each game;
- screen effects (quake, flood, rain, rocket);
- a host console with a queue, a question script for each table game, tally scoring, "give gift",
  hiding a player from the TV, removing scores, walk-up sign-up and CSV backups;
- a TV page with a QR code and a message line;
- a Sheet sync through a Google service account, which rebuilds players from the Sheet after a
  restart.

## 2. Decisions needed before building

1. **When is the event?** This decides everything else. The full merge in section 3 takes about a
   week of work. If the event is only days away, use plan B in section 5 instead.
2. **One site or two?** Our site already does sign-up, codes, the leaderboard, TV, admin and the
   Sheet, and so does the zip. Running both means students fill in two forms and there are two
   leaderboards. **Recommended: one site.** Move the games into ours and keep its Santa look,
   database, admin and Sheet.
3. **Scoring rule.** The zip plays each game **once**, and the leaderboard adds the six scores
   together (out of 600). Ours counts each player's **best** game. **Recommended: the zip's rule,**
   since it came with the newer brief. It also sends people to more games and stops anyone
   replaying one game until they score 100.
4. **Look.** The zip uses a cream "sticker" look with a different font. **Recommended:** keep our
   cranberry wrapping, gift tag and Santa across the whole site, and restyle the game screens to
   match. The game mechanics and effects stay as they are.
5. **Hosting.** Head-to-head matches and the question timers need a server that **stays running**.
   Vercel and Netlify run each request separately, so they can't host this.
   **Recommended: Render** (the zip includes a setup file for it, and the team already uses it),
   with one always-on instance, plus a hosted Postgres database. A match in progress is lost if
   the server restarts; players and scores are not.
6. **Where the Santa ride goes.** Picking a present currently gives the play code. With phone games,
   a present can open the game instead (play on my phone / challenge a friend / play at the table).
   **Recommended:** Santa delivers the player code once, right after the form, and each present
   opens a game.
7. **Content the zip leaves open:**
   - city (Mumbai or Bangalore);
   - **stall phone number** (the zip has +91 75950 53300, ours has +91 92309 72087);
   - what the Secret Santa gift is;
   - Price Tags prices and exchange rates (placeholders);
   - consent wording for under-18s and how long data is kept;
   - who prints the logo cards;
   - whether The Can Code (on the standee) gets built.

## 3. Build plan (one site, the recommended choices)

Each step ends with tests passing and a browser check on a phone-sized screen.

1. **Database.**
   - Players: add stream (optional), a consent tick, gift collected, and hidden from the TV.
   - Plays: add phone or table, result (won, lost or tie), opponent, time taken and a removed
     flag. Allow one counted play per player per game.
   - Add a table of questions each player has already seen.
2. **Game content.**
   - Bring `data/*.json` in as content files (crisis, prices, claims, emoji, rocket, logos,
     brands) and use the zip's game list as the six games.
   - The admin games editor becomes on/off switches: open or close a game, and its table version.
   - Port the zip's content checks: every pool has 12+ questions, one best answer in each Crisis
     Room situation, and Price Tags answers win clearly.
3. **Game engine.**
   - Reuse `lib/engine.js` from the zip almost unchanged (it has no outside dependencies).
   - Add Express routes for starting a solo game, creating and joining a match, answering, ready
     and quit, and the table queue. Players are identified by our existing player cookie.
   - Save each finished game into our database. Port the zip's engine tests.
4. **Game screens on the phone.**
   - Port the six game screens, the head-to-head lobby, the comic intro, the screen effects,
     mascots and logo drawings from `public/app.js` into our player page, in our palette.
   - Our security settings block the inline styles the zip uses, so those become classes.
   - Results screen: score, rank, the course line, WhatsApp and call buttons.
5. **Leaderboard and TV.**
   - Total of the six games, with a column per game.
   - Add the zip's TV extras: QR code to join and the message line.
   - Our TV page refreshes every 5 seconds, which keeps working on any host.
6. **Admin (stall laptop).**
   - Table scoring with the tally helper (Brands in Disguise: 10 / 5 / 0 per logo), entering two
     players at once (winner worked out), and a guard against saving the same score twice.
   - The table queue and a script tab with the questions and answers for table games.
   - Give gift, hide from the TV, remove a score, walk-up sign-up and CSV backups.
7. **Google Sheet.**
   - Keep our one-way copy (the Sheet's script reads the site every minute), since our database
     already makes restoring from the Sheet unnecessary.
   - Add stream, consent, gift, a score per game, total and rank to Players; add phone or table,
     result and opponent to Scores.
8. **Hosting (only when you decide to publish).**
   - Render setup file, hosted Postgres, `SESSION_SECRET` and `SHEET_KEY`, staff logins.
   - Point `career-utsav.ssei.co.in` at Render: a CNAME record at BigRock.
   - Remove the Vercel setup.
9. **Dry run** (the zip's LOGISTICS section 8) with 4 to 6 real phones:
   - sign up;
   - a solo game;
   - a head-to-head game;
   - a table score;
   - removing a score;
   - Wi-Fi off and on in the middle of a game.

Rough effort: steps 1 to 3 take a day, step 4 about two days, steps 5 to 7 about a day and a half,
and steps 8 and 9 half a day.

## 4. Kept from our site, dropped from the zip

| Our site keeps | Dropped from the zip |
|---|---|
| Postgres database, staff logins, live admin, Sheet feed, Santa landing page and ride, 4-digit codes | Its sign-up form, `state.json` storage, Sheet service-account push, Sheet restore, host PIN, TV stream (SSE), its fonts and colours |

## 5. Plan B if the event is too soon

Run the zip's app as it is on Render, at `career-utsav.ssei.co.in`, and point the QR code at it.
It is complete and tested, and only needs `HOST_PIN`, `PUBLIC_URL` and, for the Sheet, a service
account. Our site stays unused this time, or only the Santa page links to it. Setup takes about
half a day. Do the dry run first.
