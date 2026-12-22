-- =============================================================================
-- What a brand-new Supabase project needs that a local database hid:
--   1. explicit grants: new projects no longer grant the API roles access to
--      new tables, so every read would fail with "permission denied"
--   2. the starter submission list: it lived in seed.sql, which db push skips,
--      so production would have had no sub types to record
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Grants say which tables a role may touch; the RLS policies still decide
--    which rows. anon = public, authenticated = anyone signed in.
-- -----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select on
    venue, mat, gym, athlete, athlete_affiliation, sub_type,
    card, bout, bout_period, bout_result,
    current_result, result_detail, card_running_order
to anon, authenticated;

-- Staff-only tables: nothing for anon, so the public is refused outright
-- instead of relying on RLS alone.
grant select on staff, athlete_private to authenticated;

-- Writes go through RLS: admins everywhere, scorers only new live results.
-- bout_result includes update and delete on purpose: the append-only trigger
-- blocks both for everyone, and its "rule:" message says what to do instead.
grant insert, update, delete on
    staff, venue, mat, gym, athlete, athlete_private, athlete_affiliation,
    sub_type, card, bout, bout_period, bout_result
to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Starter submission list (moved from seed.sql).
-- -----------------------------------------------------------------------------
insert into sub_type (family, name) values
    ('choke',     'rear naked choke'),
    ('choke',     'guillotine'),
    ('choke',     'arm triangle'),
    ('choke',     'triangle choke'),
    ('choke',     'darce'),
    ('choke',     'anaconda'),
    ('choke',     'north-south choke'),
    ('choke',     'bow and arrow'),
    ('choke',     'ezekiel'),
    ('arm lock',  'armbar'),
    ('arm lock',  'kimura'),
    ('arm lock',  'americana'),
    ('arm lock',  'omoplata'),
    ('leg lock',  'inside heel hook'),
    ('leg lock',  'outside heel hook'),
    ('leg lock',  'straight ankle lock'),
    ('leg lock',  'kneebar'),
    ('leg lock',  'toe hold'),
    ('leg lock',  'calf slicer'),
    ('other',     'neck crank'),
    ('other',     'verbal tap')
on conflict (name) do nothing;
