# SettleUp

A group expense-sharing and debt-settlement app. The core technical
piece is the settlement optimizer, which turns a group's raw
expense obligations into a reduced set of final payments.

**Status: Phase 9 (Algorithm Visualizer) complete**, plus a
stabilization and UI pass over everything built so far. Anyone can
now try the settlement algorithm at `/algorithm` without an account.
Next up: Phase 19 (demo mode), Phase 21 (deployment), and a light
Phase 15 security pass.

## Stack

- **Backend:** Node.js, Express, TypeScript, SQLite (`better-sqlite3`)
- **Frontend:** React, Vite, TypeScript, React Router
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

This project was originally planned as a 22-phase build (see the full
phase list this README's structure follows). After Phase 5, we
deliberately stopped following that plan phase-by-phase: for a
portfolio project, a finished, well-tested 6-phase app demonstrates
more than a partially-built 22-phase one, and the time saved is
better spent on a second/third project and on shipping this one
(deployment, a polished README with the algorithm explained clearly,
maybe a live demo link) rather than adding more feature surface.
Settlement history/"mark as paid" (Phase 7), analytics (Phase 10),
and the exact-solver optimizer (Phase 13) are the most natural next
additions if this project gets picked back up, but they are not
planned as an immediate next phase the way Phases 1–6 were.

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

- No expense update/delete, either in the API or the UI
- No CSRF protection, no rate limiting, no email verification/password
  reset
- The optimizer is greedy only — no exact/minimal-transaction-count
  solver
- No analytics, no CSV/PDF export, no receipt attachments
- No deployment yet — see the scope note above for what's next
- The visualizer only runs the greedy optimizer; there's no
  side-by-side with an exact solver
- No demo data yet (Phase 19), so a new visitor has to register and
  create a group to see the main app
