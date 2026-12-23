-- The trash can on the league's Referees page. set_ref_active only pauses a ref; this takes them off the list.

/**
 * Takes a ref off a league and all its seasons (archived too): their upcoming games open up, their links stop working, and
 * games already played keep them. The person stays one of the organization's players.
 */
create function public.remove_ref(p_league uuid, p_official uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  ev uuid;
begin
  if p_league is null or not private.is_league_admin(p_league) then
    raise exception 'Only league admins can change refs' using errcode = '42501';
  end if;
  if not exists (select 1 from league_officials where league_id = p_league and official_id = p_official) then
    raise exception 'They aren''t one of this league''s refs' using errcode = '22023';
  end if;
  for ev in
    select e.id from events e where e.league_id = p_league
      and exists (select 1 from ref_assignments a where a.event_id = e.id and a.official_id = p_official)
      order by e.id for no key update
  loop
    perform private.keep_past_refs(ev);
    -- Past nights' rules go too: their played games have their own by now, and a later game can't be given someone who left
    delete from ref_assignments where event_id = ev and official_id = p_official
      and (match_id is null or not private.played(match_id));
  end loop;
  delete from event_officials x using events e where e.id = x.event_id and e.league_id = p_league and x.official_id = p_official;
  update access_links k set revoked_at = now() from events e
    where e.id = k.event_id and e.league_id = p_league and k.official_id = p_official and k.revoked_at is null;
  delete from league_officials where league_id = p_league and official_id = p_official;
end;
$$;

revoke all on function public.remove_ref(uuid, uuid) from public, anon;
grant execute on function public.remove_ref(uuid, uuid) to authenticated;
