-- With several leagues, none of them is the organization itself any more. The league an organization starts with gets its
-- own name and address when multiple leagues is turned on, and one that's alone when it's turned off becomes the
-- organization's again.

-- Its seasons used to live at /<org>/<season>: the app sends those old links on
alter table leagues add column had_org_address boolean not null default false;

create function public.start_multiple_leagues(p_org uuid, p_name text, p_slug text) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not (private.is_org_admin(p_org) or private.is_service_role()) then
    raise exception 'Only organization admins can change this' using errcode = '42501';
  end if;
  perform 1 from organizations where id = p_org and not multiple_leagues for update;
  if not found then raise exception 'Multiple leagues is already on' using errcode = '55000'; end if;
  if p_name is null or length(trim(p_name)) = 0 then raise exception 'Give the league a name' using errcode = '22023'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'The league address can only use lowercase letters, numbers and dashes' using errcode = '22023';
  end if;
  update leagues set is_main = false, had_org_address = true, name = trim(p_name), slug = p_slug where org_id = p_org and is_main;
  update organizations set multiple_leagues = true where id = p_org;
end;
$$;
revoke all on function public.start_multiple_leagues(uuid, text, text) from public, anon;
grant execute on function public.start_multiple_leagues(uuid, text, text) to authenticated, service_role;

-- Runs before fold_league_privacy (triggers go by name), which reads the main league
create function private.back_to_one_league() returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  if (select count(*) from leagues where org_id = new.id) > 1 then
    raise exception 'This organization has more than one league' using errcode = '55000';
  end if;
  update leagues set is_main = true, had_org_address = false where org_id = new.id and not is_main;
  return new;
end;
$$;
create trigger back_to_one_league before update of multiple_leagues on organizations
  for each row when (old.multiple_leagues and not new.multiple_leagues) execute function private.back_to_one_league();

-- The trash can on a league. Not the last one, and not one with results or past seasons (seasons follow the same rule).
create function public.delete_league(p_league uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  org uuid;
  heir uuid;
begin
  select org_id into org from leagues where id = p_league;
  if org is null or not (private.is_org_admin(org) or private.is_service_role()) then
    raise exception 'Only organization admins can delete a league' using errcode = '42501';
  end if;
  perform 1 from organizations where id = org for update;
  select id into heir from leagues where org_id = org and id <> p_league order by is_main desc, created_at, id limit 1;
  if heir is null then raise exception 'An organization needs at least one league.' using errcode = '55000'; end if;
  perform 1 from matches m join events e on e.id = m.event_id where e.league_id = p_league for update of m;
  if exists (select 1 from seasons where league_id = p_league and archived_at is not null)
    or exists (select 1 from matches m join events e on e.id = m.event_id where e.league_id = p_league and m.result_status <> 'none') then
    raise exception 'This league has past seasons or games with results, so it can''t be deleted.' using errcode = '55000';
  end if;
  -- The organization's own history is kept with one of its leagues (logOrgAction)
  update activity_log set league_id = heir where league_id = p_league and event_id is null
    and (action like 'org\_%' or action like 'player%' or action like 'venue\_%' or action like 'custom\_field%' or action = 'league_created');
  delete from leagues where id = p_league;
end;
$$;
revoke all on function public.delete_league(uuid) from public, anon;
grant execute on function public.delete_league(uuid) to authenticated, service_role;

-- Organizations that already have several leagues: the first becomes a league like the others
update leagues l set is_main = false, had_org_address = true from organizations o where o.id = l.org_id and o.multiple_leagues and l.is_main;
