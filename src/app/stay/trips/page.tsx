import type { Metadata } from "next";
import { FindTripForm } from "@/components/stay/guest-forms";

export const metadata: Metadata = { title: "Find my trip" };

export default function FindTripPage() {
  return (
    <div className="stay-shell max-w-lg py-12">
      <h1 className="stay-display stay-h2">Find my trip</h1>
      <p className="mt-2 text-[var(--stay-ink-2)]">Lost the email? Enter your confirmation code and we&apos;ll send your trip link again.</p>
      <div className="stay-card mt-6 p-5 sm:p-6"><FindTripForm /></div>
    </div>
  );
}
