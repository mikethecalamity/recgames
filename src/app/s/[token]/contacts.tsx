import { captainContacts } from "@/lib/captain-contacts";
import type { VisibleContact } from "@/lib/privacy";

const button =
  "inline-flex min-h-11 items-center rounded-lg border border-neutral-300 px-4 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800";

/** Captains' links only: their team, then the other captains (or everyone, as the settings say). */
export async function Contacts({ token }: { token: string }) {
  let data;
  try {
    data = await captainContacts(token);
  } catch (e) {
    // Entering scores must still work
    console.error("Contacts failed to load", e);
    return <p className="text-sm text-red-600 dark:text-red-400">Couldn&apos;t load contacts. Reload the page to try again.</p>;
  }
  if (!data?.people.length) return null;
  const team = data.people.filter((p) => p.teamId === data.teamId);
  const others = data.people.filter((p) => p.teamId !== data.teamId);
  return (
    <section aria-labelledby="contacts" className="space-y-3 pt-2">
      <h2 id="contacts" className="text-lg font-semibold">
        Contacts
      </h2>
      {team.length > 0 && <List title="Your team" people={team} />}
      {others.length > 0 && <List title={others.every((p) => p.isCaptain) ? "Other captains" : "Other teams"} people={others} withTeam />}
    </section>
  );
}

function List({ title, people, withTeam = false }: { title: string; people: VisibleContact[]; withTeam?: boolean }) {
  return (
    <>
      <h3 className="text-sm font-medium text-neutral-500">{title}</h3>
      <ul className="space-y-2">
        {people.map((p) => (
          <li key={p.playerId} className="space-y-2 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
            <p className="font-semibold break-words">
              {p.name}
              {p.isCaptain && <span className="ml-2 text-xs font-normal text-amber-600 dark:text-amber-400">Captain</span>}
              {withTeam && <span className="block text-sm font-normal text-neutral-500">{p.teamName}</span>}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {p.phone && (
                <>
                  <a className={button} href={`tel:${p.phone}`} aria-label={`Call ${p.name}`}>
                    Call
                  </a>
                  <a className={button} href={`sms:${p.phone}`} aria-label={`Text ${p.name}`}>
                    Text
                  </a>
                </>
              )}
              {p.email && (
                <a className={button} href={`mailto:${p.email}`} aria-label={`Email ${p.name}`}>
                  Email
                </a>
              )}
              {!p.phone && !p.email && <span className="text-sm text-neutral-500">No contact info</span>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
