# HVAC Lead Gen — First-Time Setup

## What you'll need
- An Apollo.io account with API access (Basic plan or higher)
- A Google Cloud project (free tier is fine)
- Node.js 18+ installed on the machine that will run the scheduler

---

## Step 1 — Get your Apollo.io API Key

1. Log in to [Apollo.io](https://app.apollo.io)
2. Go to **Settings → Integrations → API**
3. Copy your API key
4. Paste it into your `.env` file as `APOLLO_API_KEY=...`

> **Note:** Apollo's free plan limits people search results. For phone numbers,
> you typically need the Basic plan ($49/mo) or higher.

---

## Step 2 — Set up Google Cloud credentials

The script uses a **Service Account** to write to Google Sheets without
needing a browser login flow. This is a one-time setup.

### 2a. Create a Google Cloud project

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Click **New Project** (top-left), name it `lead-gen` or anything you like
3. Select the new project

### 2b. Enable the Google Sheets API

1. In the console, go to **APIs & Services → Enable APIs**
2. Search for **Google Sheets API** and click **Enable**

### 2c. Create a Service Account

1. Go to **APIs & Services → Credentials**
2. Click **+ Create Credentials → Service Account**
3. Name it `lead-gen`, click **Create and Continue**, then **Done**
4. Click the new service account to open it
5. Go to the **Keys** tab → **Add Key → Create New Key → JSON**
6. Download the JSON file — this is your `credentials.json`
7. Move it into this project folder: `lead-gen/credentials.json`

> Keep `credentials.json` private — never commit it to git.

### 2d. Share the spreadsheet with the service account

1. Open the [Google Spreadsheet](https://docs.google.com/spreadsheets/d/1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U)
2. Click **Share** (top right)
3. Paste the service account email (looks like `lead-gen@your-project.iam.gserviceaccount.com`)
4. Set permission to **Editor**
5. Click **Send**

---

## Step 3 — Configure your .env file

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
# Then open .env in a text editor and fill in each value
```

Required:
```
APOLLO_API_KEY=your_key_here
SPREADSHEET_ID=1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U
GOOGLE_CREDENTIALS_PATH=./credentials.json
```

Optional (for email alerts on errors):
```
NOTIFICATION_EMAIL=you@email.com
SMTP_USER=you@gmail.com
SMTP_PASS=your_gmail_app_password   # Use an App Password, not your real password
```

To create a Gmail App Password:
1. Enable 2-Step Verification on your Google Account
2. Go to [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords)
3. Generate a password for "Mail" and paste it into `SMTP_PASS`

---

## Step 4 — Install dependencies

```bash
cd lead-gen
npm install
```

---

## Step 5 — Test your connections

Run this before the first scheduled run to confirm everything is wired up:

```bash
npm run test-connection
```

Expected output:
```
1. Apollo.io API key ... OK  (1,234 total results available)
2. Google Sheets access ... OK  ("HVAC Leads - Southwest Michigan")
3. Header row check ....... OK

All connections OK. Run "npm run run-now" to pull your first batch of leads.
```

---

## Step 6 — Pull your first batch of leads

```bash
npm run run-now
```

This triggers one immediate run (up to 25 leads) and appends them to the spreadsheet.
Open the sheet to verify the results before starting the scheduler.

---

## Step 7 — Start the daily scheduler

```bash
npm start
```

The process runs in the foreground. To keep it running 24/7, use a process
manager like **PM2**:

```bash
npm install -g pm2
pm2 start lead-gen.js --name lead-gen
pm2 save          # auto-restart on reboot
pm2 logs lead-gen # watch live logs
```

The scheduler fires at **7:00 AM Eastern** every day and pulls up to 25 new leads.

---

## Customization

All settings live at the top of `lead-gen.js` in the `CONFIG` block:

| Setting | What it controls |
|---------|-----------------|
| `apollo.cities` | Which cities to search in Apollo |
| `apollo.maxLeadsPerRun` | Max leads pulled per day (default: 25) |
| `apollo.jobTitles` | Decision-maker titles to target |
| `apollo.industries` | Industry keyword filters |
| `sheets.sheetName` | Tab name in the spreadsheet |
| `sheets.headers` | Column order in the sheet |
| `cronSchedule` | When the job runs (cron syntax) |
| `cronTimezone` | Timezone for the schedule |

---

## Your Spreadsheet

[Open HVAC Leads - Southwest Michigan](https://docs.google.com/spreadsheets/d/1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U)
