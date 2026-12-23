-- pgTAP tests for building a card: admins can, scorers and outsiders cannot.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id) values
    ('00000000-0000-0000-0000-0000000000a1'),  -- admin
    ('00000000-0000-0000-0000-0000000000a2'),  -- scorer
    ('00000000-0000-0000-0000-0000000000a3');  -- signed in, not staff
insert into staff values
    ('00000000-0000-0000-0000-0000000000a1', 'admin'),
    ('00000000-0000-0000-0000-0000000000a2', 'scorer');

-- ---------------------------------------------------------------------------
-- Admin builds a card, the same writes the app makes
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);

select is((select role::text from staff where user_id = auth.uid()), 'admin', 'admin can read their own role');
select lives_ok($$insert into venue (venue_id, name) values ('10000000-0000-0000-0000-000000000001', 'Test Gym')$$,
    'admin can add a venue');
select lives_ok($$insert into card (card_id, venue_id, event_date, title) values
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2027-01-10', 'New card')$$,
    'admin can add a card');
select is((select status::text from card), 'draft', 'a new card starts as a draft');
select lives_ok($$insert into athlete (athlete_id, display_name) values
    ('30000000-0000-0000-0000-00000000000a', 'Alpha'), ('30000000-0000-0000-0000-00000000000b', 'Bravo')$$,
    'admin can add athletes');
select lives_ok($$insert into bout (card_id, bout_order, athlete_a, athlete_b, round_length_s) values
    ('20000000-0000-0000-0000-000000000001', 1, '30000000-0000-0000-0000-00000000000a',
     '30000000-0000-0000-0000-00000000000b', 300)$$, 'admin can add a bout');

-- ---------------------------------------------------------------------------
-- Scorer: sees the draft, cannot build or publish, cannot promote themselves
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', true);

select throws_like($$insert into card (venue_id, event_date, title) values
    ('10000000-0000-0000-0000-000000000001', '2027-01-11', 'Scorer card')$$,
    '%row-level security%', 'scorer cannot add a card');
update card set status = 'published';
select is((select status::text from card), 'draft', 'scorer cannot publish a card');
delete from bout;
select is((select count(*)::int from bout), 1, 'scorer cannot remove a bout');
update staff set role = 'admin';
select is((select role::text from staff), 'scorer', 'scorer cannot make themselves admin');

-- ---------------------------------------------------------------------------
-- Signed in without a staff row
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3"}', true);

select is((select count(*)::int from card), 0, 'non-staff user cannot see drafts');
select throws_like($$insert into staff values ('00000000-0000-0000-0000-0000000000a3', 'admin')$$,
    '%row-level security%', 'non-staff user cannot add themselves to staff');

select * from finish();
rollback;
