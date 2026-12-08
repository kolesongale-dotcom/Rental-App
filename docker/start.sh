#!/bin/sh
# Container entrypoint: migrate, optionally seed demo data, start the optional
# scheduler, then the app. Railway provides PORT.
set -e
npx prisma migrate deploy
if [ "$RUN_SEED" = "true" ]; then
  npx prisma db seed
fi
# First-run setup for a real deployment (D-078): company + owner invite link in the log.
if [ "$RUN_SETUP" = "true" ]; then
  npx tsx prisma/setup.ts
fi
if [ "$ENABLE_SCHEDULER" = "true" ] && [ -n "$CRON_SECRET" ]; then
  node docker/scheduler.mjs &
fi
exec npx next start -p "${PORT:-3000}"
