import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A fake Twilio, and a database that keeps scorecard_sends the way claim_scorecard does (supabase/test covers the real one)
const sends: Record<string, unknown>[] = [];
let email: string | null = null;
let channel: "text" | "email" | "both" = "text";
const tables = (): Record<string, unknown[]> => ({
  events: [{ id: "e1" }],
  organizations: [{ contact_rule: "phone" }],
  player_contacts: [{ player_id: "p1", phone: "5550100000", email }],
  teams: [{ id: "a", name: "Net Ninjas" }],
  courts: [],
  players: [{ id: "p1", first_name: "Sam" }],
  scorecard_sends: sends,
});

function query(table: string) {
  let patch: Record<string, unknown> | undefined;
  const q: Record<string, unknown> = {};
  for (const m of ["select", "is", "in", "gte", "order", "range", "single"]) q[m] = () => q;
  q.eq = (column: string, value: unknown) => {
    if (patch && column === "id") Object.assign(sends.find((s) => s.id === value)!, patch);
    return q;
  };
  q.update = (p: Record<string, unknown>) => {
    patch = p;
    return q;
  };
  q.then = (done: (r: unknown) => unknown) => {
    const rows = tables()[table];
    return done({ data: table === "organizations" ? rows[0] : rows, error: null });
  };
  return q;
}

const db = {
  from: query,
  rpc: async (name: string, args: { p_channel: string | null }) => {
    if (name !== "claim_scorecard") throw new Error(name);
    const row = sends.find((r) => r.channel === args.p_channel);
    if (!row) {
      const id = `s${sends.length + 1}`;
      const card = { player_id: "p1", kind: "team", plays_on: "2027-01-05", game: "", channel: args.p_channel };
      sends.push({ id, ...card, status: "sending", attempts: 1 });
      return { data: id, error: null };
    }
    if (row.status !== "failed" || (row.attempts as number) >= 3) return { data: null, error: null };
    Object.assign(row, { status: "sending", attempts: (row.attempts as number) + 1 });
    return { data: row.id, error: null };
  },
};

const start = new Date(Date.now() + 5 * 60_000).toISOString();
vi.mock("server-only", () => ({}));
vi.mock("./supabase/server", () => ({ createAdminClient: () => db, createClient: async () => db }));
vi.mock("./scores", () => ({
  linkPath: (t: string) => `/s/${t}`,
  nightLink: async () => "t".repeat(24),
  seasonContext: async () => ({
    eventId: "e1",
    seasonId: "se1",
    settings: { entry: ["captains"], lead: 15, refs: "night", days: 7, channel },
    league: { org_id: "o1", name: "Riverside Rec", slug: "rp", timezone: "America/New_York" },
  }),
  sendData: async () => ({
    games: [{ id: "g1", night: "2027-01-05", startsAt: start, dayId: null, courtId: null, home: "a", away: "b", off: false }],
    roster: [{ playerId: "p1", teamId: "a", isCaptain: true }],
    officials: [],
    assignments: [],
  }),
}));

const { runScorecards } = await import("./scorecards");

let texts = 0;
let mails = 0;
let mail: () => Promise<Response>;
let answer: () => Promise<Response>;
beforeEach(() => {
  sends.length = 0;
  email = null;
  channel = "text";
  texts = 0;
  mails = 0;
  vi.stubEnv("RESEND_API_KEY", "re_x");
  vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "x");
  vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", "MG1");
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.includes("Compliance")) return Response.json({ compliance: [{ campaign_status: "VERIFIED" }] });
    if (url.includes("resend")) {
      mails++;
      return mail();
    }
    texts++;
    return answer();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const threeRuns = async () => {
  for (let i = 0; i < 3; i++) await runScorecards("https://example.com", Date.now() + 10_000);
};

describe("a text is never sent twice", () => {
  it.each([
    ["a timeout after Twilio took it", () => Promise.reject(new DOMException("timed out", "TimeoutError"))],
    ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
    ["a 5xx", async () => new Response("", { status: 503 })],
  ])("after %s", async (_, reply) => {
    answer = reply;
    await threeRuns();
    expect(texts).toBe(1);
    expect(sends[0]).toMatchObject({ status: "unknown", error: expect.stringContaining("May not have arrived") });
  });

  it("retries a clear refusal, three times in all", async () => {
    answer = async () => Response.json({ message: "nope" }, { status: 400 });
    await threeRuns();
    await runScorecards("https://example.com", Date.now() + 10_000);
    expect(texts).toBe(3);
    expect(sends[0]).toMatchObject({ status: "failed", attempts: 3 });
  });

  it("starts nothing when the run is out of time", async () => {
    await runScorecards("https://example.com", Date.now() - 1);
    expect([texts, sends.length]).toEqual([0, 0]);
  });
});

describe("both", () => {
  const sent = async () => Response.json({ sid: "SM1" });
  const refused = async () => Response.json({ message: "no" }, { status: 400 });
  beforeEach(() => {
    channel = "both";
    email = "sam@example.com";
  });

  it("retries a failed email without texting again", async () => {
    answer = sent;
    mail = refused;
    await threeRuns();
    expect([texts, mails]).toEqual([1, 3]);
    expect(sends.map((s) => [s.channel, s.status])).toEqual([
      ["text", "sent"],
      ["email", "failed"],
    ]);
  });

  it("never resends a text that may have gone, while the email goes", async () => {
    answer = () => Promise.reject(new TypeError("fetch failed"));
    mail = sent;
    await threeRuns();
    expect([texts, mails]).toEqual([1, 1]);
  });
});
