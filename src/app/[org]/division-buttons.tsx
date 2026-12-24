"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { chipClass } from "@/components/chip-class";

/** All · North · South above a season's parts. The pick is in the address, so it can be shared and stays when the tab changes. */
export function DivisionButtons({
  path,
  options,
  current,
}: {
  path: string;
  options: { key: string; name: string }[];
  /** Null: all of them */
  current: string | null;
}) {
  const tab = useSearchParams().get("tab"); // switched without the server knowing (SeasonTabs)
  const href = (key: string | null) => {
    const q = new URLSearchParams({ ...(tab && { tab }), ...(key && { division: key }) });
    return q.size ? `${path}?${q}` : path;
  };
  return (
    <nav aria-label="Divisions" className="flex flex-wrap gap-2">
      {[{ key: null, name: "All" }, ...options].map((o) => (
        <Link
          key={o.key ?? ""}
          href={href(o.key)}
          scroll={false}
          aria-current={o.key === current ? "true" : undefined}
          className={chipClass(o.key === current)}
        >
          {o.name}
        </Link>
      ))}
    </nav>
  );
}
