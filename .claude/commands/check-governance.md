---
description: Review the current changes against the league's data governance rules
---

Review the changes on this branch (`git diff main...HEAD` plus anything uncommitted) against the governance rules in `docs/project-guide.md`.

For each rule, say pass, fail or not affected. For every fail, quote the file and line, explain the problem in one or two sentences, and suggest the fix.

Also check:
- every new table has RLS enabled and policies
- every new rule has a pgTAP test for both the blocked and the allowed case
- no migration that already exists on `main` was edited
- no private athlete data (legal name, email, phone) reaches anything the `anon` role can read

Finish with a one-line verdict: safe to merge, or what has to change first.
