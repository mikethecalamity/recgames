-- A short name for schedules: "CFS Court 1" instead of the venue's full name
alter table venues add column nickname text check (length(trim(nickname)) between 1 and 20);
