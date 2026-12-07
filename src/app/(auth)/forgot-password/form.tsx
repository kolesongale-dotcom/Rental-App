"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputError } from "@/components/shared/input-error";
import { TextLink } from "@/components/shared/text-link";
import { forgotPasswordAction } from "../actions";
import { SubmitButton } from "../submit-button";

// Adapted from OpenKOS (Apache-2.0).
export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, {});
  return (
    <>
      {state.message && (
        <div className="text-center text-sm font-medium text-green-600 dark:text-green-400" role="status">
          {state.message}
        </div>
      )}
      <div className="space-y-6">
        <form action={action} noValidate>
          <div className="grid gap-2">
            <Label htmlFor="email">Email address</Label>
            <Input
              id="email"
              type="email"
              name="email"
              autoComplete="email"
              autoFocus
              placeholder="email@example.com"
              defaultValue={state.values?.email}
              aria-invalid={!!state.errors?.email}
            />
            <InputError message={state.errors?.email} />
          </div>
          <div className="my-6 flex items-center justify-start">
            <SubmitButton>Email password reset link</SubmitButton>
          </div>
        </form>
        <div className="space-x-1 text-center text-sm text-muted-foreground">
          <span>Or, return to</span>
          <TextLink href="/login">log in</TextLink>
        </div>
      </div>
    </>
  );
}
