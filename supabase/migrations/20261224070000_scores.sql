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

-- Admins read links (existing policy) and turn them off. The server makes them.
revoke insert, update, delete on access_links from anon, authenticated;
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
  -- Hashed IP of a public dispute, for limits
  sender_key text,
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
grant select on score_disputes to authenticated;
create policy "admin read" on score_disputes for select
  using (private.is_league_admin(private.event_league(private.match_event(match_id))));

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
create function public.decide_dispute(p_dispute uuid, p_approve boolean) returns score_disputes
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
    perform public.save_match_result(
      d.match_id, d.sets, case when d.forfeit_winner is null then 'final' else 'forfeit' end::match_status, d.forfeit_winner);
  end if;
  update score_disputes set status = case when p_approve then 'approved' else 'denied' end,
    decided_at = now(), decided_by = (select auth.uid())
  where id = p_dispute returning * into d;
  return d;
end;
$$;
revoke all on function public.decide_dispute(uuid, boolean) from public, anon;
grant execute on function public.decide_dispute(uuid, boolean) to authenticated, service_role;
