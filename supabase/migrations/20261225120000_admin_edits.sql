-- =============================================================================
-- Admin edits: change the bout order, and correct an athlete's name, gym and
-- consent. Both take several writes, so each is one function: it all saves or
-- none of it does. They run with the caller's own rights (no SECURITY DEFINER),
-- so the admin-only policies on the tables still decide who may use them.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Rule: once a bout is called on deck, its place in the running order is fixed.
-- On the table, not in the function, so no other client can skip it.
-- -----------------------------------------------------------------------------
create function check_bout_order_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    raise exception 'rule: bout % has already been called or finished, so it keeps its place. Reload the page and try again', old.bout_order;
end $$;

create trigger bout_order_fixed_once_called
    before update of bout_order on bout
    for each row when (old.status <> 'scheduled' and new.bout_order <> old.bout_order)
    execute function check_bout_order_change();

-- -----------------------------------------------------------------------------
-- Reorder a card: p_bouts is every bout on it, in the new order.
-- Before the first bout is called, bouts are renumbered 1, 2, 3... with no gaps.
-- After that the numbers in use stay as they are, because people know them.
-- -----------------------------------------------------------------------------
create function admin_reorder_bouts(p_card uuid, p_bouts uuid[]) returns void
language plpgsql set search_path = public as $$
declare
    v_slots  smallint[];
    v_offset smallint;
begin
    -- Row lock: two admins saving at once go one after the other. RLS hides the
    -- row from a FOR UPDATE by anyone who isn't an admin.
    perform 1 from card where card_id = p_card for update;
    if not found then
        raise exception 'rule: only an admin can change the bout order';
    end if;

    -- A screen loaded before someone added or removed a bout must not win.
    if (select array_agg(bout_id order by bout_id) from bout where card_id = p_card)
       is distinct from (select array_agg(x order by x) from unnest(p_bouts) x) then
        raise exception 'rule: the bouts on this card have changed. Reload the page and try again';
    end if;

    select case when bool_or(status <> 'scheduled') then array_agg(bout_order order by bout_order)
                else array_agg(rn order by rn) end,
           max(bout_order)
      into v_slots, v_offset
      from (select status, bout_order, (row_number() over (order by bout_order))::smallint as rn
              from bout where card_id = p_card) b;

    -- (card, bout_order) is unique and checked row by row, so a straight swap
    -- would collide. Park the moving bouts above the highest number first.
    update bout b set bout_order = b.bout_order + v_offset
      from unnest(p_bouts, v_slots) as t (bout_id, slot)
     where b.bout_id = t.bout_id and b.bout_order <> t.slot;
    update bout b set bout_order = t.slot
      from unnest(p_bouts, v_slots) as t (bout_id, slot)
     where b.bout_id = t.bout_id and b.bout_order <> t.slot;
end $$;

-- -----------------------------------------------------------------------------
-- Rule: an athlete needs a name. Spaces around it are dropped.
-- -----------------------------------------------------------------------------
create function check_athlete_name() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    new.display_name := btrim(new.display_name);
    if new.display_name = '' then
        raise exception 'rule: an athlete needs a name';
    end if;
    return new;
end $$;

create trigger athlete_name_rules
    before insert or update of display_name on athlete
    for each row execute function check_athlete_name();

-- -----------------------------------------------------------------------------
-- Edit an athlete. The gym is history (SCD2): a change closes the current spell
-- and opens a new one from p_today. A spell that only started today is replaced,
-- because that is fixing a mistake, not changing gym.
-- p_today is the admin's own calendar date; the server's is UTC.
-- -----------------------------------------------------------------------------
create function admin_update_athlete(p_athlete uuid, p_name text, p_consent boolean, p_gym text, p_today date) returns void
language plpgsql set search_path = public as $$
declare
    v_gym   uuid;
    v_cur   athlete_affiliation%rowtype;
    v_start date;
begin
    -- Time zones put a correct date at most a day away from the server's.
    if p_today is null or abs(p_today - current_date) > 1 then
        raise exception 'rule: the date on this device looks wrong. Fix it, then try again';
    end if;

    update athlete set display_name = p_name, consent_publish = p_consent where athlete_id = p_athlete;
    if not found then  -- RLS doesn't raise for a non-admin, it matches no row
        raise exception 'rule: only an admin can edit athletes';
    end if;

    if btrim(coalesce(p_gym, '')) <> '' then
        select gym_id into v_gym from gym where lower(name) = lower(btrim(p_gym)) limit 1;
        if v_gym is null then
            insert into gym (name) values (btrim(p_gym)) returning gym_id into v_gym;
        end if;
    end if;

    select * into v_cur from athlete_affiliation where athlete_id = p_athlete and valid_to is null;
    if v_cur.gym_id is not distinct from v_gym then
        return;
    end if;

    if v_cur.valid_from >= p_today then
        delete from athlete_affiliation where athlete_id = p_athlete and valid_from = v_cur.valid_from;
    elsif v_cur.valid_from is not null then
        update athlete_affiliation set valid_to = p_today where athlete_id = p_athlete and valid_from = v_cur.valid_from;
    end if;

    if v_gym is not null then
        -- Never before the last spell ended, or the two would overlap.
        select greatest(p_today, max(valid_to)) into v_start from athlete_affiliation where athlete_id = p_athlete;
        insert into athlete_affiliation (athlete_id, gym_id, valid_from) values (p_athlete, v_gym, v_start);
    end if;
end $$;

revoke execute on function admin_reorder_bouts(uuid, uuid[]), admin_update_athlete(uuid, text, boolean, text, date)
    from public, anon;
grant execute on function admin_reorder_bouts(uuid, uuid[]), admin_update_athlete(uuid, text, boolean, text, date)
    to authenticated;
