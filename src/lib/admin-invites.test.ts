import { beforeEach, expect, it, vi } from "vitest";

const users = [
  { id: "1", email: "done@example.com", user_metadata: { first_name: "Robin", last_name: "Reed" } },
  { id: "2", email: "halfway@example.com", user_metadata: {} },
];
const invite = vi.fn<(email: string, options: { redirectTo: string }) => Promise<unknown>>(async (email) => ({
  error: users.some((u) => u.email === email) ? { code: "email_exists", message: "" } : null,
}));
const link = vi.fn<(to: { email: string; options: { emailRedirectTo: string } }) => Promise<unknown>>(async () => ({ error: null }));
vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signInWithOtp: link } }) }));
vi.mock("./supabase/env", () => ({ supabaseUrl: () => "", supabasePublishableKey: () => "" }));
vi.mock("./supabase/server", () => ({
  createAdminClient: () => ({ auth: { admin: { inviteUserByEmail: invite, listUsers: async () => ({ data: { users } }) } } }),
}));
vi.mock("./site-url", () => ({ NO_SITE_URL: "", outboundOrigin: async () => "https://games.example" }));
const { emailWayIn, sendInviteEmail } = await import("./admin-invites");

const where = { org: "sandbar", league: "main" };
const setUp = "https://games.example/account?welcome=sandbar%2Fmain";
beforeEach(() => link.mockClear());

it("invites someone new to set up their account", async () => {
  await sendInviteEmail("new@example.com", where);
  expect(invite).toHaveBeenLastCalledWith("new@example.com", { redirectTo: setUp });
  expect(link).not.toHaveBeenCalled();
});

it("sends someone who never finished back to setting it up, and everyone else to the league", async () => {
  await sendInviteEmail("halfway@example.com", where);
  expect(link.mock.lastCall![0].options.emailRedirectTo).toBe(setUp);
  await sendInviteEmail("done@example.com", where);
  expect(link.mock.lastCall![0].options.emailRedirectTo).toBe("https://games.example/sandbar/admin/leagues/main");
  await emailWayIn("done@example.com", "system");
  expect(link.mock.lastCall![0].options.emailRedirectTo).toBe("https://games.example/system");
});
