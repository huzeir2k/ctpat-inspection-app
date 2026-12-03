# CTPAT Inspection Backend API

Express.js backend server for the CTPAT Inspection and Signoff mobile app.

## Features

- **REST API** for inspection CRUD operations
- **MongoDB** for data persistence
- **Supabase Storage** for PDF file management
- **Input validation** with Joi schema validation
- **Error handling** with custom error middleware
- **CORS** configured for React Native mobile app

## Tech Stack

- **Runtime:** Node.js 18+
- **Framework:** Express.js 4.18
- **Database:** MongoDB (Atlas free tier)
- **File Storage:** Supabase Storage
- **Validation:** Joi
- **Security:** Helmet, CORS

## Prerequisites

1. **Node.js 18+** - [Download](https://nodejs.org/)
2. **MongoDB Atlas Account** - [Create Free Cluster](https://www.mongodb.com/cloud/atlas)
3. **Supabase Project** - [Create Free Project](https://supabase.com/)
4. **Git** - For cloning/version control

## Setup Instructions

### 1. Clone and Install Dependencies

```bash
# Navigate to backend folder
cd ctpat-backend

# Install dependencies
npm install
```

### 2. Configure Environment Variables

```bash
# Copy example env file
cp .env.example .env

# Edit .env with your credentials
nano .env  # or use your favorite editor
```

**Required `.env` variables:**

```env
# Server
PORT=3000
NODE_ENV=development

# MongoDB Atlas
MONGODB_URI=mongodb+srv://YOUR_USERNAME:YOUR_PASSWORD@your-cluster.mongodb.net/ctpat-inspections?retryWrites=true&w=majority

# Supabase
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_STORAGE_BUCKET=ctpat-pdfs

# CORS
CORS_ORIGIN=*
```

### 3. Set Up MongoDB Atlas

1. Go to [MongoDB Atlas](https://www.mongodb.com/cloud/atlas)
2. Create a free M0 cluster
3. Create a database user with username/password
4. Whitelist your IP (or use 0.0.0.0 for development)
5. Copy connection string from MongoDB Atlas (format: `mongodb+srv://YOUR_USERNAME:YOUR_PASSWORD@your-cluster.mongodb.net/database?retryWrites=true&w=majority`)
6. Paste in `.env` as `MONGODB_URI`

### 4. Set Up Supabase

1. Go to [Supabase](https://supabase.com/)
2. Create a new project (free tier)
3. Go to **Storage** → Create a new bucket named `ctpat-pdfs`
4. Set bucket to **Public** for file sharing
5. Copy project URL and anon key from **Settings** → **API**
6. Paste in `.env` as `SUPABASE_URL` and `SUPABASE_ANON_KEY`

### 5. Set Up Email (Gmail API)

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

### 6. Send Reports From the User's Own Email (optional)

Users can connect their Gmail or Outlook once in **Settings → Send Reports From**. Their reports
then come from their own address and appear in their Sent folder. Users who don't connect, or
whose provider can't be connected (Yahoo, iCloud, company mail servers), keep sending from the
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
- `PUBLIC_BASE_URL`: this service's address, e.g. `https://ctpat-inspection-app.onrender.com`.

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

### 7. Start Development Server

```bash
# Using nodemon (watches for changes)
npm run dev

# Or production start
npm start
```

Server will run at `http://localhost:3000`

## API Endpoints

### Base URL
```
http://localhost:3000/api
```

### Health Check
```
GET /health
```

### Inspections

#### Create Inspection
```
POST /inspections
Content-Type: application/json

{
  "truckNumber": "TRUCK123",
  "trailerNumber": "TRAILER456",
  "sealNumber": "SEAL789",
  "inspectionPoints": [
    {"id": 1, "title": "Item 1", "description": "Desc", "checked": true},
    ...
  ],
  "verifiedByName": "John Doe",
  "date": "11/22/2025",
  "time": "10:30 AM",
  "printName": "Jane Smith",
  "pdfData": "base64-encoded-pdf",
  "pdfFileName": "CTPAT_10:30_22/11/2025.pdf",
  "recipientEmail": "email@example.com"
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "inspectionId": "uuid-string",
    "truckNumber": "TRUCK123",
    "trailerNumber": "TRAILER456",
    "completedAt": "2025-11-22T10:30:00.000Z",
    "pdfUrl": "https://supabase-url/...",
    "completionPercentage": 85
  }
}
```

#### List Inspections
```
GET /inspections?page=1&limit=10&status=submitted&sortBy=createdAt&sortOrder=desc
```

**Response:**
```json
{
  "success": true,
  "data": {
    "inspections": [...],
    "pagination": {
      "total": 50,
      "page": 1,
      "limit": 10,
      "pages": 5
    }
  }
}
```

#### Get Inspection
```
GET /inspections/:inspectionId
```

**Response:**
```json
{
  "success": true,
  "data": { ...inspection object... }
}
```

#### Update Inspection
```
PUT /inspections/:inspectionId
Content-Type: application/json

{ ...same as create... }
```

#### Delete Inspection
```
DELETE /inspections/:inspectionId
```

**Response:**
```json
{
  "success": true,
  "message": "Inspection inspectionId deleted successfully"
}
```

#### Get Statistics
```
GET /inspections/stats/summary
```

**Response:**
```json
{
  "success": true,
  "data": {
    "total": 42,
    "thisMonth": 12,
    "thisWeek": 3
  }
}
```

## Error Handling

All errors follow this format:

```json
{
  "success": false,
  "error": {
    "message": "Error description",
    "statusCode": 400
  }
}
```

**Common Status Codes:**
- `400` - Validation error
- `404` - Inspection not found
- `500` - Server error

## Development

### File Structure

```
ctpat-backend/
├── src/
│   ├── config/
│   │   ├── database.js      # MongoDB connection
│   │   └── supabase.js      # Supabase client
│   ├── middleware/
│   │   ├── cors.js          # CORS configuration
│   │   └── errorHandler.js  # Error handling
│   ├── models/
│   │   └── Inspection.js    # MongoDB schema
│   ├── routes/
│   │   └── inspections.js   # API endpoints
│   ├── utils/
│   │   └── validators.js    # Joi schemas
│   └── index.js             # Server entry point
├── .env.example             # Environment template
├── package.json
└── README.md
```

### Running Tests

```bash
npm test
```

Currently no tests configured. To add:
1. Install Jest: `npm install --save-dev jest`
2. Create test files in `tests/` directory
3. Update package.json scripts

## Deployment

### Option 1: Render (Recommended)

1. Push code to GitHub
2. Connect GitHub repo to Render
3. Set environment variables in Render dashboard
4. Deploy automatically on push

### Option 2: Railway

1. Install Railway CLI: `npm install -g @railway/cli`
2. Login: `railway login`
3. Create project: `railway init`
4. Set environment variables: `railway variable add`
5. Deploy: `railway up`

### Option 3: Local Testing with Ngrok

```bash
# Install ngrok
npm install -g ngrok

# In one terminal, start server
npm run dev

# In another terminal, expose to internet
ngrok http 3000

# Use the ngrok URL in your React Native app
```

## Environment Variables for Production

```env
NODE_ENV=production
PORT=3000
MONGODB_URI=...
SUPABASE_URL=...
SUPABASE_ANON_KEY=...
SUPABASE_STORAGE_BUCKET=ctpat-pdfs
CORS_ORIGIN=https://your-app-domain.com
```

## Troubleshooting

### MongoDB Connection Error
- Verify IP whitelist in MongoDB Atlas
- Check connection string in `.env`
- Ensure database user exists and password is correct

### Supabase Upload Error
- Verify bucket exists and is public
- Check Supabase credentials in `.env`
- Verify base64 PDF data is valid

### CORS Errors
- Check `CORS_ORIGIN` environment variable
- Ensure Origin header matches allowed domains

## License

MIT

## Contact

Created by Huzeir Kurpejovic for CTPAT Inspection App
