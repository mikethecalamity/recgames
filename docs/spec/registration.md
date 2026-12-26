# Registration (planned, not built)

What Mike wants, for when it's built. `/help/registration` shows all of it with mockups; its words are in `registration-guide.ts`, and
`form-text.ts` reads a form. Part of the spec: start at `SPEC.md`.

## Decided (Mike, Dec 26)

- **A sign-up is for a team**, for now. Mike wants individuals later, with returning and new players going to different pages.
- **When more than one league is open, the first page asks which league.** With one open, or from an early sign-up link, it goes straight
  to that form.
- **Registration templates** belong to the organization, to start a form from.
- **The league's Max number of teams is the limit.** Teams after that go on the waitlist. A captain sees their own
  place in line, never who's ahead.
- **Approving teams manually is optional** (`Approve: manual`). With it on, every team starts on the waitlist, admins approve them later, and only then is the
  payment request sent. Without it, teams get in as they sign up.
- **Pages that depend on an answer:** a returning captain goes to one page, a new one to another. `Only if` under a section's title does it, and
  `Pages: one per section` makes each section a page.
- **Answers can go to a Google Sheet**, besides showing under the season's Registration.
- **Extra info about a team**, whatever the organization wants to see, such as a roster ahead of time with just names.
- **Early sign-up links** for certain teams or emails, before everyone else.
- **Timed opening:** a day and a time, such as noon. The link is out before then, and the form goes live at that moment.
- **Captains make an account.** It's a new role, **Player**, besides owner and admin. It opens their own teams and nothing else.
- **Refunds:** a team that's refunded in full loses its spot.
- **Registration can be turned off** for a league, or for a whole organization. Off hides it from the dashboards and the public pages, and
  teams are added by hand or CSV as they are now.
- What RecGames charges is in `TODO.md`, under Monetization.
- **Waivers have to be handled** in RecGames.

## Suggested, for Mike to confirm

- **Where it lives** (Mike wasn't sure, Dec 26): a **Registration** tile on the season's dashboard has that season's form, dates, price,
  sign-ups, waitlist and early links, since a team signs up for a season. Templates are on the organization's dashboard. The public link is
  one per organization (`/<org>/register`, a word to reserve) and shows what's open and what opens next. Each season has a link of its
  own too.
- **Signing up and paying are two steps** (Mike, Dec 26). A team with a spot goes straight on to pay. One that's waiting gets a personal
  payment link once it's off the waitlist or approved. The link knows the team and the amount, and ends if the spot goes to someone else.
- Forms are plain text, written by hand or by AI. **No Tally** (Mike, Dec 26): RecGames has to do the spots, waitlist and payment anyway.
- Stripe, paid into the organization's own account. A spot is held for a few minutes while a captain pays.
- Deposits, prices per player, discount codes.
- **Waivers:** the organization keeps its waiver, and every player signs for themselves from one link the captain sends, with no account.
  Under 18, a parent or guardian signs. A team gets its spot before everyone has signed. Keep the name, the time and the exact words.
- Captains log in, so RecGames can already know who has been one before: fill that answer in for them.
- The Google Sheet: decide between connecting a Google account and a private address a Sheet reads (contact info, so it can be turned off).
- **Partial refunds** keep the spot; only a full one gives it up. RecGames gives its own cut back in proportion.

## Mind when building

- Opening is a rush: taking a spot is one database function that checks the limit in the same transaction. The server decides whether it's
  open, never the browser's countdown.
- A Player account must never pass an admin check, and a link never signs anyone in as an admin. Connect an account to a player on file
  only once its email is confirmed.
- Contact info, signatures, files and early sign-up emails are for admins only.
- Stripe doesn't return an application fee on a refund unless told to (`refund_application_fee`), and usually keeps its processing fee.
- A waiver link must not show a team's contact info, birth dates or who else signed. New tables with signatures go on the `PRIVATE` list in
  `.claude/hooks/read-only-sql.mjs`.
- Coaches (`TODO.md`) want accounts too: build the role once, for both.
