# CTPAT Inspection: the API

Checks submitted inspections, fills in the official PDF form, stores both, and returns them only to
the user who created them. Express, MongoDB, and Supabase for sign-in and PDF storage.

## Set up

You need Node.js 22.24 or 24, a MongoDB database (Atlas has a free tier) and a Supabase project.

```bash
npm install
cp .env.example .env      # .env.example explains every setting
npm run dev               # http://localhost:3000, restarts on changes
```

**MongoDB**: create a database user, allow your IP address, and set `MONGODB_URI`.

**Supabase**:
1. Storage > New bucket, named `ctpat-pdfs`. Keep it **private**. The PDFs hold names and
   signatures; in a public bucket, anyone with a link could open them without signing in.
2. From Settings > API copy the project URL (`SUPABASE_URL`) and the **service role** key
   (`SUPABASE_SERVICE_ROLE_KEY`). That key has full access to the project: only ever put it in
   `.env` or the host's settings, never in the app, git or chat.
3. Set up sign-in with [this guide](../e2e/SUPABASE_AUTH_SETUP.md).

In development the server also runs without MongoDB (saving and listing inspections then fail) and
without Supabase Storage settings (PDFs go to `./.local-storage`).

## Deploy (Render)

Connect the repository with `ctpat-backend` as the root directory, build command `npm install`,
start command `npm start`, health check path `/health`. A [Dockerfile](Dockerfile) is there for
other hosts. Set `NODE_VERSION` to a current 24 release; without it Render picks the newest version that
`engines` in `package.json` allows, so keep an upper limit there. Set the variables from `.env.example`, with `NODE_ENV=production`. The server then
refuses to start without `MONGODB_URI`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`SUPABASE_STORAGE_BUCKET` and `CORS_ORIGIN`, which must list your website(s), not `*`.

## Endpoints

Everything under `/api` except `/api/status` needs `Authorization: Bearer <Supabase access token>`.

| Method and path | What it does |
| --- | --- |
| `GET /health`, `GET /api/status` | Whether the server is up |
| `POST /api/inspections` | Checks and saves an inspection. An `Idempotency-Key` header makes retries safe |
| `POST /api/inspections/preview` | Returns the PDF of an unfinished inspection, saves nothing |
| `GET /api/inspections?page=&limit=&formId=` | The user's inspections, newest first |
| `GET /api/inspections/stats/summary` | `{ total, thisMonth, thisWeek }` |
| `GET /api/inspections/:id` | One inspection, without signature images |
| `GET /api/inspections/:id/pdf` | Its PDF (`?download=true` to save it) |
| `POST /api/inspections/:id/send-email` | Emails the PDF to `recipientEmail` (not used by the app) |
| `DELETE /api/inspections/:id` | Deletes the inspection and its PDF |
| `POST /api/account/password-changed` | Emails the user and `ADMIN_NOTIFY_EMAIL` |
| `/api/mail/*`, `GET /mail/:provider/callback` | Connecting a user's own mailbox (off by default, not used by the app) |

Answers are `{ "success": true, "data": ... }` (PDFs are sent as files) or
`{ "success": false, "error": { "message": "...", "statusCode": 400 } }`.

## Forms

Each form is one file in `src/forms/definitions`, which drives the checks, the PDF and the app. The
blank PDFs are in `assets/forms`. After a change:

```bash
npm run forms:preview     # writes sample PDFs to preview-output/
npm run forms:export      # updates the copy the app uses
npm test
```

## Email (Gmail API)

The app emails reports from the inspector's own mail app, so today the server only sends the
"your password was changed" notices. Sending reports (`POST /api/inspections/:id/send-email`)
still works, but the app does not use it.

Render's free plan blocks outbound SMTP ports (25, 465, 587), so `smtp`, `gmail` and
`sendgrid` hang and never send there. `EMAIL_PROVIDER=gmail-api` sends through Gmail over
HTTPS instead, as the Gmail account you choose.

1. Use a Gmail account dedicated to the app, not a personal one.
2. Google Cloud Console: create a project, enable the **Gmail API**, configure the OAuth
   consent screen (External), then create an OAuth client ID of type **Desktop app**.
3. Set the consent screen's publishing status to **In production**. In "Testing", the refresh
   token stops working after 7 days. Google warns that the app is unverified when you sign in;
   continue, this is your own account.
4. On your own computer, with the client ID and secret in the environment (or `.env`):
   `npm run gmail:auth`. Open the printed link, sign in with the app's Gmail account, and copy
   the refresh token the terminal prints. It only grants permission to send mail.
5. In Render > Environment set `EMAIL_PROVIDER=gmail-api`, `GMAIL_USER`, `GMAIL_CLIENT_ID`,
   `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, and preferably `EMAIL_ALLOWED_DOMAINS`.
   Redeploy; the log should show `📧 Email: gmail-api as ...`.

Who the email is from: every report is sent by the app's Gmail account, shown as
`<inspector name> via CTPAT Inspections`. Reply-To is the signed-in user's email (Gmail, Outlook or
any other provider), so replies reach the inspector, and the inspector gets a copy (Cc). Set
`EMAIL_CC_SENDER=false` to stop the copies. The address comes from the sign-in token, never from
the request.

Security:
- The refresh token and client secret belong only in the host's environment settings - never
  in git, the mobile app, or chat. Anyone holding them can send mail as that account.
- Signup is open, so set `EMAIL_ALLOWED_DOMAINS` to the companies you send reports to.
  `EMAIL_DAILY_LIMIT` (default 200) caps emails for the whole server per 24 hours, under
  Gmail's ~500/day.
- If the token may have leaked, or the Gmail password changed: remove the app under Google
  Account > Security > Third-party access, run `npm run gmail:auth` again and update Render.

## Send reports from the user's own email (optional)

The app no longer has a screen for this, so leave it off unless you bring one back. With it on,
users connect their Gmail or Outlook once through `/api/mail`. Their reports then come from their
own address and appear in their Sent folder. Users who don't connect, or whose provider can't be connected (Yahoo, iCloud, company mail servers), keep sending from the
app's account with their name shown and replies going to them. It is off until switched on, and
each provider can be switched on separately.

How it stays safe:
- The connected mailbox must be the same address the user signs in with; any other is refused
  and nothing is stored.
- The app may only send mail (Gmail `gmail.send`, Microsoft `Mail.Send`), never read it.
- Permissions are stored encrypted with `MAIL_TOKEN_KEY` and tied to the user; a copy of the
  database alone reveals nothing. The key lives only in Render's environment.
- If a user's permission stops working, that report is sent from the app's account and the app
  asks them to reconnect. If it is unclear whether the user's mailbox sent it (a timeout), the
  app retries later instead, so nobody gets the report twice.

**Shared settings** (Render → Environment):
- `MAIL_TOKEN_KEY`: run `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
  and paste the output. Changing it later disconnects everyone.
- `PUBLIC_BASE_URL`: this service's address, e.g. `https://your-service.onrender.com`.

**Google** (same Cloud project as the app's Gmail account):
1. Google Auth Platform → Clients → Create client → **Web application**. Authorized redirect URI:
   `<PUBLIC_BASE_URL>/mail/google/callback`.
2. Data Access → Add scope `https://www.googleapis.com/auth/gmail.send`. Keep the app **In production**.
3. Set `MAIL_CONNECT_GOOGLE=true`, `GOOGLE_CONNECT_CLIENT_ID`, `GOOGLE_CONNECT_CLIENT_SECRET`.

Up to 100 users can connect without Google verifying the app; they see a "Google hasn't verified
this app" warning (Advanced → Go to CTPAT Inspections). Beyond 100, Google's verification needs a
homepage and privacy policy on a domain you own. Google Workspace admins can block unverified apps.

**Microsoft**:
1. portal.azure.com → Microsoft Entra ID → App registrations → New registration. Supported account
   types: **any organizational directory and personal Microsoft accounts**. Redirect URI (Web):
   `<PUBLIC_BASE_URL>/mail/microsoft/callback`.
2. API permissions → Microsoft Graph → Delegated: `Mail.Send`, `User.Read`, `offline_access`.
3. Certificates & secrets → New client secret. Note when it expires (at most 24 months) and
   replace it before then, or Outlook connections stop working.
4. Set `MAIL_CONNECT_MICROSOFT=true`, `MICROSOFT_CLIENT_ID` (Application ID),
   `MICROSOFT_CLIENT_SECRET` (the secret's Value).

Personal Outlook.com/Hotmail users can connect right away. Many company (Microsoft 365)
organisations only allow apps from a verified publisher or need their IT admin to approve; those
users are told so and keep sending from the app's account.

The deploy log shows `📬 Users can connect: google, microsoft`, or a warning naming a missing setting.

## If something does not work

- **MongoDB connection error**: check the allowed IP addresses in Atlas, and the user and password in `MONGODB_URI`.
- **PDF cannot be stored**: check the bucket name and that the key is the service role key, not the anon key.
- **Website blocked by CORS**: the server log names the refused address; add it to `CORS_ORIGIN`.
- **Every request answers 401**: `SUPABASE_URL` must be the same project the app signs in with.
