-- Which standings columns the public page shows, left to right. Null: the sport's default on a league, the league's on a
-- season (events). Keys match STANDINGS_COLUMNS in src/lib/games/standings.ts.
alter table leagues add column standings_columns text[]
  check (standings_columns <@ '{played,match_wins,match_losses,ties,match_pct,set_wins,set_losses,set_pct,points_for,points_against,point_diff,point_pct,standings_points}'::text[] and cardinality(standings_columns) >= 1);
alter table events add column standings_columns text[]
  check (standings_columns <@ '{played,match_wins,match_losses,ties,match_pct,set_wins,set_losses,set_pct,points_for,points_against,point_diff,point_pct,standings_points}'::text[] and cardinality(standings_columns) >= 1);
grant update (standings_columns) on leagues to authenticated;
