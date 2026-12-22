-- =============================================================================
-- Pausing the clock.
--   A period's match clock = time since it started, minus time spent paused.
--   Each stoppage is its own row, so the reason a clock reads what it reads can
--   always be rebuilt from the data. The clock itself is computed, never stored.
--   1. bout_pause table + permissions
--   2. rules (triggers)
--   3. scorer_pause_period / scorer_resume_period
--   4. card_running_order gets the two columns the public clock needs
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Table. resumed_at NULL = the clock is stopped right now.
-- -----------------------------------------------------------------------------
create table bout_pause (
    pause_id   uuid primary key default gen_random_uuid(),
    bout_id    uuid        not null,
    period_no  smallint    not null,
    paused_at  timestamptz not null default now(),
    resumed_at timestamptz,
    foreign key (bout_id, period_no) references bout_period on delete cascade,
    check (resumed_at is null or resumed_at >= paused_at),
    -- Overlapping pauses would be subtracted twice. An open pause runs to
    -- infinity here, so this also means at most one open pause per period.
    constraint no_overlapping_pauses exclude using gist (
        bout_id with =, period_no with =, tstzrange(paused_at, resumed_at) with &&
    )
);

alter table bout_pause enable row level security;

create policy admin_all on bout_pause
    for all using (is_admin()) with check (is_admin());

create policy read_public_or_staff on bout_pause
    for select using (bout_is_public(bout_id) or is_staff());

-- Explicit grants: newer Supabase projects no longer grant access to new tables
-- automatically. RLS above still decides which rows, and only admins can write.
grant select on bout_pause to anon, authenticated;
grant insert, update, delete on bout_pause to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Rules
-- -----------------------------------------------------------------------------

-- Rule: a pause has to sit inside its period.
create function check_bout_pause() returns trigger
language plpgsql security definer set search_path = public as $$
declare
    p bout_period%rowtype;
begin
    -- Lock the period so it can't end while a pause is being saved.
    select * into p from bout_period
     where bout_id = new.bout_id and period_no = new.period_no
       for update;
    if not found then
        raise exception 'rule: period % has not started', new.period_no;
    end if;

    if new.paused_at < p.started_at then
        raise exception 'rule: a pause cannot begin before its period started';
    end if;

    if p.ended_at is not null
       and (new.resumed_at is null or new.resumed_at > p.ended_at) then
        raise exception 'rule: period % has already ended', new.period_no;
    end if;

    return new;
end $$;

create trigger bout_pause_rules
    before insert or update on bout_pause
    for each row execute function check_bout_pause();

-- Side effect: ending a period ends its open pause. This hangs off bout_period
-- (not the scorer function) because a result also ends the period, and a bout
-- is often stopped for good while the clock is paused (injury).
create function close_pause_on_period_end() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    if exists (
        select 1 from bout_pause
        where bout_id = new.bout_id and period_no = new.period_no
          and greatest(paused_at, resumed_at) > new.ended_at
    ) then
        raise exception 'rule: a period cannot end before its last pause';
    end if;

    update bout_pause set resumed_at = new.ended_at
     where bout_id = new.bout_id and period_no = new.period_no
       and resumed_at is null;
    return null;
end $$;

create trigger bout_period_close_pause
    after update of ended_at on bout_period
    for each row when (new.ended_at is not null)
    execute function close_pause_on_period_end();

-- -----------------------------------------------------------------------------
-- 3. Scorer actions. Same pattern as scorer_start_period / scorer_end_period.
-- -----------------------------------------------------------------------------
create function scorer_pause_period(p_bout uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
    running smallint;
begin
    perform scorer_guard(p_bout);
    -- Lock first, so a double tap waits here and then gets the message below.
    select period_no into running from bout_period
     where bout_id = p_bout and ended_at is null
       for update;
    if not found then
        raise exception 'rule: no period is running';
    end if;
    if exists (
        select 1 from bout_pause
        where bout_id = p_bout and period_no = running and resumed_at is null
    ) then
        raise exception 'rule: the clock is already paused';
    end if;
    insert into bout_pause (bout_id, period_no) values (p_bout, running);
end $$;

create function scorer_resume_period(p_bout uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
    perform scorer_guard(p_bout);
    -- Same lock order as pausing and ending (period, then pause): no deadlocks.
    perform 1 from bout_period
     where bout_id = p_bout and ended_at is null
       for update;
    update bout_pause set resumed_at = now()
     where bout_id = p_bout and resumed_at is null;
    if not found then
        raise exception 'rule: the clock is not paused';
    end if;
end $$;

revoke execute on function scorer_pause_period(uuid), scorer_resume_period(uuid)
    from public, anon;
grant execute on function scorer_pause_period(uuid), scorer_resume_period(uuid)
    to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Public view: same as before plus period_paused_at and period_paused_s at
--    the end (create or replace can only append columns).
--    Clock = coalesce(period_paused_at, now) - period_started_at - period_paused_s
-- -----------------------------------------------------------------------------
create or replace view card_running_order with (security_invoker = true) as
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
    r.sub_time_s,
    pz.period_paused_at,   -- set while the clock is stopped
    pz.period_paused_s     -- finished pauses in the current period, in seconds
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
-- pauses in that latest period
left join lateral (
    select max(z.paused_at) filter (where z.resumed_at is null) as period_paused_at,
           coalesce(round(sum(extract(epoch from z.resumed_at - z.paused_at)), 3), 0) as period_paused_s
    from bout_pause z
    where z.bout_id = b.bout_id and z.period_no = lp.period_no
) pz on true
-- when the bout actually started and finished, for the schedule estimate
left join lateral (
    select min(started_at) as first_started_at, max(ended_at) as last_ended_at
    from bout_period p
    where p.bout_id = b.bout_id
) pt on true
left join current_result r on r.bout_id = b.bout_id
left join sub_type st      on st.sub_type_id = r.sub_type_id;

-- Realtime, so the public clock stops and restarts without a page reload.
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        alter publication supabase_realtime add table bout_pause;
    end if;
end $$;
