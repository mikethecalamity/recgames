import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { sendEmails } = await import("./email");

const mail = (n: number) => ({ from: "a@example.com", to: `p${n}@example.com`, subject: "s", html: "h", text: "t" });

describe("sendEmails", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends 100 at a time and reports a bad address and a failed request alone", async () => {
    vi.stubEnv("RESEND_API_KEY", "x");
    const sizes: number[] = [];
    vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
      sizes.push(JSON.parse(init.body).length);
      if (sizes.length === 2) throw new Error("timeout");
      return Response.json({ data: [], errors: [{ index: 3, message: "Bad address" }] });
    });
    const out = await sendEmails(Array.from({ length: 120 }, (_, n) => mail(n)));
    expect(sizes).toEqual([100, 20]);
    expect(out).toHaveLength(120);
    expect(out[3]).toEqual({ error: "Bad address" });
    expect(out.slice(0, 100).filter((r) => r.error)).toHaveLength(1);
    expect(out.slice(100).every((r) => r.unknown)).toBe(true); // may have arrived: not sent again
  });
});
