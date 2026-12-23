-- pgTAP tests for the public running order view.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into venue (venue_id, name) values ('10000000-0000-0000-0000-000000000001', 'Test Gym');
insert into card (card_id, venue_id, event_date, title, status) values
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2027-01-10', 'Live card',  'live'),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '2027-02-10', 'Draft card', 'draft');
insert into gym (gym_id, name) values ('60000000-0000-0000-0000-000000000001', 'Steel City BJJ');
insert into athlete (athlete_id, display_name, consent_publish) values
    ('30000000-0000-0000-0000-00000000000a', 'Alpha', true),
    ('30000000-0000-0000-0000-00000000000b', 'Bravo', false),
    ('30000000-0000-0000-0000-00000000000c', 'Charlie', true),
    ('30000000-0000-0000-0000-00000000000d', 'Delta', true);
insert into athlete_affiliation (athlete_id, gym_id, valid_from) values
    ('30000000-0000-0000-0000-00000000000a', '60000000-0000-0000-0000-000000000001', '2025-01-01'),
    ('30000000-0000-0000-0000-00000000000b', '60000000-0000-0000-0000-000000000001', '2025-01-01');
insert into bout (bout_id, card_id, bout_order, athlete_a, athlete_b, round_length_s) values
    ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1,
     '30000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000b', 300),
    ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 1,
     '30000000-0000-0000-0000-00000000000c', '30000000-0000-0000-0000-00000000000d', 300);

set local role anon;
select set_config('request.jwt.claims', '', true);

select is((select count(*)::int from card_running_order), 1, 'public sees bouts on published cards only');
select is((select athlete_a_name from card_running_order), 'Alpha', 'consented athlete name is shown');
select is((select athlete_a_gym from card_running_order), 'Steel City BJJ', 'consented athlete gym is shown');
select is((select athlete_b_name from card_running_order), null, 'non-consented athlete name is hidden');
select is((select athlete_b_gym from card_running_order), null, 'non-consented athlete gym is hidden');

select ok(abs(extract(epoch from server_time() - clock_timestamp())) < 1,
    'public can read the server time, for the live clock');

select * from finish();
rollback;
