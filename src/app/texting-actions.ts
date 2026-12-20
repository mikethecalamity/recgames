"use server";

import { refresh } from "next/cache";
import { recheckEmail, type EmailStatus } from "@/lib/email-status";
import { requireSiteAdmin } from "@/lib/site-admin";
import { recheckTexting, type TextingStatus } from "@/lib/sms";

/** Site admins: check Resend (email) and Twilio (texting) again now; each turns on if it connects. */
export async function testConnections(): Promise<{ email: EmailStatus; texting: TextingStatus }> {
  await requireSiteAdmin();
  const [email, texting] = await Promise.all([recheckEmail(), recheckTexting()]);
  refresh();
  return { email, texting };
}
