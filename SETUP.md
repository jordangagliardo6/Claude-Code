# HVAC Lead Generation — First-Time Setup

This guide walks you through getting the Apollo.io → Google Sheets workflow running
for the first time. Estimated setup time: 15–20 minutes.

---

## What You Need

| Requirement | Notes |
|---|---|
| Node.js ≥ 18 | https://nodejs.org |
| Apollo.io account | Free tier: 50 credits/month; Basic ($49/mo): 1,000/month |
| Google account | For Sheets + Cloud Console |

---

## Step 1 — Get Your Apollo.io API Key

1. Log in at [app.apollo.io](https://app.apollo.io)
2. Go to **Settings → Integrations → API**
3. Copy your API key

> **Free plan limitation:** Apollo's free tier gives 50 people-export credits/month.
> At 25 leads/day × 7 days = 175 leads/week — you'll want the Basic plan ($49/mo)
> for daily runs. You can verify the connection on free tier first.

---

## Step 2 — Set Up Google Sheets

### 2a. Create the Spreadsheet

1. Go to [sheets.google.com](https://sheets.google.com) and create a new spreadsheet
2. Name the first tab **Leads** (lowercase matters for the config — or edit `config.js`)
3. The workflow writes these column headers automatically on first run:

   | A | B | C | D | E | F | G | H | I |
   |---|---|---|---|---|---|---|---|---|
   | Date Added | Business Name | Owner First Name | Owner Last Name | Phone Number | City | Website | Called | Notes |

4. Copy the **Spreadsheet ID** from the URL:
   `https://docs.google.com/spreadsheets/d/`**`THIS_IS_YOUR_ID`**`/edit`

### 2b. Create a Google Service Account

A service account is a bot credential that lets the script write to your sheet
without an interactive login — perfect for automated runs.

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Create a new project (or select an existing one)
3. Enable the **Google Sheets API**:
   - Search "Google Sheets API" in the top bar → Enable
4. Go to **IAM & Admin → Service Accounts → Create Service Account**
   - Name: `leadgen-bot` (or anything you like)
   - Skip role and user access steps — click Done
5. Click the service account → **Keys** tab → **Add Key → Create New Key → JSON**
6. Download the JSON file — save it as `google-credentials.json` in this project folder

### 2c. Share Your Spreadsheet with the Service Account

1. Open `google-credentials.json` and find the `client_email` field
   (looks like `leadgen-bot@your-project.iam.gserviceaccount.com`)
2. Open your Google Sheet → Share (top right)
3. Paste that email address → set role to **Editor** → Share

---

## Step 3 — Configure Your Environment

```bash
# In this project folder:
cp .env.example .env
```

Edit `.env` and fill in:

```
APOLLO_API_KEY=your_key_here
GOOGLE_SHEET_ID=your_sheet_id_here
ALERT_EMAIL=jgagliardo98@gmail.com    # your email for error alerts
SMTP_USER=your_gmail@gmail.com
SMTP_PASS=your_gmail_app_password     # see note below
```

**Gmail App Password:** Gmail blocks plain password logins for apps.
Generate one at: https://support.google.com/accounts/answer/185833
(Account → Security → 2-Step Verification → App passwords)

---

## Step 4 — Install Dependencies

```bash
npm install
```

---

## Step 5 — Run the Verification Check

```bash
node src/verify.js
```

This confirms:
- Your Apollo API key is valid
- Your Google credentials file is found
- The spreadsheet is accessible
- The Leads tab exists

All checks green? You're ready.

---

## Step 6 — Test Run (Pull Leads Right Now)

```bash
node src/workflow.js
```

This runs one full cycle immediately:
- Fetches up to 25 HVAC contacts from Apollo
- Checks for duplicates
- Appends new leads to your sheet

Check your Google Sheet — new rows should appear within 10–15 seconds.

---

## Step 7 — Start the Scheduler

```bash
npm start
```

The scheduler runs in the foreground and fires every day at **7:00 AM Eastern**.
Leave the terminal open (or run it as a background service — see below).

**To keep it running 24/7** on a Mac or Linux machine:

```bash
# Using pm2 (recommended):
npm install -g pm2
pm2 start src/index.js --name leadgen
pm2 save
pm2 startup   # follow the printed instructions to auto-start on reboot
```

---

## Customizing the Search

All search parameters live in `src/config.js`:

| Setting | What It Does |
|---|---|
| `targetLocations` | City list — add/remove SW Michigan cities |
| `industryKeywords` | HVAC, plumbing, etc. — add/remove industries |
| `jobTitles` | Owner, President, Founder — priority order |
| `maxLeadsPerRun` | Overridden by `MAX_LEADS_PER_RUN` env var |
| `sheetTabName` | Name of the spreadsheet tab |
| `sheetColumns` | Column headers — change order here AND in your sheet |

Changes take effect on the next run — no restart needed for the scheduler.

---

## Troubleshooting

**Apollo returns 0 results**
- Check your Apollo plan has remaining credits
- Verify the API key in `.env` matches what's in Apollo's settings
- Try running the test query in Apollo's web UI with the same filters

**Google Sheets 403 / PERMISSION_DENIED**
- Make sure you shared the spreadsheet with the service account email (Editor access)
- Confirm the Sheets API is enabled in your Google Cloud project

**Email alerts not arriving**
- Verify `SMTP_USER`, `SMTP_PASS`, and `ALERT_EMAIL` are set in `.env`
- Use an App Password, not your regular Gmail password
- Check spam folder

**"Tab not found" in verify.js**
- Your first sheet tab must be named `Leads` exactly
- Or change `sheetTabName` in `src/config.js` to match your tab name
