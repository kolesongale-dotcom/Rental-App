"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { updateNotificationsAction } from "../actions";

export function NotificationsForm({ items }: { items: { key: string; title: string; hint: string; on: boolean }[] }) {
  const [state, action, pending] = useActionState(updateNotificationsAction, {});
  return (
    <form action={action} className="space-y-6" noValidate>
      <fieldset className="space-y-1">
        <legend className="mb-2 text-sm font-medium">Email me about</legend>
        {items.map((i) => (
          <label key={i.key} htmlFor={i.key} className="flex items-start gap-3 rounded-lg px-1 py-2 max-md:min-h-11">
            <input id={i.key} name={i.key} type="checkbox" defaultChecked={i.on} className="mt-0.5 size-4 shrink-0 accent-primary max-md:size-5" />
            <span>
              <span className="block text-sm font-medium">{i.title}</span>
              <span className="block text-xs text-muted-foreground">{i.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex items-center gap-4">
        <Button type="submit" disabled={pending}>
          {pending && <Spinner />}
          Save
        </Button>
        {state.ok && <p className="text-sm text-muted-foreground" role="status">{state.message}</p>}
        {state.errors?.form && <p className="text-sm text-destructive" role="alert">{state.errors.form}</p>}
      </div>
    </form>
  );
}
