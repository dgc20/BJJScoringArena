-- pgTAP tests for pausing the clock.
-- now() is frozen inside a transaction, so tests that need elapsed time move
-- the timestamps back by hand (as the table owner) instead of waiting.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id) values
    ('00000000-0000-0000-0000-0000000000a1'),  -- admin
    ('00000000-0000-0000-0000-0000000000a2'),  -- scorer
    ('00000000-0000-0000-0000-0000000000a3');  -- signed in, not staff
insert into staff values
    ('00000000-0000-0000-0000-0000000000a1', 'admin'),
    ('00000000-0000-0000-0000-0000000000a2', 'scorer');
insert into venue (venue_id, name) values ('10000000-0000-0000-0000-000000000001', 'Test Gym');
insert into card (card_id, venue_id, event_date, title, status) values
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2027-01-10', 'Live card', 'live'),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2027-02-10', 'Draft card', 'draft');
insert into athlete (athlete_id, display_name, consent_publish) values
    ('30000000-0000-0000-0000-00000000000a', 'Alpha', true),
    ('30000000-0000-0000-0000-00000000000b', 'Bravo', true);
insert into bout (bout_id, card_id, bout_order, athlete_a, athlete_b, round_length_s) values
    ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1,
     '30000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000b', 300),
    ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 1,
     '30000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000b', 300);
-- A paused period on the draft card, which the public must not see.
insert into bout_period (bout_id, period_no) values ('40000000-0000-0000-0000-000000000002', 1);
insert into bout_pause (bout_id, period_no) values ('40000000-0000-0000-0000-000000000002', 1);

-- ---------------------------------------------------------------------------
-- Pause and resume, as the scorer
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', true);

select scorer_call_on_deck('40000000-0000-0000-0000-000000000001');
select throws_ok($$select scorer_pause_period('40000000-0000-0000-0000-000000000001')$$,
    'rule: no period is running', 'cannot pause before a period starts');

select scorer_start_period('40000000-0000-0000-0000-000000000001');
select throws_ok($$select scorer_resume_period('40000000-0000-0000-0000-000000000001')$$,
    'rule: the clock is not paused', 'cannot resume a running clock');
select lives_ok($$select scorer_pause_period('40000000-0000-0000-0000-000000000001')$$,
    'scorer can pause a running period');
select throws_ok($$select scorer_pause_period('40000000-0000-0000-0000-000000000001')$$,
    'rule: the clock is already paused', 'cannot pause twice');
select throws_ok($$select scorer_start_period('40000000-0000-0000-0000-000000000001')$$,
    'rule: period 2 can only start after period 1 has ended', 'cannot skip ahead while paused');

-- RLS: no direct writes for scorers.
select throws_like(
    $$insert into bout_pause (bout_id, period_no) values ('40000000-0000-0000-0000-000000000001', 1)$$,
    '%row-level security%', 'scorer cannot insert a pause directly');
update bout_pause set resumed_at = now() where bout_id = '40000000-0000-0000-0000-000000000001';
delete from bout_pause where bout_id = '40000000-0000-0000-0000-000000000001';
select is((select count(*)::int from bout_pause
            where bout_id = '40000000-0000-0000-0000-000000000001' and resumed_at is null), 1,
    'scorer cannot edit or delete a pause directly');

-- ---------------------------------------------------------------------------
-- The numbers behind the public clock. Started 100s ago, paused 40s ago = 1:00.
-- ---------------------------------------------------------------------------
reset role;
update bout_period set started_at = now() - interval '100 seconds'
 where bout_id = '40000000-0000-0000-0000-000000000001';
update bout_pause set paused_at = now() - interval '40 seconds'
 where bout_id = '40000000-0000-0000-0000-000000000001';

set local role anon;
select set_config('request.jwt.claims', '', true);
select is((select period_paused_at - period_started_at from card_running_order), interval '60 seconds',
    'public view: clock is frozen at the pause');
select is((select period_paused_s from card_running_order), 0::numeric,
    'public view: an open pause is not counted as finished');
select is((select count(*)::int from bout_pause), 1, 'public sees pauses on published cards only');
select throws_like($$select scorer_pause_period('40000000-0000-0000-0000-000000000001')$$,
    '%permission denied%', 'public cannot call the pause function');
select throws_like($$select scorer_resume_period('40000000-0000-0000-0000-000000000001')$$,
    '%permission denied%', 'public cannot call the resume function');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3"}', true);
select throws_ok($$select scorer_resume_period('40000000-0000-0000-0000-000000000001')$$,
    'rule: only staff can run the clock', 'a signed-in non-staff user cannot resume');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', true);
select lives_ok($$select scorer_resume_period('40000000-0000-0000-0000-000000000001')$$,
    'scorer can resume a paused period');
select ok((select period_paused_at is null and period_paused_s = 40 from card_running_order
            where bout_id = '40000000-0000-0000-0000-000000000001'),
    'after resuming, the 40s pause is counted and the clock is running');

-- ---------------------------------------------------------------------------
-- Ending a period while paused
-- ---------------------------------------------------------------------------
select scorer_pause_period('40000000-0000-0000-0000-000000000001');
select lives_ok($$select scorer_end_period('40000000-0000-0000-0000-000000000001')$$,
    'a paused period can be ended');
select is((select count(*)::int from bout_pause
            where bout_id = '40000000-0000-0000-0000-000000000001' and resumed_at is null), 0,
    'ending the period closes the open pause');
select throws_ok($$select scorer_pause_period('40000000-0000-0000-0000-000000000001')$$,
    'rule: no period is running', 'cannot pause between periods');

select scorer_start_period('40000000-0000-0000-0000-000000000001');
select is((select period_paused_s from card_running_order
            where bout_id = '40000000-0000-0000-0000-000000000001'), 0::numeric,
    'pauses do not carry over to the next period');

-- An injury stoppage: the result is saved while the clock is paused.
select scorer_pause_period('40000000-0000-0000-0000-000000000001');
insert into bout_result (bout_id, method, winner_id, entered_by) values
    ('40000000-0000-0000-0000-000000000001', 'injury', '30000000-0000-0000-0000-00000000000a',
     '00000000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from bout_pause
            where bout_id = '40000000-0000-0000-0000-000000000001' and resumed_at is null), 0,
    'saving a result while paused closes the pause');

-- ---------------------------------------------------------------------------
-- Admins can fix pauses, but the rules still apply to them.
-- Period 1 ran from 100s ago until now; its first pause covers the last 40s.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);
select throws_ok(
    $$insert into bout_pause (bout_id, period_no, paused_at, resumed_at) values
      ('40000000-0000-0000-0000-000000000001', 1, now() - interval '101 seconds', now() - interval '90 seconds')$$,
    'rule: a pause cannot begin before its period started', 'a pause must start inside its period');
select throws_ok(
    $$insert into bout_pause (bout_id, period_no, paused_at) values
      ('40000000-0000-0000-0000-000000000001', 1, now() - interval '90 seconds')$$,
    'rule: period 1 has already ended', 'an ended period cannot be left paused');
select throws_like(
    $$insert into bout_pause (bout_id, period_no, paused_at, resumed_at) values
      ('40000000-0000-0000-0000-000000000001', 1, now() - interval '50 seconds', now() - interval '30 seconds')$$,
    '%no_overlapping_pauses%', 'pauses cannot overlap');
select throws_ok(
    $$update bout_period set ended_at = now() - interval '20 seconds'
       where bout_id = '40000000-0000-0000-0000-000000000001' and period_no = 1$$,
    'rule: a period cannot end before its last pause', 'a period cannot be shortened past a pause');

select * from finish();
rollback;
