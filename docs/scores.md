# Scores: entering, checking and disputing (design, Dec 22)

Mike's decisions are in `docs/handoff.md` (Scores) and `TODO.md` item 10. This is how they're built.

## Who enters scores

- A multi-select, on the league with a season override: **Refs, Coaches, Captains, All players**
  (`leagues.score_entry`, `events.score_entry` null = the league's). It replaces the one-choice `scorecard_mode`
  (`ref` → refs; `captains` → captains; `players` → captains and players). At least one. "Coaches" shows only when the
  league has coaches turned on (not built yet).
- Admins always can, whatever is picked. On an archived season they unarchive it first.

## What happens to a score

1. **It counts right away** in standings and brackets, whoever entered it.
2. A ref's or an admin's score is **confirmed**. Nothing else to do.
3. A captain's, coach's or player's score is **entered**, waiting for the other team. The same role on the other team is
   asked to check it (a team with nobody in that role: its captains; no captain: nobody is asked, and it stays entered).
   They either:
   - **Confirm** it, or
   - say **"That's not right"** and give the right scores. That's a dispute: the score stays as it is until an admin
     decides. (No back-and-forth of the two teams overwriting each other.)
4. The team that entered it can fix its own score until the other team confirms. After that it takes an admin or a
   dispute.
5. An admin changing a confirmed score doesn't ask anyone again.
   A ref may change any score in the season except one an admin saved last.
6. Scores can be entered any time from 5 minutes before the game, not only that night, until the season is archived.

## Disputes

- **Anyone can dispute a finished game** on a public season: a small "Not right?" on the game opens a box with the
  corrected scores, their name (required) and a note (optional). From a personal link the name is known.
- Admins of the league and organization get an email (a text too, once texting is on), and see it at the top of the
  season's Scores page: what's there now, what they say it was, who said it, with **Approve** and **Deny**. When the
  name matches someone on either roster, admins also see their contact info. The public never does.
- Approving saves the new score as confirmed. If it changes who moved on in a bracket whose next game already has a
  score, it's refused with the reason, and the dispute stays open.
- Public disputes are limited: a few per game and per visitor (as the contact form is), nothing is shown publicly,
  and the text is never rendered as HTML.

- A dispute sent from a personal link freezes that game for all links until an admin decides. A public one doesn't,
  so a stranger can't stop a team confirming.
- Approving is refused if the score or the teams changed since the dispute was sent.
- Limits are checked in the database: per public visitor an hour, open ones per game and per link, 20 open public ones a season.
- "Check this score" goes out when a score starts waiting, then at most once per game every 3 hours.
- Nothing is emailed or texted unless `SITE_URL` is set: links never use the address a request claims.

## Personal links

- One link per person per **night** (a ref sent one per game: per game), `/s/<token>`, for captains, players and refs
  who may enter scores. It shows and saves that night's games only (checked in the database too). A **ref's** link also
  has **Score any game** (`/s/<token>/schedule`, at the end of their text and email too): every game of the season, any of
  whose scores they can enter or change, so a ref can cover for a sub who doesn't want the text (Mike, Dec 23). It works for the
  league's number of days after the night (1 to 30, default 7; a season can change it), to the end of that day in the
  league's time zone. One made after its night (a late score, an admin's copy) counts from the day it was made.
  Changing the days moves every link that hasn't expired. It also stops when the season is archived or an admin turns
  it off, and taking someone off the roster stops it at once. A link never signs anyone in and never opens admin pages.
  The page isn't indexed and sends no referrer.
- A ref's score saves by itself (`link-games.tsx`), but never over a score that arrived while they were typing: then only **Save** does. With
  no connection it tries again every 8 seconds. Unsaved boxes are kept in the phone's `localStorage` (`readDraft`).
- On a playoff night a ref's page lists their games from the start, each with its own Save. Ones whose teams aren't known yet show
  placeholders ("Winner of Semifinal 1") and can't be scored. A saved score fills in the teams on every ref's open page, right
  away or within 15 seconds; what's being typed stays (`follow.tsx`; Mike, Dec 23).
- Ref scorecards go only to this season's refs, as `refFor` picks them ("no ref" means none). Removing a ref from the
  season, or deactivating them in the league, stops what's unsent and their open links. "Turn off" on the Referees
  page turns off all of that ref's nights.
- A night that's moved: a captain's or player's old link shows no games, and the new date gets its own scorecard and link.
- "Check this score" messages carry the receiver's link for that game's night, made if needed. A link the admin turned
  off isn't replaced by anything automatic.
- Admins copy or email links from the season's Scores page: pick the night, the next one first.

## Scorecards

- Settings (league, season can change them): who gets one (the "Who gets a scorecard" cards), when (at their first game,
  or 5, 10, 15, 30, 60 or 120 minutes before, on a slider; default 15), how it's sent (text, the default; email;
  or both), what refs get (one for the night, or one per game), who gets a playoff night's (the refs on its games, or every ref of the season), and how long the link works. Captains and players always get one a night with all their team's games.
- **The Scorecards switch** on the season sends them automatically. A new season starts with the league's switch (off until turned on). Emails about a score
  someone entered ("check this score", disputes) go out either way. "Send me a test" emails the signed-in account's own
  address, and texts it too only if that account has its own verified phone; one a minute, ten a day.
- A game's score opens 5 minutes before it starts (`OPENS_EARLY`; Mike, Dec 23). Before that the link page says when, and a page
  that's already open unlocks by itself.
- Every text starts with who it's from: "BVLA via RecGames:" (`textFrom`; Mike, Dec 23), as RecDraft's do.
- **Score any game** on a ref's link (it was "View schedule", which sounded like the public one; Mike, Dec 26) lists the whole season, a line for each game (playoffs too, with placeholders until teams are known).
  Tapping a game opens its score boxes.
- **Send scorecards now** (Mike, Dec 23), on a season's dashboard, is the backup: a pop-up lists the season's refs with a Text and an Email
  checkbox each, for tonight or the next night with games. It works with the Scorecards switch off, a ref with no games that night gets
  the whole night's (they're filling in), and whoever was sent one doesn't get the automatic one after it.
- **Missing-score reminder** (Mike, Dec 23): whoever would be sent a scorecard and still has games with no score is sent one reminder a
  night (someone who also refs that night gets one as a ref too), a set time after the last of their games starts (6, 12, 18, 24, 36 or 48 hours, on a slider; default 18). It goes the way
  scorecards do, with the same link, while the Scorecards switch is on. One due between 9 PM and 8 AM waits for 8 AM. A score only an
  admin can finish (one an admin saved with sets missing) isn't chased.
- Text: a text, or an email for someone with no phone. Email: never a text. Both: a text and an email, each to whoever
  has that contact, with the same link. No text goes unless texting is ready (`textingStatus()`: Twilio campaign
  approved), and an organization that collects only email is never texted.
- With Both, each half is claimed and retried on its own. A setting changed after someone's card went (or may have
  gone) sends them nothing more that night, except the other half of a Both under way. "Check this score" and dispute texts follow the same two
  gates: approved, and the season's switch. Scorecard texts start with the person's first name.
- Never sent: more than 2 hours late (for a ref, counted from any of their games that night without a score, so one added mid-evening still gets it), for archived seasons, cancelled, postponed, finished or forfeited games, games
  without both teams or without a time, or to people off the roster.
- Each goes once per person per night (claimed in `scorecard_sends` first). A clear refusal is retried on later runs,
  three tries in all. A timeout, network error or 5xx (or a run that died mid-send) shows as "May not have arrived" and
  is never sent again. "Too many" (429) isn't a try, and that run stops emailing. A run starts no new send after 35 s;
  the next one carries on. The Scores page lists them.
- A ref sent the night's card isn't sent per-game ones for that night after the setting changes, or the reverse. A game
  deleted and made again for the same two teams that night isn't sent again (its old link shows that night).
- Rules: `src/lib/games/scorecard-send.ts`. Sending: `src/lib/scorecards.ts`.

### Scheduler (one-time setup)

Every minute Supabase checks whether a scorecard or reminder could be due (`scorecards_due`), and only then calls `/api/scorecards`
(Vercel's free cron only runs daily). When sending times change in `scorecard-send.ts`, change `scorecards_due` with them.

1. In Vercel, set `SCORECARDS_SECRET` (`openssl rand -hex 32`) and `SITE_URL=https://www.recgames.app`, check
   `SUPABASE_SECRET_KEY`, `RESEND_API_KEY` and the three `TWILIO_…` settings, then redeploy.
2. In the Supabase dashboard, open **Vault** (Integrations → Vault) → **Add new secret**: name `scorecards_secret`,
   value the same secret. Don't type it into the SQL editor, where it would be saved with the snippet.
3. In the SQL editor:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('scorecards', '* * * * *', $$
  select net.http_post(
    url := 'https://www.recgames.app/api/scorecards',
    headers := jsonb_build_object('Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'scorecards_secret'))
  )
  where exists (select 1 from public.scorecards_due());
$$);
```

Use the address that doesn't redirect (a redirect drops the header). Check it with
`select status_code from net._http_response order by created desc limit 3;`: 202 is right, 404 means the secrets differ.

## Refs

- **Change ref** on any game of the Scores page swaps the ref for that game only; the scorecard goes to the new one.
- The season's Refs page: pick refs from the organization's players, a default ref per court, and
  swaps for one night (all courts or one) or one game, including "no ref". Rules already in
  `src/lib/games/scorecard.ts` (`refFor`).

## Data

- `save_match_result` stays the only way a score is written.
- `score_disputes`: match, proposed sets (or forfeit), name, note, player when known, status (open, approved,
  denied), who decided and when. Readable by that league's admins only; written by the server and the decide function.
