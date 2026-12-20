-- Sport rules: the sport decides how games are scored, so the volleyball-only scoring columns go.
alter table leagues drop column set_to, drop column last_set_to, drop column win_by;

-- Allow every tiebreaker the app knows (adds standings_points, points_for)
alter table leagues drop constraint leagues_tiebreakers_check;
alter table leagues add constraint leagues_tiebreakers_check
  check (tiebreakers <@ '{set_pct,match_pct,head_to_head,point_pct,point_diff,sets_won,standings_points,points_for}'::text[] and cardinality(tiebreakers) >= 1);

alter table events drop constraint events_tiebreakers_check;
alter table events add constraint events_tiebreakers_check
  check (tiebreakers <@ '{set_pct,match_pct,head_to_head,point_pct,point_diff,sets_won,standings_points,points_for}'::text[]);
