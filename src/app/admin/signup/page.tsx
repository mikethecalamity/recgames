import { redirect } from "next/navigation";

/** Invite-only beta: new admins request access instead of signing up. */
export default function SignupPage() {
  redirect("/request-access");
}
