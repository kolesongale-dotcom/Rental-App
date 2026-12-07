"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/session";
import { canProperty } from "@/lib/permissions/authorize";
import { isProduction } from "@/lib/env";
import { PROPERTY_COOKIE } from "@/lib/property-filter";

/** Remember the top-bar property choice. "all" clears it. */
export async function setPropertyFilterAction(value: string) {
  const ctx = await requireStaff();
  const id = z.string().max(50).parse(value);
  const jar = await cookies();
  if (id === "all" || !canProperty(ctx, id)) {
    jar.delete(PROPERTY_COOKIE);
    return;
  }
  jar.set(PROPERTY_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: isProduction(), path: "/", maxAge: 60 * 60 * 24 * 180 });
}
