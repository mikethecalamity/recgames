-- Seasons play on chosen weekdays for a number of weeks (Mike, Dec 22); the nights are still stored in event_days.
alter table events
  add column weekdays smallint[] not null default '{}' check (weekdays <@ '{0,1,2,3,4,5,6}'::smallint[]),
  add column regular_weeks int check (regular_weeks between 1 and 52);
