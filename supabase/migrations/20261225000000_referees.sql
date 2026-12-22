-- Referees: each league's list of refs and each season's. officials stays the organization's one row per person;
-- usual refs and swaps stay in ref_assignments (src/lib/games/scorecard.ts refFor). Writes only through the functions
-- below, so every id is checked against the league. Refs aren't shown publicly, so assignments, officials and these
-- lists are readable by staff only (personal links read with the secret key).

create table league_officials (
  league_id uuid not null references leagues on delete cascade,
  official_id uuid not null references officials on delete cascade,
  active boolean not null default true,
  primary key (league_id, official_id)
);
create index on league_officials (official_id);

create table event_officials (
  event_id uuid not null references events on delete cascade,
  official_id uuid not null references officials on delete cascade,
  primary key (event_id, official_id)
);
create index on event_officials (official_id);

alter table league_officials enable row level security;
alter table event_officials enable row level security;
create policy "admin read" on league_officials for select using (private.is_league_admin(league_id));
create policy "admin read" on event_officials for select using (private.is_league_admin(private.event_league(event_id)));

insert into event_officials (event_id, official_id)
  select distinct event_id, official_id from ref_assignments where official_id is not null;
insert into league_officials (league_id, official_id)
  select distinct e.league_id, x.official_id from event_officials x join events e on e.id = x.event_id;

drop policy "read" on officials;
create policy "staff read" on officials for select using (private.is_org_staff(org_id));
drop policy "read" on ref_assignments;
create policy "admin read" on ref_assignments for select using (private.is_league_admin(private.event_league(event_id)));

/** Played: it has a score, or it has started (a game with no time: its night has passed where the league plays). */
create function private.played(p_match uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select m.result_status <> 'none' or (m.status not in ('cancelled', 'postponed')
    and coalesce(m.starts_at <= now(), d.plays_on < (now() at time zone l.timezone)::date, false))
  from matches m
  join events e on e.id = m.event_id
  join leagues l on l.id = e.league_id
  left join event_days d on d.id = m.day_id
  where m.id = p_match;
$$;

-- An assignment written any way at all stays inside its event, and names one of that league's refs. An inactive
-- ref only goes onto a played game (keeping what was already so).
create function private.check_ref_assignment() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  org uuid;
  lg uuid;
begin
  select l.org_id, l.id into org, lg from events e join leagues l on l.id = e.league_id where e.id = new.event_id;
  if (new.match_id is not null and not exists (select 1 from matches where id = new.match_id and event_id = new.event_id))
    or (new.day_id is not null and not exists (select 1 from event_days where id = new.day_id and event_id = new.event_id))
    or (new.court_id is not null and not exists (
      select 1 from courts c join venues v on v.id = c.venue_id where c.id = new.court_id and v.org_id = org))
  then
    raise exception 'That isn''t part of this season' using errcode = '22023';
  end if;
  if new.official_id is not null
    and (tg_op = 'INSERT' or new.official_id is distinct from old.official_id or new.event_id <> old.event_id)
    and not exists (
      select 1 from league_officials where league_id = lg and official_id = new.official_id
        and (active or coalesce(private.played(new.match_id), false)))
  then
    raise exception 'They aren''t one of this league''s refs' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_ref_assignment before insert or update on ref_assignments
  for each row execute function private.check_ref_assignment();

/** The courts a season uses: the ones set up for it (any weekday) and the ones its games are on. */
create function private.season_courts(p_event uuid) returns setof uuid
language sql stable security definer set search_path = public, private as $$
  select court_id from event_courts where event_id = p_event
  union
  select court_id from matches where event_id = p_event and court_id is not null;
$$;

/** The caller runs this league, the season is its own and isn't archived. Locks the season. Returns the league. */
create function private.ref_event(p_event uuid) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid;
  archived boolean;
begin
  select e.league_id, s.archived_at is not null into lg, archived
  from events e left join seasons s on s.id = e.season_id where e.id = p_event for no key update of e;
  if lg is null or not private.is_league_admin(lg) then
    raise exception 'Only league admins can change refs' using errcode = '42501';
  end if;
  if archived then raise exception 'Unarchive the season to change its refs' using errcode = '55000'; end if;
  return lg;
end;
$$;

/**
 * Before any ref rule or swap changes: every played game gets what it has now (a ref, or no ref) as a rule of its own,
 * the same way refFor (src/lib/games/scorecard.ts) picks it.
 */
create function private.keep_past_refs(p_event uuid) returns void
language sql security definer set search_path = public, private as $$
  insert into ref_assignments (event_id, match_id, official_id)
  select p_event, m.id, (
    select a.official_id from ref_assignments a
    where a.event_id = p_event and a.match_id is null
      and (a.day_id is null or a.day_id = m.day_id) and (a.court_id is null or a.court_id = m.court_id)
    order by (a.day_id is not null) desc, (a.court_id is not null) desc limit 1)
  from matches m
  where m.event_id = p_event and private.played(m.id)
    and not exists (select 1 from ref_assignments a where a.event_id = p_event and a.match_id = m.id);
$$;

revoke all on function private.played(uuid), private.check_ref_assignment(), private.season_courts(uuid), private.ref_event(uuid),
  private.keep_past_refs(uuid) from public, anon, authenticated;

/** Adds someone of the organization to the league's refs (active again if they were not), and to a season's. */
create function public.add_ref(p_league uuid, p_player uuid, p_event uuid default null) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  org uuid;
  oid uuid;
begin
  if p_league is null or not private.is_league_admin(p_league) then
    raise exception 'Only league admins can change refs' using errcode = '42501';
  end if;
  select org_id into org from leagues where id = p_league;
  if not exists (select 1 from players where id = p_player and org_id = org) then
    raise exception 'That player isn''t in this organization' using errcode = '22023';
  end if;
  if p_event is not null and private.ref_event(p_event) <> p_league then
    raise exception 'That season isn''t in this league' using errcode = '22023';
  end if;
  insert into officials (org_id, player_id) values (org, p_player)
    on conflict (player_id) do update set active = true
    returning id into oid;
  insert into league_officials (league_id, official_id) values (p_league, oid)
    on conflict (league_id, official_id) do update set active = true;
  if p_event is not null then
    insert into event_officials (event_id, official_id) values (p_event, oid) on conflict do nothing;
  end if;
  return oid;
end;
$$;

create function public.set_ref_active(p_league uuid, p_official uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if p_league is null or not private.is_league_admin(p_league) then
    raise exception 'Only league admins can change refs' using errcode = '42501';
  end if;
  update league_officials set active = p_active where league_id = p_league and official_id = p_official;
  if not found then raise exception 'They aren''t one of this league''s refs' using errcode = '22023'; end if;
end;
$$;

create function public.add_season_ref(p_event uuid, p_official uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid := private.ref_event(p_event);
begin
  if not exists (select 1 from league_officials where league_id = lg and official_id = p_official and active) then
    raise exception 'They aren''t one of this league''s refs' using errcode = '22023';
  end if;
  insert into event_officials (event_id, official_id) values (p_event, p_official) on conflict do nothing;
end;
$$;

/** Takes a ref off a season: their upcoming games open up, past ones stay, and their links stop working. */
create function public.remove_season_ref(p_event uuid, p_official uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid := private.ref_event(p_event);
  today date := (select (now() at time zone timezone)::date from leagues where id = lg);
begin
  delete from event_officials where event_id = p_event and official_id = p_official;
  if not found then raise exception 'They aren''t one of this season''s refs' using errcode = '22023'; end if;
  perform private.keep_past_refs(p_event);
  delete from ref_assignments a where a.event_id = p_event and a.official_id = p_official and (
    (a.match_id is null and a.day_id is null)
    or exists (select 1 from event_days d where d.id = a.day_id and d.plays_on >= today)
    or not private.played(a.match_id));
  update access_links set revoked_at = now() where event_id = p_event and official_id = p_official and revoked_at is null;
end;
$$;

/**
 * One usual ref or swap. No day and no game: the season's usual ref (one court, or with no court every game; the two
 * sit side by side). A day (with or without a court) or a game: a swap. p_official null = no ref; p_usual removes the
 * rule, leaving whatever is less specific. Played games keep what they had unless named with p_match.
 */
create function public.set_ref(
  p_event uuid,
  p_official uuid,
  p_day uuid default null,
  p_court uuid default null,
  p_match uuid default null,
  p_usual boolean default false
) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid := private.ref_event(p_event);
begin
  if (p_match is not null and (p_day is not null or p_court is not null))
    or (p_match is not null and not exists (select 1 from matches where id = p_match and event_id = p_event))
    or (p_day is not null and not exists (select 1 from event_days where id = p_day and event_id = p_event))
    or (p_court is not null and p_court not in (select private.season_courts(p_event)))
  then
    raise exception 'That isn''t part of this season' using errcode = '22023';
  end if;
  if p_official is not null and not exists (
    select 1 from event_officials x join league_officials lo on lo.official_id = x.official_id and lo.league_id = lg and lo.active
    where x.event_id = p_event and x.official_id = p_official)
  then
    raise exception 'They aren''t one of this season''s active refs' using errcode = '22023';
  end if;

  perform private.keep_past_refs(p_event);
  delete from ref_assignments where event_id = p_event and match_id is not distinct from p_match
    and day_id is not distinct from p_day and court_id is not distinct from p_court;
  if not coalesce(p_usual, false) then
    insert into ref_assignments (event_id, official_id, day_id, court_id, match_id) values (p_event, p_official, p_day, p_court, p_match);
  end if;
end;
$$;

/**
 * Brings another season's ref list and usual court refs into this one. Adds only: what this season already chose
 * stays, and swaps and links never come over. Returns what was copied and skipped.
 */
create function public.copy_refs(p_event uuid, p_from uuid) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare
  lg uuid := private.ref_event(p_event);
  added int;
  inactive int;
  has_every boolean;
  r record;
  copied uuid[] := '{}';
  unused uuid[] := '{}';
  chosen uuid[] := '{}';
begin
  if p_from = p_event or not exists (select 1 from events where id = p_from and league_id = lg) then
    raise exception 'That season isn''t in this league' using errcode = '22023';
  end if;
  insert into event_officials (event_id, official_id)
    select p_event, x.official_id from event_officials x
    join league_officials lo on lo.league_id = lg and lo.official_id = x.official_id and lo.active
    where x.event_id = p_from
    on conflict do nothing;
  get diagnostics added = row_count;
  select count(*) into inactive from event_officials x
    where x.event_id = p_from and not exists (
      select 1 from league_officials lo where lo.league_id = lg and lo.official_id = x.official_id and lo.active);

  perform private.keep_past_refs(p_event);
  has_every := exists (select 1 from ref_assignments where event_id = p_event and match_id is null and day_id is null and court_id is null);
  -- Court rules first: each is checked against what this season had chosen before the copy. "No ref" is a choice too.
  for r in
    select a.court_id, a.official_id from ref_assignments a
    where a.event_id = p_from and a.match_id is null and a.day_id is null
      and (a.official_id is null or exists (
        select 1 from event_officials x join league_officials lo on lo.official_id = x.official_id and lo.league_id = lg and lo.active
        where x.event_id = p_event and x.official_id = a.official_id))
    order by a.court_id nulls last
  loop
    if r.court_id is not null and r.court_id not in (select private.season_courts(p_event)) then
      unused := unused || r.court_id;
    elsif has_every or exists (select 1 from ref_assignments where event_id = p_event and match_id is null and day_id is null
        and court_id is not distinct from r.court_id) then
      chosen := chosen || coalesce(r.court_id, '00000000-0000-0000-0000-000000000000'::uuid);
    else
      insert into ref_assignments (event_id, court_id, official_id) values (p_event, r.court_id, r.official_id);
      copied := copied || coalesce(r.court_id, '00000000-0000-0000-0000-000000000000'::uuid);
    end if;
  end loop;
  -- The all-zero id stands for "every game"
  return jsonb_build_object('refs', added, 'inactive', inactive, 'copied', copied, 'unused', unused, 'chosen', chosen);
end;
$$;

revoke all on function public.add_ref(uuid, uuid, uuid), public.set_ref_active(uuid, uuid, boolean), public.add_season_ref(uuid, uuid),
  public.remove_season_ref(uuid, uuid), public.set_ref(uuid, uuid, uuid, uuid, uuid, boolean), public.copy_refs(uuid, uuid)
  from public, anon;
grant execute on function public.add_ref(uuid, uuid, uuid), public.set_ref_active(uuid, uuid, boolean), public.add_season_ref(uuid, uuid),
  public.remove_season_ref(uuid, uuid), public.set_ref(uuid, uuid, uuid, uuid, uuid, boolean), public.copy_refs(uuid, uuid)
  to authenticated;
