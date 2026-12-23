-- The match clock runs from bout_period.started_at, which is server time, but a
-- phone's own clock can be seconds off. The app calls this to measure the
-- difference, so every screen shows the same match clock.
-- clock_timestamp(), not now(): the real time, not when the transaction began.
create function server_time() returns timestamptz
language sql volatile set search_path = public as $$
    select clock_timestamp()
$$;

revoke execute on function server_time() from public;
grant execute on function server_time() to anon, authenticated;
