-- Archived seasons keep the logo they had, like their sponsors: a season showing the league's or organization's logo
-- gets its own copy when it's archived (the same choice as logoPathFor in src/lib/sponsors.ts).
create function private.season_shown_logo(p_logo text, p_league uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(p_logo, case when o.multiple_leagues then l.logo_path end, o.logo_path)
  from leagues l join organizations o on o.id = l.org_id where l.id = p_league;
$$;
create function private.seasons_freeze_logo() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  new.logo_path := private.season_shown_logo(new.logo_path, new.league_id);
  return new;
end;
$$;
revoke all on function private.season_shown_logo(text, uuid), private.seasons_freeze_logo() from public, anon, authenticated;
create trigger seasons_freeze_logo before update of archived_at on seasons
  for each row when (new.archived_at is not null and old.archived_at is null) execute function private.seasons_freeze_logo();

-- Seasons already archived keep what they show today
update seasons set logo_path = private.season_shown_logo(logo_path, league_id) where archived_at is not null and logo_path is null;
