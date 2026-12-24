-- Changing the regular season's match format (Mike, Dec 24) reaches the games already on the schedule that have no score. Games
-- with a score keep the format they were played in, and it can't go below the sets one was scored with. The settings pages ask
-- first (src/lib/format-change.ts). A league's change reaches the seasons that follow it, not archived ones. Playoffs have their own.
create function private.regular_format_changed() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  ev record;
begin
  for ev in
    select e.id, coalesce(e.set_format, l.set_format) as fmt, coalesce(e.sets_per_match, l.sets_per_match) as n,
      case when tg_table_name = 'events' then coalesce(old_e.set_format, l.set_format) else coalesce(e.set_format, old_l.set_format) end as was_fmt,
      case when tg_table_name = 'events' then coalesce(old_e.sets_per_match, l.sets_per_match) else coalesce(e.sets_per_match, old_l.sets_per_match) end as was_n
    from events e join leagues l on l.id = e.league_id join seasons s on s.id = e.season_id,
      jsonb_populate_record(null::events, case when tg_table_name = 'events' then to_jsonb(old) else '{}' end) old_e,
      jsonb_populate_record(null::leagues, case when tg_table_name = 'leagues' then to_jsonb(old) else '{}' end) old_l
    where s.archived_at is null and case when tg_table_name = 'events' then e.id = new.id else e.league_id = new.id end
  loop
    continue when (ev.fmt, ev.n) = (ev.was_fmt, ev.was_n);
    -- Wait for any score being saved, then look
    perform 1 from matches where event_id = ev.id and bracket_id is null order by id for update;
    if ev.n < ev.was_n and exists (select 1 from matches m where m.event_id = ev.id and m.bracket_id is null and m.status <> 'forfeit' and m.sets > ev.n
        and (m.result_status <> 'none' or exists (select 1 from match_sets x where x.match_id = m.id))) then
      raise exception 'Games already have scores with more sets than that.' using errcode = '22023';
    end if;
    update matches m set format = ev.fmt, sets = ev.n, updated_at = now()
      where m.event_id = ev.id and m.bracket_id is null and m.result_status = 'none' and (m.format, m.sets) <> (ev.fmt, ev.n)
        and not exists (select 1 from match_sets x where x.match_id = m.id);
  end loop;
  return null;
end;
$$;
revoke all on function private.regular_format_changed() from public, anon, authenticated, service_role;
create trigger regular_format_changed after update of set_format, sets_per_match on events
  for each row execute function private.regular_format_changed();
create trigger regular_format_changed after update of set_format, sets_per_match on leagues
  for each row execute function private.regular_format_changed();
