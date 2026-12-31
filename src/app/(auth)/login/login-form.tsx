"use client";

import { useActionState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputError } from "@/components/shared/input-error";
import { PasswordInput } from "@/components/shared/password-input";
import { TextLink } from "@/components/shared/text-link";
import { loginAction } from "../actions";
import { SubmitButton } from "../submit-button";

// Adapted from OpenKOS (Apache-2.0): login form.
export function LoginForm({ next, status }: { next: string; status?: string }) {
  const [state, action] = useActionState(loginAction, {});
  return (
    <>
      <form action={action} className="flex flex-col gap-6" noValidate>
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-6">
          <div className="grid gap-2">
            <Label htmlFor="email">Email address</Label>
            <Input
              id="email"
              type="email"
              name="email"
              required
              autoFocus
              autoComplete="email"
              placeholder="email@example.com"
              defaultValue={state.values?.email}
              aria-invalid={!!state.errors?.email}
              aria-describedby={state.errors?.email ? "email-error" : undefined}
            />
            <InputError id="email-error" message={state.errors?.email} />
          </div>

          <div className="grid gap-2">
            <div className="flex items-center">
              <Label htmlFor="password">Password</Label>
              <TextLink href="/forgot-password" className="tap ml-auto text-sm">
                Forgot your password?
              </TextLink>
            </div>
            <PasswordInput
              id="password"
              name="password"
              required
              autoComplete="current-password"
              placeholder="Password"
              aria-invalid={!!state.errors?.password}
            />
            <InputError message={state.errors?.password} />
          </div>

          <div className="flex items-center space-x-3">
            <Checkbox id="remember" name="remember" />
            <Label htmlFor="remember">Remember me</Label>
          </div>

          <SubmitButton className="mt-4">Log in</SubmitButton>
        </div>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        Are you a tenant? <TextLink href="/portal/login" className="tap">Sign in as Tenant</TextLink>
      </p>
      {status && <div className="text-center text-sm font-medium text-green-600 dark:text-green-400" role="status">{status}</div>}
    </>
  );
}
