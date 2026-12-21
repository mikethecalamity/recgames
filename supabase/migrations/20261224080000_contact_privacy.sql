-- Privacy: whose contact info captains see, and whether the public sees last names. The organization sets them;
-- a league may override each (null = follow the organization). Overrides count only with multiple leagues on.
alter table organizations
  add column captains_see_contact text not null default 'both' check (captains_see_contact in ('phone', 'email', 'both')),
  add column captains_see_all_contacts boolean not null default false,
  add column public_last_names boolean not null default false;
alter table leagues
  add column captains_see_contact text check (captains_see_contact in ('phone', 'email', 'both')),
  add column captains_see_all_contacts boolean,
  add column public_last_names boolean;
grant update (captains_see_contact, captains_see_all_contacts, public_last_names) on organizations to authenticated;
grant update (captains_see_contact, captains_see_all_contacts, public_last_names) on leagues to authenticated;

-- Player rows (full last names, and addresses and photo paths that spell them) are for the organization's staff only.
-- Everyone else gets a roster's names from public_roster, which shortens them as the setting says.
drop policy "read" on players;
create policy "read" on players for select using (private.is_org_staff(org_id));

create function public.public_roster(p_season uuid)
returns table (team_id uuid, first_name text, last_name text, is_captain boolean)
language sql stable security definer set search_path = public, private as $$
  select tp.team_id, p.first_name,
    case
      when private.is_league_admin(l.id)
        or coalesce(case when o.multiple_leagues then l.public_last_names end, o.public_last_names) then p.last_name
      when btrim(p.last_name) = '' then ''
      else upper(left(btrim(p.last_name), 1)) || '.'
    end,
    tp.is_captain
  from seasons s
  join leagues l on l.id = s.league_id
  join organizations o on o.id = l.org_id
  join team_players tp on tp.season_id = s.id
  join players p on p.id = tp.player_id
  where s.id = p_season and private.season_visible(s.id)
  order by tp.team_id, tp.player_id; -- the reader pages through it
$$;
revoke all on function public.public_roster(uuid) from public;
grant execute on function public.public_roster(uuid) to anon, authenticated, service_role;

-- Turning multiple leagues off: the remaining (main) league's overrides become the organization's settings, so what
-- people see doesn't change, and nothing is left on a league to come back when it's turned on again.
create function private.fold_league_privacy() returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  if not exists (select 1 from leagues where org_id = new.id and is_main) then return new; end if;
  select coalesce(l.captains_see_contact, new.captains_see_contact),
      coalesce(l.captains_see_all_contacts, new.captains_see_all_contacts),
      coalesce(l.public_last_names, new.public_last_names)
    into new.captains_see_contact, new.captains_see_all_contacts, new.public_last_names
    from leagues l where l.org_id = new.id and l.is_main;
  update leagues set captains_see_contact = null, captains_see_all_contacts = null, public_last_names = null where org_id = new.id;
  return new;
end;
$$;
create trigger fold_league_privacy before update of multiple_leagues on organizations
  for each row when (old.multiple_leagues and not new.multiple_leagues) execute function private.fold_league_privacy();
