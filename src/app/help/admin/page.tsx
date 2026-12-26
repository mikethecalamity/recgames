import Image from "next/image";
import { Page } from "@/components/ui";
import { INTRO, SECTIONS, SHOTS, type ShotName } from "@/lib/admin-guide";
import { pageMeta } from "@/lib/seo";
import { GuideSections } from "../guide";

export const metadata = {
  title: "Running your league",
  ...pageMeta("/help/admin", "Every RecGames admin screen, with pictures: seasons, teams, schedules, refs, scores and playoffs."),
};

/** One picture in the visitor's theme. The other one is never loaded: it's hidden, and lazy. */
function Shot({ name, about }: { name: ShotName; about: string }) {
  const frame = "w-full rounded-xl border border-neutral-300 dark:border-neutral-700";
  return (
    <figure className="w-full max-w-72 space-y-2">
      {(["light", "dark"] as const).map((theme) => (
        <Image
          key={theme}
          src={`/help/admin/${name}-${theme}.webp`}
          alt={`Screenshot: ${about}`}
          width={390}
          height={SHOTS[name]}
          unoptimized
          className={`${frame} ${theme === "dark" ? "hidden dark:block" : "dark:hidden"}`}
        />
      ))}
      <figcaption className="text-center text-xs text-neutral-500">{about}</figcaption>
    </figure>
  );
}

export default function AdminHelp() {
  return (
    <Page title="Running your league" back={{ href: "/help", label: "Help" }}>
      <p className="text-neutral-600 dark:text-neutral-400">{INTRO}</p>
      <GuideSections
        sections={SECTIONS}
        block={(b) => (
          <div className="flex flex-wrap items-start justify-center gap-6 py-2">
            {b.shots.map(([name, about]) => (
              <Shot key={name} name={name} about={about} />
            ))}
          </div>
        )}
      />
    </Page>
  );
}
