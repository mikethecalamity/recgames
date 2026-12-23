import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Field, Input, Page } from "@/components/ui";
import { sendLoginLink, signIn } from "../actions";
import { PasswordInput } from "@/components/password-input";

export const metadata = { title: "Log in" };

export default function LoginPage({ searchParams }: PageProps<"/admin/login">) {
  return (
    <Page title="Admin login" back={{ href: "/", label: "Home" }}>
      <Suspense>
        <HomeIfSignedIn searchParams={searchParams} />
      </Suspense>
      <Suspense>
        <LinkError searchParams={searchParams} />
      </Suspense>
      <ActionForm action={signIn}>
        <Suspense>
          <NextField searchParams={searchParams} />
        </Suspense>
        <Field label="Email">
          <Suspense fallback={<Input name="email" type="email" autoComplete="email" required />}>
            <EmailInput searchParams={searchParams} />
          </Suspense>
        </Field>
        <Field label="Password">
          <PasswordInput name="password" autoComplete="current-password" required />
        </Field>
        <div className="flex items-center justify-between gap-3">
          <SubmitButton>Log in</SubmitButton>
          <Link href="/admin/forgot" className="text-sm text-emerald-700 hover:underline dark:text-emerald-400">
            Forgot password?
          </Link>
        </div>
      </ActionForm>
      <details className="text-sm">
        <summary className="cursor-pointer text-emerald-700 dark:text-emerald-400">Email me a login link instead</summary>
        <ActionForm action={sendLoginLink} className="mt-3 space-y-3">
          <Field label="Email">
            <Input name="email" type="email" autoComplete="email" required />
          </Field>
          <SubmitButton variant="secondary">Send login link</SubmitButton>
        </ActionForm>
      </details>
      <p className="text-sm text-neutral-500">
        Want to run a league?{" "}
        <Link href="/request-access" className="text-emerald-700 underline dark:text-emerald-400">
          Request access
        </Link>
      </p>
      <Suspense>
        <SignedUp searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function LinkError({ searchParams }: { searchParams: PageProps<"/admin/login">["searchParams"] }) {
  const { error, reset, next, confirmed } = await searchParams;
  if (confirmed === "1") {
    return (
      <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
        Email confirmed. If a confirmation also went to your other address, click that link too to finish the change.
      </p>
    );
  }
  if (reset === "done") {
    return (
      <p
        role="status"
        className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"
      >
        Password changed. Log in with your new password.
      </p>
    );
  }
  if (next === "system") {
    return (
      <p
        role="status"
        className="rounded-lg border border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-900 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-100"
      >
        Log in again to open Site admin. Site admin access lasts 24 hours after you log in.
      </p>
    );
  }
  if (error !== "link") return null;
  return (
    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
      That link has expired or was already used. Log in, or ask for a new one.
    </p>
  );
}

/** Just created an account: their email filled in. */
async function EmailInput({ searchParams }: { searchParams: PageProps<"/admin/login">["searchParams"] }) {
  const { email } = await searchParams;
  return <Input name="email" type="email" autoComplete="email" required defaultValue={typeof email === "string" ? email : undefined} />;
}

async function SignedUp({ searchParams }: { searchParams: PageProps<"/admin/login">["searchParams"] }) {
  const { signup } = await searchParams;
  if (signup !== "1") return null;
  return (
    <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
      Almost done: check your email and click the confirmation link.
    </p>
  );
}

/** Where to go after logging in (only Site admin can be asked for) */
async function NextField({ searchParams }: { searchParams: PageProps<"/admin/login">["searchParams"] }) {
  const { next } = await searchParams;
  return next === "system" ? <input type="hidden" name="next" value="system" /> : null;
}

/** Already logged in: home, unless Site admin sent them here to log in again */
async function HomeIfSignedIn({ searchParams }: { searchParams: PageProps<"/admin/login">["searchParams"] }) {
  const { next } = await searchParams;
  if (next !== "system" && (await getUser())) redirect("/");
  return null;
}
