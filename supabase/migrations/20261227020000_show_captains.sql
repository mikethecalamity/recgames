-- A season can show its captains' names under the team names on the public schedule (Mike, Dec 23).
alter table events add column show_captains boolean not null default false;
