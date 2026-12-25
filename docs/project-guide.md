# BJJ Scoring Arena

Scoring and results app for a submission-only jiu-jitsu league: superfight cards,
best of 3 rounds, one mat. Two faces on one database:

- **Scorer console** (staff): run the clock, capture the tap, save the result.
- **Public card view** (no login): bout order, venue, live status, final results.

Design doc: https://claude.ai/code/artifact/658ee69b-469f-48df-a568-0d2496630006

## Bout format

`bout_outcome()` in the database is the only place that decides this; the app shows what it says.

- A submission wins the **round** and ends it. A round with no submission is a draw.
- Most round wins takes the bout: 2 ends it early, and 1–0 after 3 rounds also wins.
- 0–0 after 3 rounds: a standard bout is a **draw**; a championship bout goes to overtime.
- 1–1 after 3 rounds: overtime.
- One overtime, 5 minutes, submission only. No submission: **no decision** in a standard bout, **referee decision** (who was more active) in a championship bout.
- DQ, forfeit and injury end the bout at any point.
- `bout.is_championship` marks a championship bout. It is separate from `is_main_event`.

## Stack

- Supabase (Postgres, Auth, Realtime). All business rules live in the database.
- React + Vite PWA in `app/` (public card view, staff login, admin card builder, scorer console). Deployed to GitHub Pages.
- Tests: pgTAP in `supabase/tests/`, run with `supabase test db`.

## Layout

```
supabase/
  migrations/   # schema, rules (triggers), permissions (RLS), in that order
  tests/        # pgTAP tests; every rule has at least one test that tries to break it
  seed.sql      # local-only sample data, never reaches production
app/
  src/lib/        # supabase.ts (client), api.ts (public reads or demo data), auth.ts (login + role),
                  # admin.ts (admin writes), scorer.ts (scorer_* functions), clock.ts (server time),
                  # schedule.ts + cardBuilder.ts + result.ts (pure logic, unit tested)
  src/pages/      # CardList, CardPage, StaffGate (login + role check), admin/, scorer/
  src/components/ # BoutCard
docs/
  project-guide.md   # this file (CLAUDE.md imports it)
.claude/
  settings.json      # what Claude Code may run without asking
  commands/          # /new-migration, /add-sub-type, /check-governance
```

## Commands

```bash
supabase start            # local stack (needs Docker)
supabase db reset         # rebuild local db from migrations + seed
supabase test db          # run pgTAP tests
supabase migration new <name>
cd app && npm run dev     # app on localhost:5173 (demo data unless VITE_SUPABASE_* set in app/.env.local)
cd app && npm test        # unit tests
```

Deploys: `app.yml` publishes the app to GitHub Pages on merge to main; `db-deploy.yml` pushes new migrations to production Supabase after the tests pass (once its secrets are set).

Never run `supabase db push` or anything with `--linked` without asking: it changes production.

## Governance rules (do not weaken these)

These are the point of the project. A change that breaks one needs the user's explicit OK.

1. **Results are append-only.** No UPDATE or DELETE on `bout_result`, ever (a trigger enforces it, admins included). A correction is a new row with `supersedes_result_id` pointing at the row it replaces. The current result is the row nothing supersedes (`current_result` view). The same goes for `round_finish` (one row per submission, `supersedes_finish_id`, `current_finish` view). Correcting a finish does not rewrite the bout's result: if the deciding submission or the winner changes, correct both.
2. **Rules live in the database, not the UI.** Validation goes in CHECK constraints or triggers; the app only displays the `rule: ...` error messages. A frontend check is a convenience, never the only guard.
3. **Sub time = match clock**, stored as `sub_period` (1–3 regulation, 4+ overtime) + `sub_time_s` into that period. Never wall-clock time. On `round_finish` that is `period_no` + `time_s`. `total_elapsed_s` is computed in `result_detail`, never stored.
4. **Controlled values only.** `method` is an enum; submissions reference `sub_type`. No free-text submission names. New sub types go in a migration.
5. **Stable IDs.** Athletes are keyed by `athlete_id`, never by name. Belt and weight are stored on the bout as of fight night.
6. **Lineage.** Every result has a `source`: `live` (scorer console), `sheet` (imported), `video` (checked against card video). Live rows must have `entered_by`.
7. **Privacy.** Public sees an athlete only if `consent_publish`. Legal name, email, phone live in `athlete_private` (staff only). Never add private columns to `athlete`.
8. **Scorers act through functions.** Scorers have no direct UPDATE on `bout`, `bout_period` or `bout_pause`; they use `scorer_call_on_deck`, `scorer_start_period`, `scorer_pause_period`, `scorer_resume_period`, `scorer_end_period`. Admin is the only role with table-wide writes. Admin edits that take several writes are functions too (`admin_reorder_bouts`, `admin_update_athlete`), so they save whole or not at all; a bout keeps its place in the order once it is called on deck.
9. **RLS on every table.** A new table gets `enable row level security` and explicit policies in the same migration.

## App conventions

- The app never enforces a rule on its own; it shows the database's `rule:` errors.
- Public pages read `card_running_order`, never raw tables, so RLS on the view's tables decides what shows.
- Staff pages sit under `/admin` (admins) and `/scorer` (all staff) inside `StaffGate`.
- Anything that shows or captures match time uses `useServerNow` (`clock.ts`), never `Date.now()`: phone clocks are wrong by seconds. Hiding a screen is a convenience; RLS is what stops a non-admin.
- Logic that can be pure (time estimates, labels) lives in `app/src/lib/` with unit tests.
- Without Supabase env vars the app runs on demo data; keep demo data in `app/src/lib/demo.ts` realistic.

## Conventions

- Migrations are append-only too: never edit a migration that's been pushed; add a new one.
- New tables and views get explicit `grant`s in the same migration (Supabase no longer adds them). Grants pick the tables, RLS picks the rows. Nothing private is granted to `anon`.
- Error messages from rules start with `rule:` and say what to do, in plain words.
- Trigger and helper functions that read other rows are `security definer set search_path = public`.
- Every new rule ships with a pgTAP test that proves it blocks the bad case and allows the good one.
- RLS doesn't raise on a blocked UPDATE/SELECT, it just matches zero rows: test those by checking the data afterwards.
- SQL style: lowercase keywords, snake_case, comments explain *why*.

## Working with Dan

Dan is a data engineer (T-SQL, Azure, CI/CD). He likes a short explanation of what changed and why, plus the order to read the files in. Keep PRs small: one concern each.

## Status (Dec 22, 2026)

Done and merged:
- PR #1: schema, governance rules (triggers), RLS, 25 pgTAP tests, Claude Code setup
- PR #2: `card_running_order` view + realtime, public card view app, deploy workflows. App live at https://dgc20.github.io/BJJScoringArena/ (demo data until Supabase is connected)

Next, in order:
1. Connect Supabase: create the project, set repo variables `SUPABASE_URL`, `SUPABASE_ANON_KEY` and secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`, re-run `db-deploy` and `app`. Disable public sign-ups in Supabase Auth (only staff log in).
2. Scorer console (`app/src/pages/scorer/`): queue, clock, round scoring, overtime, referee decision and undo countdown are done. Still to do: offline queue.
3. Admin console: building and publishing cards is done. So are the bout order and editing athletes (name, gym, consent). Still to do: manage staff, edit a bout's weight and belts, enter video timestamps, corrections (new row superseding the old).
4. Backfill from the Google Sheet (waiting on its column layout): import with `source = 'sheet'`, rows that break a rule go to a review file instead of being forced in.
5. Analytics views: finish rate per card, finishes by round, time to finish by sub type, athlete records. Count submissions from `current_finish`, not `bout_result` (which keeps only the deciding one).

## Open decisions

- Backfill from the Google Sheet waits until we have its column layout.
- Card video host (YouTube, Drive) for `video_ts_s` links.
