-- Admin screens: the Players table's default sort, "Also a player", and who may read organization events in the log.

alter table organizations add column name_sort text not null default 'first' check (name_sort in ('first', 'last'));
grant update (name_sort) on organizations to authenticated;

-- An admin's own player record, one per organization. It's a note on the Admins page and grants nothing.
create table admin_players (
  org_id uuid not null references organizations on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  player_id uuid not null,
  primary key (org_id, user_id),
  unique (org_id, player_id),
  foreign key (player_id, org_id) references players (id, org_id) on delete cascade
);
create index on admin_players (user_id);
create index on admin_players (player_id);
alter table admin_players enable row level security;
create policy "admin read" on admin_players for select using (private.is_org_staff(org_id));
create policy "own insert" on admin_players for insert with check (user_id = (select auth.uid()) and private.is_org_staff(org_id));
create policy "own update" on admin_players for update
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.is_org_staff(org_id));
create policy "own delete" on admin_players for delete using (user_id = (select auth.uid()));

-- Organization events are logged against the main league. Their rows name invited emails, so only organization admins
-- read them; a main league admin still reads everything else there.
drop policy "admin read" on activity_log;
create policy "admin read" on activity_log for select using (
  private.is_league_admin(league_id)
  and (action not like 'org\_%' or private.is_org_admin((select l.org_id from leagues l where l.id = league_id)))
);
