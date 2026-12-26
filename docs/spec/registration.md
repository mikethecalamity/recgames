# Registration (planned, not built)

What Mike wants, for when it's built. `/help/registration` shows all of it with mockups; its words are in `registration-guide.ts`, and
`form-text.ts` reads a form. Part of the spec: start at `SPEC.md`.

## Decided (Mike, Dec 26)

- **A sign-up is for a team**, never one player.
- **Forms belong to the organization.** Admins tick the leagues open for registration, and one form can cover several. A team picks its
  league from those.
- **Registration templates**, kept by the organization, to start next season's form from.
- **The league's Max number of teams is the limit.** Teams after that go on the waitlist.
- **Approving teams by hand is optional.** With it on, every team starts on the waitlist, admins approve them later, and only then is the
  payment request sent. Without it, teams get in as they sign up.
- **Extra info about a team**, whatever the organization wants to see, such as a roster ahead of time with just names.
- **Early sign-up links** for certain teams or emails, before everyone else.
- **Timed opening:** a day and a time, such as noon. The link is out before then, and the form goes live at that moment.
- **Captains make an account.** It's a new role, **Player**, besides owner and admin. It opens their own teams and nothing else.

## Suggested, for Mike to confirm

- Forms are plain text, written by hand or by AI. Tally (tally.so) stays a maybe: it takes payment inside its form, which doesn't fit
  approving first.
- Stripe, paid into the organization's own account. A spot is held for a few minutes while a captain pays.
- Deposits, prices per player, discount codes, waivers with a typed signature.
- Admins choose who gets a spot that frees up, next in line first. Early links are personal and work once.

## Mind when building

- Opening is a rush: taking a spot is one database function that checks the limit in the same transaction. The server decides whether it's
  open, never the browser's countdown.
- A Player account must never pass an admin check, and a link never signs anyone in as an admin. Connect an account to a player on file
  only once its email is confirmed.
- Contact info, signatures, files and early sign-up emails are for admins only.
- Coaches (`TODO.md`) want accounts too: build the role once, for both.
