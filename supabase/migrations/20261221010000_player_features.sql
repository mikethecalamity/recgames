-- Player features, per organization (what RecDraft's players page has): custom columns, photos, field values,
-- "not the same person" marks, and merging duplicates. Everything is scoped to the organization the players belong to.

-- ---------------------------------------------------------------------------
-- Custom player columns (e.g. a DUPR rating). Values live in player_field_values (staff-only, like contact info) keyed by the field's id.
-- ---------------------------------------------------------------------------
create type custom_field_type as enum ('number', 'text', 'choice');

create table custom_fields (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations on delete cascade,
  name text not null check (length(trim(name)) > 0),
  type custom_field_type not null,
  options text[] not null default '{}', -- only for 'choice'
  sort_order int not null default 0,
  sortable boolean not null default false,
  unique (org_id, name),
  check (type = 'choice' or cardinality(options) = 0)
);
alter table custom_fields enable row level security;
-- Organization staff only: the fields are part of the player records
create policy "staff all" on custom_fields for all using (private.is_org_staff(org_id)) with check (private.is_org_staff(org_id));

alter table players
  add column photo_path text, -- Supabase Storage path: <org id>/<player id>-<random>.jpg
  add column photo_crop jsonb; -- the square cut from the original (kept at <photo_path>.src.jpg), for re-cropping

-- Custom field values are private: players are publicly readable (rostered players of visible seasons), so they
-- live in their own staff-only table, like player_contacts.
create table player_field_values (
  player_id uuid primary key references players on delete cascade,
  org_id uuid not null references organizations on delete cascade,
  values jsonb not null default '{}'
);
create index on player_field_values (org_id);
alter table player_field_values enable row level security;
create policy "staff all" on player_field_values for all using (private.is_org_staff(org_id)) with check (private.is_org_staff(org_id));
-- org_id always follows the player, so a row can't be filed under another organization
create function private.field_values_org() returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  new.org_id := (select org_id from players where id = new.player_id);
  return new;
end;
$$;
create trigger field_values_org before insert or update of player_id on player_field_values
  for each row execute function private.field_values_org();

-- ---------------------------------------------------------------------------
-- "Not the same person": the duplicate finder stops suggesting these pairs
-- ---------------------------------------------------------------------------
create table player_merge_dismissals (
  org_id uuid not null references organizations on delete cascade,
  player_a uuid not null,
  player_b uuid not null,
  primary key (player_a, player_b),
  -- Both players are in this organization
  foreign key (player_a, org_id) references players (id, org_id) on delete cascade,
  foreign key (player_b, org_id) references players (id, org_id) on delete cascade,
  check (player_a < player_b)
);
create index on player_merge_dismissals (org_id);
create index on player_merge_dismissals (player_b);
alter table player_merge_dismissals enable row level security;
create policy "staff all" on player_merge_dismissals for all using (private.is_org_staff(org_id)) with check (private.is_org_staff(org_id));

-- ---------------------------------------------------------------------------
-- Photos. Public bucket, so rosters can show them without signing in (like RecDraft's). Uploads go only through
-- one-time signed upload URLs the server issues after checking the user is staff of the player's organization, so
-- no storage write policies are granted.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('player-photos', 'player-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- Merge a duplicate player into the one being kept, in one transaction. Rosters, captain spots, ref and
-- link rows, conflict rules and contact info move over (blank info on the kept player is filled from the duplicate);
-- then the duplicate is deleted. Refuses when both are on a team in the same season, or both are officials.
-- Returns the duplicate's photo path when it wasn't adopted, so the caller can delete the file from storage.
-- ---------------------------------------------------------------------------
create function merge_players(p_keep uuid, p_dupe uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_conflict text;
  v_dupe_photo text;
  v_keep_photo text;
  v_phone text;
  v_email citext;
begin
  if p_keep = p_dupe then
    raise exception 'Pick two different players' using errcode = 'P0001';
  end if;

  select org_id, photo_path into v_org, v_keep_photo from players where id = p_keep for update;
  select photo_path into v_dupe_photo from players where id = p_dupe and org_id = v_org for update;
  if v_org is null or not found then
    raise exception 'Both players must be in the same organization' using errcode = 'P0001';
  end if;

  select string_agg(s.name, ', ' order by s.starts_on nulls last, s.name) into v_conflict
  from seasons s
  where s.id in (select season_id from team_players where player_id = p_keep)
    and s.id in (select season_id from team_players where player_id = p_dupe);
  if v_conflict is not null then
    raise exception 'Both players are on a team in %, so they can''t be merged automatically', v_conflict using errcode = 'P0001';
  end if;
  if exists (select 1 from officials where player_id = p_keep) and exists (select 1 from officials where player_id = p_dupe) then
    raise exception 'Both players are officials, so they can''t be merged automatically' using errcode = 'P0001';
  end if;

  update team_players set player_id = p_keep where player_id = p_dupe;
  update access_links set player_id = p_keep where player_id = p_dupe;
  update officials set player_id = p_keep where player_id = p_dupe;

  -- Conflict rules move to the kept player (a rule between the two of them just goes away)
  insert into player_conflicts (org_id, player_a, player_b, note)
    select v_org, least(o.other, p_keep), greatest(o.other, p_keep), o.note
    from (select case when player_a = p_dupe then player_b else player_a end as other, note
          from player_conflicts where p_dupe in (player_a, player_b)) o
    where o.other <> p_keep
  on conflict do nothing;
  delete from player_conflicts where p_dupe in (player_a, player_b);

  -- Fill blanks on the kept player from the duplicate (kept player's values win)
  update players k set
    last_name = case when k.last_name = '' then d.last_name else k.last_name end,
    photo_path = coalesce(k.photo_path, d.photo_path),
    photo_crop = case when k.photo_path is null then d.photo_crop else k.photo_crop end,
    user_id = coalesce(k.user_id, d.user_id),
    active = k.active or d.active
  from players d
  where k.id = p_keep and d.id = p_dupe;

  -- Contact: take the duplicate's row out first (one email per organization), then fill blanks on the kept player's
  delete from player_contacts where player_id = p_dupe returning phone, email into v_phone, v_email;
  if v_phone is not null or v_email is not null then
    insert into player_contacts (player_id, phone, email) values (p_keep, v_phone, v_email)
    on conflict (player_id) do update set
      phone = coalesce(player_contacts.phone, excluded.phone),
      email = coalesce(player_contacts.email, excluded.email);
  end if;

  -- Custom field values: the kept player's win
  insert into player_field_values (player_id, values)
    select p_keep, values from player_field_values where player_id = p_dupe
  on conflict (player_id) do update set values = excluded.values || player_field_values.values;

  delete from players where id = p_dupe;

  return case when v_keep_photo is not null then v_dupe_photo end;
end;
$$;

-- Only the server (after checking the caller is staff of the organization) may merge.
revoke all on function merge_players(uuid, uuid) from public, anon, authenticated;
grant execute on function merge_players(uuid, uuid) to service_role;
