"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputError } from "@/components/shared/input-error";
import { resetPasswordAction } from "../../actions";
import { NewPasswordFields } from "../../new-password-fields";
import { SubmitButton } from "../../submit-button";

// Adapted from OpenKOS (Apache-2.0).
export function ResetPasswordForm({ token, email }: { token: string; email: string }) {
  const [state, action] = useActionState(resetPasswordAction.bind(null, token), {});
  return (
    <form action={action} noValidate>
      <div className="grid gap-6">
        <InputError message={state.errors?.form} />
        <div className="grid gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" value={email} readOnly className="mt-1 block w-full" autoComplete="username" />
        </div>
        <NewPasswordFields errors={state.errors} autoFocus />
        <SubmitButton className="mt-4">Reset password</SubmitButton>
      </div>
    </form>
  );
}
