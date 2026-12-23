-- A league's sponsors combine with the organization's the way a season's do with the league's:
--   none = no sponsors, org = the organization's, add = the organization's then the league's own, own = only the league's own
alter table leagues add column sponsors_mode text not null default 'org' check (sponsors_mode in ('none', 'org', 'add', 'own'));
grant update (sponsors_mode) on leagues to authenticated;
-- Until now a league with a list of its own showed only that
update leagues l set sponsors_mode = 'own' where exists (select 1 from sponsors s where s.league_id = l.id and s.season_id is null);

-- As before, but the league's list is what its own mode shows (pickSponsors in src/lib/sponsors.ts)
create or replace function private.freeze_season_sponsors(p_season uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  s seasons;
  org organizations;
  mode text;
begin
  select * into s from seasons where id = p_season;
  if not found or s.sponsors_mode not in ('league', 'add') then return; end if;
  select o.* into org from organizations o join leagues l on l.org_id = o.id where l.id = s.league_id;
  select case when org.multiple_leagues then l.sponsors_mode else 'org' end into mode from leagues l where l.id = s.league_id;
  if s.sponsors_mode = 'league' then
    -- Its own list wasn't showing, so it isn't part of what this season had
    delete from sponsors where season_id = s.id;
  end if;
  -- The league's sponsors first (as they show today), then any of the season's own after them
  update sponsors set sort_order = sort_order + 100000 where season_id = s.id;
  insert into sponsors (org_id, league_id, season_id, name, link_url, logo_path, tile, sort_order, created_at)
  select org.id, s.league_id, s.id, l.name, l.link_url, l.logo_path, l.tile,
         row_number() over (order by l.league_id is not null, l.sort_order, l.created_at), l.created_at
  from sponsors l
  where l.org_id = org.id and l.season_id is null
    and ((l.league_id is null and mode in ('org', 'add')) or (l.league_id = s.league_id and mode in ('add', 'own')))
    and not exists (
      select 1 from sponsors o
      where o.season_id = s.id and o.name = l.name and o.logo_path = l.logo_path and o.link_url is not distinct from l.link_url
    );
  update seasons set sponsors_mode = 'own' where id = s.id;
end;
$$;
