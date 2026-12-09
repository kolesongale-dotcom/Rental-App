"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";

/** The unit page's photo slider with a thumbnail strip (D-085, Shore Rentals layout). */
export function PhotoSlider({ photos, title }: { photos: { id: string; caption: string | null }[]; title: string }) {
  const [i, setI] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  if (!photos.length)
    return (
      <div className="flex aspect-[16/10] items-center justify-center bg-[var(--stay-paper-3)] text-[var(--stay-faint)]">
        <ImageOff className="size-12" aria-hidden />
        <span className="sr-only">No photos yet</span>
      </div>
    );
  const go = (n: number) => {
    const next = (n + photos.length) % photos.length;
    setI(next);
    strip.current?.querySelectorAll("button")[next]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const p = photos[i];
  return (
    <div aria-roledescription="carousel" aria-label={`Photos of ${title}`}>
      <div
        className="relative aspect-[16/10] bg-black"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(i - 1);
          if (e.key === "ArrowRight") go(i + 1);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- photos are resized to 2000px JPEGs on upload */}
        <img src={`/stay/photos/${p.id}`} alt={p.caption || `${title}, photo ${i + 1} of ${photos.length}`} className="size-full object-contain" />
        {photos.length > 1 && (
          <>
            <button type="button" onClick={() => go(i - 1)} aria-label="Previous photo" className="absolute top-1/2 left-2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65"><ChevronLeft className="size-6" aria-hidden /></button>
            <button type="button" onClick={() => go(i + 1)} aria-label="Next photo" className="absolute top-1/2 right-2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65"><ChevronRight className="size-6" aria-hidden /></button>
            <p className="absolute right-2 bottom-2 rounded bg-black/55 px-2 py-0.5 text-xs text-white" aria-live="polite">{i + 1} / {photos.length}{p.caption ? ` · ${p.caption}` : ""}</p>
          </>
        )}
      </div>
      {photos.length > 1 && (
        <div ref={strip} className="mt-1 flex gap-1 overflow-x-auto" role="group" aria-label="Choose a photo">
          {photos.map((ph, n) => (
            <button key={ph.id} type="button" onClick={() => setI(n)} aria-label={`Photo ${n + 1}`} aria-current={n === i} className={cn("h-16 w-24 shrink-0 overflow-hidden border-2 sm:h-[4.5rem] sm:w-[6.5rem]", n === i ? "border-[var(--sr-booked)]" : "border-transparent opacity-80 hover:opacity-100")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
              <img src={`/stay/photos/${ph.id}`} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
