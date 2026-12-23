import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const verifyOtp = vi.fn(async () => ({ data: { user: null, session: {} as object | null }, error: null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { verifyOtp, getUser: async () => ({ data: { user: null } }) } }),
}));
vi.mock("@/lib/redirect", () => import("../../../lib/redirect"));
vi.mock("@/lib/invites", () => ({ claimInvites: async () => {} }));
vi.mock("@/lib/site-url", () => ({ siteOrigin: async () => "https://games.example" }));
const { GET } = await import("./route");

const open = (dest?: string) =>
  GET(new NextRequest("https://games.example/auth/confirm?token_hash=x&type=email", { headers: dest ? { "sec-fetch-dest": dest } : {} }));

beforeEach(() => verifyOtp.mockClear());

it("signs in from a link someone opened", async () => {
  await open("document");
  await open(); // older browsers don't say
  expect(verifyOtp).toHaveBeenCalledTimes(2);
});

it("does nothing when a page loads it as a picture or a frame", async () => {
  await open("image");
  const r = await open("iframe");
  expect(verifyOtp).not.toHaveBeenCalled();
  expect(r.headers.get("location")).toContain("/admin/login?error=link");
});

it("says an email is confirmed when that signs nobody in", async () => {
  expect((await open()).headers.get("location")).toBe("https://games.example/admin");
  verifyOtp.mockResolvedValueOnce({ data: { user: null, session: null }, error: null });
  expect((await open()).headers.get("location")).toBe("https://games.example/admin/login?confirmed=1");
});
