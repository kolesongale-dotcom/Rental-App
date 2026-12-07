"use client";

import { useActionState, useEffect, useRef, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { InputError } from "@/components/shared/input-error";
import { PasswordInput } from "@/components/shared/password-input";
import { changePasswordAction, signOutOtherSessionsAction } from "../actions";

// Adapted from OpenKOS (Apache-2.0): update password.
export function PasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      ref.current?.reset();
      toast.success(state.message);
    }
  }, [state]);
  return (
    <form ref={ref} action={action} className="space-y-6" noValidate>
      <div className="grid gap-2">
        <Label htmlFor="current_password">Current password</Label>
        <PasswordInput id="current_password" name="current_password" autoComplete="current-password" placeholder="Current password" aria-invalid={!!state.errors?.current_password} />
        <InputError message={state.errors?.current_password} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="password">New password</Label>
        <PasswordInput id="password" name="password" autoComplete="new-password" placeholder="New password" aria-invalid={!!state.errors?.password} />
        <p className="text-xs text-muted-foreground">At least 10 characters.</p>
        <InputError message={state.errors?.password} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="password_confirmation">Confirm password</Label>
        <PasswordInput id="password_confirmation" name="password_confirmation" autoComplete="new-password" placeholder="Confirm password" aria-invalid={!!state.errors?.password_confirmation} />
        <InputError message={state.errors?.password_confirmation} />
      </div>
      <Button type="submit" disabled={pending}>
        {pending && <Spinner />}
        Save password
      </Button>
    </form>
  );
}

export function SignOutOthers() {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await signOutOtherSessionsAction();
          if (res.ok) toast.success(res.message);
        })
      }
    >
      {pending && <Spinner />}
      Sign out other devices
    </Button>
  );
}
