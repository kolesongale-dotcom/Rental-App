"use client";

import { useActionState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputError } from "@/components/shared/input-error";
import { PasswordInput } from "@/components/shared/password-input";
import { TextLink } from "@/components/shared/text-link";
import { NewPasswordFields } from "@/app/(auth)/new-password-fields";
import { SubmitButton } from "@/app/(auth)/submit-button";
import { portalForgotAction, portalLoginAction, portalSetPasswordAction } from "../actions";

// Adapted from OpenKOS (Apache-2.0): login and password forms, for the tenant portal.

function EmailField({ value, error, autoFocus = true }: { value?: string; error?: string; autoFocus?: boolean }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="email">Email address</Label>
      <Input id="email" type="email" name="email" required autoFocus={autoFocus} autoComplete="email" placeholder="email@example.com" defaultValue={value} aria-invalid={!!error} aria-describedby={error ? "email-error" : undefined} />
      <InputError id="email-error" message={error} />
    </div>
  );
}

export function PortalLoginForm({ status }: { status?: string }) {
  const [state, action] = useActionState(portalLoginAction, {});
  return (
    <>
      <form action={action} className="grid gap-6" noValidate>
        <EmailField value={state.values?.email} error={state.errors?.email} />
        <div className="grid gap-2">
          <div className="flex items-center">
            <Label htmlFor="password">Password</Label>
            <TextLink href="/portal/forgot" className="tap ml-auto text-sm">
              Forgot your password?
            </TextLink>
          </div>
          <PasswordInput id="password" name="password" required autoComplete="current-password" placeholder="Password" aria-invalid={!!state.errors?.password} />
          <InputError message={state.errors?.password} />
        </div>
        <div className="flex items-center space-x-3">
          <Checkbox id="remember" name="remember" />
          <Label htmlFor="remember">Keep me signed in on this device</Label>
        </div>
        <SubmitButton className="mt-2">Sign in</SubmitButton>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        Are you staff? <TextLink href="/login" className="tap">Sign in as Staff</TextLink>
      </p>
      {status && (
        <p className="text-center text-sm font-medium text-green-600 dark:text-green-400" role="status">
          {status}
        </p>
      )}
    </>
  );
}

export function PortalForgotForm() {
  const [state, action] = useActionState(portalForgotAction, {});
  return (
    <form action={action} className="grid gap-6" noValidate>
      <EmailField value={state.values?.email} error={state.errors?.email} />
      <SubmitButton>Email me a link</SubmitButton>
      {state.ok && (
        <p className="text-center text-sm font-medium text-green-600 dark:text-green-400" role="status">
          {state.message}
        </p>
      )}
      <p className="text-center text-sm text-muted-foreground">
        <TextLink href="/portal/login" className="tap">Back to sign in</TextLink>
      </p>
    </form>
  );
}

export function PortalPasswordForm({ kind, token, email }: { kind: "invite" | "reset"; token: string; email: string }) {
  const [state, action] = useActionState(portalSetPasswordAction.bind(null, kind, token), {});
  return (
    <form action={action} className="grid gap-6" noValidate>
      <InputError message={state.errors?.form} />
      <div className="grid gap-2">
        <Label htmlFor="account-email">Email address</Label>
        <Input id="account-email" value={email} readOnly autoComplete="username" />
      </div>
      <NewPasswordFields errors={state.errors} autoFocus />
      <SubmitButton>{kind === "invite" ? "Create my account" : "Save new password"}</SubmitButton>
    </form>
  );
}
