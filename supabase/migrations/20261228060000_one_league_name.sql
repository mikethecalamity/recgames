-- With one league, the league is called what the organization is: its own name is no longer shown to edit.
create function private.name_only_league() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update leagues set name = new.name where org_id = new.id and name is distinct from new.name;
  return null;
end;
$$;
revoke all on function private.name_only_league() from public;
create trigger name_only_league after update of name, multiple_leagues on organizations
  for each row when (not new.multiple_leagues) execute function private.name_only_league();
update leagues l set name = o.name from organizations o where o.id = l.org_id and not o.multiple_leagues and l.name <> o.name;
