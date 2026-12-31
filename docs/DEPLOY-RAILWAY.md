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
| `SESSION_SECRET` | A random string (at least 32 characters). Changing it later signs everyone out, and Gmail must be connected again. |
| `CRON_SECRET` | Another random string |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Another random string, exactly 32 bytes base64: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `ENABLE_SCHEDULER` | `true` (runs rent invoices, reminders, late fees and stay jobs every hour) |
| `RUN_SETUP` | `true` for the first deploy only (step 3) |
| `SETUP_COMPANY_NAME` | Your business name, as tenants and guests will see it |
| `SETUP_OWNER_NAME` | The owner's name |
| `SETUP_OWNER_EMAIL` | The owner's email address (the sign-in) |

Leave `RUN_SEED` unset: it adds made-up demo data.

### Email

Railway blocks outgoing email ports (SMTP) on its cheaper plans, so use Gmail or Resend. Both work over the web.

**Gmail (no domain needed).** Email comes from a free Gmail account, up to about 500 people a day.

1. Create a Gmail account for the rentals. Do the next steps in a browser window signed in to Google as **that account only**.
2. Open <https://console.cloud.google.com/auth/overview/personal>. This is Google's Personal setup: only the account that creates it can be connected, with no app review and no "unverified app" warning. It can't be changed to another type later.
3. Create a new project, choose **Web application**, and add this authorized redirect URI, with your own address from step 1.3: `https://YOUR-APP.up.railway.app/api/mail/google/callback`. It must match `APP_URL` exactly.
4. Copy the client ID and client secret. Google shows the secret only once.
5. In the same project, search for **Gmail API** and press **Enable**.
6. Add these variables. Deploy a version of the app that has Gmail support first: an older one doesn't start with `MAIL_DRIVER=gmail`.

| Variable | Value |
|---|---|
| `MAIL_DRIVER` | `gmail` |
| `GOOGLE_CLIENT_ID` | From step 4 |
| `GOOGLE_CLIENT_SECRET` | From step 4 |
| `MAIL_REPLY_TO` | The inbox where replies from tenants and guests should go |

7. In the app, open **Admin → Email**, press **Connect Gmail**, choose the rentals account and allow it to send email. Then press **Send Test Email**.

If Personal setup isn't offered, use the normal setup: choose **External**, then **Audience → Publish app**. Left in Testing, Google ends the connection every 7 days. Google then shows an "unverified app" warning when you connect: choose **Advanced**, then continue.

Changing the Gmail password, or removing the app in the Google account, ends the connection. Admin → Email shows a red warning, staff get a notice under the bell, and **Connect Gmail Again** fixes it. Emails that failed meanwhile are not sent again.

**Resend (needs your own domain; free for small volumes).** To move here from Gmail later, just change the variables:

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
