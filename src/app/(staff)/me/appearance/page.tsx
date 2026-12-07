import type { Metadata } from "next";
import { Heading } from "@/components/shared/heading";
import { AppearanceTabs } from "./tabs";

export const metadata: Metadata = { title: "Appearance" };

export default function AppearancePage() {
  return (
    <div className="space-y-6">
      <Heading variant="small" title="Appearance settings" description="Choose light, dark, or follow your device" />
      <AppearanceTabs />
    </div>
  );
}
