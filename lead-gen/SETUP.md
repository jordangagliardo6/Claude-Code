# HVAC Lead Gen — First-Run Setup

## What you need before starting
- Node.js 18+ installed
- An Apollo.io account with API access (free or paid)
- Access to the Google account that owns the spreadsheet

---

## Step 1 — Install dependencies

```bash
cd lead-gen
npm install
```

---

## Step 2 — Google Cloud credentials

1. Go to https://console.cloud.google.com
2. Create a new project (or use an existing one)
3. In the left menu go to **APIs & Services → Library**
4. Enable **Google Sheets API**
5. Go to **APIs & Services → Credentials**
6. Click **Create Credentials → OAuth client ID**
7. Application type: **Desktop app**
8. Download the JSON — save it as `lead-gen/credentials.json`
   (use `credentials.example.json` as a reference for the expected shape)
9. If prompted, add your Gmail address as a test user under **OAuth consent screen**

---

## Step 3 — Apollo.io API key

1. Log in to https://app.apollo.io
2. Go to **Settings → Integrations → API**
3. Copy your API key

---

## Step 4 — Create your .env file

```bash
cp .env.example .env
```

Edit `.env` and fill in:

| Variable | Value |
|---|---|
| `APOLLO_API_KEY` | Your Apollo key from Step 3 |
| `SPREADSHEET_ID` | Already set to your SW Michigan HVAC Leads sheet |
| `NOTIFICATION_EMAIL` | Email to receive error alerts |
| `SMTP_USER` | Your Gmail address |
| `SMTP_PASS` | A Gmail **App Password** (not your login password) |

**Gmail App Password:** Go to myaccount.google.com → Security → 2-Step Verification → App passwords. Generate one for "Mail" on "Other (Custom name)".

---

## Step 5 — Test connections (do this before the first scheduled run)

```bash
npm run test-connections
```

The first time you run this, it will print a Google authorization URL. Open it in your browser, approve access, and paste the code back into the terminal. A `token.json` file is saved — you won't be asked again.

Expected output:
```
  ✓  Apollo.io  — authenticated
  ✓  Google Sheets — connected to "SW Michigan HVAC Leads"

All connections OK. The scheduler is ready to run.
```

---

## Step 6 — Trigger a manual run to verify end-to-end

```bash
npm run run-now
```

Open your spreadsheet and confirm rows were added.

---

## Step 7 — Start the daily scheduler

```bash
npm start
```

Runs every morning at **7:00 AM Eastern Time**, adding up to 25 new leads each time.

To keep it running after you close the terminal, use a process manager:

```bash
npm install -g pm2
pm2 start "npm start" --name hvac-lead-gen
pm2 save
pm2 startup   # follow the printed command to auto-start on reboot
```

---

## Customizing

| What to change | Where |
|---|---|
| City list | `apollo.js` → `SW_MICHIGAN_LOCATIONS` array |
| Industries | `apollo.js` → `INDUSTRY_KEYWORDS` string |
| Max leads per run | `index.js` → `MAX_LEADS_PER_RUN` constant |
| Cron schedule | `index.js` → `cron.schedule('0 7 * * *', …)` |
| Spreadsheet columns | `sheets.js` → `appendLeads()` row array |
| Target job titles | `apollo.js` → `TARGET_TITLES` array |

---

## Troubleshooting

**"Apollo API error (HTTP 401)"** — API key is wrong or not set in `.env`

**"credentials.json not found"** — download it from Google Cloud Console (Step 2)

**"Token has been expired or revoked"** — delete `token.json` and re-run `npm run test-connections`

**No leads returned** — Apollo's free tier limits searches. Check your plan limits at app.apollo.io → Settings → Billing. Also try `npm run run-now` with a broader city list first.

**Sheet not updating** — confirm `SPREADSHEET_ID` in `.env` matches the URL of your sheet
