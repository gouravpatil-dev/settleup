# SettleUp

A group expense-sharing and debt-settlement app. The core technical
piece is the settlement optimizer, which turns a group's raw
expense obligations into a reduced set of final payments.

**Status: Phase 18 (Speed comparison chart) complete.** The public
algorithm page can now time the settlement solvers against each other
and chart how they slow down as groups grow. The plan is to build the
remaining phases in order (19 through 22), with demo mode (Phase 19) and
deployment (Phase 21) in their normal place. A round of improvements to
the existing app came first; see "Improvements before demo mode" below.

## Stack

- **Backend:** Node.js, Express, TypeScript, SQLite (`better-sqlite3`)
- **Frontend:** React, Vite, TypeScript, React Router
- **Real-time:** Socket.IO (same server and port as the REST API)
- **Files:** receipts stored as BLOBs in the same SQLite database
- **Testing:** Vitest (both server and client)

## Project layout

```
settleup/
  client/   React + Vite frontend
  server/   Express + TypeScript backend
```

## Local development

Two separate npm projects — install and run each independently.

**Backend**
```
cd server
cp .env.example .env
npm install
npm run dev       # http://localhost:4000
npm test          # run backend tests
npm run build     # production build → server/dist
```

**Frontend**
```
cd client
npm install
npm run dev        # http://localhost:5173
npm test           # run frontend tests
npm run build       # production build → client/dist
```

The frontend calls the backend at `http://localhost:4000/api` by
default; override with `VITE_API_URL` if needed.

## Improvements before demo mode

Not a numbered phase: gaps in the existing app, closed before Phase 19.
The scope below is a design decision.

- **All expenses** at `/groups/:groupId/expenses`. The group page only
  showed the latest 8. Search covers the title, notes, category, payer
  and amount; filter by payer, category and dates; sort by date or
  amount. The total follows the filters, and they live in the URL, so
  opening an expense and going back keeps them. Filtering happens in the
  browser (`client/src/utils/expenseFilters.ts`), which already has
  every expense.
- **Activity history** at `/groups/:groupId/activity`: who added, edited,
  deleted, paid, joined or left, and when. An edit shows the old title
  and amount if they changed. `GET /api/groups/:groupId/activity?limit=`
  returns the newest entries (50 by default, up to 500). It keeps the
  same events the live updates send (`recordAndPublish.ts`), in a new
  `group_activity` table. Changes made before this update aren't in it.
- **Renaming a group** in place, for the owner. The API already allowed
  it, but the app had no button.
- **Leaving a group:** members can now remove themselves with
  `DELETE /api/groups/:groupId/members/:userId`, once they're settled up.
  The invite link keeps working then; it's only turned off when the
  owner removes someone.
- **Notes** can be written and changed on the expense form.
- **Fixed:** undoing a payment with someone who has left the group gave
  them a debt nobody could settle. It's refused with 409 now, like
  expense edits that would do the same.
- **Fixed:** payments accepted dates that don't exist, such as 30
  February.
- **Fixed:** the API accepted other currencies and added them up as
  rupees. New expenses must be in INR; an old one keeps its currency
  when edited.
- **Tests:** 319 server tests (9 new) and 172 client tests (22 new).
  Also checked in Chrome against production builds with two people
  logged in, at desktop and phone sizes.

## What's built (Phase 18)

The scope below is a design decision.

- **UI:** a "How fast is each method?" section on `/algorithm`, no login
  needed. "Run speed test" draws solving time against group size (6 to
  18 people) for greedy, the exact solver, and the exact solver with
  payment rules. Hover, tap or use the arrow keys to read values, or
  switch to a table, which also has the average number of payments.
- **The time axis is logarithmic,** because at 18 people the exact
  solver takes thousands of times longer than greedy. On an ordinary
  axis greedy would lie flat on zero.
- **API:** `GET /api/algorithm/benchmark`, public like the rest of the
  demo. It measures once and remembers the answer until the server
  restarts, so reloading the page can't keep the server busy. The
  measuring takes under a second and lets other requests in between
  solves.
- **How it measures** (`server/src/algorithm/benchmark.ts`): the median
  of 5 made-up groups per size, the same groups every time. They're hard
  on purpose: no two people cancel out, and the rules are ones that cost
  an extra payment where possible. Otherwise the solvers' shortcuts
  would hide the search. A first pass is thrown away, because Node runs
  code slowly until it has warmed up.
- **What it showed** on a development machine with 18 people: greedy
  about 1 µs for 16.6 payments on average, the exact solver about 5 ms
  for 13.
- **Tests:** 310 server tests (7 new) and 150 client tests (14 new).
  Also checked in Chrome against production builds, at desktop and phone
  sizes.

## What's built (Phase 17)

The scope below is a design decision.

**Invite links**
- **API:** `GET/POST/DELETE /api/groups/:groupId/invite` shows, creates
  and turns off a group's link (owner only, like adding members).
  `GET /api/invites/:token` shows what the link is for without logging
  in: group name, who invited you, member count and expiry.
  `POST /api/invites/:token/accept` joins. Using it twice does no harm.
- **One link per group, for 7 days,** for any number of people. Making a
  new one stops the old one.
- **Removing a member turns the link off,** because they may still have
  it and could otherwise walk straight back in.
- **UI:** an Invite link section under Members, and a `/join/:token`
  page. Someone without an account signs up from there and comes back to
  the invite. Nobody joins without pressing "Join group".
- **Live updates:** `member.joined`, "Bob joined Goa trip with the invite
  link".

**Password reset**
- **API:** `POST /api/auth/forgot-password` emails a link.
  `POST /api/auth/reset-password` takes its token and a new password.
- **The link** works once, for an hour. Only a hash of its token is
  stored. The token sits after the `#` in the address, which browsers
  don't send to servers.
- **After a reset** every session of the account ends, including open
  live connections, its other reset links stop working, and this browser
  is logged in. Logging in directly matters, because someone who just
  used up their login attempts would otherwise still be locked out.
- **It never says whether an email has an account.** The answer is the
  same either way and doesn't wait for the email to be sent.
- **Limits:** 5 requests an hour per IP address and email, 20 an hour
  per IP address, and at most 5 unused links per account, so many
  addresses together can't flood an inbox either.

**Setting up email** (`server/src/email/mailer.ts`)
- Emails go through [Brevo](https://www.brevo.com)'s HTTPS API, because
  Render's free plan blocks the ports normal email sending (SMTP) uses.
  No new dependency.
- Set `BREVO_API_KEY` and `MAIL_FROM` (a sender address verified in
  Brevo) in `server/.env`.
- With both blank, development prints the email in the server's terminal
  and the page says so. In production, password reset is switched off
  with a clear message instead, since a link in the logs would be a way
  into the account.

**Tests:** 303 server tests (19 new) and 136 client tests (11 new). Also
checked in Chrome against the built app: signing up from an invite on a
phone-sized screen, the owner seeing it live, a removed member's link
failing, and a reset logging out the other browser. Sending through the
real Brevo service hasn't been tried, only against a stand-in.

## What's built (Phase 16)

The scope below is a design decision.

- **API:** `PUT /api/groups/:groupId/expenses/:expenseId` replaces the
  whole expense (same body as creating one, so a left-out category or
  note is cleared; a left-out currency is kept). `DELETE` removes it
  with its shares and receipt. Balances and settle-up follow, because
  they're always worked out from the expenses. Recorded payments stay.
- **Who can:** whoever added the expense, whoever paid for it, or the
  group owner. Expenses now store who added them (`createdBy`). It's
  unknown for ones added before this phase, so those can be changed by
  the payer or the owner.
- **People who have left the group:** they can stay on an expense, so
  its typo can still be fixed. A change that would move their settled
  balance is refused with 409, because nobody could record a payment
  with them afterwards. Adding them back to the group allows it.
- **Uneven splits stay put:** the odd paisa of a split goes to whoever
  is listed first, so edits keep the saved order. Fixing a description
  never shifts a paisa between people.
- **Recurring expenses:** editing changes that one expense, not the
  schedule. Each now remembers the day it was scheduled for
  (`occurrence_date`) apart from its own date. Otherwise, moving one to
  the next due day would have made the schedule skip that day. A deleted
  one doesn't come back.
- **UI:** Edit and Delete on the expense page, shown only to people who
  can use them. The edit page is the Add expense form filled in
  (`client/src/components/ExpenseForm.tsx`), without repeat and receipt.
- **Live updates:** `expense.updated` and `expense.deleted`. If the
  expense changes while you're editing it, you're told and can load the
  latest version; what you've typed is never overwritten. A failed
  background refresh no longer replaces the add or edit form either.
- **Tests:** 284 server tests (12 new) and 125 client tests (14 new).
  Also checked in Chrome against production builds with two people
  logged in: an edit and a delete by one showed up live for the other.

## What's built (Phase 15)

The plan names this phase "light security: rate limiting and CSRF". The
limits and the approach below are design decisions.

**Rate limiting** (`server/src/middleware/rateLimits.ts`, using
`express-rate-limit`)

| What | Limit | Counted per |
| --- | --- | --- |
| Wrong passwords for one account | 10 in 15 minutes | IP address and email |
| Wrong passwords across all accounts | 50 in 15 minutes | IP address |
| Sign-up attempts | 20 an hour | IP address |
| Public algorithm demo | 60 a minute | IP address |
| Whole API, except the health check | 600 a minute | IP address |

- Only wrong passwords use up login attempts. Successful logins and
  form mistakes don't.
- Someone guessing your password from elsewhere can't lock you out,
  because attempts are counted per address as well as per account.
- Going over a limit returns 429 with a `Retry-After` header and a
  message the app shows as is, such as "Too many failed login attempts.
  Please try again in 15 minutes."
- `TRUST_PROXY_HOPS` (default 0) says how many reverse proxies sit in
  front of the server. It has to be set when deploying: too low and all
  visitors share one limit, too high and a visitor can fake their
  address.

**CSRF protection** (`server/src/middleware/csrf.ts`)

- Every request that changes something has to come from `CLIENT_ORIGIN`,
  judged by the `Origin` and `Sec-Fetch-Site` headers, which browsers
  set and a page can't forge. Anything else gets 403. Login, register
  and logout are covered too.
- This adds to the `SameSite=Lax` cookie, which doesn't stop pages on
  the same site, such as another port or a sibling subdomain.
- There's no CSRF token to fetch or keep in sync, so the client needed
  no changes.
- Requests with neither header (curl, scripts) are let through. They
  aren't browsers, so there's no visitor's cookie to misuse.
- **Live updates had the same gap.** CORS doesn't apply to WebSockets,
  so a page on the same site could have opened a connection with a
  visitor's cookie and read their group activity. The handshake now
  checks the origin too.

**Tests:** 272 server tests (23 new) and 111 client tests (1 new).
Also checked in Chrome against production builds: signing up, the Live
badge and logging out still work, while a page on another local port was
refused a forged logout (the browser did attach the cookie) and a
WebSocket connection.

## What's built (Phase 14)

The surviving notes list "advanced constraints" as an unnumbered item
that builds on the solver, so it comes right after it. The scope below
is a design decision.

- **Payment rules:** "Asha and Meera don't pay each other". A rule works
  in both directions and is visible to the whole group.
  `GET/POST /api/groups/:groupId/payment-rules` (body
  `{ userIds: [a, b] }`) and `DELETE .../payment-rules/:ruleId`.
- **Who can change them:** a member can add rules about themselves, and
  the group owner can add any. Whoever added a rule, or the owner, can
  remove it (the same rule as undoing a payment). Rules go when either
  person leaves the group.
- **Constrained solver**
  (`server/src/algorithm/constrainedSettlementSolver.ts`), a pure
  function around the Phase 13 solver. If the usual best plan already
  follows the rules, it's used unchanged. Otherwise it splits the group
  into as many sets as possible that each cancel out *and* can settle
  among themselves within the rules. Maximum flow decides whether a set
  can.
- **When the rules can't be followed** (for example, a group of two who
  don't pay each other), the plan still settles everyone. The payments
  that go against a rule are marked "Against a rule" and carry the
  smallest total amount possible. Nobody is ever asked to pass on
  someone else's money.
- **Rules shape suggestions only.** A payment that did happen between
  the two can still be recorded.
- The plan and explanation endpoints add `changedByRules`,
  `unrestrictedTransactionCount`, and `breaksRule` on each payment.
  `isMinimal` now means the fewest payments that follow the rules.
- **Size limit:** when rules change the plan, the exact search covers up
  to 14 unsettled people (about 15 ms in the heaviest case measured).
  Past that the plan still follows the rules, but isn't claimed to be
  the fewest unless that's proven.
- **UI:** a Payment rules card on the Balances page, and a line in "Why
  this settlement?" when rules changed the plan. Adding or removing a
  rule updates other members' pages live (`rule.added`, `rule.removed`).
- **Tests:** 249 server tests (20 new) and 110 client tests (6 new). The
  solver is checked against a separate brute-force search on 500 random
  groups with random rules. Also checked in Chrome with two people
  logged in, at desktop and phone widths.

## What's built (Phase 13)

The notes only name this phase "exact-solver optimizer", so the scope
below is a design decision.

- **Exact solver** (`server/src/algorithm/exactSettlementSolver.ts`),
  a pure function like the rest of the algorithm code. People whose
  balances sum to zero can settle among themselves in one payment
  fewer than there are people, so the fewest payments comes from
  splitting the group into as many zero-sum sets as possible. It finds
  that split with dynamic programming over subsets.
- **Example where greedy loses:** +600, +500, -400, -300, -300, -100.
  Greedy needs 5 payments. The exact solver sees that 600 = 300 + 300
  and 500 = 400 + 100, and needs 4.
- **Real groups use it.** `GET .../settlements/plan` and
  `.../settlements/explanation` return the best plan, plus `method`
  (`greedy` or `exact`), `isMinimal` and `greedyTransactionCount`. The
  explanation also lists `groups`, the sets of people who settle among
  themselves. When greedy already ties the minimum its plan is kept,
  so suggestions only change where they get shorter.
- **Large groups are safe.** The problem is NP-hard and the search
  doubles with each person, so it's capped at 18 people, counted after
  settled members and exact pairs (one owes exactly what another is
  owed) are taken out. The cap's worst case measured about 20 ms.
  Past it, the app uses the shorter of greedy and pairs-then-greedy.
- **"Fewest possible" is only claimed when proven.** `isMinimal` is
  true when the search ran, or when a plan meets a lower bound that no
  plan can beat. Otherwise the UI says a shorter plan might exist.
- **Visualizer:** `POST /api/algorithm/optimize` keeps its greedy
  fields and adds `best`. The page has a new section, "Can it be done
  in fewer?", and a "Greedy falls short" example.
- **Tests:** 229 server tests (13 new) and 104 client tests (5 new).
  The solver is checked against a separate brute-force search on 400
  random groups.

## What's built (Phase 12)

The surviving notes name this group of features "receipts / CSV
export / recurring expenses". Phase 13 is the exact-solver optimizer,
and the other unnumbered items (advanced constraints, performance
benchmarking) both build on the optimizer, so this standalone bundle
comes first. The scope below is a design decision.

**Receipts**
- One receipt per expense, a JPEG, PNG, WebP or PDF up to 2 MB.
  `PUT /api/groups/:groupId/expenses/:expenseId/receipt` takes the
  file as the raw request body (no multipart, no new dependency);
  `GET` serves it back and `DELETE` removes it.
- **The type comes from the file's bytes, not the browser's
  Content-Type** (`server/src/receipts/fileType.ts`). An HTML or SVG
  file renamed to `.jpg` is refused with 415, so nothing a member
  uploads can be served back as a page. Responses also send
  `X-Content-Type-Options: nosniff` and `Cache-Control: private,
  no-store`.
- Stored in SQLite (`expense_receipts`), so the app stays one process
  with one file to back up, and receipts go when their expense or
  group does. Expense JSON carries only the receipt's metadata
  (`receipt: { mimeType, size, uploadedBy, uploadedAt }`), never the
  bytes.
- Anyone in the group can add the first receipt; replacing or removing
  it is limited to whoever uploaded it or the group owner (the same
  rule as undoing a payment). Non-members get 404, as everywhere else.
- UI: a Receipt card on the expense page (preview for images, open or
  download for both), and an optional receipt field on Add expense.
  If the expense saves but the upload fails, the expense is kept and
  you land on its page with the reason.

**CSV export**
- `GET /api/groups/:groupId/export/expenses.csv`: every expense, oldest
  first, with payer, amount, split type, whether it repeats or has a
  receipt, notes, and **one share column per person**, so the file
  adds up the same way the app does.
  `GET .../export/settlements.csv`: every recorded payment.
- People who have since left the group are kept (their names come from
  the users table), and two people with the same name get their email
  added to their column header.
- **Spreadsheet formula injection is blocked**: a text cell starting
  with `=`, `+`, `-` or `@` gets a leading apostrophe, so a
  description like `=HYPERLINK(...)` typed by another member shows as
  text instead of running when the file is opened.
- RFC 4180 quoting, CRLF line endings and a UTF-8 byte order mark so
  Excel shows ₹ and non-English names correctly. Amounts are plain
  rupees (`1234.56`).
- UI: an Export card on the group page with "Expenses CSV" and
  "Payments CSV" buttons, saved as e.g. `flat-4b-expenses-2026-12-22.csv`.

**Recurring expenses**
- A schedule is a saved expense plus a rule: every N weeks, months or
  years (N from 1 to 12), from a first date, with an optional end date.
  `GET/POST /api/groups/:groupId/recurring`,
  `PATCH .../recurring/:id` with `{ active }` to pause or resume, and
  `DELETE` to stop it.
- **Due occurrences become ordinary expenses** with a `recurringId`.
  Balances, settle up, analytics and CSV export needed no changes.
- **When they are created:** whenever anyone opens anything in the
  group (a small middleware on `/api/groups/:groupId`), plus on server
  start and once an hour. On a free host that sleeps when idle nothing
  is missed; it all catches up on the next request. A schedule that
  starts today or in the past adds what's already due straight away.
- **Dates are counted from the first date**, not from the previous
  occurrence, so a monthly bill on the 31st lands on Feb 28 and goes
  back to the 31st in March, and a Feb 29 yearly one comes back each
  leap year (`server/src/recurring/schedule.ts`).
- **"Today" is a calendar day in `APP_TIMEZONE`** (default
  `Asia/Kolkata`, since the app is rupee-only), not the server's UTC
  day. Otherwise rent due on the 1st would appear at 05:30 in India.
- **Never twice:** a unique index on `(recurring_id, expense_date)`
  makes a duplicate occurrence impossible, even if two requests race.
- Safety limits: a schedule can start at most a year back, and one pass
  creates at most 60 occurrences per schedule (the next pass carries
  on).
- If someone in the split leaves the group, the schedule pauses itself
  with a reason instead of failing every hour. Resuming checks the
  members again, and resuming never back-fills what was skipped while
  paused; it carries on from today.
- Pause, resume and stop are limited to whoever set it up or the group
  owner. Stopping keeps the expenses already created.
- Live updates: new event types `receipt.added`, `receipt.removed`,
  `recurring.created`, `recurring.updated`, `recurring.deleted` and
  `recurring.generated` (one notification when a catch-up adds
  several at once, instead of a toast per expense).
- UI: a "Repeat" choice on Add expense (every week, 2 weeks, month,
  3 months, year) with an optional end date, a Recurring page per
  group (status, next date, how many added, pause/resume/stop), and
  🔁 / 📎 markers in the expense list.

**Bugs found and fixed along the way (each has a regression test)**
- Expense dates were only checked for the `YYYY-MM-DD` shape, so
  `2026-02-30` was accepted. Impossible dates are now rejected with
  "That date doesn't exist" (this matters more now that schedules do
  date maths).
- Found in the live browser test: the browser hid the
  `Content-Disposition` header from the app because the API is on
  another origin, so every CSV downloaded as `expenses.csv`. The API
  now exposes that header through CORS.
- Server timestamps (UTC without a zone marker) were shown as the UTC
  day; the receipt card now shows the local day. The client test suite
  now runs in a pinned time zone so date tests mean the same thing on
  every machine.

**Tests:** 216 server tests (58 new) and 99 client tests (26 new).
Checked live in Chrome against production builds: added a receipt
through the expense page, downloaded the CSV, set up a weekly
recurring expense from the form, and paused a monthly one.

## What's built (Phase 11)

The original plan's text is lost; the surviving notes list
"real-time/Socket.IO" right after analytics, so Phase 11 is real-time
updates. The scope below is a design decision.

- **One Socket.IO server on the same port as the API**
  (`server/src/realtime/socketServer.ts`, attached in `index.ts`).
  No separate service, so deployment stays one process.
- **Auth reuses the session cookie.** The handshake is refused without
  a valid session ("Not authenticated" / "Session expired or invalid"),
  the same rule as `requireAuth`. Logging out disconnects every socket
  opened with that session (other sessions of the same user stay
  connected), and a socket is closed when its session expires.
- **Events are notifications, not data.** After a write succeeds, the
  route publishes a small event (`group:activity`): type, group id and
  name, who did it, and a one-line summary (expense description and
  amount, payment from/to/amount, or the member's name). Clients then
  refetch over the normal REST endpoints, so authorization and all the
  maths stay in one place and nothing is computed twice.
  Event types: `expense.created`, `settlement.recorded`,
  `settlement.deleted`, `member.added`, `member.removed`,
  `group.renamed`, `group.deleted`.
- **Who receives an event is decided on the server at send time.**
  Every socket joins a private per-user room; an event goes to the
  rooms of the group's *current* members. There's no "subscribe to
  group X" call from the client that would need its own membership
  check, and a removed member stops receiving that group's events
  immediately. The person removed, and every member of a deleted group,
  are told explicitly so their open tabs can react.
- **A decoupled event bus** (`server/src/realtime/groupEvents.ts`):
  routes publish to an in-process bus that knows nothing about
  Socket.IO. Publishing is fire-and-forget: if delivering a
  notification fails, the write that triggered it still succeeds
  (tested). A failed write publishes nothing.
- `DELETE /settlements/:id` now returns the removed settlement from
  the service (the HTTP response is still 204), so "undid Bob's ₹500
  payment" can name the amount.
- **Client:**
  - `RealtimeProvider` opens one connection per logged-in tab and
    closes it on logout.
  - `useLiveRefresh(refetch, groupId?)` is used by the dashboard,
    group list, group page, add-expense form, expense page, balances
    and analytics. Bursts of events cause a single refetch (300 ms
    debounce), and the existing `useAsync` keeps the old data on screen
    while it reloads, so nothing flashes.
  - If you're looking at a group and get removed from it, or it's
    deleted, you're taken to your group list with a note saying why,
    instead of being left on a page that now 404s.
  - Changes made by **other people** show a toast written from your
    point of view ("Alice added “Dinner” (₹1,200.00) in Goa trip",
    "Alice removed you from Goa trip"). Your own changes don't, since
    the page you made them on already confirmed them, but your other
    tabs still refresh.
  - A **Live** badge in the nav bar shows the connection state
    (Live / Connecting… / Reconnecting…). On phones it's just the dot,
    with the label kept for screen readers. When a dropped connection
    comes back, every open page refetches, because events sent while
    offline aren't replayed.
  - Duplicate deliveries (same event id) are ignored.
- **Tests:** 17 new server tests (158 total): handshake with no cookie,
  a bad session and a good one; an expense reaching members but not an
  outsider; a failed write publishing nothing; recorded and undone
  payments; the added member being told; a removed member being told
  and then getting nothing more; renames; deletes reaching former
  members; the internal recipient list never reaching clients; a
  failing listener not breaking the write; logout disconnecting only
  that session; and cookie parsing. 19 new client tests (73 total),
  using a fake socket: message wording, the socket URL, no connection
  when logged out, the Live badge, a live expense with toast, no toast
  for your own changes, ignoring other groups, debouncing, duplicate
  delivery, being redirected when removed, staying put when someone
  else is removed, Reconnecting… and catch-up, the badge hiding when
  the server ends the session, the dashboard refreshing, and logout
  closing the connection.
- Verified live: real server plus Vite dev server, two users logged
  in from separate headless Chrome sessions. Bob's group page showed
  Alice's new expense and the toast about 30 ms after her request
  returned, his balances page updated after she recorded a payment,
  logging out in one of Bob's tabs left his other tab live, and when
  Alice deleted the group Bob's analytics page sent him to his group
  list with "Alice Demo deleted Goa trip". Checked at desktop and
  phone widths.

## What's built (Phase 10)

The original plan only named this phase "analytics", so its scope is
a design decision: one page per group that answers "where did our
money go, and who carried it?"

- **`GET /api/groups/:groupId/analytics`** (members only; non-members
  get the same 404 as everywhere else). Returns, in camelCase:
  - `totals`: total spent, expense count, average expense (rounded to
    the nearest paisa), the largest expense (ties go to the earlier
    date), first/last expense dates, total settled, settlement count,
    and `outstanding`, the sum of every positive balance (money still
    waiting to be paid back).
  - `byMonth`: spending per calendar month of the expense's own date,
    as a **contiguous** series from the first to the last month, with
    empty months as zero so a chart never silently skips a gap.
  - `byCategory`: spending per category, biggest first. Categories are
    free text, so they're grouped **case-insensitively after trimming**
    ("Food", "food ", "FOOD" are one). The label is the most-used
    spelling. Blank categories become "Uncategorized".
  - `byMember`: for everyone in the group's history, what they **paid**
    up front, their **share** (what they actually consumed),
    settlement money in and out, and the resulting balance. People who
    have since left the group are kept (`isMember: false`, still
    named) so the totals always add up.
  - `currency`: always `INR` for now (see known limitations).
- **The maths is a pure function** (`server/src/analytics/groupAnalytics.ts`),
  in the same style as the balance engine and optimizer, so every
  number on the page is unit tested without a database.
  `AnalyticsService` only loads data and attaches names. A test checks
  that every member's analytics balance matches the balance engine's
  exactly, so the two can't drift apart.
- **Analytics page** at `/groups/:groupId/analytics`, linked from the
  group page:
  - Summary tiles: total spent, average, largest expense (links to the
    expense), settled so far, still outstanding.
  - A monthly column chart with a hover tooltip on every column and a
    "Show as table" toggle with the exact figures.
  - Category bars with amount, share of total ("<1%" rather than a
    misleading "0%" for tiny categories) and expense count.
  - A "Who paid, who spent" table with paired paid/share bars, a
    legend, your own row highlighted, and a "Left group" badge for
    former members.
  - Empty state for a group with no expenses; the usual error/retry.
  - Chart colours: indigo (the brand primary) and teal, checked
    together for colour-blind separation and 3:1 contrast on white.
    Figures are always printed beside the bars, so nothing depends on
    colour alone. On phones the member table scrolls sideways inside
    its card instead of overflowing.
- **Tests**: 15 new server tests (141 total): 9 unit tests for the
  analytics function (empty group, totals and rounding, largest-expense
  tie-break, month gap filling across a year boundary, category
  merging and labelling, a real category named "uncategorized" kept
  apart from blank ones, paid/share/settlement maths, former members,
  agreement with the balance engine) and 6 route tests (401, 404 for
  non-members, 400 for a bad id, empty group, a full end-to-end
  scenario checked against `/balances`, and a removed member's history
  kept and named). 9 new client tests (54 total): the page's tiles,
  chart, table toggle, category percentages, member rows, empty and
  error states, plus the formatting helpers.
- Verified live: real server plus Vite dev server, a three-person
  group seeded through the API with curl, then the page loaded in
  headless Chrome at desktop and phone widths.

## What's built (Phase 9)

- **Public algorithm visualizer** at `/algorithm` (no login). Enter
  people and net balances (or load one of three examples, including
  the spec's A +500 / B +100 / C −300 / D −300), and the page shows
  four sections: people & balances with proportional bars, creditors
  & debtors, the optimizer's matching decisions step by step with
  running before/after balances, and the final transactions with a
  before → after count.
- **`POST /api/algorithm/optimize`**: public, stateless, no DB and no
  auth. Deliberately not under `/api/groups`: it runs the pure
  algorithm over made-up sample data, so it's safe to expose and
  makes a shareable demo for anyone looking at the project.
  Validates 2–30 people, unique non-empty names (max 20 chars), whole
  numbers within ±1 crore, and that balances net to zero.
- **No duplicated algorithm logic**: `optimizeSettlementsWithSteps()`
  in `settlementOptimizer.ts` now produces the step trace for both
  this endpoint and Phase 8's "Why this settlement?" explanation
  (which previously had its own copy of the replay logic).
- **Whole-number balance fix**: the visualizer works in whole rupees.
  Balances used to go through `parseInt`, so typing `499.5` was
  silently treated as `499`, and the "sums to zero" check disagreed
  with what was on screen. Decimals are now flagged on the field and
  block running, and the server returns "Balances must be whole
  numbers" instead of zod's generic message.
- **Animation restraint**: the only animation is a short staggered
  fade-in of the matching steps, because the order of decisions is
  the point of the page. It's switched off for users who ask for
  reduced motion.
- **Decision**: the demo uses names as ids (case-insensitive unique
  on the client, exact unique on the server) and whole rupees rather
  than paise, since it's about the algorithm's shape, not currency
  precision.
- Tests: 12 new server tests (5 for `optimizeSettlementsWithSteps`,
  7 for the endpoint) and 10 new client tests for the page.
- Verified live in a real browser (headless Chrome) against the real
  server, logged out: decimal input is blocked, the spec example
  produces C→A ₹300, D→A ₹200, D→B ₹100, and the request body the page
  sends matches what the endpoint expects.

## Stabilization and UI pass (alongside Phase 9)

A full sweep for errors in Phases 1–8, then a redesign of how the app
talks to the user.

**Tooling and dependencies**
- `npm ci` failed in `client/` because the lockfile was out of sync:
  vitest 2 pulled in its own old vite/esbuild next to vite 8. Upgraded
  vitest to 5 in both packages (it supports vite 8) and regenerated
  both lockfiles. `npm ci` now works in both.
- `npm audit` reports 0 vulnerabilities in both packages (was 11
  server, 4 client). This needed react-router-dom 6 → 7 (no code
  changes needed, same API), zod 3 → 4 on the server, and patched
  express/body-parser.
- `oxlint` reports 0 warnings (the auth context, avatar helpers and
  effect-driven state were restructured to satisfy the React rules).

**Server bugs fixed (each with a regression test)**
- A malformed JSON body returned **500** instead of 400.
- Validation errors always said "Invalid request data". The message
  is now the first real problem (e.g. "Password must be at least 8
  characters"), with every field's problems still in `details`.
- An owner could remove a member who still owed or was owed money,
  leaving a balance nobody could settle (settlements require
  membership). Now refused with **409** until they're settled.
- Logout's `clearCookie` didn't pass the same cookie attributes it was
  set with, which browsers need to actually clear it.

**Client bugs fixed**
- Expense and settlement dates defaulted to the **UTC** date and were
  frozen at page load, so in India they showed yesterday before
  5:30 AM, and a tab left open overnight kept the old date.
- Every refetch (adding a member, recording a payment) swapped the
  whole page for a spinner and lost the scroll position. Data now
  stays on screen while it reloads, and a slow old response can't
  overwrite a newer one.
- Visiting `/login` or `/register` while logged in showed the form
  again instead of going to the app.
- The Add expense button was a `<button>` inside a `<Link>` (invalid
  HTML, two tab stops).
- The payer defaulted to whoever joined the group first instead of
  you.
- A network failure showed the browser's raw "Failed to fetch", and a
  500 could show server internals in development.
- Custom request headers replaced the JSON content type instead of
  merging with it.
- "Why this settlement?" kept showing the old explanation after a
  payment was recorded.
- "Mark as paid" accepted more than the amount owed.

**UI and feedback**
- New design system in `index.css`: cards, primary/secondary/danger
  buttons with loading spinners, focus rings, avatars with initials,
  badges, skeleton loaders, and a responsive layout down to phone
  width.
- Toast confirmations for every action (group created, member added,
  expense saved, payment recorded or undone, logged out).
- In-app confirm dialogs (Esc cancels, focus starts on Cancel)
  replace `window.confirm`, and now also guard removing a member and
  undoing a payment, which previously happened on one click.
- Dashboard shows what you're owed and what you owe across groups,
  and each group card shows your balance in it.
- Add expense: participant chips, a split-type selector, a live
  per-person preview of each share (using the same largest-remainder
  rounding as the server), sensible starting values for percent and
  share splits, and a plain list of what's missing when you try to
  save an incomplete form.
- Balances: suggested payments load immediately (no extra
  "Optimize" click), balance bars, a settled-up banner, and a
  payment history with undo.
- New SettleUp favicon (replacing the Vite default) and page
  description.
- Client tests went from 2 to 45: routing, the API wrapper, date,
  currency and split helpers, Add expense, Balances, Group details
  and the visualizer.

## What's built (Phase 6)

- **Auth screens** (not in the original phase list, added as necessary
  prerequisite infrastructure — nothing else in the app works without
  a way to log in): `Login`/`Register` pages, an `AuthProvider`
  context resolving the session on load, and a `RequireAuth` route
  guard redirecting to `/login`.
- **Pages**: `Dashboard` (your groups at a glance), `Groups` (list +
  create), `GroupDetails` (total spending, settlement status, recent
  expenses, member list, add/remove members, delete group — all
  owner-gated in the UI to match the backend's authorization),
  `AddExpense`, `ExpenseDetails`, `Balances`.
- **Add-expense flow**: payer, amount, description, participant
  checkboxes, split-type selector, and a per-type config section with
  **live validation feedback** so the split's validity is never a
  guessing game — an exact split shows "Assigned ₹X of ₹Y" as you
  type, a percentage split shows a running total against 100%, and
  the submit button is disabled until the split is valid. The spec's
  8-step wizard is collapsed into one scrollable form with a review
  section at the bottom, rather than a literal multi-screen wizard —
  simpler to build and use for a form this size; noted here in case
  that trade-off is worth revisiting.
- **Resolved the Phase 3 "minor units" assumption**: the UI now
  accepts amounts in rupees (decimal) and converts to paise
  (`utils/currency.ts`) right at the API boundary — the one place
  that conversion happens, so the rest of the app stays float-free
  end to end as designed.
- **Bug found and fixed**: while wiring the UI up to real API
  responses, `GET`/`POST /api/groups*` turned out to return raw
  snake_case DB columns (`created_by`, `created_at`) instead of the
  camelCase shape every other endpoint uses — the Phase 2 tests never
  checked those specific fields, so it slipped through. Added
  `PublicGroup`/`toPublicGroup` (matching the pattern already used for
  users and expenses) and a regression test asserting the camelCase
  shape explicitly.
- 2 frontend tests updated for the new auth-gated routing (redirect to
  `/login` when logged out, `Dashboard` renders when logged in). 1
  server regression test added. 97 total tests across both packages,
  all passing.

## What's built (Phase 7)

- **Settlements are now real**: a `settlements` table records actual
  payments (separate from expenses, per the spec — recording one
  never touches expense data). `POST /api/groups/:groupId/settlements`
  ("mark as paid"), `GET .../settlements` (history),
  `DELETE .../settlements/:id` ("mark as unpaid" — undoes a record).
  Partial settlements work naturally: record less than the suggested
  amount and the residual balance is exactly `owed - paid`.
- **The balance engine now uses real settlement data** instead of the
  empty placeholder from Phase 4 — `BalanceService` pulls recorded
  settlements from the DB and passes them straight into
  `calculateBalances()`, which already supported this input from day
  one.
- **Authorization decision**: either the person who recorded a
  settlement or the group owner can undo it — not just anyone in the
  group. Not explicitly specified, so documenting the choice here.
- **UI**: the Balances page is now the full settlement experience —
  current balances, an "Optimize settlement" button that computes the
  plan on demand, a "Mark as paid" action per suggested transaction
  (with an editable, pre-filled amount for partial settlements), and
  a settlement history list with "Mark as unpaid" shown only to
  whoever's actually allowed to use it (matches the backend rule
  above, checked client-side for UX — the backend still enforces it
  either way).
- 12 new backend tests (106 total): recording a full settlement zeroes
  the balance, a partial settlement leaves the correct residual,
  `fromUserId === toUserId` rejected, a non-member `fromUserId`/
  `toUserId` rejected, non-positive amount rejected, non-member
  recording rejected (404), history listing, the recorder undoing
  their own record, the owner undoing someone else's record, a
  non-recorder non-owner blocked (403), and cross-group settlement id
  correctly 404s.
- Verified live end-to-end (not just tests): booted the real server,
  ran expense → balances → record settlement → balances update →
  history shows it → undo → balances restored, all through curl in
  the actual request sequence the UI uses.

## What's built (Phase 8)

- **`GET /api/groups/:groupId/settlements/explanation`** — the "Why
  this settlement?" data: `rawObligationCount` (before) vs
  `optimizedTransactionCount` (after), the full creditor/debtor
  breakdown, and a `steps` array narrating each matching decision the
  greedy optimizer made, with running remaining-balance figures for
  both sides of each transfer.
- **No algorithm duplication**: rather than re-implementing the
  matching logic to capture a trace, the explanation replays the
  already-deterministic `optimizeSettlements()` output in order,
  reconstructing the before/after state at each step. The optimizer
  itself didn't change.
- **"Raw obligation" definition** (not specified in the brief, so
  documenting the choice): one obligation per (expense, participant)
  pair where the participant isn't the payer — the payer's own share
  of their own expense isn't a debt to anyone. Verified live: two
  ₹900 three-way-equal-split expenses produce exactly 4 raw
  obligations, reduced to 2 final transactions.
- **UI**: a collapsible "Why this settlement?" section on the
  Balances page (fetches on first expand, not eagerly) showing the
  before/after counts, creditors/debtors, and the matching-decision
  narrative in plain language.
- 4 new backend tests (110 total): the worked 4-obligations-to-
  2-transactions example above, an already-settled group showing an
  empty explanation, non-member access denied (404), and
  unauthenticated access denied (401).
- Verified live end-to-end through curl in the real request sequence.

## A note on project scope

This project was originally planned as a 22-phase build. After
Phase 5 we briefly narrowed it to a handful of high-value phases
(7, 8, 9, then demo mode and deployment). From Phase 10 onward we're
back to building every phase of the plan in order. The detailed
wording of the original plan for Phases 10 to 22 wasn't kept, so each
phase's scope is designed from its name, and the decisions are
written down in that phase's section below.

## What's built (Phase 5)

- **Settlement optimizer** (`algorithm/settlementOptimizer.ts`): pure
  `optimizeSettlements()` function, greedy creditor/debtor matching.
  Repeatedly pays the largest remaining debtor to the largest
  remaining creditor until every balance is zero. Deterministic
  (ties broken by userId), and explicitly documented as NOT
  guaranteed-minimal in every case — that's the harder exact-solver
  problem deferred to Phase 13, per the spec's caution about not
  overclaiming optimality.
- `GET /api/groups/:groupId/settlements/plan` — membership-gated,
  returns the reduced transaction list with `fromName`/`toName` for
  display.
- 15 new tests (94 total): 11 unit tests directly on the optimizer,
  including one that reproduces the exact worked example from the
  spec (A +500, B +100, C -300, D -300 → C→A 300, D→A 200, D→B 100 —
  greedy matches it exactly) and invariant-based tests checked against
  every case (total outgoing = total positive balance, applying the
  plan zeroes every balance, no non-positive transfers, no
  self-payment, deterministic output for repeated runs), plus 4
  integration tests through the real API.

## What's built (Phase 4)

- **Balance engine** (`algorithm/balanceCalculator.ts`): pure
  `calculateBalances()`, no DB/Express dependency. Already accepts an
  optional settlements list (unused for now — no settlements table
  yet; that's Phase 7).
- `GET /api/groups/:groupId/balances`.
- Shared `requireGroupMembership()` helper used by all services.

## What's built (Phase 3)

- **Split calculator** (`services/splitCalculator.ts`): equal, exact,
  percentage, and share-based splits, using "largest remainder"
  apportionment so a split always sums to exactly the total.
- **Expenses**: create/list/get endpoints, all validated against
  group membership.
- **Assumption made**: the API accepts `amount` as an integer in minor
  currency units directly from the client.

## What's built (Phase 2)

- **Auth**: register/login/logout via session cookies, bcrypt hashing.
- **Groups & membership**: full CRUD, owner-only authorization,
  last-owner-removal guard, non-member access returns 404.

## What's built (Phase 1)

- Express app foundation, SQLite + migrations, health endpoint.
- React app shell: router, nav, `Dashboard`/`Groups`/404 pages.

## Known limitations / not yet done

- Deleting an expense can't be undone. If two people save the same
  expense, the last save wins. The activity history shows old titles and
  amounts, but not other changes, such as who an expense was split with
- A group's owner can't leave it or hand it to someone else, only delete it
- No email verification: sign-up doesn't check that the address is yours
- Password reset needs a Brevo account to send real emails. If sending
  fails, the reason is only in the server's log
- Only the group owner can create an invite link, and there's one per
  group at a time
- Rate limit counts live in memory, so they reset when the server
  restarts and aren't shared between instances. Guesses at one account
  spread over many IP addresses aren't stopped
- With more than 18 people left after exact pairs are removed, the
  settlement plan is short but not always provably the fewest
- Payment rules only cover pairs. There's no limit on how many payments
  one person makes or how large a payment can be, and the public
  visualizer doesn't have rules
- Speed test times come from whatever machine the server runs on, and
  can be off if it was busy at that moment. Only a restart measures again
- No PDF export (CSV only), and one receipt per expense
- Receipts live in the database, which is fine at 2 MB each for a
  small app but would move to object storage (e.g. S3) at scale
- A recurring schedule can't be edited; stop it and set up a new one.
  The expenses it already added can be edited one at a time
- Analytics covers the whole group history; there's no date-range
  filter or per-person "my spending across all groups" view yet
- Rupees only. Expenses saved in another currency before that was
  enforced are still added up as if they were INR
- No deployment yet — see the scope note above for what's next
- No demo data yet (Phase 19), so a new visitor has to register and
  create a group to see the main app
- Live updates are in-process: with more than one server instance,
  each would only notify its own sockets. Fine for a single instance
  (the Render plan); scaling out would need the Socket.IO Redis adapter
- Events sent while a tab was disconnected aren't replayed. The tab
  refetches everything when it reconnects instead, so data is correct
  but the toasts for what happened meanwhile are skipped (the activity
  page has them)
