import { Wordmark } from "@/components/wordmark";
import { SITE_TAGLINE } from "@/lib/seo";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:py-20">
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
        <Wordmark />
      </h1>
      <p className="mt-3 text-lg text-neutral-600 dark:text-neutral-400">{SITE_TAGLINE}.</p>
      <div className="mt-8 space-y-3 rounded-xl border border-neutral-200 p-4 sm:p-6 dark:border-neutral-800">
        <h2 className="text-lg font-semibold">Run the season after the draft</h2>
        <ul className="list-disc space-y-1 pl-5 text-neutral-700 dark:text-neutral-300">
          <li>Venues, courts, weeks and time slots</li>
          <li>Round robin schedules balanced for courts, early and late games</li>
          <li>Scores by set, from refs or captains, straight from a texted link</li>
          <li>Standings with your tiebreakers, and playoff brackets</li>
        </ul>
        <p className="text-sm text-neutral-500">
          Draft your teams in{" "}
          <a href="https://recdraft.app" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            RecDraft
          </a>
          , then play the games here.
        </p>
      </div>
    </main>
  );
}
