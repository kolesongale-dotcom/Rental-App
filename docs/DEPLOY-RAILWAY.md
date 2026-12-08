# Putting Rentals online with Railway

This guide takes about 30 minutes. You need a Railway account (railway.com) and this code in a GitHub repository. Nothing private goes in the repository: every secret below is typed into Railway's **Variables** tab.

## 1. Create the project

1. In Railway, choose **New Project → Deploy from GitHub repo** and pick this repository. Railway finds `railway.json` and builds with the `Dockerfile`.
2. In the same project choose **New → Database → PostgreSQL**.
3. Open the app service → **Settings → Networking → Generate Domain**. You get an address like `https://rentals-production.up.railway.app`. (You can add your own domain here later.)

## 2. Set the variables

Open the app service → **Variables** and add these. For the secrets, use long random strings: on any computer with Node, `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` prints one.

| Variable | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Railway fills it in from the database) |
| `APP_URL` | The address from step 1.3, e.g. `https://rentals-production.up.railway.app` |
| `SESSION_SECRET` | A random string (at least 32 characters). Changing it later signs everyone out. |
| `CRON_SECRET` | Another random string |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Another random string, exactly 32 bytes base64: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `ENABLE_SCHEDULER` | `true` (runs rent invoices, reminders, late fees and stay jobs every hour) |
| `RUN_SETUP` | `true` for the first deploy only (step 3) |
| `SETUP_COMPANY_NAME` | Your business name, as tenants and guests will see it |
| `SETUP_OWNER_NAME` | The owner's name |
| `SETUP_OWNER_EMAIL` | The owner's email address (the sign-in) |

Leave `RUN_SEED` unset: it adds made-up demo data.

### Email

Railway blocks outgoing email ports (SMTP) on its cheaper plans, so use Resend (free for small volumes):

| Variable | Value |
|---|---|
| `MAIL_DRIVER` | `resend` |
| `RESEND_API_KEY` | From resend.com → API Keys |
| `MAIL_FROM` | e.g. `Gale Rentals <rent@yourdomain.com>`; the domain must be verified in Resend |
| `MAIL_REPLY_TO` | The inbox where replies from tenants and guests should go |

Admin → Email in the app has a test send and the same instructions.

### Files (agreements, receipts, photos)

Pick one:

- **Railway volume (simplest):** app service → **Settings → Volumes → Add volume**, mount path `/app/storage`. Also add the variable `RAILWAY_RUN_UID=0`, because the volume belongs to the system user and the app needs to write to it. Keep `STORAGE_DRIVER=local` (the default).
- **S3-compatible storage** (Cloudflare R2, Backblaze B2, AWS S3): set `STORAGE_DRIVER=s3` and the `S3_*` variables from `.env.example`.

Without one of these, uploaded files are lost every time the app is redeployed.

## 3. First deploy and the owner's password

1. Deploy (Railway does this when variables change). The app runs its database migrations on start.
2. Open the deployment's **Logs** and look for **Rentals setup**. It shows a one-time link.
3. Open the link, choose the owner's password, and you're in. Add other staff under Admin → Users.
4. Remove `RUN_SETUP` (and the three `SETUP_*` variables if you like). If it stays on, it does nothing once the owner has signed in.

Missed the link or it expired (7 days)? Redeploy with `RUN_SETUP=true`: while the owner hasn't set a password yet, a new link is printed and the old one stops working.

## 4. Check it

- `https://<your address>/api/health` shows `{"status":"ok"}`.
- Admin → Email → **Send Test Email** reaches the owner's inbox.
- The guest booking site is at `https://<your address>/stay`; the tenant portal at `/portal`.

## Backups

In the Postgres service, turn on **Backups** (Railway takes daily snapshots on paid plans). Money records are never edited in place, so a backup is a complete history.

## Updating

Push to the GitHub branch Railway watches. Each deploy runs new migrations before the app starts; a failed migration stops the deploy and the old version keeps running.
