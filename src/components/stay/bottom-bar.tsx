"use client";

import { CircleHelp, House, Luggage } from "lucide-react";
import { usePathname } from "next/navigation";
import { BottomBar } from "@/components/shell/bottom-bar";

/** The guest site's bottom bar on phones and small tablets (D-089). */
export function StayBottomBar({ phone, email }: { phone: string | null; email: string | null }) {
  const path = usePathname();
  const trips = path === "/stay/account" || path.startsWith("/stay/trips");
  const contact = [
    ...(phone ? [{ title: `Call ${phone}`, href: `tel:${phone.replace(/[^+\d]/g, "")}`, external: true }] : []),
    ...(email ? [{ title: "Email us", href: `mailto:${email}`, external: true }] : []),
  ];
  return (
    <BottomBar
      label="Site menu"
      tabs={[
        { key: "home", label: "Rentals", icon: House, href: "/stay", active: !trips },
        { key: "trips", label: "My trips", icon: Luggage, href: "/stay/account", active: trips },
        {
          key: "help",
          label: "Help",
          icon: CircleHelp,
          active: false,
          groups: [
            { items: [{ title: "Find a trip", href: "/stay/trips", exact: true }, { title: "How to pay", href: "/pay", external: true }] },
            ...(contact.length ? [{ title: "Contact us", items: contact }] : []),
          ],
        },
      ]}
    />
  );
}
