# BJJ Scoring Arena

Scoring console and public card view for a submission-only jiu-jitsu league.
Supabase backend; the data governance rules are enforced in the database and covered by tests.

## Run it locally

Needs Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development).

```bash
supabase start        # local Postgres, Auth, Realtime
supabase db reset     # apply migrations + seed
supabase test db      # run the governance tests
```

## Read the database in this order

1. `supabase/migrations/20261221180000_core_schema.sql`: tables and single-row rules
2. `supabase/migrations/20261221180100_rules.sql`: cross-row rules (triggers) and the analytics views
3. `supabase/migrations/20261221180200_rls.sql`: who can see and do what
4. `supabase/tests/rules.test.sql`: each rule being tried and blocked

## The app

Public card view: https://dgc20.github.io/BJJScoringArena/ (demo data until Supabase is connected).

```bash
cd app && npm install && npm run dev
```

## Staff login

Staff sign in at `#/admin` with a link sent by email. One-time setup in the Supabase dashboard:

1. Authentication > URL Configuration: set the Site URL to `https://dgc20.github.io/BJJScoringArena/`.
2. Authentication > Sign In / Providers: turn off new user sign-ups.
3. Authentication > Users: add each staff member by email.
4. SQL editor, once per person (`admin` or `scorer`):

```sql
insert into staff (user_id, role)
select id, 'admin' from auth.users where email = 'you@example.com';
```

Supabase's built-in email only reaches members of your Supabase organization. Set up custom SMTP before inviting anyone else.

## Working with Claude Code

Project rules are in `docs/project-guide.md`, and `CLAUDE.md` imports it.
Slash commands: `/new-migration`, `/add-sub-type`, `/check-governance`.
