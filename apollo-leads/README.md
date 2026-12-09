# Apollo HVAC Lead Gen — Southwest Michigan

Runs every morning at **7am ET**, searches Apollo.io for HVAC/plumbing owner-operators
in Southwest Michigan, deduplicates against your Google Sheet, and appends up to 25 new
leads per run.

**Target sheet:** [HVAC Leads - Southwest Michigan](https://docs.google.com/spreadsheets/d/1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U/edit)

---

## First-Time Setup (5 steps)

### Step 1 — Copy .env

```bash
cp .env.example .env
```

Open `.env` and fill in your Apollo API key:

```
APOLLO_API_KEY=your_key_here
```

Get your Apollo key at **developer.apollo.io → API Keys**.
Free tier gives 50 people exports/month. Basic ($49/mo) gives 1,000/month.

---

### Step 2 — Set up Google Sheets credentials

You need a **Google Service Account** to let the script write to your sheet.

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Create a new project (or use an existing one)
3. Enable the **Google Sheets API** (search "Sheets API" → Enable)
4. Go to **IAM & Admin → Service Accounts → Create Service Account**
5. Give it any name (e.g. `hvac-lead-gen`), skip the optional role steps
6. Click the new service account → **Keys tab → Add Key → JSON**
7. Download the JSON file and save it as:
   ```
   apollo-leads/credentials/service-account.json
   ```
8. **Share the Google Sheet with the service account email**
   - Open the JSON file — find the `"client_email"` field (looks like `hvac-lead-gen@your-project.iam.gserviceaccount.com`)
   - Open your [HVAC Leads sheet](https://docs.google.com/spreadsheets/d/1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U/edit)
   - Click **Share** → paste the service account email → **Editor** role → Share

---

### Step 3 — Test both connections

```bash
node lead-gen.js --test
```

You should see:
```
✓ Apollo.io — Connected. Returned 47 contacts.
✓ Google Sheets — Connected. Sheet: "HVAC Leads - Southwest Michigan"

If both show ✓, run `node lead-gen.js` to start the scheduler.
```

If Apollo fails, check your `APOLLO_API_KEY` in `.env`.
If Sheets fails, verify the service account email has Editor access to the sheet.

---

### Step 4 — Run it

```bash
node lead-gen.js
```

This runs once immediately (adds today's leads), then stays alive and fires again
every morning at 7am ET via node-cron.

**To keep it running in the background permanently:**

```bash
# Install pm2 once
npm install -g pm2

# Start the script
pm2 start lead-gen.js --name hvac-leads

# Save so it auto-restarts on reboot
pm2 save
pm2 startup
```

**Alternative — system cron (runs the script once per day, no persistent process):**

```bash
# Edit your crontab
crontab -e

# Add this line (7am ET = 12:00 UTC, adjust for your timezone)
0 12 * * * /usr/bin/node /full/path/to/apollo-leads/lead-gen.js --once >> /tmp/hvac-leads.log 2>&1
```

If using system cron, add `--once` handling or just remove the cron.schedule block
at the bottom of `lead-gen.js` and run it as a one-shot script.

---

### Step 5 — Confirm the sheet got headers + first batch

Open your sheet:
https://docs.google.com/spreadsheets/d/1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U/edit

Row 1 should now be:
> Date Added | Business Name | Owner First Name | Owner Last Name | Phone Number | City | Website | Called | Notes

Rows 2+ are your new leads.

---

## Customizing

**Change cities:** Edit `CONFIG.targetCities` in `lead-gen.js`

**Change max leads per run:** Edit `CONFIG.maxLeadsPerRun` (default: 25)

**Change job titles:** Edit `CONFIG.jobTitles` — order matters (Apollo returns anyone matching any title, but you can sort by title client-side if needed)

**Change industries:** Edit `CONFIG.industries` — these are Apollo's industry taxonomy strings

**Add email alerts on error:** Uncomment the nodemailer block near the bottom of `runLeadGen()` and add your SMTP credentials to `.env`

---

## Sheet columns

| Column | Description |
|--------|-------------|
| Date Added | Auto-filled by script |
| Business Name | Company name from Apollo |
| Owner First Name | Contact first name |
| Owner Last Name | Contact last name |
| Phone Number | Mobile preferred, then direct line |
| City | City from Apollo org data |
| Website | Company website if available |
| Called | Leave blank — fill in manually |
| Notes | Leave blank — fill in manually |

---

## Troubleshooting

**Apollo returns 0 results**
- Check API key is correct and account is active
- Apollo free tier has 50 credits/month — check your usage at apollo.io
- Try widening the search: remove an industry or add more cities

**Google Sheets auth fails**
- Make sure the service account email has **Editor** access to the sheet
- Check that the JSON key file is at `credentials/service-account.json`
- Verify the Sheets API is enabled in your Google Cloud project

**Duplicates still appear**
- Deduplication matches on Business Name (case-insensitive)
- If the same business appears with slightly different names (e.g. "ABC HVAC" vs "ABC HVAC LLC"),
  it will be treated as a new entry — that's by design for Apollo data
