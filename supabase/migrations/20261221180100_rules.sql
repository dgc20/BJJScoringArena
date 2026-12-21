-- =============================================================================
-- 2/3  Cross-row rules. Anything a CHECK constraint can't see (other rows,
--      other tables) is enforced here with triggers, so no client can skip it.
--      Every error message starts with "rule:" so the app can show it as-is.
--      Trigger functions are SECURITY DEFINER so they can see every row they
--      need to check, whatever the caller's row-level security allows.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Rule: an athlete appears at most once per card.
-- -----------------------------------------------------------------------------
create function check_athlete_once_per_card() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    if exists (
        select 1 from bout b
        where b.card_id = new.card_id
          and b.bout_id <> new.bout_id
          and (b.athlete_a in (new.athlete_a, new.athlete_b)
               or b.athlete_b in (new.athlete_a, new.athlete_b))
    ) then
        raise exception 'rule: an athlete can only fight once per card';
    end if;
    return new;
end $$;

create trigger bout_athlete_once_per_card
    before insert or update of card_id, athlete_a, athlete_b on bout
    for each row execute function check_athlete_once_per_card();

-- -----------------------------------------------------------------------------
-- Rule: periods start in order (1, 2, 3, then OT), the previous one must have
-- ended, and overtime needs an OT length. is_overtime is computed, not trusted.
-- -----------------------------------------------------------------------------
create function check_bout_period() returns trigger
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

    new.is_overtime := new.period_no > b.regulation_periods;

    if new.is_overtime and b.ot_length_s is null then
        raise exception 'rule: set the bout''s overtime length before starting overtime';
    end if;

    return new;
end $$;

create trigger bout_period_rules
    before insert on bout_period
    for each row execute function check_bout_period();

-- -----------------------------------------------------------------------------
-- Helper: length in seconds of a given period of a bout.
-- -----------------------------------------------------------------------------
create function period_length_s(b bout, period_no smallint) returns integer
language sql immutable as $$
    select case when period_no <= b.regulation_periods
                then b.round_length_s
                else b.ot_length_s end
$$;

-- -----------------------------------------------------------------------------
-- Rule: a result must make sense for its bout.
-- -----------------------------------------------------------------------------
create function check_bout_result() returns trigger
language plpgsql security definer set search_path = public as $$
declare
    b          bout%rowtype;
    max_period smallint;
    prev       bout_result%rowtype;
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
    elsif new.source = 'live' and b.status <> 'live' then
        raise exception 'rule: a live result can only be saved while the bout is live (it is %)', b.status;
    end if;

    return new;
end $$;

create trigger bout_result_rules
    before insert on bout_result
    for each row execute function check_bout_result();

-- -----------------------------------------------------------------------------
-- Rule: results are append-only. No UPDATE, no DELETE, for anyone.
-- -----------------------------------------------------------------------------
create function forbid_result_changes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    raise exception 'rule: results are append-only; insert a correction that supersedes this row instead';
end $$;

create trigger bout_result_append_only
    before update or delete on bout_result
    for each row execute function forbid_result_changes();

-- -----------------------------------------------------------------------------
-- Side effect: saving the first live result closes the bout and its open period.
-- -----------------------------------------------------------------------------
create function close_bout_on_result() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    if new.supersedes_result_id is null then
        update bout set status = 'final' where bout_id = new.bout_id;
        update bout_period set ended_at = now()
         where bout_id = new.bout_id and ended_at is null;
    end if;
    return null;
end $$;

create trigger bout_result_close_bout
    after insert on bout_result
    for each row execute function close_bout_on_result();

-- =============================================================================
-- Views. security_invoker = true so the caller's row-level security applies.
-- =============================================================================

-- The current result of each bout: the row nothing supersedes.
create view current_result with (security_invoker = true) as
select r.*
from bout_result r
where not exists (
    select 1 from bout_result n where n.supersedes_result_id = r.result_id
);

-- Analytics-ready: current results with total time to finish.
-- total_elapsed_s = full periods before the sub + time into the sub's period.
create view result_detail with (security_invoker = true) as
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
        least(r.sub_period - 1, b.regulation_periods) * b.round_length_s
        + greatest(r.sub_period - 1 - b.regulation_periods, 0) * coalesce(b.ot_length_s, 0)
        + r.sub_time_s
    end as total_elapsed_s,
    r.video_ts_s,
    r.source,
    r.created_at
from current_result r
join bout b      on b.bout_id = r.bout_id
join card c      on c.card_id = b.card_id
left join sub_type st on st.sub_type_id = r.sub_type_id;
