---
description: Add a database change as a new migration, with tests, following the governance rules
argument-hint: <what the change does>
---

Make this database change: $ARGUMENTS

1. Re-read the governance rules in `docs/project-guide.md`. If the change would break one, stop and explain which rule and why before writing anything.
2. Create the file with `supabase migration new <short_snake_case_name>`. Never edit an existing migration.
3. Write the SQL:
   - New tables: `enable row level security` and explicit policies in the same file.
   - New tables and views: explicit grants to `anon` / `authenticated`; nothing private to `anon`.
   - Rules: CHECK constraints when one row is enough, otherwise a trigger whose error starts with `rule:` and says what to do.
   - Functions that read other rows: `security definer set search_path = public`.
4. Add pgTAP tests in `supabase/tests/` that show the bad case is blocked and the good case works. Update `plan(n)`.
5. Run `supabase db reset` then `supabase test db`. Fix until every test passes.
6. Reply with: what changed, which files to read in what order, and the test output summary.
