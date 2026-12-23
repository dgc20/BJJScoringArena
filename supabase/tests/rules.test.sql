-- pgTAP tests for the governance rules. Run with:  supabase test db
-- Each test tries something the rules must allow or block.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- ---------------------------------------------------------------------------
-- Fixtures (run as the migration owner, so RLS doesn't apply yet)
-- ---------------------------------------------------------------------------
insert into auth.users (id) values
    ('00000000-0000-0000-0000-0000000000a1'),  -- admin
    ('00000000-0000-0000-0000-0000000000a2'),  -- scorer
    ('00000000-0000-0000-0000-0000000000a3');  -- signed in, not staff
insert into staff values
    ('00000000-0000-0000-0000-0000000000a1', 'admin'),
    ('00000000-0000-0000-0000-0000000000a2', 'scorer');

insert into venue (venue_id, name) values ('10000000-0000-0000-0000-000000000001', 'Test Gym');
insert into card (card_id, venue_id, event_date, title, status) values
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2027-01-10', 'Live card',  'live'),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2027-02-10', 'Draft card', 'draft');

insert into athlete (athlete_id, display_name, consent_publish) values
    ('30000000-0000-0000-0000-00000000000a', 'Alpha', true),
    ('30000000-0000-0000-0000-00000000000b', 'Bravo', true),
    ('30000000-0000-0000-0000-00000000000c', 'Charlie', true),
    ('30000000-0000-0000-0000-00000000000d', 'Delta', false),
    ('30000000-0000-0000-0000-00000000000e', 'Echo', true),
    ('30000000-0000-0000-0000-00000000000f', 'Foxtrot', true);
insert into athlete_private (athlete_id, legal_name) values
    ('30000000-0000-0000-0000-00000000000a', 'Private Name');

insert into bout (bout_id, card_id, bout_order, athlete_a, athlete_b, round_length_s, ot_length_s, regulation_periods) values
    -- one round, so a single submission decides it; format.test.sql covers best of 3
    ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1,
     '30000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000b', 300, null, 1),
    ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 2,
     '30000000-0000-0000-0000-00000000000c', '30000000-0000-0000-0000-00000000000d', 300, null, 3);
insert into bout (bout_id, card_id, bout_order, athlete_a, athlete_b, round_length_s, ot_length_s) values
    ('40000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', 3,
     '30000000-0000-0000-0000-00000000000e', '30000000-0000-0000-0000-00000000000f', 300, 120);

-- ---------------------------------------------------------------------------
-- Card building rules
-- ---------------------------------------------------------------------------
select throws_like(
    $$insert into bout (card_id, bout_order, athlete_a, athlete_b, round_length_s)
      values ('20000000-0000-0000-0000-000000000002', 1,
              '30000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 300)$$,
    '%bout_check%', 'an athlete cannot fight themselves');

select throws_like(
    $$insert into bout (card_id, bout_order, athlete_a, athlete_b, round_length_s)
      values ('20000000-0000-0000-0000-000000000001', 9,
              '30000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000c', 300)$$,
    'rule: an athlete can only fight once per card', 'an athlete fights once per card');

-- ---------------------------------------------------------------------------
-- Fight night, as the scorer
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', true);

select throws_like(
    $$select scorer_start_period('40000000-0000-0000-0000-000000000001')$$,
    'rule: call the bout on deck first%', 'clock cannot start before the bout is on deck');

select lives_ok($$select scorer_call_on_deck('40000000-0000-0000-0000-000000000001')$$,
    'scorer can call a bout on deck');

select is(scorer_start_period('40000000-0000-0000-0000-000000000001'), 1::smallint,
    'first period is period 1');

select throws_like(
    $$select scorer_start_period('40000000-0000-0000-0000-000000000001')$$,
    'rule: period 2 can only start after period 1 has ended', 'periods start in order');

-- RLS doesn't error on a blocked UPDATE, it just matches zero rows.
update bout set round_length_s = 60 where bout_id = '40000000-0000-0000-0000-000000000001';
select is((select round_length_s from bout where bout_id = '40000000-0000-0000-0000-000000000001'), 300,
    'scorer cannot edit a bout directly');

select throws_like(
    $$insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, entered_by)
      values ('40000000-0000-0000-0000-000000000003', 'submission', '30000000-0000-0000-0000-00000000000e',
              1, 2, 30, '00000000-0000-0000-0000-0000000000a2')$$,
    'rule: sub recorded in period 2 but the clock only reached period 0', 'sub period must have been reached');

select throws_like(
    $$insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, entered_by)
      values ('40000000-0000-0000-0000-000000000001', 'submission', '30000000-0000-0000-0000-00000000000a',
              1, 1, 301, '00000000-0000-0000-0000-0000000000a2')$$,
    'rule: sub time 301s is longer than period 1 (300s)', 'sub time fits in the period');

select throws_like(
    $$insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, entered_by)
      values ('40000000-0000-0000-0000-000000000001', 'submission', '30000000-0000-0000-0000-00000000000c',
              1, 1, 30, '00000000-0000-0000-0000-0000000000a2')$$,
    'rule: winner must be one of the two athletes in this bout', 'winner is in the bout');

select lives_ok(
    $$insert into round_finish (bout_id, period_no, winner_id, sub_type_id, time_s, entered_by)
      values ('40000000-0000-0000-0000-000000000001', 1, '30000000-0000-0000-0000-00000000000a', 1, 120,
              '00000000-0000-0000-0000-0000000000a2')$$,
    'a valid submission saves');

select is((select status::text from bout where bout_id = '40000000-0000-0000-0000-000000000001'), 'final',
    'saving a result closes the bout');

select throws_like(
    $$insert into bout_result (bout_id, method, entered_by)
      values ('40000000-0000-0000-0000-000000000001', 'draw', '00000000-0000-0000-0000-0000000000a2')$$,
    '%', 'a bout gets only one original result');

select throws_like(
    $$insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, entered_by, supersedes_result_id)
      values ('40000000-0000-0000-0000-000000000001', 'submission', '30000000-0000-0000-0000-00000000000a',
              1, 1, 125, '00000000-0000-0000-0000-0000000000a2', (select result_id from bout_result))$$,
    '%row-level security%', 'scorer cannot correct a result');

-- ---------------------------------------------------------------------------
-- Corrections and audit, as the admin
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);

select throws_like(
    $$update bout_result set sub_time_s = 125 where bout_id = '40000000-0000-0000-0000-000000000001'$$,
    'rule: results are append-only%', 'results cannot be edited, even by an admin');

select throws_like(
    $$delete from bout_result where bout_id = '40000000-0000-0000-0000-000000000001'$$,
    'rule: results are append-only%', 'results cannot be deleted, even by an admin');

select lives_ok(
    $$insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, video_ts_s,
                               source, entered_by, supersedes_result_id)
      values ('40000000-0000-0000-0000-000000000001', 'submission', '30000000-0000-0000-0000-00000000000a',
              1, 1, 125, 845, 'video', '00000000-0000-0000-0000-0000000000a1', (select result_id from bout_result))$$,
    'admin can correct a result with a new row');

select is((select sub_time_s from current_result where bout_id = '40000000-0000-0000-0000-000000000001'), 125,
    'the correction is now the current result');

select is((select count(*)::int from bout_result where bout_id = '40000000-0000-0000-0000-000000000001'), 2,
    'the original row is kept for the audit trail');

select throws_like(
    $$insert into bout_result (bout_id, method, winner_id, sub_period, sub_time_s, source, entered_by)
      values ('40000000-0000-0000-0000-000000000003', 'submission', '30000000-0000-0000-0000-00000000000e',
              1, 30, 'sheet', '00000000-0000-0000-0000-0000000000a1')$$,
    '%submission_fields%', 'a submission needs a sub type');

-- Overtime needs an OT length; and OT subs add up after regulation.
select throws_like(
    $$insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, source)
      values ('40000000-0000-0000-0000-000000000002', 'submission', '30000000-0000-0000-0000-00000000000c',
              1, 4, 30, 'sheet')$$,
    'rule: sub is in overtime but the bout has no overtime length set', 'overtime needs an OT length');

insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, source)
values ('40000000-0000-0000-0000-000000000003', 'submission', '30000000-0000-0000-0000-00000000000e',
        14, 4, 30, 'sheet');

select is((select total_elapsed_s from result_detail where bout_id = '40000000-0000-0000-0000-000000000003'), 930,
    'an OT sub at 0:30 = 3 x 300s regulation + 30s');

-- ---------------------------------------------------------------------------
-- What the public can see
-- ---------------------------------------------------------------------------
set local role anon;
select set_config('request.jwt.claims', '', true);

select is((select count(*)::int from card), 1, 'public sees the live card but not the draft');

select is((select count(*)::int from athlete where athlete_id = '30000000-0000-0000-0000-00000000000d'), 0,
    'public cannot see an athlete who has not consented');

select throws_like($$select * from athlete_private$$, 'permission denied%',
    'public cannot read private athlete details');

select throws_like($$select * from staff$$, 'permission denied%', 'public cannot read the staff list');

select throws_like($$insert into gym (name) values ('Hacked')$$, 'permission denied%',
    'public cannot write');

select isnt_empty($$select 1 from current_result$$, 'public can read results');

-- ---------------------------------------------------------------------------
-- Signed in but not staff: may reach the tables, but RLS shows and saves nothing
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3"}', true);

select is_empty($$select 1 from athlete_private$$, 'non-staff user sees no private athlete details');

select throws_like($$insert into gym (name) values ('Hacked')$$, '%row-level security%',
    'non-staff user cannot write');

-- The starter list has to come from a migration, or production has no sub types.
select is((select count(*)::int from sub_type), 21, 'starter submission list is loaded');

select * from finish();
rollback;
