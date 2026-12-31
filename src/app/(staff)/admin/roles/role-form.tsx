"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { InputError } from "@/components/shared/input-error";
import type { PermissionGroup } from "@/lib/permissions/catalog";
import { cn } from "@/lib/utils";
import { createRoleAction, updateRoleAction } from "../actions";

export type RoleFormRole = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  color: string | null;
  isSystem: boolean;
  isActive: boolean;
  permissions: string[];
};
type Template = { key: string; name: string; description: string; color: string; permissions: string[] };

const titleCase = (s: string) => s.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

// Adapted from OpenKOS (Apache-2.0): role form with templates, color swatches and permission switches.
export function RoleForm({
  role,
  groups,
  colors,
  templates,
  grantable,
}: {
  role?: RoleFormRole;
  groups: PermissionGroup[];
  colors: readonly string[];
  templates?: Template[];
  grantable: string[];
}) {
  const isEdit = Boolean(role);
  const isSystem = role?.isSystem ?? false;
  const [state, action, pending] = useActionState(isEdit ? updateRoleAction.bind(null, role!.id) : createRoleAction, {});
  const [key, setKey] = useState(role?.key ?? state.values?.key ?? "");
  const [name, setName] = useState(role?.name ?? state.values?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [color, setColor] = useState(role?.color ?? colors[0]);
  const [active, setActive] = useState(role?.isActive ?? true);
  const [perms, setPerms] = useState<string[]>(role?.permissions ?? []);
  const canGrant = new Set(grantable);

  const apply = (t: Template) => {
    setKey(t.key);
    setName(t.name);
    setDescription(t.description);
    setColor(t.color);
    setPerms(t.permissions.filter((p) => canGrant.has(p)));
  };
  const toggle = (p: string, on: boolean) => setPerms((prev) => (on ? [...new Set([...prev, p])] : prev.filter((x) => x !== p)));

  return (
    <form action={action} noValidate>
      {perms.map((p) => (
        <input key={p} type="hidden" name="permissions" value={p} />
      ))}
      <input type="hidden" name="color" value={color} />
      {active && <input type="hidden" name="isActive" value="on" />}

      <div className="space-y-8">
        <InputError message={state.errors?.form} />
        {!isEdit && templates && templates.length > 0 && (
          <section>
            <h3 className="mb-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">Quick start templates</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {templates.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => apply(t)}
                  className="rounded-lg border border-input bg-transparent p-3 text-left text-sm transition-colors hover:bg-accent"
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-block size-3 shrink-0 rounded-full" style={{ backgroundColor: t.color }} aria-hidden />
                    <span className="font-medium">{t.name}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.description}</p>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="key">{isEdit ? "Identifier" : "Role identifier"}</Label>
            <Input
              id="key"
              name="key"
              value={key}
              disabled={isEdit}
              onChange={(e) => {
                const v = e.target.value;
                setKey(v);
                if (!name) setName(titleCase(v));
              }}
              placeholder="e.g. leasing-staff"
              aria-invalid={!!state.errors?.key}
            />
            <InputError message={state.errors?.key} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="name">Display name</Label>
            <Input id="name" name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Leasing Staff" disabled={isSystem} aria-invalid={!!state.errors?.name} />
            <InputError message={state.errors?.name} />
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="description">Description</Label>
            <Input id="description" name="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this role can do..." disabled={isSystem} />
            <InputError message={state.errors?.description} />
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm leading-none font-medium">Color</legend>
            <div className="flex flex-wrap gap-2">
              {colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Color ${c}`}
                  aria-pressed={color === c}
                  className={cn("tap inline-block size-7 rounded-full max-md:size-9 border-2 transition-all", color === c ? "scale-110 border-foreground" : "border-transparent")}
                  style={{ backgroundColor: c }}
                  disabled={isSystem}
                />
              ))}
            </div>
          </fieldset>
          {isEdit && !isSystem && (
            <div className="flex items-center gap-3 self-end pb-1">
              <Switch id="isActive" checked={active} onCheckedChange={setActive} />
              <Label htmlFor="isActive" className="cursor-pointer">
                Active
              </Label>
            </div>
          )}
        </section>

        {!isSystem && (
          <div className="flex items-center justify-end">
            <Button type="submit" disabled={pending}>
              {pending && <Spinner />}
              {isEdit ? "Save Changes" : "Create Role"}
            </Button>
          </div>
        )}

        <section>
          <h3 className="mb-4 text-xs font-medium tracking-wider text-muted-foreground uppercase">Permissions</h3>
          {isSystem && (
            <p className="mb-4 text-sm text-muted-foreground">System roles have fixed permissions and cannot be changed. Clone one to customize it.</p>
          )}
          <InputError message={state.errors?.permissions} className="mb-4" />
          <div className="space-y-6 rounded-lg border p-4">
            {groups.map((g) => (
              <div key={g.key}>
                <h4 className="mb-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">{g.label}</h4>
                <div className="space-y-0">
                  {g.permissions.map((p) => {
                    const id = `perm-${p.key}`;
                    const locked = isSystem || !canGrant.has(p.key);
                    return (
                      <div key={p.key} className="flex items-center gap-3 border-b border-border py-2.5 text-sm last:border-0">
                        <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                          <span className="font-medium">{p.label}</span>
                          <span className="block text-xs text-muted-foreground">{p.description}</span>
                        </label>
                        <Switch id={id} checked={perms.includes(p.key)} onCheckedChange={(on) => toggle(p.key, on)} disabled={locked} className="shrink-0" />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </form>
  );
}
