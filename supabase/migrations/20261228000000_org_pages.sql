-- An organization's own pages (a title and one block of text or HTML) and the About block on its homepage.
-- The text is kept as typed; src/lib/rich-text.ts cleans it every time it's shown.
alter table organizations add column about text not null default '' check (length(about) <= 100000);
grant update (about) on organizations to authenticated;

create table org_pages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations (id) on delete cascade,
  -- The page it sits under in the menu
  parent_id uuid check (parent_id <> id),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 100),
  title text not null check (length(btrim(title)) between 1 and 80),
  body text not null default '' check (length(body) <= 100000),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (org_id, slug),
  unique (org_id, id),
  foreign key (org_id, parent_id) references org_pages (org_id, id) on delete set null (parent_id)
);
create index on org_pages (org_id, parent_id);
alter table org_pages enable row level security;
create policy "read" on org_pages for select using (private.org_visible(org_id));
create policy "admin write" on org_pages for all
  using (private.is_org_admin(org_id)) with check (private.is_org_admin(org_id));
-- A page keeps its address and its organization
revoke update on org_pages from anon, authenticated;
grant update (title, body, parent_id, sort_order) on org_pages to authenticated;

-- Saves the menu's order in one go. Runs as the caller, so row-level security decides what moves.
create function public.reorder_org_pages(p_ids uuid[], p_org uuid) returns void
language sql security invoker set search_path = public as $$
  update org_pages p set sort_order = o.n from unnest(p_ids) with ordinality as o(id, n) where p.id = o.id and p.org_id = p_org;
$$;
revoke all on function public.reorder_org_pages(uuid[], uuid) from public, anon;
grant execute on function public.reorder_org_pages(uuid[], uuid) to authenticated, service_role;
