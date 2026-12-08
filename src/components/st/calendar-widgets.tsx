"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useSubmit } from "@/components/lt/form";
import { addDays } from "@/lib/dates";
import { createBlockAction, releaseBlockAction } from "@/app/(staff)/st/actions";
import { Callout } from "./ui";
import { NativeSelect, StField, TextInput } from "./form";

/** A hold on the grid: a real button that opens its dates and note (not only on hover). Adapted from Openfront Rental (MIT). */
export function HoldBar({ id, heading, dates, notes, canRelease, href, linkLabel = "Open reservation", className, style, children }: { id: string; heading: string; dates: string; notes: string | null; canRelease: boolean; href?: string; linkLabel?: string; className: string; style: CSSProperties; children: ReactNode }) {
  const [confirm, setConfirm] = useState(false);
  const { submit, pending } = useSubmit(() => setConfirm(false));
  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className={`${className} text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none`} style={style} aria-label={`${heading}, ${dates}. Show details`}>
            {children}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 text-sm">
          <p className="font-medium">{heading}</p>
          <p className="mt-0.5 text-muted-foreground tabular-nums">{dates}</p>
          {notes && <p className="mt-2 whitespace-pre-line">{notes}</p>}
          {href && (
            <Button asChild size="sm" variant="outline" className="mt-3">
              <Link href={href}>{linkLabel}</Link>
            </Button>
          )}
          {canRelease && (
            <Button size="sm" variant="outline" className="mt-3" onClick={() => setConfirm(true)}>
              Release nights
            </Button>
          )}
        </PopoverContent>
      </Popover>
      {confirm && <ConfirmDialog open onOpenChange={setConfirm} title="Release these nights?" description={`${dates} becomes bookable again.`} confirmLabel="Release" pending={pending} onConfirm={() => submit(() => releaseBlockAction(id))} />}
    </>
  );
}

export function ReleaseButton({ id, dates }: { id: string; dates: string }) {
  const [confirm, setConfirm] = useState(false);
  const { submit, pending } = useSubmit(() => setConfirm(false));
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
        Release
      </Button>
      {confirm && <ConfirmDialog open onOpenChange={setConfirm} title="Release these nights?" description={`${dates} becomes bookable again.`} confirmLabel="Release" pending={pending} onConfirm={() => submit(() => releaseBlockAction(id))} />}
    </>
  );
}

/** "Block nights" form (owner stays, preparation, maintenance). */
export function BlockForm({ units, today }: { units: { id: string; label: string }[]; today: string }) {
  const blank = { unitId: units.length === 1 ? units[0].id : "", startDate: today, lastNight: addDays(today, 1), reason: "owner_block", notes: "" };
  const [v, setV] = useState(blank);
  const { submit, pending, errors } = useSubmit(() => setV({ ...blank, unitId: v.unitId }));
  const okDate = /^\d{4}-\d{2}-\d{2}$/.test(v.lastNight);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const { lastNight, ...rest } = v;
        submit(() => createBlockAction({ ...rest, endDate: okDate ? addDays(lastNight, 1) : "" }));
      }}
      className="grid gap-4 sm:grid-cols-2"
    >
      {errors.form && <Callout live tone="warning" title="Those nights weren't blocked" className="sm:col-span-2">{errors.form}</Callout>}
      <StField id="unitId" label="Unit" error={errors.unitId} className="sm:col-span-2">
        <NativeSelect id="unitId" value={v.unitId} onChange={(e) => setV({ ...v, unitId: e.target.value })} invalid={!!errors.unitId}>
          <option value="" disabled>
            Choose a unit
          </option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </NativeSelect>
      </StField>
      <StField id="startDate" label="First blocked night" error={errors.startDate}>
        <TextInput id="startDate" type="date" min={today} value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value, lastNight: e.target.value > v.lastNight ? e.target.value : v.lastNight })} invalid={!!errors.startDate} />
      </StField>
      <StField id="endDate" label="Last blocked night" error={errors.endDate} hint="The next day stays bookable.">
        <TextInput id="endDate" type="date" min={v.startDate} value={v.lastNight} onChange={(e) => setV({ ...v, lastNight: e.target.value })} invalid={!!errors.endDate} />
      </StField>
      <StField id="reason" label="Reason">
        <NativeSelect id="reason" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })}>
          <option value="owner_block">Owner hold</option>
          <option value="maintenance">Maintenance</option>
          <option value="preparation">Preparation</option>
        </NativeSelect>
      </StField>
      <StField id="notes" label="Note" optional error={errors.notes}>
        <TextInput id="notes" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} maxLength={500} placeholder="Why these nights are held" />
      </StField>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Spinner /> : <Lock aria-hidden />} Block Nights
        </Button>
      </div>
      <p className="text-xs leading-5 text-muted-foreground sm:col-span-2">Blocks are refused if they overlap a stay or another hold. Reservation nights are freed by changing the reservation.</p>
    </form>
  );
}
