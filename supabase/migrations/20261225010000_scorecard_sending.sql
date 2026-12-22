-- Scorecards (docs/scores.md): when they go out, links for one night, and who has been sent one.

-- ---------------------------------------------------------------------------
-- Settings: on the league, each overridable on the season (null = the league's). Sending is a season switch, off.
-- ---------------------------------------------------------------------------
alter table leagues
  add column scorecard_lead int not null default 15 check (scorecard_lead in (0, 15, 30, 60, 120)),
  add column scorecard_refs text not null default 'night' check (scorecard_refs in ('night', 'game')),
  add column scorecard_days int not null default 7 check (scorecard_days between 1 and 30);
grant update (scorecard_lead, scorecard_refs, scorecard_days) on leagues to authenticated;
alter table events
  add column scorecard_lead int check (scorecard_lead in (0, 15, 30, 60, 120)),
  add column scorecard_refs text check (scorecard_refs in ('night', 'game')),
  add column scorecard_days int check (scorecard_days between 1 and 30),
  add column scorecards_auto boolean not null default false;

-- ---------------------------------------------------------------------------
-- Links are for one night (or one game, for a ref sent one per game). Season-long ones are turned off.
-- ---------------------------------------------------------------------------
update access_links set revoked_at = now() where revoked_at is null and plays_on is null;
-- No foreign key: a per-game link outlives its game (a schedule saved again) and then covers that night
alter table access_links add column match_id uuid;
alter table access_links add constraint access_links_night check (revoked_at is not null or plays_on is not null);
alter table access_links add constraint access_links_match_ref check (match_id is null or kind = 'ref');
drop index access_links_live_player;
drop index access_links_live_ref;
create unique index access_links_live_player on access_links (event_id, kind, player_id, plays_on)
  where kind <> 'ref' and revoked_at is null;
create unique index access_links_live_ref on access_links (event_id, official_id, plays_on, match_id) nulls not distinct
  where kind = 'ref' and revoked_at is null;
grant select (match_id) on access_links to authenticated;

create or replace function private.access_link_moved() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.revoked_at is null and new.kind <> 'ref' and new.player_id is distinct from old.player_id and exists (
    select 1 from access_links where id <> new.id and event_id = new.event_id and kind = new.kind
      and player_id = new.player_id and plays_on = new.plays_on and revoked_at is null
  ) then
    new.revoked_at := now();
  end if;
  return new;
end;
$$;

-- The end of the day, `days` after the night, where the league plays. A link made after its night counts from the day
-- it was made, so a late score or an admin's copy still works.
create function private.link_expiry(p_event uuid, p_night date, p_made timestamptz) returns timestamptz
language sql stable security definer set search_path = public, private as $$
  select (greatest(p_night, (p_made at time zone l.timezone)::date) + coalesce(e.scorecard_days, l.scorecard_days) + 1)::timestamp
    at time zone l.timezone
  from events e join leagues l on l.id = e.league_id where e.id = p_event;
$$;

create function private.access_link_expiry() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.expires_at is null and new.plays_on is not null then
    new.expires_at := private.link_expiry(new.event_id, new.plays_on, coalesce(new.created_at, now()));
  end if;
  return new;
end;
$$;
create trigger access_link_expiry before insert on access_links for each row execute function private.access_link_expiry();

-- Changing the days (or the time zone) moves every link that hasn't expired yet
create function private.scorecard_days_changed() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  update access_links k set expires_at = private.link_expiry(k.event_id, k.plays_on, k.created_at)
  where k.revoked_at is null and k.plays_on is not null and k.expires_at > now()
    and k.event_id in (select id from events where case when tg_table_name = 'leagues' then league_id = new.id else id = new.id end);
  return null;
end;
$$;
create trigger scorecard_days_changed after update of scorecard_days, timezone on leagues
  for each row execute function private.scorecard_days_changed();
create trigger scorecard_days_changed after update of scorecard_days on events
  for each row execute function private.scorecard_days_changed();

-- A link's night: the games of that day (or its one game), nothing else
create function private.link_covers(p_link uuid, p_match uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (
    select 1 from access_links k
    join matches m on m.id = p_match and m.event_id = k.event_id
    join events e on e.id = m.event_id join leagues l on l.id = e.league_id
    left join event_days d on d.id = m.day_id
    where k.id = p_link
      -- A ref the league has deactivated is done
      and not exists (select 1 from league_officials x where x.league_id = l.id and x.official_id = k.official_id and not x.active)
      and case when exists (select 1 from matches x where x.id = k.match_id) then k.match_id = m.id
      else k.plays_on = coalesce(d.plays_on, (m.starts_at at time zone l.timezone)::date) end
  );
$$;

-- save_match_result keeps its checks (now private.save_match_result_checked); this adds the night in front of them
alter function public.save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid)
  rename to save_match_result_checked;
alter function public.save_match_result_checked(uuid, jsonb, match_status, match_side, result_status, uuid, uuid) set schema private;
revoke all on function private.save_match_result_checked(uuid, jsonb, match_status, match_side, result_status, uuid, uuid)
  from public, anon, authenticated, service_role;

create function public.save_match_result(
  p_match uuid,
  p_sets jsonb,
  p_status match_status default 'final',
  p_forfeit_winner match_side default null,
  p_result_status result_status default 'confirmed',
  p_entered_by_team uuid default null,
  p_link uuid default null
) returns matches
language plpgsql security definer set search_path = public, private as $$
begin
  if p_link is not null and private.is_service_role() then
    perform 1 from matches where id = p_match for update;
    if not private.link_covers(p_link, p_match) then
      raise exception 'This link isn''t working' using errcode = '42501';
    end if;
  end if;
  return private.save_match_result_checked(p_match, p_sets, p_status, p_forfeit_winner, p_result_status, p_entered_by_team, p_link);
end;
$$;
revoke all on function public.save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid) from public, anon;
grant execute on function public.save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid)
  to authenticated, service_role;

create function private.score_dispute_link() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.link_id is not null and not private.link_covers(new.link_id, new.match_id) then
    raise exception 'This link isn''t working' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger score_dispute_link before insert on score_disputes for each row execute function private.score_dispute_link();

-- The person's link for a night (or game), made if needed. The team and whether they captain it come from the roster.
-- One that was turned off stays off: null, unless p_replace_off (an admin asking for a new one).
create function public.scorecard_link(
  p_event uuid,
  p_player uuid,
  p_official uuid,
  p_night date,
  p_match uuid,
  p_token text,
  p_replace_off boolean
) returns text
language plpgsql security definer set search_path = public, private as $$
declare
  k access_links;
  v_team uuid;
  v_captain boolean;
begin
  if not private.is_service_role() then raise exception 'Server only' using errcode = '42501'; end if;
  if (p_player is null) = (p_official is null) or p_night is null or (p_match is not null and p_official is null) then
    raise exception 'Bad link request' using errcode = '22023';
  end if;
  if p_match is not null and not exists (select 1 from matches where id = p_match and event_id = p_event) then
    raise exception 'No such match' using errcode = 'P0002';
  end if;
  if p_player is not null then
    select tp.team_id, tp.is_captain into v_team, v_captain
    from events e join team_players tp on tp.season_id = e.season_id
    where e.id = p_event and tp.player_id = p_player;
    if v_team is null then raise exception 'Not on a team this season' using errcode = 'P0002'; end if;
  elsif not exists (
    select 1 from events e join leagues l on l.id = e.league_id join officials o on o.org_id = l.org_id
    where e.id = p_event and o.id = p_official and o.active
      and not exists (select 1 from league_officials x where x.league_id = l.id and x.official_id = o.id and not x.active)
  ) then
    raise exception 'Not a ref here' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(concat('scorecard:', p_event, p_player, p_official, p_night, p_match), 0));

  select * into k from access_links
  where event_id = p_event and plays_on = p_night and revoked_at is null and match_id is not distinct from p_match
    and case when p_official is null then kind <> 'ref' and player_id = p_player else kind = 'ref' and official_id = p_official end;
  if k.id is not null then
    if k.expires_at is null or k.expires_at > now() then return k.token; end if;
    update access_links set revoked_at = now() where id = k.id;
  end if;
  if not p_replace_off and exists (
    select 1 from access_links
    where event_id = p_event and plays_on = p_night and match_id is not distinct from p_match and revoked_at < expires_at
      and case when p_official is null then kind <> 'ref' and player_id = p_player else kind = 'ref' and official_id = p_official end
  ) then
    return null;
  end if;
  insert into access_links (token, kind, event_id, team_id, player_id, official_id, plays_on, match_id)
  values (p_token, case when p_official is not null then 'ref' when v_captain then 'captain' else 'player' end::link_kind,
    p_event, v_team, p_player, p_official, p_night, p_match);
  return p_token;
end;
$$;
revoke all on function public.scorecard_link(uuid, uuid, uuid, date, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.scorecard_link(uuid, uuid, uuid, date, uuid, text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- Who has been sent a scorecard: one per person per night (or game). Admins read it; the server writes it.
-- ---------------------------------------------------------------------------
create table scorecard_sends (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  player_id uuid not null references players on delete cascade,
  kind text not null check (kind in ('team', 'ref')),
  plays_on date not null,
  -- Per-game ref ones: the two teams and which of their games that night (kept when a game is made again); else ''
  game text not null default '',
  -- unknown: no clear answer from the provider, so it may have gone
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'unknown')),
  channel text check (channel in ('text', 'email')),
  attempts int not null default 1,
  error text check (length(error) <= 300),
  claimed_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (event_id, player_id, kind, plays_on, game)
);
create index on scorecard_sends (player_id);
alter table scorecard_sends enable row level security;
revoke all on scorecard_sends from anon, authenticated;
grant select on scorecard_sends to authenticated;
create policy "admin read" on scorecard_sends for select using (private.is_league_admin(private.event_league(event_id)));

-- Taken before sending, so two runs can't both send. Only a clearly failed one is retried, three tries in all; one
-- left "sending" (the run died mid-send) or "unknown" never is: it may have gone. A ref who has had the night's card
-- isn't sent per-game ones for that night, or the other way round.
create function public.claim_scorecard(p_event uuid, p_player uuid, p_kind text, p_night date, p_game text) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid;
begin
  if not private.is_service_role() then raise exception 'Server only' using errcode = '42501'; end if;
  if not exists (
    select 1 from events e join seasons s on s.id = e.season_id
    where e.id = p_event and e.scorecards_auto and s.archived_at is null
  ) then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(concat('send:', p_event, p_player, p_kind, p_night), 0));
  if exists (
    select 1 from scorecard_sends where event_id = p_event and player_id = p_player and kind = p_kind and plays_on = p_night
      and (game = '') <> (p_game = '') and status <> 'failed'
  ) then
    return null;
  end if;
  insert into scorecard_sends (event_id, player_id, kind, plays_on, game) values (p_event, p_player, p_kind, p_night, p_game)
    on conflict (event_id, player_id, kind, plays_on, game) do update
      set status = 'sending', attempts = scorecard_sends.attempts + 1, claimed_at = now(), error = null
      where scorecard_sends.status = 'failed' and scorecard_sends.attempts < 3
    returning id into sid;
  return sid;
end;
$$;
revoke all on function public.claim_scorecard(uuid, uuid, text, date, text) from public, anon, authenticated;
grant execute on function public.claim_scorecard(uuid, uuid, text, date, text) to service_role;

-- Refused for sending too fast: put it back without counting the try
create function public.release_scorecard(p_send uuid) returns void
language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_service_role() then raise exception 'Server only' using errcode = '42501'; end if;
  update scorecard_sends set status = 'failed', attempts = attempts - 1, error = null where id = p_send and status = 'sending';
end;
$$;
revoke all on function public.release_scorecard(uuid) from public, anon, authenticated;
grant execute on function public.release_scorecard(uuid) to service_role;

-- Merging two players moves what they were sent, so the kept one isn't sent it again. Where both had one for the same
-- night, the one that got furthest stays. The merge itself is unchanged (now private.merge_players_rows).
alter function public.merge_players(uuid, uuid) rename to merge_players_rows;
alter function public.merge_players_rows(uuid, uuid) set schema private;
revoke all on function private.merge_players_rows(uuid, uuid) from public, anon, authenticated, service_role;

create function public.merge_players(p_keep uuid, p_dupe uuid) returns text
language plpgsql security definer set search_path = public, private as $$
begin
  if p_keep <> p_dupe then
    delete from scorecard_sends x using scorecard_sends y
    where x.player_id in (p_keep, p_dupe) and y.player_id in (p_keep, p_dupe) and x.player_id <> y.player_id
      and (x.event_id, x.kind, x.plays_on, x.game) = (y.event_id, y.kind, y.plays_on, y.game)
      and (case x.status when 'sent' then 2 when 'failed' then 0 else 1 end, x.player_id = p_keep)
        < (case y.status when 'sent' then 2 when 'failed' then 0 else 1 end, y.player_id = p_keep);
    update scorecard_sends set player_id = p_keep where player_id = p_dupe;
  end if;
  -- A refused merge raises, which undoes the lines above too
  return private.merge_players_rows(p_keep, p_dupe);
end;
$$;
revoke all on function public.merge_players(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_players(uuid, uuid) to service_role;

-- Test scorecards: one a minute and ten a day for each admin
create table scorecard_tests (
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null default now()
);
create index on scorecard_tests (user_id, at);
alter table scorecard_tests enable row level security;
revoke all on scorecard_tests from anon, authenticated;

create function public.claim_scorecard_test(p_user uuid) returns boolean
language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_service_role() then raise exception 'Server only' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('scorecard-test:' || p_user::text, 0));
  delete from scorecard_tests where user_id = p_user and at <= now() - interval '1 day';
  if exists (select 1 from scorecard_tests where user_id = p_user and at > now() - interval '1 minute')
    or (select count(*) from scorecard_tests where user_id = p_user) >= 10 then
    return false;
  end if;
  insert into scorecard_tests (user_id) values (p_user);
  return true;
end;
$$;
revoke all on function public.claim_scorecard_test(uuid) from public, anon, authenticated;
grant execute on function public.claim_scorecard_test(uuid) to service_role;
