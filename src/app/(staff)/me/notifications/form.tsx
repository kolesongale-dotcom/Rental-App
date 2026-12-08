"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { updateNotificationsAction } from "../actions";

type Item = { key: string; title: string; hint: string; on: boolean; emailable: boolean };

export function NotificationsForm({ items, emailOn }: { items: Item[]; emailOn: boolean }) {
  const [state, action, pending] = useActionState(updateNotificationsAction, {});
  return (
    <form action={action} className="space-y-6" noValidate>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Also email me about</legend>
        <ul className="divide-y rounded-lg border">
          {items.map((i) => (
            <li key={i.key}>
              <label htmlFor={i.key} className="flex items-start gap-3 px-3 py-2.5 max-md:min-h-11">
                {i.emailable ? (
                  <input id={i.key} name={i.key} type="checkbox" defaultChecked={i.on} className="mt-0.5 size-4 shrink-0 accent-primary max-md:size-5" />
                ) : (
                  <span className="mt-0.5 size-4 shrink-0 max-md:size-5" aria-hidden />
                )}
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{i.title}</span>
                  <span className="block text-xs text-muted-foreground">{i.hint}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!emailOn && <p className="mt-2 text-xs text-muted-foreground">Your choices are kept and take effect once email is set up.</p>}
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
