import "server-only";
import { notFound } from "next/navigation";
import { NotFoundError } from "@/lib/permissions/context";

/** For pages: a record outside the user's access renders the 404 page (no existence leak). */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}
