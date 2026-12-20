-- Accounts and the site admin console: site admins, the contact inbox, who may create leagues, admin invites and
-- site-wide text. Server-only tables have row-level security on and no policies (only the secret key reads them).
alter table leagues
  add column homepage_url text check (homepage_url ~* '^https?://'),
  -- Whoever created the league confirmed that people it texts through RecGames agreed to it
  add column sms_consent_at timestamptz,
  add column sms_consent_by text;

-- Site admins run RecGames itself. Emails in SITE_ADMIN_EMAILS are synced in with from_settings = true; others are
-- invited, give a phone number, and pass checks only within 24 hours of a login plus an entered code.
create table site_admins (
  email text primary key check (email = lower(email)),
  from_settings boolean not null default false,
  added_by text,
  phone text,
  created_at timestamptz not null default now()
);
alter table site_admins enable row level security; -- server only

-- Two-step login for invited site admins: a 6-digit code after each login. Only a hash is kept.
create table site_admin_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  code_hash text not null,
  channel text not null check (channel in ('email', 'sms')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz
);
create index site_admin_codes_user on site_admin_codes (user_id, created_at desc);
alter table site_admin_codes enable row level security; -- server only

create function private.is_site_admin() returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (
    select 1 from site_admins
    where email = lower(auth.jwt() ->> 'email')
      -- an unconfirmed address could belong to anyone who typed it at sign-up
      and exists (select 1 from auth.users u where u.id = (select auth.uid()) and u.email_confirmed_at is not null)
      and (
        from_settings
        or (phone is not null
            and exists (
              select 1 from auth.users u
              join site_admin_codes c on c.user_id = u.id
              where u.id = (select auth.uid())
                and u.last_sign_in_at > now() - interval '24 hours'
                and c.used_at >= u.last_sign_in_at
            ))
      )
  );
$$;

-- Site admins pass every league admin / owner check
create or replace function private.is_league_admin(p_league uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from league_admins where league_id = p_league and user_id = (select auth.uid()))
      or private.is_site_admin();
$$;

create function private.is_league_owner(p_league uuid) returns boolean
language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from league_admins where league_id = p_league and user_id = (select auth.uid()) and role = 'owner')
      or private.is_site_admin();
$$;

-- What site admins did in leagues that aren't theirs
create table site_admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  email text not null,
  league_id uuid references leagues on delete set null,
  league_name text,
  action text not null, -- 'opened' or 'changed'
  path text
);
create index site_admin_log_at on site_admin_log (at desc);
create index on site_admin_log (league_id);
alter table site_admin_log enable row level security; -- server only

-- Contact form messages, read in the Site admin inbox
create table contact_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  topic text not null,
  name text,
  email text not null,
  league text,
  page text,
  message text not null,
  user_id uuid references auth.users on delete set null,
  sender_key text, -- hashed IP, for rate limiting
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolved_at timestamptz,
  resolved_by text
);
create index contact_messages_open on contact_messages (status, created_at desc);
create index on contact_messages (user_id);
alter table contact_messages enable row level security; -- server only

-- Who may create leagues during the invite-only beta (approved from an access request)
create table league_creators (
  email text primary key,
  approved_at timestamptz not null default now(),
  approved_by text
);
alter table league_creators enable row level security; -- server only

-- Admin invites are tied to an email and claimed the next time that person logs in
create table league_invites (
  league_id uuid not null references leagues on delete cascade,
  email citext not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role admin_role not null default 'admin',
  invited_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (league_id, email)
);
create index on league_invites (invited_by);
alter table league_invites enable row level security;
create policy "admin read" on league_invites for select using (private.is_league_admin(league_id));
-- Changes go through server actions that check for an owner.

-- Site-wide text that site admins can edit (the About page)
create table site_content (
  key text primary key,
  body text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table site_content enable row level security;
create policy "public read" on site_content for select using (true);
-- Changes go through server actions that check for a site admin.
