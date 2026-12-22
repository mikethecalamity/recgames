import { beforeEach, describe, expect, it, vi } from "vitest";
import { captainContacts } from "./captain-contacts";

// A fake database: every table is rows already joined; eq and in filter them
const db = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, contactReads: [] as string[][] }));
vi.mock("server-only", () => ({}));
vi.mock("./supabase/server", () => ({
  createClient: vi.fn(),
  createPublicClient: vi.fn(),
  createAdminClient: () => ({
    from(table: string) {
      let rows = db.tables[table] ?? [];
      const q = {
        select: () => q,
        order: () => q,
        range: (from: number, to: number) => ((rows = rows.slice(from, to + 1)), q),
        eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), q),
        in: (k: string, v: unknown[]) => {
          if (table === "player_contacts") db.contactReads.push(v as string[]);
          rows = rows.filter((r) => v.includes(r[k]));
          return q;
        },
        single: async () => ({ data: rows[0] ?? null, error: null }),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown) => ok({ data: rows, error: null }),
      };
      return q;
    },
  }),
}));

const spot = (season: string, team: string, player: string, captain: boolean) => ({
  season_id: season,
  team_id: team,
  player_id: player,
  is_captain: captain,
  players: { first_name: player, last_name: "Test" },
  teams: { name: team },
});
const league = (org: string) => ({ org_id: org, sport: "volleyball", timezone: "America/New_York", score_entry: ["captains"] });
const link = (token: string, event: string, extra: Record<string, unknown>) => ({
  id: token,
  token: token.padEnd(20, "x"),
  kind: "captain",
  event_id: event,
  player_id: null,
  official_id: null,
  expires_at: null,
  revoked_at: null,
  plays_on: "2027-01-05",
  ...extra,
});
const t = (name: string) => name.padEnd(20, "x");

beforeEach(() => {
  db.contactReads = [];
  db.tables = {
    organizations: [
      { id: "o1", multiple_leagues: false },
      { id: "o2", multiple_leagues: false },
    ],
    events: [
      { id: "e1", seasons: { id: "s1", archived_at: null }, leagues: league("o1") },
      { id: "e2", seasons: { id: "s2", archived_at: null }, leagues: league("o2") },
      { id: "old", seasons: { id: "s1", archived_at: "2026-01-01" }, leagues: league("o1") },
    ],
    team_players: [
      spot("s1", "A", "cap", true),
      spot("s1", "A", "mate", false),
      spot("s1", "B", "capB", true),
      spot("s1", "B", "benB", false),
      spot("s2", "Z", "elsewhere", true),
    ],
    officials: [{ id: "ref", active: true, org_id: "o1", players: { first_name: "Ref", last_name: "Test" } }],
    player_contacts: ["cap", "mate", "capB", "benB", "elsewhere"].map((id) => ({ player_id: id, phone: id, email: null })),
    access_links: [
      link("captain", "e1", { player_id: "cap" }),
      link("otherteam", "e1", { player_id: "capB" }),
      link("otherorg", "e2", { player_id: "elsewhere" }),
      link("player", "e1", { kind: "player", player_id: "mate" }),
      link("former", "e1", { player_id: "benB" }),
      link("refs", "e1", { kind: "ref", official_id: "ref" }),
      link("expired", "e1", { player_id: "cap", expires_at: "2026-01-01" }),
      link("revoked", "e1", { player_id: "cap", revoked_at: "2026-01-01" }),
      link("archived", "old", { player_id: "cap" }),
    ],
  };
});

const names = async (token: string) => (await captainContacts(t(token)))?.people.map((p) => p.playerId);

describe("captainContacts", () => {
  it("gives a captain their team and the other captains, reading no one else's contacts", async () => {
    expect(await names("captain")).toEqual(["mate", "capB"]);
    expect(db.contactReads).toEqual([["mate", "capB"]]);
    expect(await names("otherteam")).toEqual(["benB", "cap"]);
  });
  it("stays inside the link's own season, league and organization", async () => {
    expect(await names("otherorg")).toEqual([]);
    expect(db.contactReads).toEqual([]);
  });
  it("reads a season of over 1,000 players whole", async () => {
    for (let i = 0; i < 1100; i++) {
      db.tables.team_players.push(spot("s1", "A", `p${i}`, false));
    }
    expect(await names("captain")).toHaveLength(1102);
    expect(db.contactReads.map((c) => c.length)).toEqual([200, 200, 200, 200, 200, 102]);
  });
  it("gives nothing to players, former captains, refs, or dead links", async () => {
    for (const token of ["player", "former", "refs", "expired", "revoked", "archived", "nope"])
      expect(await names(token), token).toBeUndefined();
    expect(db.contactReads).toEqual([]);
  });
});
