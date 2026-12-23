# Organizations: design

The shape for the organization level (decided with Mike, Dec 20; see `docs/handoff.md`). Builders work from this; change
it here first if the code needs to differ.

## Data

```
organization        slug (unique site-wide, reserved words refused), name, is_private, multiple_leagues (default off),
 │                  contact_rule (either | email | phone | both, default either), sms_consent_at/by, created_at
 ├─ org_admins      user_id, role (owner | admin); org_invites (email, role) like league_invites
 ├─ players         org_id (was league_id) ─ player_contacts (org_id, unique (org_id, email)), player_conflicts, officials
 └─ leagues         org_id, slug (unique within the org), is_main (exactly one per org), sport and the rest as today
     ├─ league_admins (as today)
     └─ seasons …   (as today)
```

- **Migration** (`20261220050000_organizations.sql`): create the tables; every existing league gets an organization with
  its slug and name and becomes that organization's main league; its owners become org owners. Players, contacts,
  conflicts and officials move from `league_id` to `org_id` (the league's organization). Who may create organizations:
  the existing `league_creators` table, read as "may create organizations".
- **Main league** (`is_main`): the only league of an organization with `multiple_leagues` off; it lives at the organization's
  own address. Turning it on (`start_multiple_leagues`) gives that league its own name and address and leaves no main league
  (Mike, Dec 23); `had_org_address` marks it, so old `/<org>/<season>` links are sent on. Turning it off is refused with more
  than one league, and makes the one left the main league again.
- **Address clash:** under one organization, the main league's season slugs and the other leagues' slugs can't be the
  same (checked when creating a season or a league).

## Access

- `private.is_org_admin(org)`: an org admin, or a site admin.
- `private.is_league_admin(league)`: a league admin of it, an org admin of its organization, or a site admin.
- `private.org_visible(org)`: public unless private (admins of the org or any of its leagues see it).
  `league_visible` and `season_visible` also require the organization to be visible.
- Players and contacts: org admins and the admins of any league in the organization (they build rosters). Contacts stay
  admins only, never public.

## Addresses

Public:

| Address                    | Page                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/<org>`                   | Organization home: logo, name, the main league's active and past seasons; with multiple leagues, the other leagues |
| `/<org>/<x>`               | The main league's season `x`, or (multiple leagues) league `x`'s home                                              |
| `/<org>/<league>/<season>` | A season of a league that isn't the main one                                                                       |

Admin (not shared, so length doesn't matter):

| Address                                             | Page                                                                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `/admin`                                            | Your organizations (and leagues you admin), "New organization" (for approved creators), "New tournament (coming soon)" |
| `/admin/new`                                        | Create an organization: name, address, texting acknowledgement checkbox                                                |
| `/<org>/admin`                                      | Organization home: with one league, that league's dashboard; with several, the leagues                                 |
| `/<org>/admin/settings`                             | Organization settings (name, multiple leagues, contact rule); with one league, also its league settings                |
| `/<org>/admin/admins`                               | Organization admins and invites                                                                                        |
| `/<org>/admin/players`, `/<org>/admin/players/<id>` | The organization's players                                                                                             |
| `/<org>/admin/leagues`                              | Leagues and "New league" (multiple leagues only)                                                                       |
| `/<org>/admin/leagues/<league>/…`                   | A league's dashboard, settings, admins, seasons, teams, import (what `/<league>/admin/…` was)                          |

## Actions

League actions take the league's **id** as their first argument (not its slug), so pages and addresses can move freely:
`saveLeagueSettings(leagueId, …)`, `inviteAdmin(leagueId, …)`, `createSeason(leagueId, …)`, `addTeam(leagueId, …)` and
so on. `requireLeagueAdmin(leagueId)` returns `{ user, league, org, supabase, role, siteAdmin }` (an org admin counts as
an owner). Organization actions take the organization's id: `requireOrgAdmin(orgId)` returns
`{ user, org, supabase, role, siteAdmin }`.

New: `createOrganization(_, form)` (name, slug, `sms_ack` checkbox required; creator becomes owner; redirects to
`/<org>/admin`), `saveOrgSettings(orgId, _, form)` (name, multiple*leagues, contact_rule), org admin invites like
league ones, `createLeague(orgId, *, form)` (multiple leagues only). Player actions take the organization's id and
enforce its contact rule.
