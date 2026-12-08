"use client";

import { useEffect } from "react";
import { markNoticesSeenAction } from "../../actions";

/** Opening the page counts as reading them; the dots stay until the next visit. */
export function MarkSeen() {
  useEffect(() => {
    markNoticesSeenAction().catch(() => undefined);
  }, []);
  return null;
}
