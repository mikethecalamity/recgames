-- Access-check helpers out of the public API. They exist for row-level security rules, but in `public` anyone could
-- call them through /rest/v1/rpc (e.g. "which league owns this venue?"). In `private` the rules still use them; the
-- API can't reach them. Moving keeps each function's identity, so existing rules keep working.
create schema if not exists private;
grant usage on schema private to anon, authenticated, service_role;

alter function public.is_league_admin(uuid) set schema private;
alter function public.league_visible(uuid) set schema private;
alter function public.season_visible(uuid) set schema private;
alter function public.season_league(uuid) set schema private;
alter function public.event_league(uuid) set schema private;
alter function public.event_visible(uuid) set schema private;
alter function public.venue_league(uuid) set schema private;
alter function public.player_league(uuid) set schema private;
alter function public.team_season(uuid) set schema private;
alter function public.match_event(uuid) set schema private;
alter function public.is_service_role() set schema private;

-- Helpers call each other by name, and the save functions call them too: look in private as well
alter function private.is_league_admin(uuid) set search_path = public, private;
alter function private.league_visible(uuid) set search_path = public, private;
alter function private.season_visible(uuid) set search_path = public, private;
alter function private.season_league(uuid) set search_path = public, private;
alter function private.event_league(uuid) set search_path = public, private;
alter function private.event_visible(uuid) set search_path = public, private;
alter function private.venue_league(uuid) set search_path = public, private;
alter function private.player_league(uuid) set search_path = public, private;
alter function private.team_season(uuid) set search_path = public, private;
alter function private.match_event(uuid) set search_path = public, private;
alter function private.is_service_role() set search_path = '';
alter function public.save_schedule(uuid, jsonb) set search_path = public, private;
alter function public.save_brackets(uuid, jsonb, jsonb) set search_path = public, private;
alter function public.save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid) set search_path = public, private;
