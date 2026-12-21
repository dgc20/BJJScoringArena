-- =============================================================================
-- 3/3  Who can see and do what. Row-level security (RLS) is enforced by
--      Postgres itself, so hiding a button in the UI is never the only guard.
--
--   public (anon, or anyone signed in who isn't staff)
--       read: venues, mats, gyms, sub types; cards that are not drafts and
--             their bouts, periods and results; athletes who consented.
--   scorer
--       read: everything public plus drafts.
--       write: results (originals only), and bout/period changes through the
--              scorer_* functions below, never direct table updates.
--   admin
--       everything, including corrections. Results stay append-only for
--       admins too (trigger in 2/3).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Role helpers. SECURITY DEFINER so they can read staff without RLS recursion.
-- -----------------------------------------------------------------------------
create function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
    select exists (select 1 from staff where user_id = auth.uid())
$$;

create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
    select exists (select 1 from staff where user_id = auth.uid() and role = 'admin')
$$;

-- A card (and everything on it) is public once it leaves draft.
create function card_is_public(p_card uuid) returns boolean
language sql stable security definer set search_path = public as $$
    select exists (select 1 from card where card_id = p_card and status <> 'draft')
$$;

create function bout_is_public(p_bout uuid) returns boolean
language sql stable security definer set search_path = public as $$
    select exists (
        select 1 from bout b join card c using (card_id)
        where b.bout_id = p_bout and c.status <> 'draft'
    )
$$;

-- -----------------------------------------------------------------------------
-- Turn RLS on everywhere. With RLS on and no matching policy, access is denied.
-- -----------------------------------------------------------------------------
alter table staff               enable row level security;
alter table venue               enable row level security;
alter table mat                 enable row level security;
alter table gym                 enable row level security;
alter table athlete             enable row level security;
alter table athlete_private     enable row level security;
alter table athlete_affiliation enable row level security;
alter table sub_type            enable row level security;
alter table card                enable row level security;
alter table bout                enable row level security;
alter table bout_period         enable row level security;
alter table bout_result         enable row level security;

-- -----------------------------------------------------------------------------
-- Admin: full access to every table.
-- -----------------------------------------------------------------------------
create policy admin_all on staff               for all using (is_admin()) with check (is_admin());
create policy admin_all on venue               for all using (is_admin()) with check (is_admin());
create policy admin_all on mat                 for all using (is_admin()) with check (is_admin());
create policy admin_all on gym                 for all using (is_admin()) with check (is_admin());
create policy admin_all on athlete             for all using (is_admin()) with check (is_admin());
create policy admin_all on athlete_private     for all using (is_admin()) with check (is_admin());
create policy admin_all on athlete_affiliation for all using (is_admin()) with check (is_admin());
create policy admin_all on sub_type            for all using (is_admin()) with check (is_admin());
create policy admin_all on card                for all using (is_admin()) with check (is_admin());
create policy admin_all on bout                for all using (is_admin()) with check (is_admin());
create policy admin_all on bout_period         for all using (is_admin()) with check (is_admin());
create policy admin_all on bout_result         for all using (is_admin()) with check (is_admin());

-- -----------------------------------------------------------------------------
-- Reads
-- -----------------------------------------------------------------------------
create policy staff_read_self on staff for select using (user_id = auth.uid());

create policy read_all on venue    for select using (true);
create policy read_all on mat      for select using (true);
create policy read_all on gym      for select using (true);
create policy read_all on sub_type for select using (true);

create policy read_public_or_staff on card
    for select using (status <> 'draft' or is_staff());

create policy read_public_or_staff on bout
    for select using (card_is_public(card_id) or is_staff());

create policy read_public_or_staff on bout_period
    for select using (bout_is_public(bout_id) or is_staff());

create policy read_public_or_staff on bout_result
    for select using (bout_is_public(bout_id) or is_staff());

create policy read_consented_or_staff on athlete
    for select using (consent_publish or is_staff());

create policy read_consented_or_staff on athlete_affiliation
    for select using (
        is_staff() or exists (
            select 1 from athlete a
            where a.athlete_id = athlete_affiliation.athlete_id and a.consent_publish
        )
    );

create policy staff_read on athlete_private for select using (is_staff());

-- -----------------------------------------------------------------------------
-- Scorer writes: original live results only, signed with their own user id.
-- Corrections (supersedes_result_id set) fall through to admin_all.
-- -----------------------------------------------------------------------------
create policy scorer_insert_result on bout_result
    for insert with check (
        is_staff()
        and supersedes_result_id is null
        and source = 'live'
        and entered_by = auth.uid()
    );

-- -----------------------------------------------------------------------------
-- Scorer actions on bouts and the clock go through these functions, so a
-- scorer can move a bout along but can't edit its athletes, order or lengths.
-- -----------------------------------------------------------------------------
create function scorer_guard(p_bout uuid) returns bout
language plpgsql security definer set search_path = public as $$
declare
    b bout%rowtype;
begin
    if not is_staff() then
        raise exception 'rule: only staff can run the clock';
    end if;
    select * into b from bout where bout_id = p_bout;
    if not found then
        raise exception 'rule: no such bout';
    end if;
    if not exists (select 1 from card where card_id = b.card_id and status = 'live') then
        raise exception 'rule: the card must be live';
    end if;
    return b;
end $$;

-- Put a bout "on deck" (shows in the public view as up next).
create function scorer_call_on_deck(p_bout uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
    b bout;
begin
    b := scorer_guard(p_bout);
    if b.status <> 'scheduled' then
        raise exception 'rule: only a scheduled bout can go on deck (it is %)', b.status;
    end if;
    update bout set status = 'on_deck' where bout_id = p_bout;
end $$;

-- Start the next period (1, 2, 3, then overtime). The first one makes the bout live.
create function scorer_start_period(p_bout uuid) returns smallint
language plpgsql security definer set search_path = public as $$
declare
    b       bout;
    next_no smallint;
begin
    b := scorer_guard(p_bout);
    if b.status not in ('on_deck', 'live') then
        raise exception 'rule: call the bout on deck first (it is %)', b.status;
    end if;
    select coalesce(max(period_no), 0) + 1 into next_no from bout_period where bout_id = p_bout;
    insert into bout_period (bout_id, period_no) values (p_bout, next_no);  -- period rules run here
    update bout set status = 'live' where bout_id = p_bout and status <> 'live';
    return next_no;
end $$;

-- End the running period (the buzzer, not a finish; a finish is a result).
create function scorer_end_period(p_bout uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
    perform scorer_guard(p_bout);
    update bout_period set ended_at = now()
     where bout_id = p_bout and ended_at is null;
    if not found then
        raise exception 'rule: no period is running';
    end if;
end $$;

-- Only signed-in users may call the scorer functions (they check for staff inside).
revoke execute on function scorer_guard(uuid), scorer_call_on_deck(uuid),
    scorer_start_period(uuid), scorer_end_period(uuid) from public, anon;
grant execute on function scorer_call_on_deck(uuid), scorer_start_period(uuid),
    scorer_end_period(uuid) to authenticated;
