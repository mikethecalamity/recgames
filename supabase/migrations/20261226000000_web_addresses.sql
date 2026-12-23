-- Web addresses that can change. An address that's replaced is remembered here and keeps leading to the same place,
-- until something else in the same spot takes it. An organization's old address is never given to another organization.
create table old_addresses (
  id uuid primary key default gen_random_uuid(),
  slug citext not null,
  org_id uuid not null references organizations on delete cascade,
  league_id uuid references leagues on delete cascade,  -- set for a league's or a season's old address
  season_id uuid references seasons on delete cascade,  -- set for a season's
  created_at timestamptz not null default now(),
  check (season_id is null or league_id is not null)
);
create unique index old_addresses_org on old_addresses (slug) where league_id is null;
create unique index old_addresses_league on old_addresses (org_id, slug) where league_id is not null and season_id is null;
create unique index old_addresses_season on old_addresses (league_id, slug) where season_id is not null;
create index on old_addresses (season_id);
alter table old_addresses enable row level security;
-- As visible as what it leads to (these lookups go through that table's own rules)
create policy "read" on old_addresses for select using (
  case
    when season_id is not null then exists (select 1 from seasons s where s.id = season_id)
    when league_id is not null then exists (select 1 from leagues l where l.id = league_id)
    else exists (select 1 from organizations o where o.id = org_id)
  end
);
revoke insert, update, delete on old_addresses from anon, authenticated;

-- /<org>/<x> is shared by the main league's seasons and the other leagues. Old links there that lead to another league's
-- things are only an organization admin's to give away, however the address is taken (rename, new, import).
create function private.keep_others_links(p_org uuid, p_league uuid, p_kind text, p_slug citext) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if auth.uid() is null or private.is_org_admin(p_org) then return; end if;
  if exists (
    select 1 from old_addresses a join leagues l on l.id = a.league_id
    where a.org_id = p_org and a.slug = p_slug and a.league_id <> p_league
      and (case when p_kind = 'league' then a.season_id is null or l.is_main
                else a.season_id is null and exists (select 1 from leagues m where m.id = p_league and m.is_main) end)
  ) then
    raise exception 'Another league''s old links use that address. An organization admin can reuse it.' using errcode = '23505';
  end if;
end;
$$;

-- Runs whenever an address is taken or changed, however that happens
create function private.keep_old_address() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  org uuid;
begin
  if tg_table_name = 'organizations' then
    if exists (select 1 from old_addresses where league_id is null and slug = new.slug and org_id <> new.id) then
      raise exception 'Another organization uses that address' using errcode = '23505';
    end if;
    delete from old_addresses where league_id is null and slug = new.slug;
    if tg_op = 'UPDATE' and old.slug <> new.slug then
      insert into old_addresses (slug, org_id) values (old.slug, new.id);
    end if;
  elsif tg_table_name = 'leagues' then
    perform private.keep_others_links(new.org_id, new.id, 'league', new.slug);
    delete from old_addresses where org_id = new.org_id and league_id is not null and season_id is null and slug = new.slug;
    if tg_op = 'UPDATE' and old.slug <> new.slug then
      insert into old_addresses (slug, org_id, league_id) values (old.slug, new.org_id, new.id);
    end if;
  else
    select org_id into org from leagues where id = new.league_id;
    perform private.keep_others_links(org, new.league_id, 'season', new.slug);
    delete from old_addresses where league_id = new.league_id and season_id is not null and slug = new.slug;
    if tg_op = 'UPDATE' and old.slug <> new.slug then
      insert into old_addresses (slug, org_id, league_id, season_id) values (old.slug, org, new.league_id, new.id);
    end if;
  end if;
  return null;
end;
$$;
create trigger keep_old_address after insert or update of slug on organizations for each row execute function private.keep_old_address();
create trigger keep_old_address after insert or update of slug on leagues for each row execute function private.keep_old_address();
create trigger keep_old_address after insert or update of slug on seasons for each row execute function private.keep_old_address();

create function public.set_season_address(p_season uuid, p_slug text) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid;
begin
  select league_id into lg from seasons where id = p_season;
  if lg is null or not (private.is_league_admin(lg) or private.is_service_role()) then
    raise exception 'Only league admins can change a season''s address' using errcode = '42501';
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'The address can only use lowercase letters, numbers and dashes' using errcode = '22023';
  end if;
  if private.address_clash(private.league_org(lg), lg, p_slug) then
    raise exception 'Another league in this organization already uses that address' using errcode = '23505';
  end if;
  update seasons set slug = p_slug where id = p_season;
end;
$$;

-- The main league has no address of its own: it lives at the organization's
create function public.set_league_address(p_league uuid, p_slug text) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  org uuid;
begin
  select org_id into org from leagues where id = p_league and not is_main;
  if org is null or not (private.is_league_admin(p_league) or private.is_service_role()) then
    raise exception 'Only league admins can change a league''s address' using errcode = '42501';
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'The address can only use lowercase letters, numbers and dashes' using errcode = '22023';
  end if;
  if exists (select 1 from seasons s join leagues m on m.id = s.league_id where m.org_id = org and m.is_main and s.slug = p_slug) then
    raise exception 'A season of the main league already uses that address' using errcode = '23505';
  end if;
  update leagues set slug = p_slug where id = p_league;
end;
$$;

-- An organization asks for a new address; a site admin approves or declines it. One request at a time.
create table address_requests (
  org_id uuid primary key references organizations on delete cascade,
  slug citext not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  reason text check (length(reason) <= 500),
  requested_by text not null,
  created_at timestamptz not null default now()
);
alter table address_requests enable row level security;
create policy "admin read" on address_requests for select using (private.is_org_admin(org_id));
revoke insert, update, delete on address_requests from anon, authenticated;

-- Approving: only the server, and only what was asked for. The main league's own address follows when it was the same word.
create function public.approve_org_address(p_org uuid, p_slug text) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  was citext;
begin
  if not private.is_service_role() then raise exception 'Organization addresses are changed by the server' using errcode = '42501'; end if;
  delete from address_requests where org_id = p_org and slug = p_slug::citext;
  if not found then raise exception 'That request is gone' using errcode = 'P0002'; end if;
  select slug into was from organizations where id = p_org for update;
  update organizations set slug = p_slug where id = p_org;
  update leagues set slug = p_slug
    where org_id = p_org and is_main and slug = was
      and not exists (select 1 from leagues o where o.org_id = p_org and o.slug = p_slug::citext)
      -- another league's old links there keep working
      and not exists (select 1 from old_addresses a where a.org_id = p_org and a.league_id <> leagues.id and a.season_id is null and a.slug = p_slug::citext);
end;
$$;

revoke all on function public.set_season_address(uuid, text), public.set_league_address(uuid, text) from public, anon;
grant execute on function public.set_season_address(uuid, text), public.set_league_address(uuid, text) to authenticated, service_role;
revoke all on function public.approve_org_address(uuid, text) from public, anon, authenticated;
grant execute on function public.approve_org_address(uuid, text) to service_role;
