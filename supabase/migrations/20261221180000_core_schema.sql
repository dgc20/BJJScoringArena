-- =============================================================================
-- 1/3  Core schema: tables, keys, and the rules that fit in a CHECK constraint.
--      Cross-row rules (triggers) live in 20261221180100_rules.sql.
--      Permissions (row-level security) live in 20261221180200_rls.sql.
-- =============================================================================

create extension if not exists btree_gist;  -- lets EXCLUDE mix uuid "=" with daterange "&&"

-- -----------------------------------------------------------------------------
-- Controlled vocabularies. Enums for lists that only change with a code change;
-- a lookup table (sub_type) for the list admins grow over time.
-- -----------------------------------------------------------------------------
create type card_status   as enum ('draft', 'published', 'live', 'closed');
create type bout_status   as enum ('scheduled', 'on_deck', 'live', 'final', 'cancelled');
create type result_method as enum ('submission', 'draw', 'dq', 'forfeit', 'injury');
create type result_source as enum ('live', 'sheet', 'video');  -- lineage: where a result came from
create type staff_role    as enum ('admin', 'scorer');

-- -----------------------------------------------------------------------------
-- Staff: maps a Supabase login (auth.users) to a role. No row = public user.
-- -----------------------------------------------------------------------------
create table staff (
    user_id    uuid primary key references auth.users (id) on delete cascade,
    role       staff_role  not null,
    created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Places
-- -----------------------------------------------------------------------------
create table venue (
    venue_id uuid primary key default gen_random_uuid(),
    name     text not null,
    address  text,
    map_url  text
);

create table mat (
    mat_id   uuid primary key default gen_random_uuid(),
    venue_id uuid not null references venue,
    label    text not null,                 -- "Mat 1", "Cage"
    unique (venue_id, label)
);

-- -----------------------------------------------------------------------------
-- People
-- -----------------------------------------------------------------------------
create table gym (
    gym_id uuid primary key default gen_random_uuid(),
    name   text not null unique
);

create table athlete (
    athlete_id      uuid primary key default gen_random_uuid(),  -- stable ID, never the name
    display_name    text    not null,
    consent_publish boolean not null default false,               -- display_name is public only when true
    created_at      timestamptz not null default now()
);

-- Private details live in their own table so row-level security can hide the
-- whole row from the public, instead of trying to hide single columns.
create table athlete_private (
    athlete_id uuid primary key references athlete on delete cascade,
    legal_name text,
    email      text,
    phone      text
);

-- SCD2 gym history. valid_to NULL = current. No overlapping spells per athlete.
create table athlete_affiliation (
    athlete_id uuid not null references athlete on delete cascade,
    gym_id     uuid not null references gym,
    valid_from date not null,
    valid_to   date,
    primary key (athlete_id, valid_from),
    check (valid_to is null or valid_to > valid_from),
    exclude using gist (athlete_id with =, daterange(valid_from, valid_to) with &&)
);

-- -----------------------------------------------------------------------------
-- Submission taxonomy (controlled list; never free text on a result)
-- -----------------------------------------------------------------------------
create table sub_type (
    sub_type_id smallint generated always as identity primary key,
    family      text not null,   -- "heel hook"
    name        text not null unique  -- "inside heel hook"
);

-- -----------------------------------------------------------------------------
-- Cards and bouts
-- -----------------------------------------------------------------------------
create table card (
    card_id    uuid primary key default gen_random_uuid(),
    venue_id   uuid not null references venue,
    event_date date not null,
    title      text not null,
    video_url  text,                                -- full card video, for checking finishes
    status     card_status not null default 'draft',
    created_at timestamptz not null default now()
);

create table bout (
    bout_id            uuid primary key default gen_random_uuid(),
    card_id            uuid not null references card on delete cascade,
    bout_order         smallint not null check (bout_order > 0),
    mat_id             uuid references mat,          -- one mat today; kept for later
    athlete_a          uuid not null references athlete,
    athlete_b          uuid not null references athlete,
    regulation_periods smallint not null default 3 check (regulation_periods between 1 and 5),
    round_length_s     integer  not null check (round_length_s > 0),
    ot_length_s        integer  check (ot_length_s > 0),  -- NULL until the OT format is set
    weight_lb          numeric(5,1) check (weight_lb > 0), -- as of fight night
    belt_a             text,                              -- as of fight night
    belt_b             text,
    is_main_event      boolean not null default false,
    status             bout_status not null default 'scheduled',
    est_start          timestamptz,
    unique (card_id, bout_order),
    check (athlete_a <> athlete_b)
);

-- Only one bout can be live on a card at a time (single mat).
create unique index one_live_bout_per_card on bout (card_id) where status = 'live';

-- Real clock times for each period. 1..regulation_periods = regulation, above that = overtime.
create table bout_period (
    bout_id     uuid not null references bout on delete cascade,
    period_no   smallint not null check (period_no >= 1),
    is_overtime boolean  not null default false,  -- set by trigger, never by the client
    started_at  timestamptz not null default now(),
    ended_at    timestamptz,
    primary key (bout_id, period_no),
    check (ended_at is null or ended_at >= started_at)
);

-- -----------------------------------------------------------------------------
-- Results: APPEND-ONLY. A correction is a new row pointing at the row it replaces.
-- The "current" result of a bout is the row nothing supersedes (see view below).
-- -----------------------------------------------------------------------------
create table bout_result (
    result_id            uuid primary key default gen_random_uuid(),
    bout_id              uuid not null references bout,
    method               result_method not null,
    winner_id            uuid references athlete,
    sub_type_id          smallint references sub_type,
    sub_period           smallint check (sub_period >= 1),
    sub_time_s           integer  check (sub_time_s >= 0),
    video_ts_s           integer  check (video_ts_s >= 0),  -- where the finish is in card.video_url
    source               result_source not null default 'live',
    entered_by           uuid references auth.users,         -- NULL only for imported rows
    supersedes_result_id uuid unique references bout_result,  -- unique => corrections form a single chain
    note                 text,
    created_at           timestamptz not null default now(),

    -- Method decides which fields must be filled.
    constraint submission_fields check (
        method <> 'submission'
        or (winner_id is not null and sub_type_id is not null
            and sub_period is not null and sub_time_s is not null)
    ),
    constraint draw_fields check (
        method <> 'draw'
        or (winner_id is null and sub_type_id is null
            and sub_period is null and sub_time_s is null)
    ),
    constraint other_methods_fields check (
        method not in ('dq', 'forfeit', 'injury')
        or (winner_id is not null and sub_type_id is null
            and sub_period is null and sub_time_s is null)
    ),
    constraint live_rows_have_author check (source <> 'live' or entered_by is not null)
);

-- Only one ORIGINAL (non-correction) result per bout. Together with the UNIQUE on
-- supersedes_result_id this makes each bout's results one straight line of edits.
create unique index one_original_result_per_bout on bout_result (bout_id)
    where supersedes_result_id is null;

create index bout_result_bout_idx on bout_result (bout_id);
create index bout_card_idx        on bout (card_id);
