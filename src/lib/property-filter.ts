import "server-only";
import { cookies } from "next/headers";
import { canProperty } from "@/lib/permissions/authorize";
import type { StaffContext } from "@/lib/permissions/context";

export const PROPERTY_COOKIE = "rp_property";

/**
 * The property chosen in the top-bar switcher: `?property=` wins, then the
 * cookie. Returns null for "All properties" or anything outside the user's access.
 */
export async function selectedPropertyId(ctx: StaffContext, fromUrl?: string | null): Promise<string | null> {
  const value = fromUrl || (await cookies()).get(PROPERTY_COOKIE)?.value || null;
  return value && value !== "all" && canProperty(ctx, value) ? value : null;
}
