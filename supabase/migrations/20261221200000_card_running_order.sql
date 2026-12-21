-- =============================================================================
-- Public card view support.
--   1. card_running_order: one row per bout with everything the public page
--      shows, so the app makes one query instead of six.
--   2. Realtime: publish bout, bout_period and bout_result changes so the page
--      updates live. Realtime applies the same RLS as normal reads.
-- =============================================================================

-- security_invoker = true: the caller's RLS applies to every table underneath.
-- So the public gets NULL names for athletes who haven't consented (the app
-- shows "TBA"), and never sees draft cards.
create view card_running_order with (security_invoker = true) as
select
    b.bout_id,
    b.card_id,
    b.bout_order,
    b.is_main_event,
    b.status,
    b.est_start,
    b.weight_lb,
    b.belt_a,
    b.belt_b,
    b.regulation_periods,
    b.round_length_s,
    b.ot_length_s,
    b.athlete_a,
    aa.display_name  as athlete_a_name,
    ga.gym_name      as athlete_a_gym,
    b.athlete_b,
    ab.display_name  as athlete_b_name,
    gb.gym_name      as athlete_b_gym,
    lp.period_no     as current_period,
    lp.started_at    as period_started_at,
    lp.ended_at      as period_ended_at,
    pt.first_started_at,
    pt.last_ended_at,
    r.method,
    r.winner_id,
    st.name          as sub_name,
    r.sub_period,
    r.sub_time_s
from bout b
left join athlete aa on aa.athlete_id = b.athlete_a
left join athlete ab on ab.athlete_id = b.athlete_b
-- current gym (open-ended affiliation)
left join lateral (
    select g.name as gym_name
    from athlete_affiliation af join gym g using (gym_id)
    where af.athlete_id = b.athlete_a and af.valid_to is null
    limit 1
) ga on true
left join lateral (
    select g.name as gym_name
    from athlete_affiliation af join gym g using (gym_id)
    where af.athlete_id = b.athlete_b and af.valid_to is null
    limit 1
) gb on true
-- latest period (what the clock is on now)
left join lateral (
    select period_no, started_at, ended_at
    from bout_period p
    where p.bout_id = b.bout_id
    order by period_no desc
    limit 1
) lp on true
-- when the bout actually started and finished, for the schedule estimate
left join lateral (
    select min(started_at) as first_started_at, max(ended_at) as last_ended_at
    from bout_period p
    where p.bout_id = b.bout_id
) pt on true
left join current_result r on r.bout_id = b.bout_id
left join sub_type st      on st.sub_type_id = r.sub_type_id;

-- Realtime. The publication only exists on Supabase, so guard it for plain Postgres.
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        alter publication supabase_realtime add table bout, bout_period, bout_result, card;
    end if;
end $$;
