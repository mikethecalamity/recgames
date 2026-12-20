import { ActionForm, SubmitButton } from "@/components/form";
import { Field, Input, Page } from "@/components/ui";
import { sendPasswordReset } from "../actions";

export const metadata = { title: "Forgot password" };

export default function ForgotPage() {
  return (
    <Page title="Forgot your password?" back={{ href: "/admin/login", label: "Log in" }}>
      <p className="-mt-2 text-neutral-600 dark:text-neutral-300">
        Enter your email and we&apos;ll send you a link. It logs you in and takes you to your account, where you choose a new password.
      </p>
      <ActionForm action={sendPasswordReset}>
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" autoCapitalize="none" required />
        </Field>
        <SubmitButton>Send reset link</SubmitButton>
      </ActionForm>
    </Page>
  );
}
