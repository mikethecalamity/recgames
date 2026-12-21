-- Seasons can be archived ("Past seasons"; the rest are "Active seasons").
-- Archiving happens by hand or automatically a month after the end date. An admin who unarchives a season
-- sets keep_active, so the automatic archive leaves it alone until an admin archives it again.
alter table seasons add column archived_at timestamptz;
alter table seasons add column keep_active boolean not null default false;
create index seasons_league_archived_idx on seasons (league_id, archived_at);

-- Admins change seasons' details through the API, never the archive columns (set_season_archived does that)
revoke update on seasons from anon, authenticated;
grant update (name, is_private, starts_on, ends_on) on seasons to authenticated;

create function public.set_season_archived(p_season uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid;
begin
  select league_id into lg from seasons where id = p_season;
  if lg is null or not (private.is_league_admin(lg) or private.is_service_role()) then
    raise exception 'Only league admins can archive seasons' using errcode = '42501';
  end if;
  update seasons set archived_at = case when p_archived then now() else null end, keep_active = not p_archived where id = p_season;
end;
$$;

-- Archives the league's seasons that ended over a month ago (in the league's time zone), except ones an admin unarchived.
-- Safe to call on every admin page view: it only does something for a league admin, and running it twice changes nothing.
create function public.auto_archive_seasons(p_league uuid) returns int
language plpgsql security definer set search_path = public, private as $$
declare
  n int;
begin
  if not (private.is_league_admin(p_league) or private.is_service_role()) then
    raise exception 'Only league admins can do that' using errcode = '42501';
  end if;
  update seasons s set archived_at = now()
  from leagues l
  where l.id = p_league and s.league_id = l.id
    and s.archived_at is null and not s.keep_active
    and s.ends_on is not null
    -- A time zone Postgres doesn't know falls back to UTC instead of failing the admin page
    and (s.ends_on + interval '1 month')::date
      < coalesce((select (now() at time zone z.name)::date from pg_timezone_names z where z.name = l.timezone), current_date);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.set_season_archived(uuid, boolean) from public, anon;
revoke all on function public.auto_archive_seasons(uuid) from public, anon;
grant execute on function public.set_season_archived(uuid, boolean) to authenticated, service_role;
grant execute on function public.auto_archive_seasons(uuid) to authenticated, service_role;
