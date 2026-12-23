-- A new or imported season can start from another of the league's seasons.

-- What both take from it: standings, scorecards, captains' names, schedule options and brackets. Not its locks, logo or
-- sponsors. p_playoffs: its brackets without dates or teams (freshPlayoffs in src/lib/games/playoffs.ts), or null to
-- follow the league's. Checks only that the seasons share a league; callers check who is asking.
create function private.copy_season_settings(p_from uuid, p_to uuid, p_playoffs jsonb) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  update events e set
    tiebreakers = src.tiebreakers, standings_columns = src.standings_columns,
    score_entry = src.score_entry, scorecard_lead = src.scorecard_lead, scorecard_refs = src.scorecard_refs,
    scorecard_days = src.scorecard_days, scorecard_channel = src.scorecard_channel, scorecards_auto = src.scorecards_auto,
    show_captains = src.show_captains, schedule_rules = src.schedule_rules - 'locked', playoffs = p_playoffs
  from events src where e.season_id = p_to and src.season_id = p_from and src.league_id = e.league_id;
  if not found then raise exception 'That season isn''t in this league' using errcode = '22023'; end if;
end;
$$;
revoke all on function private.copy_season_settings(uuid, uuid, jsonb) from public, anon, authenticated, service_role;

-- A new season also takes the match format, game days, venues, courts and times.
create function public.create_season_from(
  p_league uuid, p_name text, p_slug text, p_starts_on date, p_ends_on date, p_from uuid, p_playoffs jsonb
) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := public.create_season(p_league, p_name, p_slug, p_starts_on, p_ends_on); -- checks who is asking
  src events%rowtype;
  eid uuid;
begin
  perform private.copy_season_settings(p_from, sid, p_playoffs);
  select * into src from events where season_id = p_from;
  update events set set_format = src.set_format, sets_per_match = src.sets_per_match,
    weekdays = src.weekdays, regular_weeks = src.regular_weeks
  where season_id = sid returning id into eid;
  -- Its own venues in place of the league's
  delete from event_courts where event_id = eid;
  delete from event_venues where event_id = eid;
  insert into event_venues (event_id, weekday, venue_id, sort_order)
    select eid, weekday, venue_id, sort_order from event_venues where event_id = src.id;
  insert into event_courts (event_id, weekday, court_id, sort_order)
    select eid, weekday, court_id, sort_order from event_courts where event_id = src.id;
  insert into event_slots (event_id, weekday, starts_at, label, sort_order)
    select eid, weekday, starts_at, label, sort_order from event_slots where event_id = src.id;
  return sid;
end;
$$;
revoke all on function public.create_season_from(uuid, text, text, date, date, uuid, jsonb) from public, anon;
grant execute on function public.create_season_from(uuid, text, text, date, date, uuid, jsonb) to authenticated, service_role;

-- An imported season gets those from its file.
create function public.import_season_from(p_league uuid, p_season jsonb, p_from uuid, p_playoffs jsonb) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := public.import_season(p_league, p_season); -- checks who is asking
begin
  perform private.copy_season_settings(p_from, sid, p_playoffs);
  return sid;
end;
$$;
revoke all on function public.import_season_from(uuid, jsonb, uuid, jsonb) from public, anon;
grant execute on function public.import_season_from(uuid, jsonb, uuid, jsonb) to authenticated, service_role;
