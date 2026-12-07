"use client";

import { Label } from "@/components/ui/label";
import { InputError } from "@/components/shared/input-error";
import { PasswordInput } from "@/components/shared/password-input";

export function NewPasswordFields({ errors, autoFocus }: { errors?: Record<string, string>; autoFocus?: boolean }) {
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="password">Password</Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          autoFocus={autoFocus}
          placeholder="Password"
          aria-invalid={!!errors?.password}
          aria-describedby="password-help"
        />
        <p id="password-help" className="text-xs text-muted-foreground">
          At least 10 characters.
        </p>
        <InputError message={errors?.password} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="password_confirmation">Confirm password</Label>
        <PasswordInput
          id="password_confirmation"
          name="password_confirmation"
          autoComplete="new-password"
          placeholder="Confirm password"
          aria-invalid={!!errors?.password_confirmation}
        />
        <InputError message={errors?.password_confirmation} />
      </div>
    </>
  );
}
