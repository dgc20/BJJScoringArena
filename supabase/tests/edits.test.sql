-- pgTAP tests for admin edits: bout order, and an athlete's name, gym and consent.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

insert into auth.users (id) values
    ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2');
insert into staff values
    ('00000000-0000-0000-0000-0000000000a1', 'admin'), ('00000000-0000-0000-0000-0000000000a2', 'scorer');

insert into venue (venue_id, name) values ('10000000-0000-0000-0000-000000000001', 'Test Gym');
insert into card (card_id, venue_id, event_date, title, status) values
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2027-01-10', 'Card', 'published'),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2027-01-11', 'Other', 'published');
insert into athlete (athlete_id, display_name, consent_publish)
select ('30000000-0000-0000-0000-00000000000' || n)::uuid, 'Athlete ' || n, true from generate_series(1, 8) n;
-- Bouts 1, 2 and 4: number 3 was removed earlier
insert into bout (bout_id, card_id, bout_order, athlete_a, athlete_b, round_length_s) values
    ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1, '30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 300),
    ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 2, '30000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000004', 300),
    ('40000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 4, '30000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000006', 300),
    ('40000000-0000-0000-0000-000000000009', '20000000-0000-0000-0000-000000000002', 1, '30000000-0000-0000-0000-000000000007', '30000000-0000-0000-0000-000000000008', 300);

-- "1=x 2=y": each number and the last digit of the bout that has it
create function pg_temp.running_order() returns text language sql as $$
    select string_agg(bout_order || '=' || right(bout_id::text, 1), ' ' order by bout_order)
    from bout where card_id = '20000000-0000-0000-0000-000000000001' $$;
create function pg_temp.reorder(variadic p text[]) returns void language sql as $$
    select admin_reorder_bouts('20000000-0000-0000-0000-000000000001',
        (select array_agg(('40000000-0000-0000-0000-00000000000' || x)::uuid order by i) from unnest(p) with ordinality t (x, i))) $$;
create function pg_temp.gyms() returns text language sql as $$
    select string_agg(g.name || ' ' || (valid_from - current_date) || '..' || coalesce((valid_to - current_date)::text, ''), ', ' order by valid_from)
    from athlete_affiliation join gym g using (gym_id) where athlete_id = '30000000-0000-0000-0000-000000000001' $$;
create function pg_temp.edit(p_name text, p_consent boolean, p_gym text, p_day int default 0) returns void language sql as $$
    select admin_update_athlete('30000000-0000-0000-0000-000000000001', p_name, p_consent, p_gym, current_date + p_day) $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);

-- ---------------------------------------------------------------------------
-- Bout order
-- ---------------------------------------------------------------------------
select lives_ok($$select pg_temp.reorder('4', '1', '2')$$, 'admin can reorder a card');
select is(pg_temp.running_order(), '1=4 2=1 3=2', 'bouts are in the new order, renumbered without the gap');
select lives_ok($$select pg_temp.reorder('4', '1', '2')$$, 'saving the same order again is fine');
select throws_like($$select pg_temp.reorder('4', '1')$$, 'rule: the bouts on this card have changed%', 'a missing bout is refused');
select throws_like($$select pg_temp.reorder('4', '1', '1')$$, 'rule: the bouts on this card have changed%', 'a repeated bout is refused');
select throws_like($$select pg_temp.reorder('4', '1', '9')$$, 'rule: the bouts on this card have changed%', 'a bout from another card is refused');
select throws_like($$select admin_reorder_bouts('20000000-0000-0000-0000-000000000001', null)$$,
    'rule: the bouts on this card have changed%', 'no list is refused');
select is(pg_temp.running_order(), '1=4 2=1 3=2', 'refused orders changed nothing');

-- The first bout is called, and a gap appears after it
delete from bout where bout_id = '40000000-0000-0000-0000-000000000001';
update bout set status = 'on_deck' where bout_id = '40000000-0000-0000-0000-000000000004';
insert into bout (bout_id, card_id, bout_order, athlete_a, athlete_b, round_length_s) values
    ('40000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000001', 5, '30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 300);
select throws_like($$select pg_temp.reorder('2', '4', '5')$$, 'rule: bout 1 has already been called%', 'a called bout keeps its place');
select is(pg_temp.running_order(), '1=4 3=2 5=5', 'and nothing else moved');
select lives_ok($$select pg_temp.reorder('4', '5', '2')$$, 'the bouts after it can still move');
select is(pg_temp.running_order(), '1=4 3=5 5=2', 'and the numbers people know stay the same');
select throws_like($$update bout set bout_order = 9 where bout_id = '40000000-0000-0000-0000-000000000004'$$,
    'rule: bout 1 has already been called%', 'a direct update cannot move a called bout either');

-- ---------------------------------------------------------------------------
-- Athletes
-- ---------------------------------------------------------------------------
select lives_ok($$select pg_temp.edit('  New Name ', false, ' Gym A ')$$, 'admin can edit an athlete');
select is((select display_name || '|' || consent_publish from athlete where athlete_id = '30000000-0000-0000-0000-000000000001'),
    'New Name|false', 'name is trimmed and consent saved');
select is(pg_temp.gyms(), 'Gym A 0..', 'a new gym is added and starts today');
select lives_ok($$select pg_temp.edit('New Name', true, 'gym b')$$, 'a gym entered today can be corrected');
select is(pg_temp.gyms(), 'gym b 0..', 'and the mistake leaves no history');

update athlete_affiliation set valid_from = current_date - 100;
select pg_temp.edit('New Name', true, 'GYM B');
select is(pg_temp.gyms(), 'gym b -100..', 'the same gym in other capitals changes nothing');
select pg_temp.edit('New Name', true, 'Gym A');
select is(pg_temp.gyms(), 'gym b -100..0, Gym A 0..', 'changing gym keeps the old one as history');
select pg_temp.edit('New Name', true, '');
select is(pg_temp.gyms(), 'gym b -100..0', 'an empty gym means no current gym');
select lives_ok($$select pg_temp.edit('New Name', true, 'Gym A', -1)$$, 'a device a day behind the server still works');
select is(pg_temp.gyms(), 'gym b -100..0, Gym A 0..', 'and its dates do not overlap');
select is((select count(*)::int from gym where lower(name) in ('gym a', 'gym b')), 2, 'gyms are reused, not added twice');
select throws_like($$select pg_temp.edit('New Name', true, 'Gym C', 400)$$, 'rule: the date on this device%', 'a wrong device date is refused');
select throws_like($$select pg_temp.edit('   ', true, '')$$, 'rule: an athlete needs a name%', 'a blank name is refused');
select throws_like($$insert into athlete (display_name) values (' ')$$, 'rule: an athlete needs a name%', 'also when adding an athlete');

-- ---------------------------------------------------------------------------
-- Everyone else
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', true);
select throws_like($$select pg_temp.reorder('4', '2', '5')$$, 'rule: only an admin%', 'scorer cannot reorder');
select throws_like($$select pg_temp.edit('Scorer Name', true, '')$$, 'rule: only an admin%', 'scorer cannot edit athletes');

reset role;
select ok(not has_function_privilege('anon', 'admin_reorder_bouts(uuid, uuid[])', 'execute'), 'the public cannot call the reorder');
select ok(not has_function_privilege('anon', 'admin_update_athlete(uuid, text, boolean, text, date)', 'execute'), 'or the athlete edit');

select * from finish();
rollback;
