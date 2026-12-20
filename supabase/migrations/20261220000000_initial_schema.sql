-- RecGames initial schema (Phase 1: a league season, draft to Finals)
--
-- RecGames has its own Supabase project. Leagues, players and teams live here; a RecDraft import comes later.
--
-- Hierarchy:
--   league ─ venues ─ courts
--          ─ players (+ private contacts, conflict rules) ─ officials (a ref is a player row, playing or not)
--          ─ seasons ─ divisions, teams ─ team_players
--                    └ event (what's played: league season now, tournaments later)
--                        ─ time slots, courts used, days (weeks), matches ─ sets
--                        ─ brackets (linked by match feed pointers), ref assignments, links
--
-- Write model: plain setup data (venues, teams, the schedule after it's built) is edited by league admins through
-- RLS. Multi-row changes go through one function each, so they're one transaction and one "changed" message:
-- save_schedule, save_brackets, save_match_result. Scorecard links (captain, player, ref) are checked on the server,
-- which then calls save_match_result with the secret key.

create extension if not exists citext;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type admin_role as enum ('owner', 'admin');
create type scorecard_mode as enum ('ref', 'captains', 'players');
create type event_kind as enum ('season', 'tournament');
create type event_status as enum ('setup', 'scheduled', 'playing', 'playoffs', 'complete');
create type set_format as enum ('fixed', 'best_of');
create type match_status as enum ('scheduled', 'final', 'forfeit', 'cancelled', 'postponed');
create type result_status as enum ('none', 'entered', 'confirmed');
create type bracket_kind as enum ('single', 'double');
create type bracket_part as enum ('winners', 'losers', 'final');
create type match_side as enum ('home', 'away');
create type link_kind as enum ('captain', 'player', 'ref');
create type team_request_kind as enum ('bye', 'early', 'late');

-- ---------------------------------------------------------------------------
-- Leagues and admins
-- ---------------------------------------------------------------------------
create table leagues (
  id uuid primary key default gen_random_uuid(),
  slug citext not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(trim(name)) > 0),
  sport text not null default 'volleyball',
  -- Where the league plays: start times and link expiry (midnight) use it
  timezone text not null default 'America/New_York',
  is_private boolean not null default false,
  -- Defaults each season can override (events.*)
  scorecard_mode scorecard_mode not null default 'captains',
  tiebreakers text[] not null default '{set_pct,head_to_head,point_pct}'
    check (tiebreakers <@ '{set_pct,match_pct,head_to_head,point_pct,point_diff,sets_won}'::text[] and cardinality(tiebreakers) >= 1),
  set_format set_format not null default 'fixed',
  sets_per_match int not null default 3 check (sets_per_match between 1 and 9),
  -- Volleyball scoring, used only for warnings on odd scores
  set_to int not null default 25 check (set_to >= 1),
  last_set_to int check (last_set_to >= 1),
  win_by int not null default 2 check (win_by >= 1),
  created_at timestamptz not null default now()
);

create table league_admins (
  league_id uuid not null references leagues on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role admin_role not null default 'admin',
  primary key (league_id, user_id)
);
create index on league_admins (user_id);

-- ---------------------------------------------------------------------------
-- Players, contacts, conflict rules, officials
-- ---------------------------------------------------------------------------
create table players (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  slug citext not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  first_name text not null check (length(trim(first_name)) > 0),
  last_name text not null default '',
  -- The login that is this player (admins who play use one login for both)
  user_id uuid references auth.users on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (league_id, slug),
  unique (id, league_id)
);
create index on players (user_id);

-- Kept apart from players so RLS can hide it. Refs' phone numbers live here too.
create table player_contacts (
  player_id uuid primary key references players on delete cascade,
  phone text check (phone ~ '^[0-9]{10}$'),
  email citext
);

-- "These players can never play at the same time" (e.g. a couple on different teams sharing childcare).
-- A rule on players, not teams: the scheduler reads each season's rosters.
create table player_conflicts (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  player_a uuid not null,
  player_b uuid not null,
  note text,
  created_at timestamptz not null default now(),
  foreign key (player_a, league_id) references players (id, league_id) on delete cascade,
  foreign key (player_b, league_id) references players (id, league_id) on delete cascade,
  check (player_a < player_b),
  unique (player_a, player_b)
);
create index on player_conflicts (league_id);
create index on player_conflicts (player_b);

-- Refs. Every official has a player row (for the name and the private phone number), even if they don't play.
create table officials (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  player_id uuid not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (player_id, league_id) references players (id, league_id) on delete cascade
);
create index on officials (league_id);

-- ---------------------------------------------------------------------------
-- Venues and courts
-- ---------------------------------------------------------------------------
create table venues (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  name text not null check (length(trim(name)) > 0),
  address text,
  notes text,
  sort_order int not null default 0
);
create index on venues (league_id);

create table courts (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues on delete cascade,
  name text not null check (length(trim(name)) > 0),
  sort_order int not null default 0,
  unique (venue_id, name)
);

-- ---------------------------------------------------------------------------
-- Seasons, divisions, teams, rosters
-- ---------------------------------------------------------------------------
create table seasons (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  slug citext not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(trim(name)) > 0),
  -- New seasons start private (admins only) until the schedule is ready
  is_private boolean not null default true,
  starts_on date,
  ends_on date,
  created_at timestamptz not null default now(),
  unique (league_id, slug)
);

create table divisions (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons on delete cascade,
  name text not null check (length(trim(name)) > 0),
  sort_order int not null default 0,
  unique (season_id, name),
  unique (id, season_id)
);

create table teams (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons on delete cascade,
  division_id uuid,
  name text not null check (length(trim(name)) > 0),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (division_id, season_id) references divisions (id, season_id) on delete set null (division_id),
  unique (season_id, name),
  unique (id, season_id)
);
create index on teams (division_id);

create table team_players (
  team_id uuid not null,
  season_id uuid not null,
  player_id uuid not null references players on delete cascade,
  is_captain boolean not null default false,
  primary key (team_id, player_id),
  foreign key (team_id, season_id) references teams (id, season_id) on delete cascade,
  -- One team per player per season
  unique (season_id, player_id)
);
create index on team_players (player_id);

-- ---------------------------------------------------------------------------
-- Events: what's played. A league season has exactly one; tournaments (later) have none.
-- ---------------------------------------------------------------------------
create table events (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  season_id uuid unique references seasons on delete cascade,
  kind event_kind not null default 'season',
  name text not null,
  status event_status not null default 'setup',
  -- Overrides of the league's defaults (null = use the league's)
  scorecard_mode scorecard_mode,
  tiebreakers text[] check (tiebreakers <@ '{set_pct,match_pct,head_to_head,point_pct,point_diff,sets_won}'::text[]),
  set_format set_format,
  sets_per_match int check (sets_per_match between 1 and 9),
  venue_id uuid references venues on delete set null,
  -- Days between nights (7 = weekly)
  every_days int not null default 7 check (every_days >= 1),
  -- Scheduling rules for this season, read by src/lib/games (locked week 1 lineup, final week mirrors week 1,
  -- exact early/late and court splits, streak limits, rule order…). A document so new rules don't need a migration.
  schedule_rules jsonb not null default '{}',
  created_at timestamptz not null default now(),
  check ((kind = 'season') = (season_id is not null))
);
create index on events (league_id);
create index on events (venue_id);

-- Time slots for a night: 7:00 (early), 8:15 (late)…
create table event_slots (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  starts_at time not null,
  label text,
  sort_order int not null default 0,
  unique (event_id, starts_at)
);

-- Courts an event uses, in order
create table event_courts (
  event_id uuid not null references events on delete cascade,
  court_id uuid not null references courts on delete cascade,
  sort_order int not null default 0,
  primary key (event_id, court_id)
);
create index on event_courts (court_id);

-- Nights (weeks): regular season and playoffs. Blackout nights stay listed, with no games.
create table event_days (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  plays_on date not null,
  label text,
  is_playoffs boolean not null default false,
  is_blackout boolean not null default false,
  note text,
  unique (event_id, plays_on)
);

-- Requests from signups and registrations: a preferred bye, or early or late games, for the whole season or one
-- night. The softest rules: met when nothing ranked above them gives way, never promised.
create table team_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  team_id uuid not null references teams on delete cascade,
  kind team_request_kind not null,
  -- null = the whole season
  plays_on date,
  -- Lower comes first when requests compete (1 = most important)
  priority int not null default 1 check (priority >= 1),
  note text,
  created_at timestamptz not null default now(),
  unique nulls not distinct (team_id, kind, plays_on)
);
create index on team_requests (event_id);

-- Team conflicts this season (LeagueLobster: "Coach Constraint"): they never play at the same time unless they play each other (a coach with two
-- teams, say). Player conflict rules give more pairs through each season's rosters.
create table team_conflicts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  team_a uuid not null references teams on delete cascade,
  team_b uuid not null references teams on delete cascade,
  note text,
  created_at timestamptz not null default now(),
  check (team_a < team_b),
  unique (event_id, team_a, team_b)
);
create index on team_conflicts (team_a);
create index on team_conflicts (team_b);

-- ---------------------------------------------------------------------------
-- Brackets and matches
-- ---------------------------------------------------------------------------
create table brackets (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  division_id uuid references divisions on delete set null,
  key text not null check (key ~ '^[a-z0-9-]+$'),
  name text not null,
  kind bracket_kind not null default 'single',
  -- Match length for this bracket (e.g. Toilet Bowl best of 3, Finals best of 5)
  best_of int not null default 3 check (best_of between 1 and 9 and best_of % 2 = 1),
  third_place boolean not null default false,
  grand_final_reset boolean not null default false,
  -- The bracket's entrants as src/lib/games/brackets.ts takes them, so it can be rebuilt
  entrants jsonb not null default '[]',
  sort_order int not null default 0,
  unique (event_id, key)
);
create index on brackets (division_id);

create table matches (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  day_id uuid references event_days on delete set null,
  division_id uuid references divisions on delete set null,
  -- Regular-season week (null for playoff games)
  round int check (round >= 1),
  court_id uuid references courts on delete set null,
  slot_id uuid references event_slots on delete set null,
  starts_at timestamptz,
  home_team_id uuid references teams on delete cascade,
  away_team_id uuid references teams on delete cascade,
  format set_format not null default 'fixed',
  sets int not null default 3 check (sets between 1 and 9),
  status match_status not null default 'scheduled',
  result_status result_status not null default 'none',
  -- Captains / All players modes: the team that entered a result waiting for the other team
  entered_by_team_id uuid references teams on delete set null,
  winner_team_id uuid references teams on delete set null,
  -- Totals from match_sets, kept here so lists and standings read one row per match
  home_sets int not null default 0,
  away_sets int not null default 0,
  home_points int not null default 0,
  away_points int not null default 0,
  -- Bracket matches only
  bracket_id uuid references brackets on delete cascade,
  bracket_key text,
  part bracket_part,
  bracket_round int,
  position int,
  -- Where each side comes from, for display before it's known ({"kind":"winner","match":"finals:W1-1"}…)
  home_source jsonb,
  away_source jsonb,
  -- Where this match's winner and loser go (another bracket's match, for linked brackets)
  winner_to uuid references matches on delete set null,
  winner_to_side match_side,
  loser_to uuid references matches on delete set null,
  loser_to_side match_side,
  if_necessary boolean not null default false,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (home_team_id is null or away_team_id is null or home_team_id <> away_team_id),
  check (format = 'fixed' or sets % 2 = 1),
  check ((winner_to is null) = (winner_to_side is null)),
  check ((loser_to is null) = (loser_to_side is null)),
  check ((bracket_id is null) = (bracket_key is null)),
  unique (bracket_id, bracket_key)
);
create index on matches (event_id, starts_at);
create index on matches (day_id);
create index on matches (division_id);
create index on matches (court_id);
create index on matches (slot_id);
create index on matches (home_team_id);
create index on matches (away_team_id);
create index on matches (bracket_id);
create index on matches (winner_to);
create index on matches (loser_to);

create table match_sets (
  match_id uuid not null references matches on delete cascade,
  set_number int not null check (set_number between 1 and 9),
  home_points int not null check (home_points >= 0),
  away_points int not null check (away_points >= 0),
  primary key (match_id, set_number)
);

-- ---------------------------------------------------------------------------
-- Refs and links
-- ---------------------------------------------------------------------------
-- One row per rule. The most specific rule covering a match wins (src/lib/games/scorecard.ts refFor):
-- match → night on a court → whole night → season on a court → whole season. official_id null = no ref.
create table ref_assignments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  official_id uuid references officials on delete cascade,
  match_id uuid references matches on delete cascade,
  day_id uuid references event_days on delete cascade,
  court_id uuid references courts on delete cascade,
  created_at timestamptz not null default now(),
  check (match_id is null or (day_id is null and court_id is null)),
  unique nulls not distinct (event_id, match_id, day_id, court_id)
);
create index on ref_assignments (official_id);
create index on ref_assignments (match_id);
create index on ref_assignments (day_id);
create index on ref_assignments (court_id);

-- Texted links. Ref links cover one night and expire at midnight; captain and player links last the season.
create table access_links (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (length(token) >= 20),
  kind link_kind not null,
  event_id uuid not null references events on delete cascade,
  team_id uuid references teams on delete cascade,
  player_id uuid references players on delete cascade,
  official_id uuid references officials on delete cascade,
  plays_on date,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind <> 'ref' or (official_id is not null and plays_on is not null and expires_at is not null)),
  check (kind = 'ref' or (team_id is not null and player_id is not null))
);
create index on access_links (event_id);
create index on access_links (team_id);
create index on access_links (player_id);
create index on access_links (official_id);

-- Admin changes to results, and other things worth tracing
create table activity_log (
  id bigint generated always as identity primary key,
  league_id uuid not null references leagues on delete cascade,
  event_id uuid references events on delete cascade,
  match_id uuid references matches on delete set null,
  user_id uuid references auth.users on delete set null,
  link_id uuid references access_links on delete set null,
  action text not null,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index on activity_log (league_id, at desc);
create index on activity_log (event_id);
create index on activity_log (match_id);

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
create function is_league_admin(p_league uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from league_admins where league_id = p_league and user_id = (select auth.uid()));
$$;

create function league_visible(p_league uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from leagues l where l.id = p_league and (not l.is_private or is_league_admin(l.id)));
$$;

-- A season is visible when it and its league are (private either way: admins only)
create function season_visible(p_season uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from seasons s join leagues l on l.id = s.league_id
    where s.id = p_season and ((not s.is_private and not l.is_private) or is_league_admin(s.league_id))
  );
$$;

create function season_league(p_season uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select league_id from seasons where id = p_season;
$$;

create function event_league(p_event uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select league_id from events where id = p_event;
$$;

create function event_visible(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from events e
    where e.id = p_event
      and (case when e.season_id is null then league_visible(e.league_id) else season_visible(e.season_id) end)
  );
$$;

create function venue_league(p_venue uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select league_id from venues where id = p_venue;
$$;

create function player_league(p_player uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select league_id from players where id = p_player;
$$;

create function team_season(p_team uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select season_id from teams where id = p_team;
$$;

create function match_event(p_match uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select event_id from matches where id = p_match;
$$;

-- Called with the secret key (a server action that has already checked a link)
create function is_service_role() returns boolean
language sql stable as $$
  select coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
$$;

-- ---------------------------------------------------------------------------
-- Row level security. Reads check one rule per row; admin rules cover writes only.
-- ---------------------------------------------------------------------------
alter table leagues enable row level security;
alter table league_admins enable row level security;
alter table players enable row level security;
alter table player_contacts enable row level security;
alter table player_conflicts enable row level security;
alter table officials enable row level security;
alter table venues enable row level security;
alter table courts enable row level security;
alter table seasons enable row level security;
alter table divisions enable row level security;
alter table teams enable row level security;
alter table team_players enable row level security;
alter table events enable row level security;
alter table event_slots enable row level security;
alter table event_courts enable row level security;
alter table event_days enable row level security;
alter table brackets enable row level security;
alter table matches enable row level security;
alter table match_sets enable row level security;
alter table ref_assignments enable row level security;
alter table team_requests enable row level security;
alter table team_conflicts enable row level security;
alter table access_links enable row level security;
alter table activity_log enable row level security;

-- Leagues: created by a server action (secret key), which also adds the first owner
create policy "read" on leagues for select using (not is_private or is_league_admin(id));
create policy "admin update" on leagues for update using (is_league_admin(id)) with check (is_league_admin(id));

-- Admin list: admins see it; owners change it through server actions
create policy "admin read" on league_admins for select using (is_league_admin(league_id));

create policy "read" on players for select using (league_visible(league_id));
create policy "admin insert" on players for insert with check (is_league_admin(league_id));
create policy "admin update" on players for update using (is_league_admin(league_id)) with check (is_league_admin(league_id));
create policy "admin delete" on players for delete using (is_league_admin(league_id));

-- Contact info and conflict rules: admins only, never public
create policy "admin all" on player_contacts for all
  using (is_league_admin(player_league(player_id))) with check (is_league_admin(player_league(player_id)));
create policy "admin all" on player_conflicts for all using (is_league_admin(league_id)) with check (is_league_admin(league_id));

create policy "read" on officials for select using (league_visible(league_id));
create policy "admin insert" on officials for insert with check (is_league_admin(league_id));
create policy "admin update" on officials for update using (is_league_admin(league_id)) with check (is_league_admin(league_id));
create policy "admin delete" on officials for delete using (is_league_admin(league_id));

create policy "read" on venues for select using (league_visible(league_id));
create policy "admin insert" on venues for insert with check (is_league_admin(league_id));
create policy "admin update" on venues for update using (is_league_admin(league_id)) with check (is_league_admin(league_id));
create policy "admin delete" on venues for delete using (is_league_admin(league_id));

create policy "read" on courts for select using (league_visible(venue_league(venue_id)));
create policy "admin insert" on courts for insert with check (is_league_admin(venue_league(venue_id)));
create policy "admin update" on courts for update
  using (is_league_admin(venue_league(venue_id))) with check (is_league_admin(venue_league(venue_id)));
create policy "admin delete" on courts for delete using (is_league_admin(venue_league(venue_id)));

create policy "read" on seasons for select using ((not is_private and league_visible(league_id)) or is_league_admin(league_id));
create policy "admin insert" on seasons for insert with check (is_league_admin(league_id));
create policy "admin update" on seasons for update using (is_league_admin(league_id)) with check (is_league_admin(league_id));
create policy "admin delete" on seasons for delete using (is_league_admin(league_id));

-- Season-level tables
create policy "read" on divisions for select using (season_visible(season_id));
create policy "admin insert" on divisions for insert with check (is_league_admin(season_league(season_id)));
create policy "admin update" on divisions for update
  using (is_league_admin(season_league(season_id))) with check (is_league_admin(season_league(season_id)));
create policy "admin delete" on divisions for delete using (is_league_admin(season_league(season_id)));

create policy "read" on teams for select using (season_visible(season_id));
create policy "admin insert" on teams for insert with check (is_league_admin(season_league(season_id)));
create policy "admin update" on teams for update
  using (is_league_admin(season_league(season_id))) with check (is_league_admin(season_league(season_id)));
create policy "admin delete" on teams for delete using (is_league_admin(season_league(season_id)));

create policy "read" on team_players for select using (season_visible(season_id));
create policy "admin insert" on team_players for insert with check (is_league_admin(season_league(season_id)));
create policy "admin update" on team_players for update
  using (is_league_admin(season_league(season_id))) with check (is_league_admin(season_league(season_id)));
create policy "admin delete" on team_players for delete using (is_league_admin(season_league(season_id)));

create policy "read" on events for select
  using ((case when season_id is null then league_visible(league_id) else season_visible(season_id) end));
create policy "admin insert" on events for insert with check (is_league_admin(league_id));
create policy "admin update" on events for update using (is_league_admin(league_id)) with check (is_league_admin(league_id));
create policy "admin delete" on events for delete using (is_league_admin(league_id));

-- Event-level tables: visible with the event; admins edit setup directly
create policy "read" on event_slots for select using (event_visible(event_id));
create policy "admin all" on event_slots for insert with check (is_league_admin(event_league(event_id)));
create policy "admin update" on event_slots for update
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));
create policy "admin delete" on event_slots for delete using (is_league_admin(event_league(event_id)));

create policy "read" on event_courts for select using (event_visible(event_id));
create policy "admin insert" on event_courts for insert with check (is_league_admin(event_league(event_id)));
create policy "admin update" on event_courts for update
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));
create policy "admin delete" on event_courts for delete using (is_league_admin(event_league(event_id)));

create policy "read" on event_days for select using (event_visible(event_id));
create policy "admin insert" on event_days for insert with check (is_league_admin(event_league(event_id)));
create policy "admin update" on event_days for update
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));
create policy "admin delete" on event_days for delete using (is_league_admin(event_league(event_id)));

create policy "read" on ref_assignments for select using (event_visible(event_id));
create policy "admin insert" on ref_assignments for insert with check (is_league_admin(event_league(event_id)));
create policy "admin update" on ref_assignments for update
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));
create policy "admin delete" on ref_assignments for delete using (is_league_admin(event_league(event_id)));

-- Requests can say why (a new baby, a night class): admins only
create policy "admin all" on team_requests for all
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));

-- The reason teams are kept apart can be personal: admins only
create policy "admin all" on team_conflicts for all
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));

-- Brackets are created through save_brackets; admins can rename them
create policy "read" on brackets for select using (event_visible(event_id));
create policy "admin update" on brackets for update
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));

-- Matches: admins move games (day, court, time) directly. Results only through save_match_result,
-- schedules through save_schedule, brackets through save_brackets.
create policy "read" on matches for select using (event_visible(event_id));
create policy "admin update" on matches for update
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));
create policy "admin delete" on matches for delete using (is_league_admin(event_league(event_id)) and result_status = 'none');

create policy "read" on match_sets for select using (event_visible(match_event(match_id)));

-- Links and the log: admins only (links are looked up by token on the server)
create policy "admin read" on access_links for select using (is_league_admin(event_league(event_id)));
create policy "admin update" on access_links for update
  using (is_league_admin(event_league(event_id))) with check (is_league_admin(event_league(event_id)));
create policy "admin read" on activity_log for select using (is_league_admin(league_id));

-- Results columns change only through save_match_result
revoke update on matches from anon, authenticated;
grant update (day_id, division_id, round, court_id, slot_id, starts_at, home_team_id, away_team_id, format, sets, status, note)
  on matches to authenticated;

-- ---------------------------------------------------------------------------
-- Live updates: one short "changed" message per transaction to topic event:<id> (Realtime broadcast).
-- Stamped with the transaction's start time, so a save that touches many rows is heard as one change.
-- ---------------------------------------------------------------------------
create function notify_event_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  eid uuid;
  r record;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  if tg_table_name = 'events' then
    eid := r.id;
  elsif tg_table_name = 'match_sets' then
    select m.event_id into eid from public.matches m where m.id = r.match_id;
  elsif tg_table_name = 'teams' then
    select e.id into eid from public.events e where e.season_id = r.season_id;
  else
    eid := r.event_id;
  end if;
  if eid is not null then
    begin
      perform realtime.send(
        jsonb_build_object('t', tg_table_name, 'at', floor(extract(epoch from now()) * 1000)::bigint),
        'changed',
        'event:' || eid::text,
        false
      );
    exception when others then
      -- A live-update hiccup must never block a save
      null;
    end;
  end if;
  return null;
end;
$$;
revoke all on function notify_event_changed() from public, anon, authenticated;

create trigger event_changed after update on events
  for each row when (old.* is distinct from new.*) execute function notify_event_changed();
create trigger event_changed after insert or update or delete on matches
  for each row execute function notify_event_changed();
create trigger event_changed after insert or update or delete on match_sets
  for each row execute function notify_event_changed();
create trigger event_changed after insert or update or delete on event_days
  for each row execute function notify_event_changed();
create trigger event_changed after insert or update or delete on brackets
  for each row execute function notify_event_changed();
create trigger event_changed after insert or update or delete on ref_assignments
  for each row execute function notify_event_changed();
create trigger event_changed after insert or update or delete on teams
  for each row execute function notify_event_changed();

-- ---------------------------------------------------------------------------
-- save_schedule: replaces an event's unplayed regular-season games in one transaction.
-- p_matches: [{ "day_id", "round", "division_id", "court_id", "slot_id", "starts_at", "home_team_id",
--               "away_team_id", "format", "sets" }]. Played games (any result) are kept.
-- ---------------------------------------------------------------------------
create function save_schedule(p_event uuid, p_matches jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  ev events;
  n int;
begin
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can change the schedule' using errcode = '42501';
  end if;

  -- Every team must belong to this event's season
  if exists (
    select 1 from jsonb_array_elements(p_matches) m, lateral (values (m ->> 'home_team_id'), (m ->> 'away_team_id')) t(id)
    where t.id is not null and not exists (select 1 from teams where id = t.id::uuid and season_id = ev.season_id)
  ) then
    raise exception 'A team in the schedule isn''t in this season' using errcode = '23503';
  end if;

  delete from matches
  where event_id = p_event and bracket_id is null and result_status = 'none' and status in ('scheduled', 'postponed', 'cancelled')
    and not exists (select 1 from match_sets s where s.match_id = matches.id);

  insert into matches (event_id, day_id, round, division_id, court_id, slot_id, starts_at, home_team_id, away_team_id, format, sets)
  select p_event, (m ->> 'day_id')::uuid, (m ->> 'round')::int, (m ->> 'division_id')::uuid, (m ->> 'court_id')::uuid,
    (m ->> 'slot_id')::uuid, (m ->> 'starts_at')::timestamptz, (m ->> 'home_team_id')::uuid, (m ->> 'away_team_id')::uuid,
    coalesce((m ->> 'format')::set_format, ev.set_format, (select set_format from leagues where id = ev.league_id)),
    coalesce((m ->> 'sets')::int, ev.sets_per_match, (select sets_per_match from leagues where id = ev.league_id))
  from jsonb_array_elements(p_matches) m;
  get diagnostics n = row_count;

  insert into activity_log (league_id, event_id, user_id, action, detail)
  values (ev.league_id, p_event, (select auth.uid()), 'schedule_saved', jsonb_build_object('games', n));
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- save_brackets: (re)creates an event's brackets and their matches, with feed pointers, in one transaction.
-- p_brackets: [{ "key", "name", "kind", "best_of", "third_place", "grand_final_reset", "entrants", "division_id",
--                "sort_order" }]
-- p_matches:  [{ "key", "bracket", "part", "round", "position", "home_source", "away_source", "home_team_id",
--                "away_team_id", "if_necessary", "winner_to", "winner_to_side", "loser_to", "loser_to_side",
--                "day_id", "court_id", "slot_id", "starts_at" }]  (winner_to / loser_to are match keys)
-- Refused once any bracket game has a result.
-- ---------------------------------------------------------------------------
create function save_brackets(p_event uuid, p_brackets jsonb, p_matches jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  ev events;
  n int;
begin
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'No such event' using errcode = 'P0002'; end if;
  if not (is_league_admin(ev.league_id) or is_service_role()) then
    raise exception 'Only league admins can set up playoffs' using errcode = '42501';
  end if;
  if exists (select 1 from matches where event_id = p_event and bracket_id is not null and result_status <> 'none') then
    raise exception 'Playoff games already have scores. Clear them before rebuilding the brackets.' using errcode = '55000';
  end if;

  delete from brackets where event_id = p_event; -- their matches go with them

  insert into brackets (event_id, division_id, key, name, kind, best_of, third_place, grand_final_reset, entrants, sort_order)
  select p_event, (b ->> 'division_id')::uuid, b ->> 'key', b ->> 'name', (b ->> 'kind')::bracket_kind, (b ->> 'best_of')::int,
    coalesce((b ->> 'third_place')::boolean, false), coalesce((b ->> 'grand_final_reset')::boolean, false),
    coalesce(b -> 'entrants', '[]'), coalesce((b ->> 'sort_order')::int, i::int)
  from jsonb_array_elements(p_brackets) with ordinality as x(b, i);

  insert into matches (event_id, bracket_id, bracket_key, part, bracket_round, position, home_source, away_source,
    home_team_id, away_team_id, if_necessary, format, sets, status, day_id, court_id, slot_id, starts_at)
  select p_event, br.id, m ->> 'key', (m ->> 'part')::bracket_part, (m ->> 'round')::int, (m ->> 'position')::int,
    m -> 'home_source', m -> 'away_source', (m ->> 'home_team_id')::uuid, (m ->> 'away_team_id')::uuid,
    coalesce((m ->> 'if_necessary')::boolean, false), 'best_of', br.best_of,
    case when coalesce((m ->> 'if_necessary')::boolean, false) then 'postponed'::match_status else 'scheduled' end,
    (m ->> 'day_id')::uuid, (m ->> 'court_id')::uuid, (m ->> 'slot_id')::uuid, (m ->> 'starts_at')::timestamptz
  from jsonb_array_elements(p_matches) m
  join brackets br on br.event_id = p_event and br.key = m ->> 'bracket';
  get diagnostics n = row_count;
  if n <> jsonb_array_length(p_matches) then
    raise exception 'A playoff game names a bracket that isn''t in this setup' using errcode = '23503';
  end if;

  update matches t set
    winner_to = (select w.id from matches w where w.event_id = p_event and w.bracket_key = m ->> 'winner_to'),
    winner_to_side = (m ->> 'winner_to_side')::match_side,
    loser_to = (select l.id from matches l where l.event_id = p_event and l.bracket_key = m ->> 'loser_to'),
    loser_to_side = (m ->> 'loser_to_side')::match_side
  from jsonb_array_elements(p_matches) m
  where t.event_id = p_event and t.bracket_key = m ->> 'key';

  update events set status = 'playoffs' where id = p_event and status in ('setup', 'scheduled', 'playing');
  insert into activity_log (league_id, event_id, user_id, action, detail)
  values (ev.league_id, p_event, (select auth.uid()), 'brackets_saved', jsonb_build_object('games', n));
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- save_match_result: writes a match's sets and totals, and moves teams on in its brackets, in one transaction.
--
-- p_sets: [{ "home": 25, "away": 20 }, …] (ignored for forfeits). A result that isn't complete yet (sets still to
-- play) is saved but stays 'scheduled'. p_status: 'final' (from the sets), 'forfeit' (with p_forfeit_winner),
-- 'cancelled' or 'postponed'. Who may save, and the result_status, are decided on the server first
-- (src/lib/games/scorecard.ts decideEntry); admins calling directly always confirm.
-- ---------------------------------------------------------------------------
create function save_match_result(
  p_match uuid,
  p_sets jsonb,
  p_status match_status default 'final',
  p_forfeit_winner match_side default null,
  p_result_status result_status default 'confirmed',
  p_entered_by_team uuid default null,
  p_link uuid default null
) returns matches
language plpgsql security definer set search_path = public as $$
declare
  m matches;
  league uuid;
  admin boolean;
  n int;
  i int;
  s jsonb;
  hp int;
  ap int;
  hs int := 0;
  aws int := 0;
  htot int := 0;
  atot int := 0;
  need int;
  complete boolean;
  winner uuid;
  loser uuid;
  target matches;
  changes jsonb;
begin
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'No such match' using errcode = 'P0002'; end if;
  select league_id into league from events where id = m.event_id;
  admin := is_league_admin(league);
  if not (admin or is_service_role()) then
    raise exception 'Only league admins can enter this score' using errcode = '42501';
  end if;
  if admin and not is_service_role() then
    p_result_status := 'confirmed';
    p_entered_by_team := null;
  end if;
  if m.home_team_id is null or m.away_team_id is null then
    raise exception 'Both teams have to be known before a score goes in' using errcode = '55000';
  end if;

  need := m.sets / 2 + 1;
  if p_status = 'forfeit' then
    if p_forfeit_winner is null then raise exception 'Say which team wins the forfeit' using errcode = '22023'; end if;
    hs := case when p_forfeit_winner = 'home' then (case when m.format = 'fixed' then m.sets else need end) else 0 end;
    aws := case when p_forfeit_winner = 'away' then (case when m.format = 'fixed' then m.sets else need end) else 0 end;
    complete := true;
    delete from match_sets where match_id = p_match;
  elsif p_status in ('cancelled', 'postponed') then
    complete := false;
    delete from match_sets where match_id = p_match;
  else
    n := coalesce(jsonb_array_length(p_sets), 0);
    if n > m.sets then raise exception 'This match has at most % sets', m.sets using errcode = '22023'; end if;
    delete from match_sets where match_id = p_match;
    for i in 1..n loop
      s := p_sets -> (i - 1);
      hp := (s ->> 'home')::int;
      ap := (s ->> 'away')::int;
      if hp is null or ap is null or hp < 0 or ap < 0 then
        raise exception 'Set % needs whole numbers, 0 or more', i using errcode = '22023';
      end if;
      if hp = ap and not (m.sets = 1 and m.format = 'fixed') then
        raise exception 'Set % can''t be a tie', i using errcode = '22023';
      end if;
      if m.format = 'best_of' and (hs >= need or aws >= need) then
        raise exception 'Set % was played after the match was already won', i using errcode = '22023';
      end if;
      insert into match_sets (match_id, set_number, home_points, away_points) values (p_match, i, hp, ap);
      htot := htot + hp;
      atot := atot + ap;
      if hp > ap then hs := hs + 1; elsif ap > hp then aws := aws + 1; end if;
    end loop;
    complete := case when m.format = 'best_of' then hs >= need or aws >= need else n = m.sets end;
  end if;

  winner := case when complete and hs > aws then m.home_team_id when complete and aws > hs then m.away_team_id end;
  loser := case when winner = m.home_team_id then m.away_team_id when winner = m.away_team_id then m.home_team_id end;

  -- Bracket matches need a winner to finish
  if m.bracket_id is not null and complete and winner is null then
    raise exception 'A playoff game needs a winner' using errcode = '22023';
  end if;

  -- Move teams on (or take them back when a result is cleared or changed), unless the next game has started
  foreach target in array array(select x from matches x where x.id in (m.winner_to, m.loser_to) for update) loop
    if target.result_status <> 'none' or exists (select 1 from match_sets where match_id = target.id) then
      if (target.id = m.winner_to and winner is distinct from m.winner_team_id)
        or (target.id = m.loser_to and loser is distinct from (case when m.winner_team_id = m.home_team_id then m.away_team_id
                                                                     when m.winner_team_id = m.away_team_id then m.home_team_id end)) then
        raise exception 'The next playoff game already has a score. Clear it before changing this one.' using errcode = '55000';
      end if;
    end if;
  end loop;
  -- One statement, so a final that feeds both sides of the reset final never has the same team on both
  update matches t set
    home_team_id = case when t.id = m.winner_to and m.winner_to_side = 'home' then winner
                        when t.id = m.loser_to and m.loser_to_side = 'home' then loser else t.home_team_id end,
    away_team_id = case when t.id = m.winner_to and m.winner_to_side = 'away' then winner
                        when t.id = m.loser_to and m.loser_to_side = 'away' then loser else t.away_team_id end,
    updated_at = now()
  where t.id in (m.winner_to, m.loser_to);
  -- A reset final is only played if the losers-side team (away) takes the first final
  update matches set status = case when winner is not null and winner = m.away_team_id then 'scheduled'::match_status else 'postponed' end
  where id = m.winner_to and if_necessary;

  changes := jsonb_build_object(
    'before', jsonb_build_object('status', m.status, 'home_sets', m.home_sets, 'away_sets', m.away_sets,
                                 'home_points', m.home_points, 'away_points', m.away_points, 'result_status', m.result_status),
    'after', jsonb_build_object('status', p_status, 'sets', p_sets, 'result_status', p_result_status)
  );

  update matches set
    status = case when p_status in ('cancelled', 'postponed', 'forfeit') then p_status when complete then 'final' else 'scheduled' end,
    result_status = case when p_status in ('cancelled', 'postponed') or (not complete and hs + aws = 0) then 'none'::result_status
                         else p_result_status end,
    entered_by_team_id = case when p_result_status = 'none' then null else p_entered_by_team end,
    winner_team_id = winner,
    home_sets = hs, away_sets = aws, home_points = htot, away_points = atot,
    updated_at = now()
  where id = p_match
  returning * into m;

  insert into activity_log (league_id, event_id, match_id, user_id, link_id, action, detail)
  values (league, m.event_id, p_match, (select auth.uid()), p_link, case when admin then 'result_admin' else 'result' end, changes);
  return m;
end;
$$;

revoke all on function save_schedule(uuid, jsonb) from public, anon;
revoke all on function save_brackets(uuid, jsonb, jsonb) from public, anon;
revoke all on function save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid) from public, anon;
grant execute on function save_schedule(uuid, jsonb) to authenticated, service_role;
grant execute on function save_brackets(uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function save_match_result(uuid, jsonb, match_status, match_side, result_status, uuid, uuid) to authenticated, service_role;
