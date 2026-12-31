"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ImagePlus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { addPhotosAction, bookingVisibleAction, changePhotoAction } from "@/app/(staff)/st/actions";
import type { FormState } from "@/server/validation";

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const act = (call: () => Promise<FormState>) =>
    start(async () => {
      const r = await call();
      if (r.ok) {
        toast.success(r.message ?? "Saved.");
        router.refresh();
      } else toast.error(r.errors?.form ?? Object.values(r.errors ?? {})[0] ?? r.message ?? "Something went wrong.");
    });
  return { act, pending };
}

/** "Show on booking site" switch (D-085). */
export function BookingVisibility({ unitId, visible, saved }: { unitId: string; visible: boolean; saved: boolean }) {
  const { act, pending } = useAct();
  if (!saved) return <span className="text-xs text-muted-foreground">Save the page to put it on the booking site.</span>;
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
      <input type="checkbox" role="switch" className="size-4 accent-primary" checked={visible} disabled={pending} onChange={(e) => act(() => bookingVisibleAction(unitId, e.target.checked))} />
      Show on booking site
      {pending && <Spinner />}
    </label>
  );
}

export type PhotoRow = { id: string; name: string };

/** Upload, order and remove the unit's photos. The first one is the cover. */
export function PhotoManager({ unitId, photos, canManage }: { unitId: string; photos: PhotoRow[]; canManage: boolean }) {
  const { act, pending } = useAct();
  const input = useRef<HTMLInputElement>(null);
  const [remove, setRemove] = useState<PhotoRow | null>(null);
  return (
    <div className="space-y-3">
      {photos.length === 0 ? (
        <p className="text-sm text-muted-foreground">No photos yet. The first photo is the one guests see on the list of units.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((p, i) => (
            <li key={p.id} className="overflow-hidden rounded-lg border bg-muted/30">
              {/* eslint-disable-next-line @next/next/no-img-element -- staff preview of a stored photo */}
              <img src={`/stay/photos/${p.id}`} alt={p.name} loading="lazy" className="aspect-[4/3] w-full object-cover" />
              <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                <span className="truncate text-xs text-muted-foreground">{i === 0 ? "Cover" : `#${i + 1}`}</span>
                {canManage && (
                  <span className="flex">
                    {i > 0 && (
                      <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Make cover" disabled={pending} onClick={() => act(() => changePhotoAction(unitId, p.id, "first"))}>
                        <Star aria-hidden />
                      </Button>
                    )}
                    {i > 0 && (
                      <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Move earlier" disabled={pending} onClick={() => act(() => changePhotoAction(unitId, p.id, "up"))}>
                        <ArrowUp aria-hidden />
                      </Button>
                    )}
                    {i < photos.length - 1 && (
                      <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Move later" disabled={pending} onClick={() => act(() => changePhotoAction(unitId, p.id, "down"))}>
                        <ArrowDown aria-hidden />
                      </Button>
                    )}
                    <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Remove photo" disabled={pending} onClick={() => setRemove(p)}>
                      <Trash2 aria-hidden />
                    </Button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <>
          <input
            ref={input}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label="Choose photos"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (!files.length) return;
              const form = new FormData();
              for (const f of files) form.append("photos", f);
              act(() => addPhotosAction(unitId, form));
            }}
          />
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => input.current?.click()}>
            {pending ? <Spinner /> : <ImagePlus aria-hidden />} Add photos
          </Button>
          <span className="ml-2 text-xs text-muted-foreground max-sm:mt-2 max-sm:ml-0 max-sm:block">JPG, PNG or WebP. You can pick several at once.</span>
        </>
      )}
      <ConfirmDialog
        open={!!remove}
        onOpenChange={(o) => !o && setRemove(null)}
        title="Remove this photo?"
        description="It comes off the booking page."
        confirmLabel="Remove Photo"
        destructive
        onConfirm={() => {
          const p = remove!;
          setRemove(null);
          act(() => changePhotoAction(unitId, p.id, "delete"));
        }}
      />
    </div>
  );
}
