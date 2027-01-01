# CTPAT Inspection App

[![CI](https://github.com/huzeir2k/ctpat-inspection-app/actions/workflows/ci.yml/badge.svg)](https://github.com/huzeir2k/ctpat-inspection-app/actions/workflows/ci.yml)

A mobile app for CTPAT (Customs-Trade Partnership Against Terrorism) truck and trailer
inspections. Inspectors fill in one of five inspection forms, sign it, and get the official form
as a PDF, which they can email from their own mail app. Inspections submitted without signal wait
on the phone and are sent when it returns.

**Live API:** [ctpat-inspection-app.onrender.com/health](https://ctpat-inspection-app.onrender.com/health).
Render deploys `main` only after CI passes.

## Parts

| Folder | What it is |
| --- | --- |
| [ctpat-inspection](ctpat-inspection/README.md) | The app: Expo, React Native, TypeScript |
| [ctpat-backend](ctpat-backend/README.md) | The API: Express, MongoDB, Supabase Storage. Checks each inspection and makes the PDF |
| `e2e` | Browser tests that run the real app against the real API, with in-memory storage |

Accounts are handled by Supabase Auth; see [its setup guide](e2e/SUPABASE_AUTH_SETUP.md).

## Run it locally

You need Node.js 22.24 or 24.

```bash
cd ctpat-backend
npm install
cp .env.example .env         # then fill it in, see ctpat-backend/README.md
npm run dev                  # http://localhost:3000

cd ../ctpat-inspection       # in a second terminal
npm install
npm start                    # needs .env.local, see ctpat-inspection/README.md
```

## Test it

```bash
cd ctpat-backend && npm test
cd ctpat-inspection && npx tsc --noEmit && npm run lint
cd e2e && npm install && npm run build-web && npm test
```

The backend's PDF tests and the browser tests need `pdftotext` (package `poppler-utils`). The browser
tests use the Chrome at `CHROME_PATH`, or the one Playwright installed. They never touch your real
database, storage or `.env` files.

GitHub Actions runs all three on every push and pull request ([workflow](.github/workflows/ci.yml)),
and `main` only accepts changes that pass.

## License

MIT. Created by Huzeir Kurpejovic.
