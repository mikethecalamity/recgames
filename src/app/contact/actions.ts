"use server";

import { getUser } from "@/lib/auth";
import { isTopic, TOPICS } from "@/lib/contact";
import { contactAlertEmail, EMAIL_DOMAIN, sendEmail } from "@/lib/email";
import { settingsSiteAdmins } from "@/lib/site-admin";
import { oneLine } from "@/lib/one-line";
import { senderKey } from "@/lib/sender-key";
import { outboundOrigin } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/types";

const PER_HOUR = 5;

/** Saves a contact form message for the Site admin inbox. */
export async function sendContactMessage(_: FormState, formData: FormData): Promise<FormState> {
  // Bots fill in the hidden field; act like it worked
  if (String(formData.get("website") ?? "")) return { message: "Thanks! We got your message." };

  const topic = String(formData.get("topic") ?? "");
  const name = oneLine(formData.get("name")).slice(0, 100);
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 200);
  const league = oneLine(formData.get("league")).slice(0, 200);
  const page = oneLine(formData.get("page")).slice(0, 500);
  const message = String(formData.get("message") ?? "").trim();

  if (!isTopic(topic)) return { error: "Pick what it's about." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter your email so we can reply." };
  if (message.length < 5) return { error: "Write a message." };
  if (message.length > 5000) return { error: "That's a long one! Keep it under 5,000 characters." };

  const sender = await senderKey("contact");
  const db = createAdminClient();
  const { count } = await db
    .from("contact_messages")
    .select("id", { count: "exact", head: true })
    .eq("sender_key", sender)
    .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
  if ((count ?? 0) >= PER_HOUR) return { error: "You've sent a few messages already. Try again in an hour." };

  const user = await getUser();
  const { data: saved, error } = await db
    .from("contact_messages")
    .insert({
      topic,
      name: name || null,
      email,
      league: league || null,
      page: page || null,
      message,
      user_id: user?.id ?? null,
      sender_key: sender,
    })
    .select("id")
    .single<{ id: string }>();
  if (error) return { error: "Couldn't send that. Try again in a minute." };

  // Let the site admins know (the message is saved either way)
  const origin = await outboundOrigin();
  if (!origin) {
    // The message is saved; the Site admin inbox says why no email came
    console.error("Contact alert not sent: SITE_URL is not set");
    return done(topic);
  }
  const { data: admins } = await db.from("site_admins").select("email").returns<{ email: string }[]>();
  const to = [...new Set([...settingsSiteAdmins(), ...(admins ?? []).map((a) => a.email.toLowerCase())])];
  const alert = contactAlertEmail({
    topic: TOPICS.find((t) => t.value === topic)!.label,
    name: name || null,
    email,
    league: league || null,
    page: page || null,
    message,
    inboxLink: `${origin}/system/messages`,
  });
  await Promise.all(
    to.map((admin) =>
      sendEmail({
        from: `"RecGames" <noreply@${EMAIL_DOMAIN}>`,
        to: admin,
        replyTo: email,
        ...alert,
        idempotencyKey: `contact-${saved.id}-${admin}`,
      }),
    ),
  );
  return done(topic);
}

const done = (topic: string) => ({
  message:
    topic === "access"
      ? "Thanks! We'll take a look and email you a link to set up your league."
      : "Thanks! We got your message and will reply by email.",
});
