-- Venues belong to the organization (a gym is the same gym in every league). A league picks default venues
-- (league_venues); a season picks its own (event_venues, so a park with no courts can still be chosen) and its courts
-- (event_courts). Venue and court names and addresses are public info, so they're readable wherever the organization is.
-- The save functions below run as the caller (row-level security applies) and each change is one transaction.

alter table venues add column org_id uuid references organizations on delete cascade;
update venues v set org_id = (select l.org_id from leagues l where l.id = v.league_id);
alter table venues alter column org_id set not null;
create index on venues (org_id);

create table league_venues (
  league_id uuid not null references leagues on delete cascade,
  venue_id uuid not null references venues on delete cascade,
  sort_order int not null default 0,
  primary key (league_id, venue_id)
);
create index on league_venues (venue_id);
insert into league_venues (league_id, venue_id, sort_order) select league_id, id, sort_order from venues;

-- A season's venues. Restrict: a venue a season uses can't be deleted.
create table event_venues (
  event_id uuid not null references events on delete cascade,
  venue_id uuid not null references venues on delete restrict,
  sort_order int not null default 0,
  primary key (event_id, venue_id)
);
create index on event_venues (venue_id);
insert into event_venues (event_id, venue_id) select id, venue_id from events where venue_id is not null on conflict do nothing;
insert into event_venues (event_id, venue_id)
  select ec.event_id, c.venue_id from event_courts ec join courts c on c.id = ec.court_id on conflict do nothing;

drop policy "read" on venues;
drop policy "admin insert" on venues;
drop policy "admin update" on venues;
drop policy "admin delete" on venues;
drop policy "read" on courts;
drop policy "admin insert" on courts;
drop policy "admin update" on courts;
drop policy "admin delete" on courts;
drop function private.venue_league(uuid);
alter table venues drop column league_id;
alter table events drop column venue_id; -- replaced by event_venues

create function private.venue_org(p_venue uuid) returns uuid
language sql stable security definer set search_path = public, private as $$
  select org_id from venues where id = p_venue;
$$;
create function private.court_org(p_court uuid) returns uuid
language sql stable security definer set search_path = public, private as $$
  select v.org_id from courts c join venues v on v.id = c.venue_id where c.id = p_court;
$$;

create policy "read" on venues for select using (private.org_visible(org_id));
create policy "admin insert" on venues for insert with check (private.is_org_admin(org_id));
create policy "admin update" on venues for update using (private.is_org_admin(org_id)) with check (private.is_org_admin(org_id));
create policy "admin delete" on venues for delete using (private.is_org_admin(org_id));

create policy "read" on courts for select using (private.org_visible(private.venue_org(venue_id)));
create policy "admin insert" on courts for insert with check (private.is_org_admin(private.venue_org(venue_id)));
create policy "admin update" on courts for update
  using (private.is_org_admin(private.venue_org(venue_id))) with check (private.is_org_admin(private.venue_org(venue_id)));
create policy "admin delete" on courts for delete using (private.is_org_admin(private.venue_org(venue_id)));

alter table league_venues enable row level security;
alter table event_venues enable row level security;
create policy "read" on league_venues for select using (private.league_visible(league_id));
create policy "admin insert" on league_venues for insert
  with check (private.is_league_admin(league_id) and private.venue_org(venue_id) = private.league_org(league_id));
create policy "admin update" on league_venues for update
  using (private.is_league_admin(league_id))
  with check (private.is_league_admin(league_id) and private.venue_org(venue_id) = private.league_org(league_id));
create policy "admin delete" on league_venues for delete using (private.is_league_admin(league_id));

create policy "read" on event_venues for select using (private.event_visible(event_id));
create policy "admin insert" on event_venues for insert
  with check (private.is_league_admin(private.event_league(event_id))
    and private.venue_org(venue_id) = private.league_org(private.event_league(event_id)));
create policy "admin update" on event_venues for update
  using (private.is_league_admin(private.event_league(event_id)))
  with check (private.is_league_admin(private.event_league(event_id))
    and private.venue_org(venue_id) = private.league_org(private.event_league(event_id)));
create policy "admin delete" on event_venues for delete using (private.is_league_admin(private.event_league(event_id)));

-- A season can only use its own organization's courts
drop policy "admin insert" on event_courts;
drop policy "admin update" on event_courts;
create policy "admin insert" on event_courts for insert
  with check (private.is_league_admin(private.event_league(event_id))
    and private.court_org(court_id) = private.league_org(private.event_league(event_id)));
create policy "admin update" on event_courts for update
  using (private.is_league_admin(private.event_league(event_id)))
  with check (private.is_league_admin(private.event_league(event_id))
    and private.court_org(court_id) = private.league_org(private.event_league(event_id)));

-- New seasons start from the league's default venues (and all their courts)
create or replace function public.create_season(p_league uuid, p_name text, p_slug text, p_starts_on date, p_ends_on date) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid;
  eid uuid;
  org uuid;
begin
  if not (private.is_league_admin(p_league) or private.is_service_role()) then
    raise exception 'Only league admins can create seasons' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then raise exception 'Give the season a name' using errcode = '22023'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'The season address can only use lowercase letters, numbers and dashes' using errcode = '22023';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'The season can''t end before it starts' using errcode = '22023';
  end if;
  select org_id into org from leagues where id = p_league;
  if org is null then raise exception 'No such league' using errcode = 'P0002'; end if;
  if exists (select 1 from seasons where league_id = p_league and slug = p_slug) then
    raise exception 'This league already has a season at that address' using errcode = '23505';
  end if;
  if private.address_clash(org, p_league, p_slug) then
    raise exception 'Another league in this organization already uses that address' using errcode = '23505';
  end if;
  insert into seasons (league_id, slug, name, starts_on, ends_on) values (p_league, p_slug, trim(p_name), p_starts_on, p_ends_on)
    returning id into sid;
  insert into events (league_id, season_id, kind, name) values (p_league, sid, 'season', trim(p_name)) returning id into eid;
  insert into event_venues (event_id, venue_id, sort_order) select eid, venue_id, sort_order from league_venues where league_id = p_league;
  insert into event_courts (event_id, court_id, sort_order)
    select eid, c.id, row_number() over (order by lv.sort_order, c.sort_order, c.name)
    from league_venues lv join courts c on c.venue_id = lv.venue_id where lv.league_id = p_league;
  return sid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Save functions (security invoker: row-level security is the permission check; messages are for the admin)
-- ---------------------------------------------------------------------------

-- A venue and its courts. p_courts: [{"id"?: uuid, "name": text}], in order. A court a season uses can't be removed.
create function public.save_venue(p_org uuid, p_id uuid, p_name text, p_address text, p_notes text, p_courts jsonb) returns uuid
language plpgsql set search_path = public, private as $$
declare
  vid uuid := p_id;
  c jsonb;
  n int := 0;
begin
  if not private.is_org_admin(p_org) then raise exception 'Only organization admins can change venues' using errcode = '42501'; end if;
  if p_name is null or length(trim(p_name)) = 0 then raise exception 'Give the venue a name' using errcode = '22023'; end if;
  if jsonb_typeof(p_courts) <> 'array' then raise exception 'Bad courts' using errcode = '22023'; end if;
  if (select count(distinct lower(trim(x ->> 'name'))) from jsonb_array_elements(p_courts) x) <> jsonb_array_length(p_courts)
     or exists (select 1 from jsonb_array_elements(p_courts) x where length(trim(coalesce(x ->> 'name', ''))) = 0) then
    raise exception 'Every court needs its own name' using errcode = '22023';
  end if;
  if vid is null then
    insert into venues (org_id, name, address, notes, sort_order)
      values (p_org, trim(p_name), nullif(trim(p_address), ''), nullif(trim(p_notes), ''),
              coalesce((select max(sort_order) + 1 from venues where org_id = p_org), 0))
      returning id into vid;
  else
    update venues set name = trim(p_name), address = nullif(trim(p_address), ''), notes = nullif(trim(p_notes), '')
      where id = vid and org_id = p_org;
    if not found then raise exception 'No such venue' using errcode = '22023'; end if;
  end if;
  if exists (
    select 1 from courts k join event_courts ec on ec.court_id = k.id
    where k.venue_id = vid and k.id not in (select (x ->> 'id')::uuid from jsonb_array_elements(p_courts) x where x ->> 'id' is not null)
  ) then
    raise exception 'A season uses a court you removed. Take it out of that season first.' using errcode = '22023';
  end if;
  delete from courts where venue_id = vid
    and id not in (select (x ->> 'id')::uuid from jsonb_array_elements(p_courts) x where x ->> 'id' is not null);
  for c in select * from jsonb_array_elements(p_courts) loop
    n := n + 1;
    if c ->> 'id' is null then
      insert into courts (venue_id, name, sort_order) values (vid, trim(c ->> 'name'), n);
    else
      update courts set name = trim(c ->> 'name'), sort_order = n where id = (c ->> 'id')::uuid and venue_id = vid;
      if not found then raise exception 'No such court' using errcode = '22023'; end if;
    end if;
  end loop;
  return vid;
end;
$$;

-- A league's default venues, in order
create function public.set_league_venues(p_league uuid, p_venues uuid[]) returns void
language plpgsql set search_path = public, private as $$
begin
  if not private.is_league_admin(p_league) then raise exception 'Only league admins can do that' using errcode = '42501'; end if;
  if exists (select 1 from unnest(p_venues) v where private.venue_org(v) is distinct from private.league_org(p_league)) then
    raise exception 'Pick venues from this organization' using errcode = '22023';
  end if;
  delete from league_venues where league_id = p_league and venue_id <> all (p_venues);
  insert into league_venues (league_id, venue_id, sort_order)
    select p_league, v, o from unnest(p_venues) with ordinality t(v, o)
    on conflict (league_id, venue_id) do update set sort_order = excluded.sort_order;
end;
$$;

-- A season's venues and courts. Courts must belong to the chosen venues; a court with games can't be taken out.
create function public.set_event_venues(p_event uuid, p_venues uuid[], p_courts uuid[]) returns void
language plpgsql set search_path = public, private as $$
declare
  lg uuid := private.event_league(p_event);
begin
  if lg is null or not private.is_league_admin(lg) then raise exception 'Only league admins can do that' using errcode = '42501'; end if;
  if exists (select 1 from unnest(p_venues) v where private.venue_org(v) is distinct from private.league_org(lg)) then
    raise exception 'Pick venues from this organization' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_courts) k join courts c on c.id = k.k where c.venue_id <> all (p_venues))
     or (select count(*) from courts where id = any (p_courts)) <> cardinality(p_courts) then
    raise exception 'Pick courts from the chosen venues' using errcode = '22023';
  end if;
  if exists (select 1 from matches m where m.event_id = p_event and m.court_id is not null and m.court_id <> all (p_courts)) then
    raise exception 'Games are already scheduled on a court you removed.' using errcode = '22023';
  end if;
  delete from event_courts where event_id = p_event and court_id <> all (p_courts);
  delete from event_venues where event_id = p_event and venue_id <> all (p_venues);
  insert into event_venues (event_id, venue_id, sort_order) select p_event, v, o from unnest(p_venues) with ordinality t(v, o)
    on conflict (event_id, venue_id) do update set sort_order = excluded.sort_order;
  insert into event_courts (event_id, court_id, sort_order) select p_event, k, o from unnest(p_courts) with ordinality t(k, o)
    on conflict (event_id, court_id) do update set sort_order = excluded.sort_order;
end;
$$;

-- A season's time slots: [{"starts_at": "19:00", "label"?: text}]. A slot with games can't be removed.
create function public.save_event_slots(p_event uuid, p_slots jsonb) returns void
language plpgsql set search_path = public, private as $$
declare
  lg uuid := private.event_league(p_event);
begin
  if lg is null or not private.is_league_admin(lg) then raise exception 'Only league admins can do that' using errcode = '42501'; end if;
  if jsonb_typeof(p_slots) <> 'array' then raise exception 'Bad time slots' using errcode = '22023'; end if;
  if exists (
    select 1 from matches m join event_slots s on s.id = m.slot_id
    where m.event_id = p_event and s.starts_at not in (select (x ->> 'starts_at')::time from jsonb_array_elements(p_slots) x)
  ) then
    raise exception 'Games are already scheduled in a time slot you removed.' using errcode = '22023';
  end if;
  delete from event_slots where event_id = p_event
    and starts_at not in (select (x ->> 'starts_at')::time from jsonb_array_elements(p_slots) x);
  insert into event_slots (event_id, starts_at, label, sort_order)
    select p_event, (x.v ->> 'starts_at')::time, nullif(trim(x.v ->> 'label'), ''), x.o
    from jsonb_array_elements(p_slots) with ordinality x(v, o)
    on conflict (event_id, starts_at) do update set label = excluded.label, sort_order = excluded.sort_order;
end;
$$;

-- A season's dates and regular-season nights: [{"plays_on": "2027-01-05", "blackout": false}]. Playoff nights are left alone.
-- A night with games can't be dropped or made a blackout.
create function public.save_event_nights(p_event uuid, p_starts date, p_ends date, p_every int, p_nights jsonb) returns void
language plpgsql set search_path = public, private as $$
declare
  lg uuid := private.event_league(p_event);
begin
  if lg is null or not private.is_league_admin(lg) then raise exception 'Only league admins can do that' using errcode = '42501'; end if;
  if p_every is null or p_every < 1 or p_every > 60 then raise exception 'Pick how often it plays' using errcode = '22023'; end if;
  if p_starts is not null and p_ends is not null and p_ends < p_starts then
    raise exception 'The season can''t end before it starts' using errcode = '22023';
  end if;
  if jsonb_typeof(p_nights) <> 'array' then raise exception 'Bad nights' using errcode = '22023'; end if;
  if exists (
    select 1 from event_days d
    where d.event_id = p_event and not d.is_playoffs
      and exists (select 1 from matches m where m.day_id = d.id)
      and not exists (select 1 from jsonb_array_elements(p_nights) x
                      where (x ->> 'plays_on')::date = d.plays_on and not coalesce((x ->> 'blackout')::boolean, false))
  ) then
    raise exception 'Games are already scheduled on a night these dates would drop. Clear that night first.' using errcode = '22023';
  end if;
  delete from event_days d where d.event_id = p_event and not d.is_playoffs
    and not exists (select 1 from jsonb_array_elements(p_nights) x where (x ->> 'plays_on')::date = d.plays_on);
  insert into event_days (event_id, plays_on, is_blackout)
    select p_event, (x ->> 'plays_on')::date, coalesce((x ->> 'blackout')::boolean, false) from jsonb_array_elements(p_nights) x
    on conflict (event_id, plays_on) do update set is_blackout = excluded.is_blackout where not event_days.is_playoffs;
  update events set every_days = p_every where id = p_event;
  update seasons set starts_on = p_starts, ends_on = p_ends where id = (select season_id from events where id = p_event);
end;
$$;

revoke all on function public.save_venue(uuid, uuid, text, text, text, jsonb) from public, anon;
revoke all on function public.set_league_venues(uuid, uuid[]) from public, anon;
revoke all on function public.set_event_venues(uuid, uuid[], uuid[]) from public, anon;
revoke all on function public.save_event_slots(uuid, jsonb) from public, anon;
revoke all on function public.save_event_nights(uuid, date, date, int, jsonb) from public, anon;
grant execute on function public.save_venue(uuid, uuid, text, text, text, jsonb) to authenticated, service_role;
grant execute on function public.set_league_venues(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.set_event_venues(uuid, uuid[], uuid[]) to authenticated, service_role;
grant execute on function public.save_event_slots(uuid, jsonb) to authenticated, service_role;
grant execute on function public.save_event_nights(uuid, date, date, int, jsonb) to authenticated, service_role;
