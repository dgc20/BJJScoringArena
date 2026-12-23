-- pgTAP tests for the bout format: best of 3 rounds, overtime, championship bouts.
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

insert into auth.users (id) values
    ('00000000-0000-0000-0000-0000000000a1'),  -- admin
    ('00000000-0000-0000-0000-0000000000a2');  -- scorer
insert into staff values
    ('00000000-0000-0000-0000-0000000000a1', 'admin'),
    ('00000000-0000-0000-0000-0000000000a2', 'scorer');
insert into venue (venue_id, name) values ('10000000-0000-0000-0000-000000000001', 'Test Gym');
insert into athlete (athlete_id, display_name, consent_publish) values
    ('30000000-0000-0000-0000-00000000000a', 'Alpha', true),
    ('30000000-0000-0000-0000-00000000000b', 'Bravo', true),
    ('30000000-0000-0000-0000-00000000000c', 'Charlie', true);

-- One live card per scenario, each with one Alpha vs Bravo bout. 11 and up are championship bouts.
create function pg_temp.id(kind int, n int) returns uuid language sql as
    $$select (kind || '0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid$$;
insert into card (card_id, venue_id, event_date, title, status)
select pg_temp.id(2, n), '10000000-0000-0000-0000-000000000001', '2027-01-10', 'Card ' || n, 'live'
from generate_series(1, 20) n;
insert into bout (bout_id, card_id, bout_order, athlete_a, athlete_b, round_length_s, is_championship, status)
select pg_temp.id(4, n), pg_temp.id(2, n), 1, '30000000-0000-0000-0000-00000000000a',
       '30000000-0000-0000-0000-00000000000b', 300, n > 10, 'on_deck'
from generate_series(1, 20) n;

-- Saves a submission in the current round, as the signed-in scorer.
create function pg_temp.tap(n int, who text, at_s int default 60) returns void language sql as $$
    insert into round_finish (bout_id, period_no, winner_id, sub_type_id, time_s, entered_by)
    select pg_temp.id(4, n), max(period_no), ('30000000-0000-0000-0000-00000000000' || who)::uuid, 1, at_s, auth.uid()
    from bout_period where bout_id = pg_temp.id(4, n)
$$;
-- Plays rounds: 'a' or 'b' = that athlete taps the other, '-' = no submission.
create function pg_temp.play(n int, rounds text) returns void language plpgsql as $$
declare r text;
begin
    foreach r in array string_to_array(rounds, null) loop
        perform scorer_start_period(pg_temp.id(4, n));
        if r = '-' then perform scorer_end_period(pg_temp.id(4, n));
        else perform pg_temp.tap(n, r); end if;
    end loop;
end $$;
-- "method winner" or "next: step", as the app sees it.
create function pg_temp.outcome(n int) returns text language sql as $$
    select case when status = 'final'
                then concat_ws(' ', method, case winner_id when athlete_a then 'a' when athlete_b then 'b' end)
                else 'next: ' || next_step end
    from card_running_order where bout_id = pg_temp.id(4, n)
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', true);

-- ---------------------------------------------------------------------------
-- Standard bouts
-- ---------------------------------------------------------------------------
select pg_temp.play(1, 'a');
select is(pg_temp.outcome(1), 'next: round', 'one submission wins the round, not the bout');
select isnt((select ended_at from bout_period where bout_id = pg_temp.id(4, 1)), null, 'a submission ends its round');
select pg_temp.play(1, 'a');
select is(pg_temp.outcome(1), 'submission a', '2-0 wins the bout without a third round');
select throws_ok($$select scorer_start_period(pg_temp.id(4, 1))$$,
    'rule: call the bout on deck first (it is final)', 'no third round after 2-0');

select pg_temp.play(2, 'ab');
select is(pg_temp.outcome(2), 'next: round', '1-1 goes to a third round');
select pg_temp.play(2, 'b');
select is(pg_temp.outcome(2), 'submission b', '1-2 wins the bout');
select is((select array[wins_a, wins_b]::int[] from card_running_order where bout_id = pg_temp.id(4, 2)),
    array[1, 2], 'the view shows the round score');
select is((select sub_period::int from bout_result where bout_id = pg_temp.id(4, 2)), 3,
    'the bout keeps the deciding submission');
select is((select total_elapsed_s from result_detail where bout_id = pg_temp.id(4, 2)), 180,
    'rounds that ended early count for the time they took');

select pg_temp.play(3, 'a-');
select is(pg_temp.outcome(3), 'next: round', '1-0 after two rounds is not decided');
select pg_temp.play(3, '-');
select is(pg_temp.outcome(3), 'submission a', '1-0 after three rounds wins the bout');
select is((select sub_period::int from bout_result where bout_id = pg_temp.id(4, 3)), 1,
    'a 1-0 win keeps the submission from round 1');

select pg_temp.play(4, '---');
select is(pg_temp.outcome(4), 'draw', 'no submissions in a standard bout is a draw');
select is((select entered_by from bout_result where bout_id = pg_temp.id(4, 4)),
    '00000000-0000-0000-0000-0000000000a2'::uuid, 'an automatic result is signed by the scorer who ended the round');

select pg_temp.play(5, 'ab-');
select is(pg_temp.outcome(5), 'next: overtime', '1-1 after three rounds goes to overtime');
select pg_temp.play(5, 'b');
select is(pg_temp.outcome(5), 'submission b', 'a submission in overtime wins the bout');

select pg_temp.play(6, 'a-b-');
select is(pg_temp.outcome(6), 'no_decision', 'overtime with no submission is a no decision in a standard bout');

-- ---------------------------------------------------------------------------
-- Championship bouts
-- ---------------------------------------------------------------------------
select pg_temp.play(11, '---');
select is(pg_temp.outcome(11), 'next: overtime', 'no submissions in a championship bout goes to overtime');
select pg_temp.play(11, '-');
select is(pg_temp.outcome(11), 'next: ref_decision', 'then the referee decides');
select throws_ok($$select scorer_start_period(pg_temp.id(4, 11))$$,
    'rule: there is only one overtime', 'no second overtime');
select throws_like(
    $$insert into bout_result (bout_id, method, entered_by) values (pg_temp.id(4, 11), 'ref_decision', auth.uid())$$,
    '%ref_decision_fields%', 'a referee decision needs a winner');
select lives_ok(
    $$insert into bout_result (bout_id, method, winner_id, entered_by)
      values (pg_temp.id(4, 11), 'ref_decision', '30000000-0000-0000-0000-00000000000b', auth.uid())$$,
    'scorer can save the referee decision');
select is(pg_temp.outcome(11), 'ref_decision b', 'the referee decision ends the bout');

select pg_temp.play(12, 'ab--');
select is(pg_temp.outcome(12), 'next: ref_decision', '1-1 and an empty overtime also goes to the referee');
select pg_temp.play(13, '---a');
select is(pg_temp.outcome(13), 'submission a', 'a submission in overtime wins a championship bout');
select pg_temp.play(14, 'b--');
select is(pg_temp.outcome(14), 'submission b', '1-0 wins a championship bout too');

-- ---------------------------------------------------------------------------
-- Nobody can bend the format
-- ---------------------------------------------------------------------------
select pg_temp.play(7, 'a');
select throws_ok($$select pg_temp.tap(7, 'b')$$,
    'rule: round 1 already has a submission', 'one submission per round');
select scorer_start_period(pg_temp.id(4, 7));
select throws_ok(
    $$insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, entered_by)
      values (pg_temp.id(4, 7), 'submission', '30000000-0000-0000-0000-00000000000a', 1, 1, 60, auth.uid())$$,
    'rule: the rounds decide this result; save each submission in its round', 'cannot declare a winner early');
select throws_ok(
    $$insert into bout_result (bout_id, method, winner_id, entered_by)
      values (pg_temp.id(4, 7), 'ref_decision', '30000000-0000-0000-0000-00000000000a', auth.uid())$$,
    'rule: a referee decision is only for a championship bout, after overtime with no submission',
    'no referee decision in a standard bout');
select throws_ok(
    $$insert into round_finish (bout_id, period_no, winner_id, sub_type_id, time_s, entered_by)
      values (pg_temp.id(4, 7), 1, '30000000-0000-0000-0000-00000000000b', 1, 60, auth.uid())$$,
    'rule: a submission must be in the latest round (2)', 'cannot add to a past round');
select throws_ok($$select pg_temp.tap(7, 'c')$$,
    'rule: winner must be one of the two athletes in this bout', 'round winner is in the bout');
select throws_ok($$select pg_temp.tap(7, 'a', 301)$$,
    'rule: sub time 301s is longer than period 2 (300s)', 'sub time fits in the round');
select lives_ok(
    $$insert into bout_result (bout_id, method, winner_id, entered_by)
      values (pg_temp.id(4, 7), 'dq', '30000000-0000-0000-0000-00000000000b', auth.uid())$$,
    'a DQ can end the bout at any point');

-- A tap right at the buzzer, saved after the round was ended.
select pg_temp.play(8, '-');
select lives_ok($$select pg_temp.tap(8, 'a', 300)$$, 'a missed tap can be added before the next round');

-- ---------------------------------------------------------------------------
-- Append-only, and corrections, as the admin
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);
select throws_like($$update round_finish set time_s = 1$$, 'rule: results are append-only%', 'finishes cannot be edited');
select throws_like($$delete from round_finish$$, 'rule: results are append-only%', 'finishes cannot be deleted');
insert into round_finish (bout_id, period_no, winner_id, sub_type_id, time_s, source, entered_by, supersedes_finish_id)
select bout_id, period_no, winner_id, sub_type_id, 299, 'video', auth.uid(), finish_id
from round_finish where bout_id = pg_temp.id(4, 8);
select is((select time_s from current_finish where bout_id = pg_temp.id(4, 8)), 299, 'admin can correct a finish');

-- ---------------------------------------------------------------------------
-- Public
-- ---------------------------------------------------------------------------
reset role;
update card set status = 'draft' where card_id = pg_temp.id(2, 1);
set local role anon;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from round_finish where bout_id = pg_temp.id(4, 1)), 0,
    'public cannot see finishes on a draft card');
select is((select jsonb_array_length(rounds) from card_running_order where bout_id = pg_temp.id(4, 2)), 3,
    'public sees each round''s submission');

select * from finish();
rollback;
