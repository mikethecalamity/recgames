# Accounts, organizations and leagues

Signing in, the site console, organization and league admin, privacy, web addresses, logos. Part of the spec: start at `SPEC.md`.

## Accounts and the site console

- **Sign in:** password or emailed login link, forgot password, request access (no open sign-up), `/account` (name,
  email, password, delete). Email changes, password changes and deleting the account need the current password or a
  recent login link. Invites and site admin access count only for a confirmed email.
  An invite (organization, league, site admin, or approval to start one) opens **Create your account**: name and password together,
  then on to what they were invited to. So does a second invite or login link to someone who never finished (no name saved); a finished
  account goes straight there. A reset link opens the Account page to choose a new password.
- **Site admins:** everyone in `SITE_ADMIN_EMAILS`, plus people invited from the console, who give a phone number and
  enter an emailed code after each login (good for 24 hours). Site admins act as owners of every league, and opening
  a league that isn't theirs is logged.
- **Site admin console** (`/system`): organization and account counts, email and texting status, the contact inbox, organizations
  (their owners, and links to their admin pages, where a site admin counts as an owner; not their leagues, Mike, Dec 26. An account that can't be deleted links the Admins page to fix first), accounts, site admins and their log. Who may create organizations: site admins
  and anyone approved from a request; each approval is good for one organization.
- **Your organizations** (`/admin`): the organizations and leagues you run, creating an organization (approved
  creators, with the texting acknowledgement) at `/admin/new`, or requesting access. The home page searches public
  organizations.

## Organizations and leagues

- **Organizations** (`docs/organizations.md`): every league belongs to an organization. Org admins run all its
  leagues and its players; league admins run only their league. "Multiple leagues" off means one main league whose
  seasons live at `/<org>/<season>`; on, leagues live at `/<org>/<league>/<season>`. Players and contacts belong to
  the organization, with a "phone, email or both" rule.
- **One league or several** (Mike, Dec 23): turning on Multiple leagues asks what the league the organization already has is
  called, and gives it its own address, so no league stands for the organization ("Main" is gone). Old season links are sent
  on. Every league has a trash can with Undo, for organization admins: not the last league, nor one with past seasons or
  results. With one league left, the switch goes off again and that league takes the organization's address.
- **Organization admin** (`/<org>/admin`): settings, admins, leagues (with multiple leagues) and players.
- **Dashboard order** (Mike, Dec 23): the organization and league dashboards follow the season's: admins, settings, venues,
  referees, players, playoffs, and activity last.
- **Dashboards** are tiles with back links, no tab bars. A one-league organization has separate **Organization
  settings** and **League settings** blocks, plus Referees, and its league and season pages go back there (Mike, Dec 23).
  An admin on a season's public page goes back to that season's dashboard; everyone else to the league's public page.
  An admin who types or bookmarks `/<org>` lands on its admin page; **Public page** and other links still open the public one
  (Mike, Dec 23). Capitals in an address don't matter.
  Lists of organizations show their logos. Season tiles: Settings, Venues, Teams, Referees,
  Schedule (Referees above it: Mike, Dec 23), Scores and Playoffs; **View schedule** opens the public page.
- **League admin** (`/<org>/admin/leagues/<league>`): settings (name, homepage, private, sport, time zone, who enters scores,
  tiebreaker order, match format, volleyball scoring), and admins: owners and admins, email invites, at least one owner
  always. Owners manage admins. Changes go to the activity log.
- **New league** is only the form; the leagues themselves are listed on the organization's dashboard (Mike, Dec 23).
- **League settings with one league** (Mike, Dec 23) leave out the league's name, web address and homepage: they're the
  organization's, and the league takes the organization's name (a database trigger). With several leagues the web address sits
  right under the league's name. The number of teams is a maximum.
- **Privacy settings** (organization; a league may follow or override each, nothing per season): captains see phone,
  email or both (default both); captains see all players, or their own team plus the other captains (default); public
  pages show last names or last initials (default: initials, for anyone who isn't a league admin or captain). Captains
  see contacts on their personal link as soon as people are on a roster; player and ref links never do. The public and
  signed-in strangers can't read player rows at all: names come from `public_roster`.
- **League privacy** (several leagues) follows the organization in one line until **Change for this league** opens its own
  settings; "Same as the organization" goes back (Mike, Dec 23).
- **League templates** (Mike, Dec 23): with several leagues, organization admins keep copies of a league's settings, contact rules,
  venues and brackets. A new league starts fresh, from a template or straight from one of the leagues. A template starts
  fresh or as a copy of a league, and opens on its own page to change (the league's Settings, Privacy, Venues and Playoffs forms).
  Leagues already made from it don't change.
- **Deleting a league** deletes its links too, old ones included, so other leagues can use those addresses (Mike, Dec 23).
- **Players** belong to the organization: contacts, photos, extra fields, history, merge duplicates, CSV in and out.
  Adding someone to a roster (by hand or CSV) links them by name and asks when unsure. Seasons flag missing contacts.
- **A player's page** has a badge for each season, newest first (a star when they were a captain), and **Season history** (Mike, Dec 26): the
  season, team, a trophy if it won, and its captains, as RecDraft's does.
- **Hidden venues** (Mike, Dec 23): the eye on a venue stops new leagues, seasons and templates from picking it. It stays where it's already
  picked ("hidden" beside it), and imports still match it.
- **Logos and sponsors:** organization → league → season, each able to use its own. A league's sponsors work like a season's
  (Mike, Dec 23): none, the organization's (to start), those plus its own, or only its own.
- **Activity in blocks** (Mike, Dec 23): one person's settings changes, or the same thing done again, with under 30 minutes
  between are one block ("changed the settings"), and **What changed** lists them.

## Web addresses (Mike, Dec 23)

- **An organization picks its address when it's created**, and the page says while typing if it's already in use. After that
  the box in Organization settings is greyed out: **Request to change** (address, optional reason) goes to the site admins by
  email and to **Address requests** in the console, to approve or decline. Whoever asked gets an email. One request at a time.
- **Leagues and seasons change theirs freely** (box under the season's name; League settings, under the name, except the main league, which
  lives at the organization's address). It only can't clash with the organization's other leagues and seasons. For a new one
  the address follows the name until it's edited, as in RecDraft.
- **Old addresses keep working**, however many there have been, on public and admin pages (`old_addresses`, filled by a
  database trigger). They open the page; they don't redirect. Renaming never changes the address.
- **Reusing one asks first:** "You've used "fall" before, and old links to it still open Fall 2026." Going ahead points it at
  the new season or league for good. A season import shows the same warning.
- An organization's old address is never given to another organization. Private things don't show through old
  addresses. Only an organization admin can reuse an address whose old links lead to another league's things.
