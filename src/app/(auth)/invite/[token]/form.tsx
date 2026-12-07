"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InputError } from "@/components/shared/input-error";
import { acceptInvitationAction } from "../../actions";
import { NewPasswordFields } from "../../new-password-fields";
import { SubmitButton } from "../../submit-button";

// Adapted from OpenKOS (Apache-2.0): accept invitation.
export function AcceptInvitationForm({ token, email, name }: { token: string; email: string; name: string }) {
  const [state, action] = useActionState(acceptInvitationAction.bind(null, token), {});
  return (
    <form action={action} noValidate>
      <div className="grid gap-6">
        <InputError message={state.errors?.form} />
        <div className="grid gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" value={email} readOnly autoComplete="username" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="name">Your name</Label>
          <Input id="name" name="name" defaultValue={state.values?.name ?? name} autoComplete="name" aria-invalid={!!state.errors?.name} />
          <InputError message={state.errors?.name} />
        </div>
        <NewPasswordFields errors={state.errors} />
        <SubmitButton className="mt-4">Accept invitation</SubmitButton>
      </div>
    </form>
  );
}
