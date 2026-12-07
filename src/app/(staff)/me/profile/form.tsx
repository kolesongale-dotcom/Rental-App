"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { InputError } from "@/components/shared/input-error";
import { updateProfileAction } from "../actions";

export function ProfileForm({ name, email, phone }: { name: string; email: string; phone: string }) {
  const [state, action, pending] = useActionState(updateProfileAction, {});
  return (
    <form action={action} className="space-y-6" noValidate>
      <div className="grid gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" defaultValue={name} autoComplete="name" aria-invalid={!!state.errors?.name} />
        <InputError message={state.errors?.name} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="email">Email address</Label>
        <Input id="email" type="email" value={email} readOnly disabled />
        <p className="text-xs text-muted-foreground">Ask an owner or admin to change your email.</p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="phone">Phone</Label>
        <Input id="phone" name="phone" type="tel" defaultValue={phone} autoComplete="tel" placeholder="(215) 555-0100" aria-invalid={!!state.errors?.phone} />
        <InputError message={state.errors?.phone} />
      </div>
      <div className="flex items-center gap-4">
        <Button type="submit" disabled={pending}>
          {pending && <Spinner />}
          Save
        </Button>
        {state.ok && <p className="text-sm text-muted-foreground" role="status">{state.message}</p>}
      </div>
    </form>
  );
}
