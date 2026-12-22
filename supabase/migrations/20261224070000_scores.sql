-- Scores (docs/scores.md): who enters them, disputes, and season-long personal links.

-- ---------------------------------------------------------------------------
-- Who enters scores: any of refs, coaches, captains, players. Replaces the one-choice scorecard_mode.
-- ---------------------------------------------------------------------------
alter table leagues add column score_entry text[] not null default '{captains}'
  check (cardinality(score_entry) > 0 and score_entry <@ '{refs,coaches,captains,players}'::text[]);
alter table events add column score_entry text[]
  check (score_entry is null or (cardinality(score_entry) > 0 and score_entry <@ '{refs,coaches,captains,players}'::text[]));
update leagues set score_entry = case scorecard_mode::text
  when 'ref' then '{refs}'::text[] when 'captains' then '{captains}'::text[] else '{captains,players}'::text[] end;
update events set score_entry = case scorecard_mode::text
  when 'ref' then '{refs}'::text[] when 'captains' then '{captains}'::text[] else '{captains,players}'::text[] end
  where scorecard_mode is not null;
alter table leagues drop column scorecard_mode;
alter table events drop column scorecard_mode;
drop type scorecard_mode;
grant update (score_entry) on leagues to authenticated;

-- ---------------------------------------------------------------------------
-- Personal links: a ref's link now lasts the season too. One live link per person, kind and season.
-- ---------------------------------------------------------------------------
alter table access_links drop constraint access_links_check;
alter table access_links add constraint access_links_ref_official check (kind <> 'ref' or official_id is not null);
create unique index access_links_live_player on access_links (event_id, kind, player_id) where kind <> 'ref' and revoked_at is null;
create unique index access_links_live_ref on access_links (event_id, official_id) where kind = 'ref' and revoked_at is null;

-- Merging two players moves their links; if both had a live one, the moved one turns off instead of failing the merge
create function private.access_link_moved() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.revoked_at is null and new.kind <> 'ref' and new.player_id is distinct from old.player_id and exists (
    select 1 from access_links where id <> new.id and event_id = new.event_id and kind = new.kind
      and player_id = new.player_id and revoked_at is null
  ) then
    new.revoked_at := now();
  end if;
  return new;
end;
$$;
create trigger access_link_moved before update of player_id on access_links
  for each row execute function private.access_link_moved();

-- Turning a link off is final, for everyone including the server: make a new one instead
create function private.access_link_revoked_stays() returns trigger
language plpgsql set search_path = public, private as $$
begin
  if old.revoked_at is not null then
    if new.revoked_at is null then raise exception 'A turned-off link stays off' using errcode = '55000'; end if;
    new.revoked_at := old.revoked_at;
  end if;
  return new;
end;
$$;
create trigger access_link_revoked_stays before update of revoked_at on access_links
  for each row execute function private.access_link_revoked_stays();

-- Admins see who has a link (existing policy) and turn it off. Only the server reads tokens or makes links.
revoke all on access_links from anon, authenticated;
grant select (id, kind, event_id, team_id, player_id, official_id, plays_on, expires_at, revoked_at, created_at)
  on access_links to authenticated;
grant update (revoked_at) on access_links to authenticated;

-- ---------------------------------------------------------------------------
-- Disputes: written by the server (secret key) and decide_dispute only; read by that league's admins.
-- ---------------------------------------------------------------------------
create table score_disputes (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches on delete cascade,
  -- What they say it was: the sets, or who won by forfeit
  sets jsonb check (sets is null or jsonb_typeof(sets) = 'array'),
  forfeit_winner match_side,
  name text not null check (length(trim(name)) between 1 and 100),
  note text check (length(note) <= 500),
  player_id uuid references players on delete set null,
  -- Set when it came from a personal link: the score is then frozen for links until an admin decides
  link_id uuid references access_links on delete set null,
  -- Keyed hash of a public sender's address, for limits. Server only (not granted to anyone below)
  sender_key text,
  -- The score and teams as they were when this was sent: approving is refused if they've changed
  was jsonb not null,
  status text not null default 'open' check (status in ('open', 'approved', 'denied')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users on delete set null,
  check ((sets is null) <> (forfeit_winner is null))
);
create index on score_disputes (match_id, status);
create index on score_disputes (player_id);
create index on score_disputes (link_id);
create index on score_disputes (decided_by);
create index on score_disputes (sender_key, created_at);
alter table score_disputes enable row level security;
revoke all on score_disputes from anon, authenticated;
grant select (id, match_id, sets, forfeit_winner, name, note, player_id, link_id, was, status, created_at, decided_at, decided_by)
  on score_disputes to authenticated;
create policy "admin read" on score_disputes for select
  using (private.is_league_admin(private.event_league(private.match_event(match_id))));

-- The teams and score of a match as one value, to tell whether either changed
create function private.score_snapshot(p_match uuid) returns jsonb
language sql stable security definer set search_path = public, private as $$
  select jsonb_build_object(
    'teams', jsonb_build_array(m.home_team_id, m.away_team_id),
    'score', jsonb_build_array(m.status, case when m.status = 'forfeit' then m.winner_team_id end,
      (select coalesce(jsonb_agg(jsonb_build_array(home_points, away_points) order by set_number), '[]')
       from match_sets where match_id = m.id)))
  from matches m where m.id = p_match;
$$;

create function private.score_dispute_snapshot() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  new.was := private.score_snapshot(new.match_id);
  return new;
end;
$$;
create trigger score_dispute_snapshot before insert on score_disputes
  for each row execute function private.score_dispute_snapshot();

-- The only way the server opens a dispute: the limits are checked and the row added under locks on the match and on
-- the sender, so requests sent at once can't get past them. 54000 = over a limit.
create function public.open_score_dispute(
  p_match uuid,
  p_sets jsonb,
  p_forfeit_winner match_side,
  p_name text,
  p_note text,
  p_player uuid,
  p_link uuid,
  p_sender text
) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  did uuid;
begin
  if not private.is_service_role() then raise exception 'Disputes are sent through the server' using errcode = '42501'; end if;
  if p_link is null and p_sender is null then raise exception 'No sender' using errcode = '22023'; end if;
  perform 1 from matches where id = p_match for update;
  if not found then raise exception 'No such match' using errcode = 'P0002'; end if;
  -- Someone with many addresses still can't bury the admins: a season has 20 public disputes open at most
  if p_link is null then
    perform pg_advisory_xact_lock(hashtextextended('disputes:' || (select event_id from matches where id = p_match)::text, 0));
    if (select count(*) from score_disputes d join matches m on m.id = d.match_id
        where m.event_id = (select event_id from matches where id = p_match) and d.status = 'open' and d.link_id is null) >= 20 then
      raise exception 'Too many' using errcode = '54000';
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(coalesce('link:' || p_link::text, p_sender), 0));
  if p_link is not null then
    if exists (select 1 from score_disputes where match_id = p_match and status = 'open' and link_id = p_link) then
      raise exception 'An admin already has yours' using errcode = '55000';
    end if;
    if (select count(*) from score_disputes where status = 'open' and link_id = p_link) >= 3 then
      raise exception 'Too many waiting' using errcode = '54000';
    end if;
  elsif (select count(*) from score_disputes where match_id = p_match and status = 'open' and link_id is null) >= 3
    or (select count(*) from score_disputes where sender_key = p_sender and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many' using errcode = '54000';
  end if;
  insert into score_disputes (match_id, sets, forfeit_winner, name, note, player_id, link_id, sender_key)
    values (p_match, p_sets, p_forfeit_winner, p_name, p_note, p_player, p_link, p_sender)
    returning id into did;
  return did;
end;
$$;
revoke all on function public.open_score_dispute(uuid, jsonb, match_side, text, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.open_score_dispute(uuid, jsonb, match_side, text, text, uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- "Check this score" emails: one when a score starts waiting, then at most one per match every 3 hours.
-- ---------------------------------------------------------------------------
create table score_check_notices (
  match_id uuid primary key references matches on delete cascade,
  sent_at timestamptz not null default now()
);
alter table score_check_notices enable row level security;
revoke all on score_check_notices from anon, authenticated;

create function public.claim_check_notice(p_match uuid) returns boolean
language plpgsql security definer set search_path = public, private as $$
begin
  if not private.is_service_role() then raise exception 'Server only' using errcode = '42501'; end if;
  insert into score_check_notices (match_id) values (p_match)
    on conflict (match_id) do update set sent_at = now() where score_check_notices.sent_at < now() - interval '3 hours';
  return found;
end;
$$;
revoke all on function public.claim_check_notice(uuid) from public, anon, authenticated;
grant execute on function public.claim_check_notice(uuid) to service_role;

-- A score that stops waiting starts over the next time one does
create function private.score_check_over() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  delete from score_check_notices where match_id = new.id;
  return null;
end;
$$;
create trigger score_check_over after update of result_status on matches
  for each row when (old.result_status = 'entered' and new.result_status <> 'entered')
  execute function private.score_check_over();

-- ---------------------------------------------------------------------------
-- save_match_result: same signature. A save through a personal link (secret key + p_link) is checked here, under
-- the match lock, so two people saving at once can't overwrite or confirm something they didn't see.
-- ---------------------------------------------------------------------------
alter function public.save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid) set schema private;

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
declare
  m matches;
  l access_links;
  acting uuid;
begin
  if p_link is not null and private.is_service_role() then
    select * into m from matches where id = p_match for update;
    if m.id is null then raise exception 'No such match' using errcode = 'P0002'; end if;
    select * into l from access_links where id = p_link for share;
    if l.id is null or l.revoked_at is not null or l.expires_at <= now() or l.event_id <> m.event_id
      or exists (select 1 from events e join seasons s on s.id = e.season_id where e.id = m.event_id and s.archived_at is not null) then
      raise exception 'This link isn''t working' using errcode = '42501';
    end if;
    if p_status is null or p_status not in ('final', 'forfeit') or p_result_status is null or p_result_status = 'none'
      then
      raise exception 'Only an admin can do that' using errcode = '22023';
    end if;
    if m.status in ('cancelled', 'postponed') then
      raise exception 'This game is off. Ask an admin.' using errcode = '55000';
    end if;
    if exists (select 1 from score_disputes where match_id = p_match and status = 'open' and link_id is not null) then
      raise exception 'An admin is checking this score' using errcode = '55000';
    end if;

    if l.kind = 'ref' then
      if p_result_status <> 'confirmed' or p_entered_by_team is not null then
        raise exception 'Only an admin can do that' using errcode = '22023';
      end if;
      -- A ref changes a confirmed score only if theirs was the last save
      if m.result_status = 'confirmed' and not exists (
        select 1 from (select link_id from activity_log where match_id = p_match and action in ('result', 'result_admin')
                       order by id desc limit 1) last
        join access_links o on o.id = last.link_id
        where o.official_id = l.official_id
      ) then
        raise exception 'This score is confirmed. Ask an admin to change it.' using errcode = '55000';
      end if;
    else
      if p_entered_by_team is null or p_entered_by_team is distinct from m.home_team_id and p_entered_by_team is distinct from m.away_team_id then
        raise exception 'This link isn''t working' using errcode = '42501';
      end if;
      -- Entering acts for the entering team; confirming acts for the other one
      acting := case when p_result_status = 'entered' then p_entered_by_team
                     when p_entered_by_team = m.home_team_id then m.away_team_id else m.home_team_id end;
      if not exists (select 1 from team_players where team_id = acting and player_id = l.player_id) then
        raise exception 'This link isn''t working' using errcode = '42501';
      end if;
      if m.result_status = 'confirmed' then
        raise exception 'This score is confirmed. Ask an admin to change it.' using errcode = '55000';
      end if;
      if p_result_status = 'entered' then
        if p_status <> 'final' then raise exception 'Only an admin can do that' using errcode = '22023'; end if;
        if m.result_status = 'entered' and m.entered_by_team_id is distinct from p_entered_by_team then
          raise exception 'The other team just entered a score. Check it.' using errcode = '55000';
        end if;
      elsif m.result_status <> 'entered' or m.entered_by_team_id is distinct from p_entered_by_team or not (
        case when p_status = 'forfeit'
          then m.status = 'forfeit' and m.winner_team_id = case when p_forfeit_winner = 'home' then m.home_team_id else m.away_team_id end
          else m.status <> 'forfeit' and p_sets = (
            select coalesce(jsonb_agg(jsonb_build_object('home', home_points, 'away', away_points) order by set_number), '[]')
            from match_sets where match_id = p_match)
        end
      ) then
        raise exception 'The score changed. Look again before confirming.' using errcode = '55000';
      end if;
    end if;
  end if;
  return private.save_match_result(p_match, p_sets, p_status, p_forfeit_winner, p_result_status, p_entered_by_team, p_link);
end;
$$;
revoke all on function public.save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid) from public, anon;
grant execute on function public.save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid)
  to authenticated, service_role;

-- Approve or deny a dispute. Approving saves the proposed score as confirmed in the same transaction; if that's
-- refused (a later playoff game has a score) nothing changes and the dispute stays open.
create function public.decide_dispute(p_dispute uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  d score_disputes;
  mid uuid;
  lg uuid;
  archived boolean;
begin
  select x.match_id, e.league_id, s.archived_at is not null into mid, lg, archived
  from score_disputes x join matches m on m.id = x.match_id join events e on e.id = m.event_id
  left join seasons s on s.id = e.season_id
  where x.id = p_dispute;
  if lg is null or not private.is_league_admin(lg) then
    raise exception 'Only league admins can decide this' using errcode = '42501';
  end if;
  if p_approve is null then raise exception 'Approve or deny' using errcode = '22023'; end if;
  -- Match first, then the dispute: the order every writer takes
  perform 1 from matches where id = mid for update;
  select * into d from score_disputes where id = p_dispute for update;
  if d.status <> 'open' then raise exception 'That dispute was already decided' using errcode = '55000'; end if;
  if p_approve then
    if archived then raise exception 'Unarchive the season to change its scores' using errcode = '55000'; end if;
    if private.score_snapshot(d.match_id) -> 'teams' is distinct from d.was -> 'teams' then
      raise exception 'The teams in this game changed since this was sent. Deny it and enter the score yourself.' using errcode = '55000';
    end if;
    if private.score_snapshot(d.match_id) -> 'score' is distinct from d.was -> 'score' then
      raise exception 'The score changed since this was sent. Deny it, or enter the right score yourself.' using errcode = '55000';
    end if;
    perform public.save_match_result(
      d.match_id, d.sets, case when d.forfeit_winner is null then 'final' else 'forfeit' end::match_status, d.forfeit_winner);
  end if;
  update score_disputes set status = case when p_approve then 'approved' else 'denied' end,
    decided_at = now(), decided_by = (select auth.uid())
  where id = p_dispute;
end;
$$;
revoke all on function public.decide_dispute(uuid, boolean) from public, anon;
grant execute on function public.decide_dispute(uuid, boolean) to authenticated, service_role;
