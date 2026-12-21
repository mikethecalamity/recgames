import { Card } from "@/components/ui";

const link =
  "rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:border-emerald-500 dark:border-neutral-700 dark:hover:border-emerald-500";

/** Downloads of the saved schedule. */
export function ExportCard({ base }: { base: string }) {
  return (
    <Card title="Export">
      <div className="flex flex-wrap gap-3">
        <a href={`${base}/schedule/export`} download className={link}>
          Export CSV
        </a>
        <a href={`${base}/schedule/export?format=lobster`} download className={link}>
          For LeagueLobster
        </a>
      </div>
      <p className="text-xs text-neutral-500">Saved games with a date and time. LeagueLobster gets the regular season.</p>
    </Card>
  );
}
