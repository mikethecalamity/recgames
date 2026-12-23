-- An organization's pages and About block: who sees them, who changes them. Rolled back.
begin;

create function pg_temp.act(p_role text, p_sub uuid default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', p_sub)::text, true);
  execute format('set local role %I', p_role);
end;
$$;
create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_what; end if;
end;
$$;
create function pg_temp.fails(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end;
$$;
create function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege then
  return true;
end;
$$;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'orgowner@example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'stranger@example.com', now()),
  ('00000000-0000-0000-0000-00000000000c', 'leagueadmin@example.com', now());
select pg_temp.act('service_role');
select create_organization('Harbor Rec', 'harbor', '00000000-0000-0000-0000-00000000000a', 'a');
select create_organization('Pine Hall', 'pine', '00000000-0000-0000-0000-00000000000b', 'b');
reset role;
insert into league_admins (league_id, user_id, role)
  select id, '00000000-0000-0000-0000-00000000000c', 'owner' from leagues where org_id = (select id from organizations where slug = 'harbor');
create temp table ids as select o.id as org, (select id from organizations where slug = 'pine') as pine from organizations o where slug = 'harbor';
grant select on ids to anon, authenticated;

select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000a');
insert into org_pages (org_id, slug, title, body, sort_order) select org, 'champions', 'Champions', 'Otters', 1 from ids;
insert into org_pages (org_id, slug, title, sort_order, parent_id) select org, 'finals', 'Finals', 2, (select id from org_pages) from ids;
update organizations set about = 'We play Tuesdays' where slug = 'harbor';
select pg_temp.check((select about = 'We play Tuesdays' from organizations where slug = 'harbor'), 'an org admin writes the About block');
update organizations set facebook = 'groups/123', instagram = 'harbor.rec', tiktok = 'harbor' where slug = 'harbor';
select pg_temp.check((select instagram = 'harbor.rec' from organizations where slug = 'harbor'), 'and its social handles');
select reorder_org_pages(array(select id from org_pages order by slug desc), org) from ids;
select pg_temp.check((select sort_order = 1 from org_pages where slug = 'finals'), 'an org admin reorders pages');
select pg_temp.check(pg_temp.fails($q$insert into org_pages (org_id, slug, title) select org, 'finals', 'Again' from ids$q$), 'an address is used once');
select pg_temp.check(pg_temp.denied($q$update org_pages set org_id = (select pine from ids)$q$), 'a page can''t move to another organization');
reset role;

-- A page can't sit under another organization's
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000b');
select pg_temp.check(pg_temp.fails($q$insert into org_pages (org_id, slug, title, parent_id)
  select pine, 'x', 'X', (select id from org_pages where slug = 'champions') from ids$q$), 'a page stays inside its organization');
select pg_temp.check(pg_temp.denied($q$insert into org_pages (org_id, slug, title) select org, 'x', 'X' from ids$q$), 'a stranger can''t add pages');
update org_pages set title = 'Hacked';
delete from org_pages;
update organizations set about = 'Hacked' where slug = 'harbor';
select reorder_org_pages(array(select id from org_pages order by slug), org) from ids;
reset role;
select pg_temp.act('authenticated', '00000000-0000-0000-0000-00000000000c');
select pg_temp.check(pg_temp.denied($q$insert into org_pages (org_id, slug, title) select org, 'x', 'X' from ids$q$), 'a league admin can''t add pages');
reset role;
select pg_temp.check((select count(*) = 2 and bool_and(title <> 'Hacked') and min(sort_order) filter (where slug = 'finals') = 1 from org_pages)
  and (select about <> 'Hacked' from organizations where slug = 'harbor'), 'strangers change nothing');

select pg_temp.act('anon');
select pg_temp.check((select count(*) = 2 from org_pages), 'the public reads a public organization''s pages');
reset role;
update organizations set is_private = true where slug = 'harbor';
select pg_temp.act('anon');
select pg_temp.check((select count(*) = 0 from org_pages), 'a private organization''s pages are hidden');
reset role;

delete from org_pages where slug = 'champions';
select pg_temp.check((select parent_id is null and org_id is not null from org_pages where slug = 'finals'), 'a page outlives the one above it');

rollback;
