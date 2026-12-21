/**
 * The league's "Default sort" for people: by first name (default) or last name.
 * Used everywhere players are listed alphabetically.
 */
export type NameSort = "first" | "last";

export const nameSortOf = (league: { name_sort?: string | null }): NameSort => (league.name_sort === "last" ? "last" : "first");

/** A key to sort by: "Mensch Nate" when sorting by last name, "Nate Mensch" otherwise (case-insensitive) */
export function nameKey(first: string, last: string, sort: NameSort): string {
  return (sort === "last" ? `${last} ${first}` : `${first} ${last}`).trim().toLowerCase();
}

/** Compare two people by the league's sort */
export function compareByName(
  a: { first_name: string; last_name: string },
  b: { first_name: string; last_name: string },
  sort: NameSort,
): number {
  return nameKey(a.first_name, a.last_name, sort).localeCompare(nameKey(b.first_name, b.last_name, sort));
}

/** Column order for database queries: ["first_name", "last_name"] or the reverse */
export function nameColumns(sort: NameSort): ["first_name", "last_name"] | ["last_name", "first_name"] {
  return sort === "last" ? ["last_name", "first_name"] : ["first_name", "last_name"];
}
