---
description: Add submission types to the controlled list
argument-hint: <family>: <name>[, <name> ...]   e.g. "choke: von flue, gogoplata"
---

Add these submission types: $ARGUMENTS

1. Check `supabase/seed.sql` and existing migrations for duplicates or near-duplicates (spelling, "RNC" vs "rear naked choke"). If one exists, say so and don't add it.
2. Families in use: choke, arm lock, leg lock, other. Use one of these unless the user names a new family.
3. Names are lowercase, spelled out in full (no abbreviations).
4. Create a migration with `supabase migration new add_sub_types_<short_name>` containing an `insert into sub_type (family, name) values ... on conflict (name) do nothing;`. Production gets new sub types through migrations, not seed.sql.
5. Run `supabase db reset` and `supabase test db`.
6. Reply with the list added.
