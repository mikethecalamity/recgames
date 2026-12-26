import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A fake Twilio, and a database that keeps scorecard_sends the way claim_scorecard does (supabase/test covers the real one)
const sends: Record<string, unknown>[] = [];
const links: { revoked_at: string | null; expires_at: string }[] = [];
let email: string | null = null;
let channel: "text" | "email" | "both" = "text";
let entry = ["captains"];
const tables = (): Record<string, unknown[]> => ({
  events: [{ id: "e1" }],
  organizations: [{ contact_rule: "phone" }],
  player_contacts: [{ player_id: "p1", phone: "5550100000", email }],
  teams: [{ id: "a", name: "Net Ninjas" }],
  courts: [],
  players: [
    { id: "p1", first_name: "Sam", last_name: "Reed" },
    { id: "p2", first_name: "Pat", last_name: "Gray" },
  ],
  scorecard_sends: sends,
  access_links: links,
});

function query(table: string) {
  let patch: Record<string, unknown> | undefined;
  const q: Record<string, unknown> = {};
  for (const m of ["select", "is", "in", "gte", "order", "range", "single", "neq"]) q[m] = () => q;
  q.eq = (column: string, value: unknown) => {
    if (patch && column === "id") Object.assign(sends.find((s) => s.id === value)!, patch);
    return q;
  };
  q.upsert = (rows: Record<string, unknown>[]) => {
    const made = rows.map((r) => ({ id: `s${sends.length + 1}`, claimed_at: new Date().toISOString(), ...r }));
    sends.push(...made);
    return { select: async () => ({ data: made, error: null }) };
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

/** What the database says could have something to send */
let due: { data: string[] | null; error: { message: string } | null } = { data: ["e1"], error: null };
const db = {
  from: query,
  rpc: async (name: string, args: { p_channel: string | null; p_kind: string }) => {
    if (name === "scorecards_due") return due;
    if (name !== "claim_scorecard") throw new Error(name);
    const row = sends.find((r) => r.channel === args.p_channel && r.kind === args.p_kind);
    if (!row) {
      const id = `s${sends.length + 1}`;
      const card = { player_id: "p1", kind: args.p_kind, plays_on: "2027-01-05", game: "", channel: args.p_channel };
      sends.push({ id, ...card, status: "sending", attempts: 1 });
      return { data: id, error: null };
    }
    if (row.status !== "failed" || (row.attempts as number) >= 3) return { data: null, error: null };
    Object.assign(row, { status: "sending", attempts: (row.attempts as number) + 1 });
    return { data: row.id, error: null };
  },
};

let start = new Date(Date.now() + 5 * 60_000).toISOString();
let done = false;
vi.mock("server-only", () => ({}));
vi.mock("./supabase/server", () => ({ createAdminClient: () => db, createClient: async () => db }));
vi.mock("./scores", () => ({
  linkPath: (t: string) => `/s/${t}`,
  nightLink: async () => "t".repeat(24),
  seasonContext: async () => ({
    eventId: "e1",
    seasonId: "se1",
    settings: { entry, lead: 15, remind: 18, refs: "night", days: 7, channel },
    league: { org_id: "o1", name: "Riverside Rec", slug: "rp", timezone: "America/New_York" },
  }),
  sendData: async () => ({
    games: [{ id: "g1", night: "2027-01-05", startsAt: start, dayId: null, courtId: null, home: "a", away: "b", off: false, done }],
    roster: [{ playerId: "p1", teamId: "a", isCaptain: true }],
    officials: entry.includes("refs")
      ? [
          { officialId: "o1", playerId: "p1" },
          { officialId: "o2", playerId: "p2" },
        ]
      : [],
    assignments: [{ officialId: "o1" }],
  }),
}));

const { refsToSend, runScorecards, sendRefsNow } = await import("./scorecards");

const bodies: string[] = [];
let texts = 0;
let mails = 0;
let mail: () => Promise<Response>;
let answer: () => Promise<Response>;
beforeEach(() => {
  sends.length = 0;
  email = null;
  channel = "text";
  entry = ["captains"];
  bodies.length = 0;
  texts = 0;
  mails = 0;
  vi.stubEnv("RESEND_API_KEY", "re_x");
  vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "x");
  vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", "MG1");
  vi.stubGlobal("fetch", async (url: string, init?: { body?: unknown }) => {
    bodies.push(String(init?.body ?? ""));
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

  it("looks through every season when the database can't say which are due, and none when it says none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer = async () => Response.json({ sid: "SM1" });
    due = { data: [], error: null };
    await runScorecards("https://example.com", Date.now() + 10_000);
    expect(texts).toBe(0);
    due = { data: null, error: { message: "no such function" } };
    await runScorecards("https://example.com", Date.now() + 10_000);
    expect(texts).toBe(1);
    due = { data: ["e1"], error: null };
  });

  it("starts nothing when the run is out of time", async () => {
    await runScorecards("https://example.com", Date.now() - 1);
    expect([texts, sends.length]).toEqual([0, 0]);
  });
});

describe("missing scores", () => {
  beforeEach(() => {
    // Noon where they play, 18 hours after a 6 PM game
    vi.useFakeTimers({ now: new Date("2027-01-06T17:01:00Z"), toFake: ["Date"] });
    start = "2027-01-05T23:00:00Z";
    answer = async () => Response.json({ sid: "SM1" });
  });
  afterEach(() => {
    vi.useRealTimers();
    start = new Date(Date.now() + 5 * 60_000).toISOString();
    done = false;
  });
  const run = () => runScorecards("https://x.app", Date.now() + 10_000);

  it("texts one reminder, whether or not the scorecard went", async () => {
    sends.push({ id: "s0", player_id: "p1", kind: "team", plays_on: "2027-01-05", game: "", channel: "text", status: "sent", attempts: 1 });
    await run();
    await run();
    expect(texts).toBe(1);
    expect(decodeURIComponent(bodies.at(-1)!.replaceAll("+", " "))).toContain(
      "Sam, a score is missing for a game on Tue Jan 5. Please enter it: https://x.app/s/t",
    );
    expect(sends[1]).toMatchObject({ kind: "remind_team", status: "sent" });
  });

  it("sends a ref whose links were turned off nothing", async () => {
    entry = ["refs"];
    links.push({ revoked_at: "2027-01-06T01:00:00Z", expires_at: "2027-01-13T05:00:00Z" });
    await run();
    expect(texts).toBe(0);
    expect(sends.find((x) => x.kind === "remind_ref")).toMatchObject({ status: "failed", error: expect.stringContaining("turned off") });
    links.length = sends.length = 0;
    await run();
    expect(texts).toBe(1);
  });

  it("sends nothing once the score is in, or long after", async () => {
    done = true;
    await run();
    done = false;
    vi.setSystemTime(new Date("2027-01-06T19:05:00Z"));
    await run();
    expect(texts).toBe(0);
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

describe("send scorecards now", () => {
  const night = "2027-01-05";
  const pick = (officialId: string, text: boolean, mail: boolean) => ({ officialId, text, email: mail });
  beforeEach(() => {
    entry = ["refs"];
    email = "sam@example.com";
    answer = async () => Response.json({ sid: "SM1" });
    mail = async () => Response.json({ data: [] });
  });

  it("lists every ref and how they can be reached, never their contacts", async () => {
    const r = await refsToSend("e1");
    expect(r).toEqual({
      night,
      textsOff: false,
      refs: [
        { officialId: "o1", name: "Sam Reed", games: 1, phone: true, email: true, usual: ["text"] },
        { officialId: "o2", name: "Pat Gray", games: 0, phone: false, email: false, usual: [] },
      ],
    });
  });

  it("sends just the boxes picked, and records them so the automatic one doesn't follow", async () => {
    expect(await sendRefsNow("e1", "https://x.app", night, [pick("o1", true, false), pick("o2", false, false)])).toEqual({
      sent: 1,
      failed: [],
    });
    expect([texts, mails]).toEqual([1, 0]);
    expect(decodeURIComponent(bodies.at(-1)!.replaceAll("+", " "))).toContain("Riverside Rec via RecGames: Sam, you're reffing Tue Jan 5");
    expect(sends).toMatchObject([{ player_id: "p1", kind: "ref", game: "", channel: "text", status: "sent" }]);
    expect(await sendRefsNow("e1", "https://x.app", night, [pick("o1", true, true)])).toEqual({ sent: 2, failed: [] });
    expect([texts, mails]).toEqual([2, 1]);
    // A second one that fails doesn't undo that the first went
    answer = async () => Response.json({ message: "The 'To' number +15550100000 is no good" }, { status: 400 });
    const again = await sendRefsNow("e1", "https://x.app", night, [pick("o1", true, false)]);
    expect(again).toMatchObject({ sent: 0, failed: [expect.not.stringContaining("5550100000")] });
    expect(sends.map((x) => x.status)).toEqual(["sent", "sent"]);
  });

  it("asked about a ref who got theirs meanwhile, sends nothing", async () => {
    sends.push({ id: "s1", player_id: "p1", kind: "ref", channel: "text", status: "sent", claimed_at: "2027-01-05T00:00:00Z" });
    const r = await sendRefsNow("e1", "https://x.app", night, [pick("o1", true, true)], true);
    expect(r).toMatchObject({ sent: 0, failed: [expect.stringContaining("already sent"), expect.stringContaining("already sent")] });
    expect([texts, mails]).toEqual([0, 0]);
  });

  it("leaves one that's being sent right now alone", async () => {
    sends.push({ id: "s1", player_id: "p1", kind: "ref", channel: "text", status: "sending", claimed_at: new Date().toISOString() });
    expect(await sendRefsNow("e1", "https://x.app", night, [pick("o1", true, false)])).toMatchObject({
      sent: 0,
      failed: [expect.stringContaining("already")],
    });
    expect(texts).toBe(0);
  });

  it("says who couldn't be reached, and records only what may have gone", async () => {
    const r = await sendRefsNow("e1", "https://x.app", night, [pick("o2", true, true)]);
    expect(r).toEqual({ sent: 0, failed: ["Pat: no phone on file", "Pat: no email on file"] });
    answer = async () => Response.json({ message: "nope" }, { status: 400 });
    expect(await sendRefsNow("e1", "https://x.app", night, [pick("o1", true, false)])).toMatchObject({
      sent: 0,
      failed: [expect.stringContaining("Sam (text)")],
    });
    // The scheduler may still try it
    expect(sends).toMatchObject([{ status: "failed", channel: "text" }]);
  });

  it("sends nothing for another night, a stranger or no boxes", async () => {
    expect(await sendRefsNow("e1", "https://x.app", "2027-01-06", [pick("o1", true, true)])).toHaveProperty("error");
    expect(await sendRefsNow("e1", "https://x.app", night, [pick("someone", true, true)])).toHaveProperty("error");
    entry = ["captains"];
    expect(await sendRefsNow("e1", "https://x.app", night, [pick("o1", true, true)])).toHaveProperty("error");
    expect([texts, mails]).toEqual([0, 0]);
  });
});
