/**
 * Apollo.io HVAC Lead Generator — Southwest Michigan
 *
 * Searches Apollo.io for HVAC/plumbing owner-operators, checks the Google Sheet
 * for duplicates, then appends up to 25 new leads per run.
 *
 * Usage:
 *   node lead-gen.js          — run once now + start the 7am ET daily scheduler
 *   node lead-gen.js --test   — test Apollo + Google Sheets connections only
 */

require('dotenv').config();
const axios = require('axios');
const { google } = require('googleapis');
const cron = require('node-cron');
const path = require('path');
const fs = require('fs');

// ============================================================
// CONFIGURATION — edit these to customize the workflow
// ============================================================
const CONFIG = {
  // Add or remove cities as needed
  targetCities: [
    'St. Joseph',
    'Benton Harbor',
    'Kalamazoo',
    'Holland',
    'Grand Haven',
    'Muskegon',
    'South Haven',
  ],

  // Apollo industry strings (must match Apollo's industry taxonomy)
  industries: [
    'HVAC & Refrigeration Equipment',
    'Plumbing',
    'Mechanical or Industrial Engineering',
    'Construction',
  ],

  // Job titles in priority order — Apollo returns anyone matching any of these
  jobTitles: ['Owner', 'President', 'Founder', 'Co-Founder', 'General Manager'],

  // Company size filter: 1–25 employees (owner-operated small businesses)
  employeeRange: '1,25',

  // Maximum new leads to add per run
  maxLeadsPerRun: 25,

  // Target Google Sheet (ID is from the sheet URL)
  spreadsheetId: '1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U',
  sheetName: 'Sheet1',

  // 7:00am Eastern Time daily (node-cron uses local TZ; we pass timezone below)
  cronSchedule: '0 7 * * *',
};

// Column order in the spreadsheet — change order here if you rearrange columns
const HEADERS = [
  'Date Added',
  'Business Name',
  'Owner First Name',
  'Owner Last Name',
  'Phone Number',
  'City',
  'Website',
  'Called',
  'Notes',
];

// ============================================================
// GOOGLE SHEETS AUTH
// Supports service account (recommended for automation) or
// Application Default Credentials via GOOGLE_APPLICATION_CREDENTIALS env var.
// ============================================================
function getGoogleAuth() {
  const serviceAccountPath = path.join(__dirname, 'credentials', 'service-account.json');

  if (fs.existsSync(serviceAccountPath)) {
    return new google.auth.GoogleAuth({
      keyFile: serviceAccountPath,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return new google.auth.GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
  }

  throw new Error(
    'No Google credentials found.\n' +
    '  Option A: Place your service account JSON at credentials/service-account.json\n' +
    '  Option B: Set GOOGLE_APPLICATION_CREDENTIALS=/path/to/credentials.json in .env\n' +
    '  See README.md for full setup instructions.'
  );
}

// ============================================================
// ENSURE HEADERS — writes column headers on the first run
// ============================================================
async function ensureHeaders(sheets) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: CONFIG.spreadsheetId,
    range: `${CONFIG.sheetName}!A1`,
  });

  const hasHeaders = res.data.values?.[0]?.[0] === 'Date Added';
  if (!hasHeaders) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: CONFIG.spreadsheetId,
      range: `${CONFIG.sheetName}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: [HEADERS] },
    });
    console.log('[Sheets] Headers written to row 1.');
  }
}

// ============================================================
// LOAD EXISTING BUSINESS NAMES for deduplication
// ============================================================
async function getExistingNames(sheets) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: CONFIG.spreadsheetId,
    range: `${CONFIG.sheetName}!B:B`, // Column B = Business Name
  });

  const rows = res.data.values || [];
  // Skip the header row; normalize to lowercase for comparison
  return new Set(
    rows.slice(1)
      .map(r => r[0]?.trim().toLowerCase())
      .filter(Boolean)
  );
}

// ============================================================
// APOLLO.IO SEARCH
// ============================================================
async function fetchApolloLeads() {
  if (!process.env.APOLLO_API_KEY) {
    throw new Error('APOLLO_API_KEY is not set. Add it to your .env file.');
  }

  // Build a location array: "St. Joseph, Michigan, United States", etc.
  const locationList = CONFIG.targetCities.map(
    city => `${city}, Michigan, United States`
  );

  const payload = {
    api_key: process.env.APOLLO_API_KEY,
    page: 1,
    per_page: 100, // Fetch more than we need; dedup reduces the final count
    person_titles: CONFIG.jobTitles,
    organization_locations: locationList,
    organization_num_employees_ranges: [CONFIG.employeeRange],
    organization_industries: CONFIG.industries,
  };

  const res = await axios.post(
    'https://api.apollo.io/v1/mixed_people/search',
    payload,
    {
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      timeout: 30_000,
    }
  );

  return res.data.people || [];
}

// ============================================================
// PICK THE BEST PHONE NUMBER
// Priority: mobile > direct work line > first available number
// Skips contacts with no phone at all.
// ============================================================
function extractPhone(person) {
  if (person.mobile_phone) return person.mobile_phone;

  const nums = person.phone_numbers || [];
  if (!nums.length) return null;

  // Prefer a direct line over the company main line
  const direct = nums.find(n => ['work_direct', 'direct'].includes(n.type));
  if (direct) return direct.sanitized_number || direct.raw_number;

  return nums[0].sanitized_number || nums[0].raw_number || null;
}

// ============================================================
// MAP APOLLO PERSON → SHEET ROW
// Returns null if the contact should be skipped (no phone, wrong city).
// ============================================================
function toSheetRow(person, today) {
  const phone = extractPhone(person);
  if (!phone) return null; // Skip contacts with no phone

  const city = (person.organization?.city || person.city || '').trim();

  // Double-check the city is in our target list
  // (Apollo location matching isn't always exact)
  const inTargetArea = CONFIG.targetCities.some(
    t => city.toLowerCase().includes(t.toLowerCase())
  );
  if (!inTargetArea) return null;

  return [
    today,                                   // Date Added
    person.organization?.name?.trim() || '', // Business Name
    person.first_name?.trim() || '',         // Owner First Name
    person.last_name?.trim() || '',          // Owner Last Name
    phone,                                   // Phone Number
    city,                                    // City
    person.organization?.website_url || '',  // Website
    '',                                      // Called (blank — user fills this)
    '',                                      // Notes  (blank — user fills this)
  ];
}

// ============================================================
// APPEND NEW ROWS TO THE SHEET
// ============================================================
async function appendRows(sheets, rows) {
  if (!rows.length) return;

  await sheets.spreadsheets.values.append({
    spreadsheetId: CONFIG.spreadsheetId,
    range: `${CONFIG.sheetName}!A:I`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: rows },
  });
}

// ============================================================
// ERROR NOTIFICATION
// Logs to console. To add email alerts, fill in the
// nodemailer block below with your SMTP credentials.
// ============================================================
function notifyError(message) {
  const timestamp = new Date().toISOString();
  console.error(`\n[LEAD GEN ERROR] ${timestamp}`);
  console.error(message);
  console.error('--------------------------------------------------\n');

  // ---- OPTIONAL: Email alert via nodemailer ----
  // Uncomment and install nodemailer (npm install nodemailer) to enable.
  //
  // const nodemailer = require('nodemailer');
  // const transporter = nodemailer.createTransport({
  //   service: 'gmail',
  //   auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  // });
  // transporter.sendMail({
  //   from: process.env.SMTP_USER,
  //   to: process.env.NOTIFICATION_EMAIL || 'jgagliardo98@gmail.com',
  //   subject: 'Apollo Lead Gen — Error',
  //   text: `${timestamp}\n\n${message}`,
  // }).catch(e => console.error('Failed to send email alert:', e.message));
}

// ============================================================
// MAIN RUN
// ============================================================
async function runLeadGen() {
  const start = Date.now();
  console.log(`\n[Lead Gen] Run started at ${new Date().toISOString()}`);

  try {
    // 1. Connect to Google Sheets
    const auth = getGoogleAuth();
    const sheets = google.sheets({ version: 'v4', auth });
    await ensureHeaders(sheets);

    // 2. Read existing business names for dedup
    const existing = await getExistingNames(sheets);
    console.log(`[Lead Gen] ${existing.size} businesses already in sheet.`);

    // 3. Query Apollo
    console.log('[Lead Gen] Querying Apollo.io...');
    let people;
    try {
      people = await fetchApolloLeads();
    } catch (apolloErr) {
      notifyError(
        `Apollo.io search failed.\n` +
        `Status: ${apolloErr.response?.status}\n` +
        `Message: ${apolloErr.message}\n` +
        `Body: ${JSON.stringify(apolloErr.response?.data)}`
      );
      return;
    }

    console.log(`[Lead Gen] Apollo returned ${people.length} contacts.`);

    if (!people.length) {
      notifyError(
        'Apollo returned 0 results. Possible causes:\n' +
        '  - API quota exhausted\n' +
        '  - No matching contacts in Apollo for these cities/industries\n' +
        '  - API key invalid or expired'
      );
      return;
    }

    // 4. Build new rows (dedup + filter)
    const today = new Date().toLocaleDateString('en-US', {
      timeZone: 'America/New_York',
      month: '2-digit', day: '2-digit', year: 'numeric',
    });
    const seenThisRun = new Set();
    const newRows = [];

    for (const person of people) {
      if (newRows.length >= CONFIG.maxLeadsPerRun) break;

      const row = toSheetRow(person, today);
      if (!row) continue;

      const key = row[1].toLowerCase(); // Business Name
      if (!key) continue;
      if (existing.has(key) || seenThisRun.has(key)) continue;

      seenThisRun.add(key);
      newRows.push(row);
    }

    console.log(`[Lead Gen] ${newRows.length} new leads after deduplication.`);

    if (!newRows.length) {
      console.log('[Lead Gen] No new leads to add — all results already in sheet.');
      return;
    }

    // 5. Write to sheet
    await appendRows(sheets, newRows);
    console.log(`[Lead Gen] Done. Added ${newRows.length} leads in ${Date.now() - start}ms.`);

  } catch (err) {
    notifyError(`Unexpected error:\n${err.message}\n\n${err.stack}`);
  }
}

// ============================================================
// ENTRY POINT
// ============================================================
if (process.argv.includes('--test')) {
  // Connection test mode — does not write to the sheet
  console.log('[Test] Checking Apollo.io and Google Sheets connections...\n');

  (async () => {
    // Test Apollo
    try {
      const people = await fetchApolloLeads();
      console.log(`✓ Apollo.io — Connected. Returned ${people.length} contacts.`);
      if (people[0]) {
        const name = `${people[0].first_name} ${people[0].last_name}`.trim();
        const org = people[0].organization?.name || 'unknown org';
        console.log(`  Sample: ${name} @ ${org} (${people[0].city || 'city unknown'})`);
      }
    } catch (err) {
      console.error(`✗ Apollo.io — FAILED: ${err.message}`);
      if (err.response?.data) console.error('  Response:', JSON.stringify(err.response.data));
    }

    // Test Google Sheets
    try {
      const auth = getGoogleAuth();
      const sheets = google.sheets({ version: 'v4', auth });
      const info = await sheets.spreadsheets.get({ spreadsheetId: CONFIG.spreadsheetId });
      console.log(`\n✓ Google Sheets — Connected. Sheet: "${info.data.properties.title}"`);
    } catch (err) {
      console.error(`\n✗ Google Sheets — FAILED: ${err.message}`);
    }

    console.log('\nIf both show ✓, run `node lead-gen.js` to start the scheduler.');
  })();

} else {
  // Normal mode: run immediately, then schedule daily at 7am ET
  runLeadGen();

  cron.schedule(CONFIG.cronSchedule, () => {
    console.log('\n[Cron] 7am ET trigger fired — starting lead gen run.');
    runLeadGen();
  }, {
    scheduled: true,
    timezone: 'America/New_York',
  });

  console.log(`\nScheduler active — next run at 7am ET daily.`);
  console.log('To run in the background: pm2 start lead-gen.js --name hvac-leads\n');
}
