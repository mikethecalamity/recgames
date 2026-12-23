-- A new season that starts from another of the league's seasons: its settings, venues, courts, times, game days and
-- schedule options. Not its teams, games, dates, locks, logo or sponsors. p_playoffs: its brackets without dates or teams
-- (freshPlayoffs in src/lib/games/playoffs.ts), or null to use the league's.
create function public.create_season_from(
  p_league uuid, p_name text, p_slug text, p_starts_on date, p_ends_on date, p_from uuid, p_playoffs jsonb
) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid := public.create_season(p_league, p_name, p_slug, p_starts_on, p_ends_on); -- checks who is asking
  src events%rowtype;
  eid uuid;
begin
  select * into src from events where season_id = p_from and league_id = p_league;
  if not found then raise exception 'That season isn''t in this league' using errcode = '22023'; end if;
  update events set
    tiebreakers = src.tiebreakers, standings_columns = src.standings_columns,
    set_format = src.set_format, sets_per_match = src.sets_per_match,
    score_entry = src.score_entry, scorecard_lead = src.scorecard_lead, scorecard_refs = src.scorecard_refs,
    scorecard_days = src.scorecard_days, scorecard_channel = src.scorecard_channel, scorecards_auto = src.scorecards_auto,
    show_captains = src.show_captains, weekdays = src.weekdays, regular_weeks = src.regular_weeks,
    schedule_rules = src.schedule_rules - 'locked', playoffs = p_playoffs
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
