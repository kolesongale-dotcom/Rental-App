import type { NextRequest } from "next/server";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/auth/tokens";
import { JOBS, runJob, type JobName } from "@/server/jobs";

export const dynamic = "force-dynamic";

/** POST /api/cron/{job} with `Authorization: Bearer $CRON_SECRET`. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  const secret = env().CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }
  const { job } = await params;
  if (!Object.prototype.hasOwnProperty.call(JOBS, job)) return Response.json({ error: "Unknown job." }, { status: 404 });
  const outcome = await runJob(job as JobName);
  return Response.json({ job, ...outcome }, { headers: { "Cache-Control": "no-store" } });
}
