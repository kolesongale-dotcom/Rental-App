"use client";

import { useState } from "react";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReminderSettingsSheet } from "@/components/lt/payment-sheets";
import type { ReminderSettingsView } from "@/server/lt/reminders";

export function ReminderSettingsButton({ settings }: { settings: ReminderSettingsView }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <BellRing className="size-4" /> Reminders: {settings.enabled ? "On" : "Off"}
      </Button>
      {open && <ReminderSettingsSheet settings={settings} open onOpenChange={setOpen} />}
    </>
  );
}
