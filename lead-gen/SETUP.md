# HVAC Lead Gen — Setup Guide

Pulls up to 25 HVAC / plumbing owner contacts per day from Apollo.io and
appends new ones to your Google Sheet.

**Your spreadsheet:** https://docs.google.com/spreadsheets/d/1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U/edit

---

## Prerequisites

- Node.js 18+ installed (`node -v` to check)
- An Apollo.io account with API access ([developer.apollo.io](https://developer.apollo.io))
- Google account with the spreadsheet in Drive (you already have this)

---

## Step 1 — Install dependencies

```bash
cd lead-gen
npm install
```

---

## Step 2 — Set up Apollo.io API key

1. Go to [developer.apollo.io](https://developer.apollo.io) → **API Keys**
2. Create a new key (or copy the existing one)
3. Copy it — you'll paste it into `.env` in Step 4

**Apollo plan notes:**
- Free tier: 50 enrichments/month — enough for ~2 runs
- Basic ($49/mo): 1,000/month — enough for 40 runs
- Professional ($99/mo): 5,000/month — unlimited for this use case

---

## Step 3 — Set up Google Sheets access (service account)

This is a one-time setup that lets the script write to your sheet without
needing you to be logged in.

### 3a. Create a Google Cloud project

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Click **New Project** → name it `hvac-lead-gen` → Create
3. Select the project once created

### 3b. Enable the Sheets API

1. In the left menu: **APIs & Services → Library**
2. Search **Google Sheets API** → click it → **Enable**

### 3c. Create a service account

1. **APIs & Services → Credentials → Create Credentials → Service Account**
2. Name: `hvac-lead-gen` → click **Done** (skip optional steps)
3. Click the service account you just created
4. **Keys** tab → **Add Key → Create new key → JSON** → Download
5. Move the downloaded JSON file to `lead-gen/credentials/service-account.json`

### 3d. Share the spreadsheet with the service account

1. Open the downloaded JSON — find the `client_email` field (looks like
   `hvac-lead-gen@your-project.iam.gserviceaccount.com`)
2. Open your spreadsheet in Google Drive
3. Click **Share** → paste the `client_email` → give **Editor** access → Send

---

## Step 4 — Create your .env file

```bash
cp .env.example .env
```

Open `.env` and fill in:

| Variable | Value |
|---|---|
| `APOLLO_API_KEY` | Your Apollo API key from Step 2 |
| `GOOGLE_SPREADSHEET_ID` | Already pre-filled: `1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U` |
| `GOOGLE_CREDENTIALS_PATH` | `./credentials/service-account.json` (default) |
| `EMAIL_TO` | Your email for error alerts (pre-filled: `jgagliardo98@gmail.com`) |
| `SMTP_USER` | Your Gmail address |
| `SMTP_PASS` | A Gmail **App Password** (see below) |

### Getting a Gmail App Password

1. Google Account → **Security** → **2-Step Verification** (must be enabled)
2. Scroll down → **App Passwords**
3. Select app: **Mail** → Select device: **Other** → type `lead-gen` → **Generate**
4. Copy the 16-character password → paste as `SMTP_PASS`

---

## Step 5 — Test the connections

```bash
node index.js --test
```

You should see:

```
1/2  Apollo.io API...
     ✓ Connected — 18 leads returned
     Sample: Smith HVAC | John Smith | (269) 555-0123 | Kalamazoo

2/2  Google Sheets...
     ✓ Connected — sheet is reachable
```

If either shows ✗, check the error message and revisit the relevant step above.

---

## Step 6 — Start the scheduler

```bash
node index.js
```

The script runs in the foreground. Keep the terminal open, or use a process
manager to keep it running in the background:

```bash
# Using PM2 (recommended for always-on)
npm install -g pm2
pm2 start index.js --name hvac-lead-gen
pm2 save
pm2 startup  # follow the printed command to auto-start on reboot
```

The first automatic run will fire at **7:00 AM Eastern Time** tomorrow.

### Run immediately (one-time)

```bash
node index.js --now
```

---

## Customizing

### Change target cities

Edit `config.js` → `apollo.cities` array:

```js
cities: ['Grand Rapids', 'Battle Creek', 'Lansing'],
```

> Note: Apollo filters by state (Michigan) + industry. City names in this
> array are stored to the sheet in the City column; the actual geographic
> filter is `organization_locations: ['Michigan, United States']`.
> To tighten geography, change `apollo.location` to a specific metro.

### Change max leads per run

Edit `config.js` → `apollo.maxLeadsPerRun` (default: 25).

### Change the schedule

Edit `.env` → `CRON_EXPRESSION`. Format: `minute hour * * *`.
Examples: `0 6 * * *` = 6 AM ET, `0 8 * * 1-5` = 8 AM ET weekdays only.

### Add more industries

Edit `config.js` → `apollo.industries` array (use lowercase Apollo industry names).

---

## Spreadsheet columns

| Column | Description |
|---|---|
| A — Date Added | Date the row was written |
| B — Business Name | Company name from Apollo |
| C — Owner First Name | Contact's first name |
| D — Owner Last Name | Contact's last name |
| E — Phone Number | Best available phone (mobile preferred) |
| F — City | City from Apollo |
| G — Website | Company website if available |
| H — Called | **Leave blank / fill in yourself** |
| I — Notes | **Leave blank / fill in yourself** |

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `APOLLO_API_KEY is not set` | Check `.env` file exists and has the key |
| `Google credentials file not found` | Put `service-account.json` in `credentials/` |
| `The caller does not have permission` | Re-share the sheet with the service account email |
| `Apollo returned 0 leads` | Check Apollo account credits; try `--test` to see raw count |
| Email alerts not sending | Verify `SMTP_USER`, `SMTP_PASS` (App Password, not regular password) |
