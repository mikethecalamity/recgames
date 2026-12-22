-- How scorecards are sent (docs/scores.md): text, email or both. On the league, overridable on the season.
alter table leagues add column scorecard_channel text not null default 'text' check (scorecard_channel in ('text', 'email', 'both'));
grant update (scorecard_channel) on leagues to authenticated;
alter table events add column scorecard_channel text check (scorecard_channel in ('text', 'email', 'both'));

-- One row per card and channel, so with Both each half is claimed and retried on its own
alter table scorecard_sends add column both_channels boolean not null default false;
alter table scorecard_sends drop constraint scorecard_sends_event_id_player_id_kind_plays_on_game_key;
alter table scorecard_sends add constraint scorecard_sends_card unique nulls not distinct (event_id, player_id, kind, plays_on, game, channel);

drop function public.claim_scorecard(uuid, uuid, text, date, text);
-- The defaults keep the app version from before this working while it is replaced
create function public.claim_scorecard(
  p_event uuid,
  p_player uuid,
  p_kind text,
  p_night date,
  p_game text,
  p_channel text default null,
  p_both boolean default false
) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare
  sid uuid;
  way text := p_channel;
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
  -- No channel (nobody to reach, or the older app): a retry counts against the row that's there
  if way is null then
    select channel into way from scorecard_sends
    where event_id = p_event and player_id = p_player and kind = p_kind and plays_on = p_night and game = p_game
    order by claimed_at desc limit 1;
  end if;
  -- Sent, or possibly sent, another way: that was their card. Only the other half of a Both still goes.
  if exists (
    select 1 from scorecard_sends where event_id = p_event and player_id = p_player and kind = p_kind and plays_on = p_night
      and game = p_game and channel is distinct from way and status <> 'failed' and not (both_channels and p_both)
  ) then
    return null;
  end if;
  insert into scorecard_sends (event_id, player_id, kind, plays_on, game, channel, both_channels)
    values (p_event, p_player, p_kind, p_night, p_game, way, p_both)
    on conflict (event_id, player_id, kind, plays_on, game, channel) do update
      set status = 'sending', attempts = scorecard_sends.attempts + 1, claimed_at = now(), error = null, both_channels = p_both
      where scorecard_sends.status = 'failed' and scorecard_sends.attempts < 3
    returning id into sid;
  return sid;
end;
$$;
revoke all on function public.claim_scorecard(uuid, uuid, text, date, text, text, boolean) from public, anon, authenticated;
grant execute on function public.claim_scorecard(uuid, uuid, text, date, text, text, boolean) to service_role;

-- As before, but two players' rows only collide on the same channel
create or replace function public.merge_players(p_keep uuid, p_dupe uuid) returns text
language plpgsql security definer set search_path = public, private as $$
begin
  if p_keep <> p_dupe then
    delete from scorecard_sends x using scorecard_sends y
    where x.player_id in (p_keep, p_dupe) and y.player_id in (p_keep, p_dupe) and x.player_id <> y.player_id
      and (x.event_id, x.kind, x.plays_on, x.game) = (y.event_id, y.kind, y.plays_on, y.game)
      and x.channel is not distinct from y.channel
      and (case x.status when 'sent' then 2 when 'failed' then 0 else 1 end, x.player_id = p_keep)
        < (case y.status when 'sent' then 2 when 'failed' then 0 else 1 end, y.player_id = p_keep);
    update scorecard_sends set player_id = p_keep where player_id = p_dupe;
  end if;
  return private.merge_players_rows(p_keep, p_dupe);
end;
$$;
