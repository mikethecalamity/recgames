import { emailKey, phoneKey } from "./contact-keys";

/**
 * "Is this the same person?" matching for player names: catches nicknames
 * (Mike/Michael), shortenings (Cait/Caitlin) and small typos (Caitlyn/Caitlin),
 * so imports and the players table can ask before creating a duplicate.
 */

export interface NamedPlayer {
  slug: string;
  first_name: string;
  last_name: string;
  /** When known: an exact email or phone match counts as a likely match too */
  email?: string | null;
  phone?: string | null;
}

export interface NameMatch {
  slug: string;
  name: string;
  /** Why we think it's them, e.g. "nickname". */
  reason: "same email" | "same phone" | "same name" | "nickname" | "short for" | "similar spelling";
}

// Common English nicknames → full name. Matching works in both directions.
const NICKNAMES: Record<string, string[]> = {
  abigail: ["abby", "abbie", "gail"],
  alexander: ["alex", "xander", "al"],
  alexandra: ["alex", "lexi", "sandra", "ali"],
  andrew: ["andy", "drew"],
  anthony: ["tony"],
  benjamin: ["ben", "benji"],
  catherine: ["cathy", "cat", "kate", "katie", "cate"],
  katherine: ["kathy", "kate", "katie", "kat", "kit"],
  kathryn: ["kathy", "kate", "katie", "kat"],
  christina: ["chris", "tina", "christy"],
  christine: ["chris", "tina", "christy"],
  christopher: ["chris", "topher"],
  daniel: ["dan", "danny"],
  danielle: ["dani", "elle"],
  david: ["dave", "davey"],
  deborah: ["deb", "debbie"],
  dominic: ["dom"],
  edward: ["ed", "eddie", "ted", "ned"],
  elizabeth: ["liz", "beth", "lizzie", "betsy", "eliza", "libby", "betty"],
  emily: ["em", "emmy"],
  frederick: ["fred", "freddie"],
  gabriel: ["gabe"],
  gabrielle: ["gabby", "gabi", "brie"],
  gregory: ["greg"],
  isabella: ["bella", "izzy", "isa"],
  jacob: ["jake"],
  james: ["jim", "jimmy", "jamie"],
  jennifer: ["jen", "jenn", "jenny"],
  jessica: ["jess", "jessie"],
  jonathan: ["jon", "jonny"],
  joseph: ["joe", "joey"],
  joshua: ["josh"],
  kenneth: ["ken", "kenny"],
  kimberly: ["kim"],
  lawrence: ["larry"],
  leonard: ["leo", "len", "lenny"],
  margaret: ["maggie", "meg", "peggy", "greta"],
  matthew: ["matt"],
  michael: ["mike", "mikey", "mick"],
  michelle: ["shelly", "chelle"],
  nathan: ["nate"],
  nathaniel: ["nate", "nat"],
  nicholas: ["nick", "nicky"],
  nicole: ["nikki", "nic", "cole"],
  patricia: ["pat", "patty", "trish", "tricia"],
  patrick: ["pat", "paddy"],
  peter: ["pete"],
  philip: ["phil"],
  rebecca: ["becca", "becky"],
  richard: ["rick", "rich", "ricky", "dick"],
  robert: ["rob", "bob", "bobby", "robbie", "bert"],
  ronald: ["ron", "ronnie"],
  samantha: ["sam", "sammy"],
  samuel: ["sam", "sammy"],
  stephanie: ["steph"],
  stephen: ["steve"],
  steven: ["steve"],
  susan: ["sue", "susie"],
  theodore: ["theo", "ted", "teddy"],
  thomas: ["tom", "tommy"],
  timothy: ["tim", "timmy"],
  victoria: ["vicky", "tori"],
  william: ["will", "bill", "billy", "liam"],
  zachary: ["zach", "zack"],
};

const NICK_GROUPS: Map<string, Set<string>> = (() => {
  const groups = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!groups.has(a)) groups.set(a, new Set());
    groups.get(a)!.add(b);
  };
  for (const [full, nicks] of Object.entries(NICKNAMES)) {
    for (const n of nicks) {
      link(full, n);
      link(n, full);
    }
  }
  return groups;
})();

export function normalizeName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Edit distance where swapping two neighboring letters ("jonse"/"jones") counts as one edit. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/** Allowed typos: none for very short names, 1 for medium, 2 for long. */
function closeSpelling(a: string, b: string): boolean {
  const len = Math.min(a.length, b.length);
  const allowed = len <= 3 ? 0 : len <= 7 ? 1 : 2;
  return editDistance(a, b) <= allowed;
}

function firstNameRelation(a: string, b: string): NameMatch["reason"] | null {
  if (a === b) return "same name";
  if (NICK_GROUPS.get(a)?.has(b)) return "nickname";
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 3 && long.startsWith(short)) return "short for";
  if (closeSpelling(a, b)) return "similar spelling";
  return null;
}

/** Existing players who might be the same person as `first last`. Best match first. */
export function findNameMatches(first: string, last: string, existing: NamedPlayer[]): NameMatch[] {
  const f = normalizeName(first);
  const l = normalizeName(last);
  if (!f) return [];
  const rank: Record<NameMatch["reason"], number> = {
    "same email": 0,
    "same phone": 0,
    "same name": 0,
    nickname: 1,
    "short for": 2,
    "similar spelling": 3,
  };

  const matches: (NameMatch & { score: number })[] = [];
  for (const p of existing) {
    const pf = normalizeName(p.first_name);
    const pl = normalizeName(p.last_name);

    // Last names must agree (allowing a small typo). If either is missing,
    // only an exact first-name match counts.
    const lastsAgree = l && pl ? l === pl || closeSpelling(l, pl) : !l && !pl;
    const oneLastMissing = !l !== !pl;
    let reason = lastsAgree ? firstNameRelation(f, pf) : oneLastMissing && f === pf ? ("same name" as const) : null;
    if (!reason) continue;
    // Same first name but a misspelled last name is only "similar spelling"
    if (reason === "same name" && l && pl && l !== pl) reason = "similar spelling";

    matches.push({
      slug: p.slug,
      name: `${p.first_name} ${p.last_name}`.trim(),
      reason,
      score: rank[reason] * 10 + (l === pl ? 0 : 1),
    });
  }
  return matches.sort((a, b) => a.score - b.score).map((m) => ({ slug: m.slug, name: m.name, reason: m.reason }));
}

/** True for matches found by email or phone (the same person for sure: two players can't share them). */
export const isContactMatch = (reason: NameMatch["reason"]) => reason === "same email" || reason === "same phone";

/**
 * Existing players who might be this person: an exact email or phone match
 * first (case and phone formatting ignored), then similar names.
 */
export function findPlayerMatches(
  first: string,
  last: string,
  email: string | null | undefined,
  phone: string | null | undefined,
  existing: NamedPlayer[],
): NameMatch[] {
  const e = emailKey(email);
  const ph = phoneKey(phone);
  const byContact: NameMatch[] = [];
  for (const p of existing) {
    const reason = e && emailKey(p.email) === e ? "same email" : ph && phoneKey(p.phone) === ph ? "same phone" : null;
    if (reason) byContact.push({ slug: p.slug, name: `${p.first_name} ${p.last_name}`.trim(), reason });
  }
  const seen = new Set(byContact.map((m) => m.slug));
  return [...byContact, ...(first.trim() ? findNameMatches(first, last, existing).filter((m) => !seen.has(m.slug)) : [])];
}

export interface DuplicatePair<P extends NamedPlayer> {
  a: P;
  b: P;
  reason: NameMatch["reason"];
}

/** Every pair of players who might be the same person (each pair once, best matches first). */
export function findDuplicatePairs<P extends NamedPlayer>(players: P[]): DuplicatePair<P>[] {
  const bySlug = new Map(players.map((p) => [p.slug, p]));
  const pairs: DuplicatePair<P>[] = [];
  players.forEach((p, i) => {
    for (const m of findPlayerMatches(p.first_name, p.last_name, p.email, p.phone, players.slice(i + 1))) {
      pairs.push({ a: p, b: bySlug.get(m.slug)!, reason: m.reason });
    }
  });
  const rank = { "same email": 0, "same phone": 0, "same name": 1, nickname: 2, "short for": 3, "similar spelling": 4 };
  return pairs.sort((x, y) => rank[x.reason] - rank[y.reason]);
}
