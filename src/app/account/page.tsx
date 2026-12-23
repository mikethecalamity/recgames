import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Page } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { welcomePath } from "@/lib/organizations";
import { changeEmail, createAccount, saveAccountName, setPassword } from "./actions";
import { recentEmailLinkLogin } from "@/lib/recent-login";
import { deleteAccountStatus } from "@/lib/account-deletion";
import { DeleteAccount } from "./delete-account";
import { signOut } from "../admin/actions";
import { accountFullName, accountName } from "@/lib/account-name";
import { PasswordInput } from "@/components/password-input";

export const metadata = { title: "Account" };

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <Suspense
      fallback={
        <Page title="Account">
          <p className="text-neutral-500">Loading…</p>
        </Page>
      }
    >
      <AccountFor searchParams={searchParams} />
    </Suspense>
  );
}

async function AccountFor({ searchParams }: { searchParams: PageProps<"/account">["searchParams"] }) {
  await requireUser();
  return (
    <Page title="Account" back={{ href: "/admin", label: "Your organizations" }}>
      <Account searchParams={searchParams} />
    </Page>
  );
}

async function Account({ searchParams }: { searchParams: PageProps<"/account">["searchParams"] }) {
  const user = await requireUser();
  const { reset, welcome, name: askName, email } = await searchParams;
  // Just in from an email link (invite, reset, login link): no current password needed
  const skipCurrent = await recentEmailLinkLogin();
  const saved = accountName(user);
  const mustName = !saved && askName === "1";
  // In from an invite (or a login link) and never set up: name and password together
  if (!saved && skipCurrent && reset !== "1") {
    return (
      <>
        <CreateAccount email={user.email ?? ""} welcome={welcome} />
        <SignOut />
      </>
    );
  }
  // Already set up: on to what the invite was for
  const to = welcomePath(welcome);
  if (saved && to && reset !== "1") redirect(to);
  return (
    <>
      {reset === "1" && (
        <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
          You&apos;re logged in. Choose a new password below.
        </p>
      )}
      {mustName && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          Add your first and last name to keep going. Other admins see it on the Activity and Admins pages.
        </p>
      )}
      <Card title="Your name">
        <ActionForm action={saveAccountName}>
          {mustName && <input type="hidden" name="then" value="admin" />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <Input name="first_name" autoComplete="given-name" required maxLength={60} defaultValue={saved?.first ?? ""} />
            </Field>
            <Field label="Last name">
              <Input name="last_name" autoComplete="family-name" required maxLength={60} defaultValue={saved?.last ?? ""} />
            </Field>
          </div>
          <div className="flex justify-end">
            <SubmitButton>Save name</SubmitButton>
          </div>
        </ActionForm>
      </Card>
      {email === "changed" && (
        <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
          Email confirmed. If a confirmation also went to your old address, click that link too to finish the change.
        </p>
      )}
      <Card title="Email">
        <p>{user.email}</p>
        {user.new_email && (
          <p className="text-sm text-amber-700 dark:text-amber-400">Waiting for you to confirm {user.new_email}. Check that inbox.</p>
        )}
        <ActionForm action={changeEmail} resetOnSuccess>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="New email">
              <Input name="email" type="email" autoComplete="email" autoCapitalize="none" required />
            </Field>
            {!skipCurrent && (
              <Field label="Current password">
                <PasswordInput name="current" autoComplete="current-password" required />
              </Field>
            )}
          </div>
          <div className="flex justify-end">
            <SubmitButton>Change email</SubmitButton>
          </div>
        </ActionForm>
      </Card>
      <Card title="Password">
        <p className="-mt-2 text-sm text-neutral-500">
          {skipCurrent
            ? "Set a password to log in without waiting for an email link. If you already have one, this changes it."
            : "Enter your current password, then your new one twice."}
        </p>
        <ActionForm action={setPassword} resetOnSuccess>
          {reset === "1" && <input type="hidden" name="reset" value="1" />}
          {!skipCurrent && (
            <Field label="Current password">
              <PasswordInput name="current" autoComplete="current-password" required />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="New password" hint="At least 8 characters.">
              <PasswordInput name="password" autoComplete="new-password" required minLength={8} />
            </Field>
            <Field label="Type it again">
              <PasswordInput name="confirm" autoComplete="new-password" required minLength={8} />
            </Field>
          </div>
          <div className="flex justify-end">
            <SubmitButton>Save password</SubmitButton>
          </div>
        </ActionForm>
      </Card>
      <SignOut />
      <DeleteAccount name={accountFullName(user) ?? user.email ?? ""} needsPassword={!skipCurrent} {...await deleteAccountStatus(user)} />
    </>
  );
}

function CreateAccount({ email, welcome }: { email: string; welcome: unknown }) {
  return (
    <Card title="Create your account">
      <p className="text-sm text-neutral-500">
        Welcome to RecGames! You&apos;ll log in as <span className="font-medium">{email}</span>. Other admins see your name.
      </p>
      <ActionForm action={createAccount}>
        {typeof welcome === "string" && <input type="hidden" name="welcome" value={welcome} />}
        {/* For password managers: which login this password is for */}
        <input type="email" name="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden className="sr-only" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name">
            <Input name="first_name" autoComplete="given-name" required maxLength={60} />
          </Field>
          <Field label="Last name">
            <Input name="last_name" autoComplete="family-name" required maxLength={60} />
          </Field>
          <Field label="Password" hint="At least 8 characters.">
            <PasswordInput name="password" autoComplete="new-password" required minLength={8} />
          </Field>
          <Field label="Type it again">
            <PasswordInput name="confirm" autoComplete="new-password" required minLength={8} />
          </Field>
        </div>
        <div className="flex justify-end">
          <SubmitButton>Create account</SubmitButton>
        </div>
      </ActionForm>
    </Card>
  );
}

function SignOut() {
  return (
    <form action={signOut}>
      <button
        type="submit"
        className="w-full rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 sm:w-auto dark:border-neutral-700 dark:hover:bg-neutral-800"
      >
        Sign out
      </button>
    </form>
  );
}
