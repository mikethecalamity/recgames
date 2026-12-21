-- How many teams a league usually has: the playoff editor offers that many seeds.
alter table leagues add column team_count int check (team_count between 2 and 64);
grant update (team_count) on leagues to authenticated;
