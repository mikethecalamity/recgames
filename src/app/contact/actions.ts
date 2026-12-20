"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { getUser } from "@/lib/auth";
import { isTopic, TOPICS } from "@/lib/contact";
import { contactAlertEmail, EMAIL_DOMAIN, sendEmail } from "@/lib/email";
import { settingsSiteAdmins } from "@/lib/site-admin";
import { linkOrigin } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/types";

const PER_HOUR = 5;

/** Saves a contact form message for the Site admin inbox. */
export async function sendContactMessage(_: FormState, formData: FormData): Promise<FormState> {
  // Bots fill in the hidden field; act like it worked
  if (String(formData.get("website") ?? "")) return { message: "Thanks! We got your message." };

  const topic = String(formData.get("topic") ?? "");
  const name = String(formData.get("name") ?? "")
    .trim()
    .slice(0, 100);
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 200);
  const league = String(formData.get("league") ?? "")
    .trim()
    .slice(0, 200);
  const page = String(formData.get("page") ?? "")
    .trim()
    .slice(0, 500);
  const message = String(formData.get("message") ?? "").trim();

  if (!isTopic(topic)) return { error: "Pick what it's about." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter your email so we can reply." };
  if (message.length < 5) return { error: "Write a message." };
  if (message.length > 5000) return { error: "That's a long one! Keep it under 5,000 characters." };

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const senderKey = createHash("sha256").update(`recgames-contact:${ip}`).digest("hex").slice(0, 32);
  const db = createAdminClient();
  const { count } = await db
    .from("contact_messages")
    .select("id", { count: "exact", head: true })
    .eq("sender_key", senderKey)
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
      sender_key: senderKey,
    })
    .select("id")
    .single<{ id: string }>();
  if (error) return { error: "Couldn't send that. Try again in a minute." };

  // Let the site admins know (the message is saved either way)
  const { data: admins } = await db.from("site_admins").select("email").returns<{ email: string }[]>();
  const to = [...new Set([...settingsSiteAdmins(), ...(admins ?? []).map((a) => a.email.toLowerCase())])];
  const alert = contactAlertEmail({
    topic: TOPICS.find((t) => t.value === topic)!.label,
    name: name || null,
    email,
    league: league || null,
    page: page || null,
    message,
    inboxLink: `${await linkOrigin()}/system/messages`,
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
  return {
    message:
      topic === "access"
        ? "Thanks! We'll take a look and email you a link to set up your league."
        : "Thanks! We got your message and will reply by email.",
  };
}
