"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

/**
 * OpenStreetMap with a pin on the rental (D-085). Leaflet is loaded in the browser only.
 * The pin is drawn as a plain circle marker so no marker image files are needed.
 */
export function UnitMap({ lat, lng, label }: { lat: number; lng: number; label: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let gone = false;
    void import("leaflet").then((L) => {
      if (gone || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false }).setView([lat, lng], 16);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      L.circleMarker([lat, lng], { radius: 11, color: "#ffffff", weight: 3, fillColor: "#d9372b", fillOpacity: 1 }).addTo(map).bindTooltip(label, { direction: "top", offset: [0, -10] });
    });
    return () => {
      gone = true;
      map?.remove();
    };
  }, [lat, lng, label]);
  return <div ref={el} className="relative z-0 h-80 w-full bg-[var(--stay-paper-3)]" role="region" aria-label={`Map showing ${label}`} />;
}
