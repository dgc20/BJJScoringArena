-- =============================================================================
-- The league's bout format.
--   A submission wins the ROUND. No submission = the round is a draw.
--   Most round wins takes the bout; it stops early once nobody can catch up
--   on a majority (2 of 3).
--   Level after regulation:
--       0-0, standard bout       -> draw
--       0-0, championship bout   -> overtime
--       1-1, any bout            -> overtime
--   One overtime, submission only. No submission in it:
--       standard bout            -> no decision
--       championship bout        -> the referee picks the more active athlete
--
--   1. bout: championship flag, 5-minute overtime
--   2. round_finish: one row per submission, append-only like bout_result
--   3. bout_outcome(): the format above, in one place
--   4. rules and side effects (triggers): the database saves the bout's result
--   5. views
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bout settings
-- -----------------------------------------------------------------------------
alter table bout add column is_championship boolean not null default false;
alter table bout alter column ot_length_s set default 300;
update bout set ot_length_s = 300 where ot_length_s is null and status in ('scheduled', 'on_deck', 'live');

-- -----------------------------------------------------------------------------
-- 2. Submissions, per round. Corrections work as in bout_result: a new row
--    pointing at the one it replaces.
-- -----------------------------------------------------------------------------
create table round_finish (
    finish_id            uuid primary key default gen_random_uuid(),
    bout_id              uuid     not null references bout,
    period_no            smallint not null check (period_no >= 1),
    winner_id            uuid     not null references athlete,
    sub_type_id          smallint not null references sub_type,
    time_s               integer  not null check (time_s >= 0),    -- match clock, into this round
    video_ts_s           integer  check (video_ts_s >= 0),
    source               result_source not null default 'live',
    entered_by           uuid references auth.users,
    supersedes_finish_id uuid unique references round_finish,
    note                 text,
    created_at           timestamptz not null default now(),
    constraint live_finishes_have_author check (source <> 'live' or entered_by is not null)
);

create unique index one_original_finish_per_round on round_finish (bout_id, period_no)
    where supersedes_finish_id is null;

alter table round_finish enable row level security;

create policy admin_all on round_finish
    for all using (is_admin()) with check (is_admin());
create policy read_public_or_staff on round_finish
    for select using (bout_is_public(bout_id) or is_staff());
-- Same as scorer_insert_result: originals only, signed with their own id.
create policy scorer_insert_finish on round_finish
    for insert with check (
        is_staff()
        and supersedes_finish_id is null
        and source = 'live'
        and entered_by = auth.uid()
    );

grant select on round_finish to anon, authenticated;
-- update and delete are granted so that trying gets the "rule:" message below.
grant insert, update, delete on round_finish to authenticated;

create view current_finish with (security_invoker = true) as
select f.*
from round_finish f
where not exists (
    select 1 from round_finish n where n.supersedes_finish_id = f.finish_id
);
grant select on current_finish to anon, authenticated;

-- What each new method needs filled in.
alter table bout_result add constraint no_decision_fields check (
    method <> 'no_decision'
    or (winner_id is null and sub_type_id is null and sub_period is null and sub_time_s is null)
);
alter table bout_result add constraint ref_decision_fields check (
    method <> 'ref_decision'
    or (winner_id is not null and sub_type_id is null and sub_period is null and sub_time_s is null)
);

-- -----------------------------------------------------------------------------
-- 3. The format. Everything else asks this function instead of repeating it.
--    next_step: round | overtime | ref_decision | done
--    method and winner_id are set only when next_step = 'done'.
--    Runs with the caller's rights, so RLS applies when the public view uses it.
-- -----------------------------------------------------------------------------
create function bout_outcome(
    p_bout uuid,
    out wins_a smallint, out wins_b smallint,   -- regulation rounds only
    out next_step text,
    out method result_method, out winner_id uuid
) language plpgsql stable set search_path = public as $$
declare
    b          bout%rowtype;
    ot_winner  uuid;
    last_no    smallint;
    last_ended boolean;
begin
    select * into b from bout where bout_id = p_bout;

    select count(*) filter (where f.winner_id = b.athlete_a and f.period_no <= b.regulation_periods),
           count(*) filter (where f.winner_id = b.athlete_b and f.period_no <= b.regulation_periods)
      into wins_a, wins_b
      from current_finish f where f.bout_id = p_bout;

    select f.winner_id into ot_winner
      from current_finish f where f.bout_id = p_bout and f.period_no > b.regulation_periods;

    select p.period_no, p.ended_at is not null into last_no, last_ended
      from bout_period p where p.bout_id = p_bout
     order by p.period_no desc limit 1;
    last_no    := coalesce(last_no, 0);
    last_ended := coalesce(last_ended, true);

    next_step := 'done';
    if ot_winner is not null then
        method := 'submission';
        winner_id := ot_winner;
    elsif greatest(wins_a, wins_b) * 2 > b.regulation_periods
       or (wins_a <> wins_b and last_no >= b.regulation_periods and last_ended) then
        method := 'submission';
        winner_id := case when wins_a > wins_b then b.athlete_a else b.athlete_b end;
    elsif last_no < b.regulation_periods or (last_no = b.regulation_periods and not last_ended) then
        next_step := 'round';
    elsif wins_a = 0 and not b.is_championship then
        method := 'draw';
    elsif last_no = b.regulation_periods or not last_ended then
        next_step := 'overtime';
    elsif b.is_championship then
        next_step := 'ref_decision';
    else
        method := 'no_decision';
    end if;
end $$;

revoke execute on function bout_outcome(uuid) from public;
grant execute on function bout_outcome(uuid) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Rules and side effects
-- -----------------------------------------------------------------------------

-- Rule: a round's submission must make sense for its bout.
create function check_round_finish() returns trigger
language plpgsql security definer set search_path = public as $$
declare
    b       bout%rowtype;
    last_no smallint;
    prev    round_finish%rowtype;
begin
    -- Lock the bout, so a tap and "end round" from two phones can't both decide it.
    select * into b from bout where bout_id = new.bout_id for update;

    if new.winner_id not in (b.athlete_a, b.athlete_b) then
        raise exception 'rule: winner must be one of the two athletes in this bout';
    end if;
    if new.period_no > b.regulation_periods + 1 then
        raise exception 'rule: there is only one overtime';
    end if;
    if new.period_no > b.regulation_periods and b.ot_length_s is null then
        raise exception 'rule: sub is in overtime but the bout has no overtime length set';
    end if;
    if new.time_s > period_length_s(b, new.period_no) then
        raise exception 'rule: sub time %s is longer than period % (%s)',
            new.time_s, new.period_no, period_length_s(b, new.period_no);
    end if;

    if new.supersedes_finish_id is not null then
        select * into prev from round_finish where finish_id = new.supersedes_finish_id;
        if prev.bout_id <> new.bout_id or prev.period_no <> new.period_no then
            raise exception 'rule: a correction must be for the same round of the same bout';
        end if;
    elsif new.source = 'live' then
        if b.status <> 'live' then
            raise exception 'rule: a submission can only be saved while the bout is live (it is %)', b.status;
        end if;
        select max(period_no) into last_no from bout_period where bout_id = new.bout_id;
        if new.period_no is distinct from last_no then
            raise exception 'rule: a submission must be in the latest round (%)', coalesce(last_no, 0);
        end if;
        if exists (select 1 from round_finish where bout_id = new.bout_id and period_no = new.period_no) then
            raise exception 'rule: round % already has a submission', new.period_no;
        end if;
    end if;
    return new;
end $$;

create trigger round_finish_rules
    before insert on round_finish
    for each row execute function check_round_finish();

create trigger round_finish_append_only
    before update or delete on round_finish
    for each row execute function forbid_result_changes();

-- Side effect: once the rounds decide a live bout, save its result. The bout
-- keeps the winner's last submission as the deciding one.
create function settle_bout(p_bout uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
    o record;
    f current_finish%rowtype;
begin
    perform 1 from bout where bout_id = p_bout and status = 'live' for update;
    if not found then
        return;  -- already settled, or not a live bout (imports bring their own result)
    end if;

    select * into o from bout_outcome(p_bout);
    if o.next_step <> 'done' then
        return;
    end if;

    if o.method = 'submission' then
        select * into f from current_finish
         where bout_id = p_bout and winner_id = o.winner_id
         order by period_no desc limit 1;
    end if;
    insert into bout_result (bout_id, method, winner_id, sub_type_id, sub_period, sub_time_s, source, entered_by)
    values (p_bout, o.method, o.winner_id, f.sub_type_id, f.period_no, f.time_s, 'live', auth.uid());
end $$;
revoke execute on function settle_bout(uuid) from public, anon, authenticated;

-- A submission ends its round.
create function end_round_on_finish() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    if new.source = 'live' and new.supersedes_finish_id is null then
        update bout_period set ended_at = now()
         where bout_id = new.bout_id and period_no = new.period_no and ended_at is null;
        perform settle_bout(new.bout_id);  -- the round may have ended already (late entry)
    end if;
    return null;
end $$;

create trigger round_finish_end_round
    after insert on round_finish
    for each row execute function end_round_on_finish();

create function settle_on_period_end() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    perform settle_bout(new.bout_id);
    return null;
end $$;

create trigger bout_period_settle
    after update of ended_at on bout_period
    for each row when (old.ended_at is null and new.ended_at is not null)
    execute function settle_on_period_end();

-- Same as before plus the lock, taken in the same order as a tap (bout, then period).
create or replace function scorer_end_period(p_bout uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
    perform scorer_guard(p_bout);
    perform 1 from bout where bout_id = p_bout for update;
    update bout_period set ended_at = now()
     where bout_id = p_bout and ended_at is null;
    if not found then
        raise exception 'rule: no period is running';
    end if;
end $$;

-- Same as before plus: only one overtime.
create or replace function check_bout_period() returns trigger
language plpgsql security definer set search_path = public as $$
declare
    b bout%rowtype;
begin
    select * into b from bout where bout_id = new.bout_id;

    if b.status in ('final', 'cancelled') then
        raise exception 'rule: bout is already %', b.status;
    end if;

    if new.period_no > 1 and not exists (
        select 1 from bout_period p
        where p.bout_id = new.bout_id
          and p.period_no = new.period_no - 1
          and p.ended_at is not null
    ) then
        raise exception 'rule: period % can only start after period % has ended',
            new.period_no, new.period_no - 1;
    end if;

    if new.period_no > b.regulation_periods + 1 then
        raise exception 'rule: there is only one overtime';
    end if;

    new.is_overtime := new.period_no > b.regulation_periods;

    if new.is_overtime and b.ot_length_s is null then
        raise exception 'rule: set the bout''s overtime length before starting overtime';
    end if;

    return new;
end $$;

-- Same as before plus: a live result has to agree with the rounds. DQ, forfeit
-- and injury can still end a live bout at any point.
create or replace function check_bout_result() returns trigger
language plpgsql security definer set search_path = public as $$
declare
    b          bout%rowtype;
    max_period smallint;
    prev       bout_result%rowtype;
    o          record;
begin
    select * into b from bout where bout_id = new.bout_id;

    -- Winner must be one of the two athletes in the bout.
    if new.winner_id is not null and new.winner_id not in (b.athlete_a, b.athlete_b) then
        raise exception 'rule: winner must be one of the two athletes in this bout';
    end if;

    -- Sub timing checks.
    if new.sub_period is not null then
        if new.sub_period > b.regulation_periods and b.ot_length_s is null then
            raise exception 'rule: sub is in overtime but the bout has no overtime length set';
        end if;

        if new.sub_time_s > period_length_s(b, new.sub_period) then
            raise exception 'rule: sub time %s is longer than period % (%s)',
                new.sub_time_s, new.sub_period, period_length_s(b, new.sub_period);
        end if;

        -- Live results: the period must actually have been started on the clock.
        if new.source = 'live' then
            select max(period_no) into max_period from bout_period where bout_id = new.bout_id;
            if max_period is null or new.sub_period > max_period then
                raise exception 'rule: sub recorded in period % but the clock only reached period %',
                    new.sub_period, coalesce(max_period, 0);
            end if;
        end if;
    end if;

    -- Corrections must point at the current result of the same bout.
    if new.supersedes_result_id is not null then
        select * into prev from bout_result where result_id = new.supersedes_result_id;
        if prev.bout_id <> new.bout_id then
            raise exception 'rule: a correction must be for the same bout';
        end if;
    elsif new.source = 'live' then
        if b.status <> 'live' then
            raise exception 'rule: a live result can only be saved while the bout is live (it is %)', b.status;
        end if;
        select * into o from bout_outcome(new.bout_id);
        if new.method = 'ref_decision' then
            if o.next_step <> 'ref_decision' then
                raise exception 'rule: a referee decision is only for a championship bout, after overtime with no submission';
            end if;
        elsif new.method in ('submission', 'draw', 'no_decision')
          and (o.method is distinct from new.method or o.winner_id is distinct from new.winner_id) then
            raise exception 'rule: the rounds decide this result; save each submission in its round';
        end if;
    end if;

    return new;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Views
-- -----------------------------------------------------------------------------

-- Same columns. Earlier rounds can now end early by submission, so they count
-- for the time they really took, not always the full length.
create or replace view result_detail with (security_invoker = true) as
select
    r.result_id,
    r.bout_id,
    b.card_id,
    c.event_date,
    r.method,
    r.winner_id,
    case when r.winner_id = b.athlete_a then b.athlete_b
         when r.winner_id = b.athlete_b then b.athlete_a end as loser_id,
    st.family  as sub_family,
    st.name    as sub_name,
    r.sub_period,
    r.sub_period > b.regulation_periods as in_overtime,
    r.sub_time_s,
    case when r.sub_period is not null then
        r.sub_time_s + (
            select coalesce(sum(coalesce(f.time_s, period_length_s(b, n::smallint), 0)), 0)::integer
            from generate_series(1, r.sub_period - 1) n
            left join current_finish f on f.bout_id = b.bout_id and f.period_no = n
        )
    end as total_elapsed_s,
    r.video_ts_s,
    r.source,
    r.created_at
from current_result r
join bout b      on b.bout_id = r.bout_id
join card c      on c.card_id = b.card_id
left join sub_type st on st.sub_type_id = r.sub_type_id;

-- Same as before plus the round score, what comes next, and each submission.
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
    pz.period_paused_s,    -- finished pauses in the current period, in seconds
    b.is_championship,
    o.wins_a,
    o.wins_b,
    o.next_step,
    rf.rounds              -- [{period_no, winner_id, sub_name, time_s}], a round not listed had no submission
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
left join lateral bout_outcome(b.bout_id) o on true
left join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
               'period_no', f.period_no, 'winner_id', f.winner_id,
               'sub_name', ft.name, 'time_s', f.time_s) order by f.period_no), '[]') as rounds
    from current_finish f join sub_type ft using (sub_type_id)
    where f.bout_id = b.bout_id
) rf on true
left join current_result r on r.bout_id = b.bout_id
left join sub_type st      on st.sub_type_id = r.sub_type_id;

do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        alter publication supabase_realtime add table round_finish;
    end if;
end $$;
