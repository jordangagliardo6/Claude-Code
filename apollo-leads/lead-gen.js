'use strict';
require('dotenv').config();

const axios = require('axios');
const { google } = require('googleapis');
const cron = require('node-cron');

// ─── Configuration ────────────────────────────────────────────────────────────
// Edit this block to change cities, industries, or lead volume.
const CONFIG = {
  cities: [
    'St. Joseph',
    'Benton Harbor',
    'Kalamazoo',
    'Holland',
    'Grand Haven',
    'Muskegon',
    'South Haven',
  ],

  // Apollo keyword tags for industry filtering
  industries: [
    'hvac',
    'heating and air conditioning',
    'plumbing',
    'mechanical contracting',
  ],

  // Titles searched in priority order — Apollo returns them ranked this way too
  jobTitles: ['Owner', 'President', 'Founder', 'Co-Founder', 'General Manager'],

  // Max leads added per scheduled run — keep this at 25 to stay manageable
  maxLeadsPerRun: 25,

  // Apollo employee range filter — "1,25" = 1 to 25 employees
  employeeRange: '1,25',

  state: 'Michigan',

  // Sheet tab name — change if yours isn't "Sheet1"
  sheetTab: process.env.SHEET_TAB_NAME || 'Sheet1',
};

// ─── Apollo.io ────────────────────────────────────────────────────────────────

async function searchApolloForCity(city, limit) {
  const response = await axios.post(
    'https://api.apollo.io/v1/mixed_people/search',
    {
      page: 1,
      per_page: Math.min(limit, 25),
      person_titles: CONFIG.jobTitles,
      q_organization_keyword_tags: CONFIG.industries,
      // "City, State, Country" format is what Apollo expects
      person_locations: [`${city}, ${CONFIG.state}, United States`],
      organization_num_employees_ranges: [CONFIG.employeeRange],
    },
    {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        'x-api-key': process.env.APOLLO_API_KEY,
      },
      timeout: 15000,
    }
  );

  // Apollo returns contacts under "contacts" for enriched results or "people" for search
  const raw = response.data?.contacts || response.data?.people || [];

  return raw
    .filter(c => c.phone_numbers && c.phone_numbers.length > 0)
    .map(c => ({
      businessName: (c.organization_name || c.employment_history?.[0]?.organization_name || '').trim(),
      firstName: (c.first_name || '').trim(),
      lastName: (c.last_name || '').trim(),
      phone: extractBestPhone(c.phone_numbers),
      city: c.city || city,
      website: c.organization?.website_url || c.website_url || '',
    }))
    .filter(c => c.businessName && c.phone); // drop entries missing either field
}

// Prefer mobile > direct > first available phone number
function extractBestPhone(phoneNumbers) {
  if (!phoneNumbers || phoneNumbers.length === 0) return '';

  const pick = type => phoneNumbers.find(p => p.type === type);
  const mobile = pick('mobile') || pick('direct') || phoneNumbers[0];

  return mobile.raw_number || mobile.sanitized_number || '';
}

async function fetchLeadsFromApollo() {
  const leads = [];

  for (const city of CONFIG.cities) {
    if (leads.length >= CONFIG.maxLeadsPerRun) break;

    const remaining = CONFIG.maxLeadsPerRun - leads.length;
    console.log(`  Querying Apollo → ${city}, MI (need ${remaining} more)...`);

    try {
      const found = await searchApolloForCity(city, remaining);
      console.log(`    ${found.length} contacts with phone numbers returned`);
      leads.push(...found);
    } catch (err) {
      // Log city-level errors but keep going — one bad city shouldn't abort the run
      const detail = err.response?.data?.error || err.message;
      console.error(`    Apollo error for ${city}: ${detail}`);
    }

    await sleep(1200); // stay well under Apollo's rate limit
  }

  return leads.slice(0, CONFIG.maxLeadsPerRun);
}

// ─── Google Sheets ────────────────────────────────────────────────────────────

function buildGoogleAuth() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
  if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY is not set. See .env.example for setup instructions.');

  let credentials;
  try {
    credentials = JSON.parse(raw);
  } catch {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY must be valid JSON. Copy the full contents of your service account key file.');
  }

  return new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

async function getSheetsClient() {
  const auth = buildGoogleAuth();
  return google.sheets({ version: 'v4', auth });
}

// Returns a Set of lowercase business names already in column B, for fast dedup
async function getExistingBusinessNames(sheets) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.SPREADSHEET_ID,
    range: `${CONFIG.sheetTab}!B:B`,
  });

  const rows = res.data.values || [];
  // Row 0 is the header — skip it
  return new Set(rows.slice(1).map(r => (r[0] || '').trim().toLowerCase()));
}

// Creates the header row if the sheet is completely empty
async function ensureHeaderRow(sheets) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.SPREADSHEET_ID,
    range: `${CONFIG.sheetTab}!A1:I1`,
  });

  if (!res.data.values || res.data.values[0]?.length === 0) {
    console.log('  Sheet has no headers — writing column headers now...');
    await sheets.spreadsheets.values.update({
      spreadsheetId: process.env.SPREADSHEET_ID,
      range: `${CONFIG.sheetTab}!A1:I1`,
      valueInputOption: 'RAW',
      requestBody: {
        values: [[
          'Date Added',
          'Business Name',
          'Owner First Name',
          'Owner Last Name',
          'Phone Number',
          'City',
          'Website',
          'Called',
          'Notes',
        ]],
      },
    });
  }
}

async function appendLeadsToSheet(sheets, leads) {
  const today = new Date().toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const rows = leads.map(lead => [
    today,              // A: Date Added
    lead.businessName,  // B: Business Name
    lead.firstName,     // C: Owner First Name
    lead.lastName,      // D: Owner Last Name
    lead.phone,         // E: Phone Number
    lead.city,          // F: City
    lead.website,       // G: Website
    '',                 // H: Called (intentionally blank)
    '',                 // I: Notes (intentionally blank)
  ]);

  await sheets.spreadsheets.values.append({
    spreadsheetId: process.env.SPREADSHEET_ID,
    range: `${CONFIG.sheetTab}!A:I`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: rows },
  });
}

// ─── Error Notifications ──────────────────────────────────────────────────────

async function sendErrorAlert(subject, body) {
  console.error(`\n[ERROR] ${subject}`);
  console.error(body);

  // Email alerts are optional — only sent when ALERT_EMAIL + GMAIL_APP_PASSWORD are set
  const { ALERT_EMAIL, GMAIL_FROM, GMAIL_APP_PASSWORD } = process.env;
  if (!ALERT_EMAIL || !GMAIL_APP_PASSWORD) return;

  try {
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: GMAIL_FROM || ALERT_EMAIL, pass: GMAIL_APP_PASSWORD },
    });

    await transporter.sendMail({
      from: GMAIL_FROM || ALERT_EMAIL,
      to: ALERT_EMAIL,
      subject: `[Lead Gen Alert] ${subject}`,
      text: `${body}\n\nTimestamp: ${new Date().toISOString()}`,
    });

    console.log(`  Email alert sent to ${ALERT_EMAIL}`);
  } catch (err) {
    console.error(`  Could not send email alert: ${err.message}`);
  }
}

// ─── Main Workflow ────────────────────────────────────────────────────────────

async function runLeadGeneration() {
  const startedAt = new Date().toLocaleString('en-US', { timeZone: 'America/New_York' });
  console.log(`\n${'═'.repeat(60)}`);
  console.log(`Apollo Lead Gen Run — ${startedAt}`);
  console.log('═'.repeat(60));

  try {
    // Step 1 — Pull leads from Apollo
    console.log('\n[1/4] Searching Apollo.io for HVAC leads in Southwest Michigan...');
    const rawLeads = await fetchLeadsFromApollo();

    if (rawLeads.length === 0) {
      await sendErrorAlert(
        'Apollo returned 0 results',
        'The search returned no contacts with phone numbers.\n\nThings to check:\n' +
        '• Verify APOLLO_API_KEY is valid and active\n' +
        '• Apollo free tier has limited phone credits — your account may need an upgrade\n' +
        '• Try running with --test to see the raw API response'
      );
      return;
    }

    console.log(`\n  Apollo returned ${rawLeads.length} candidates with phone numbers`);

    // Step 2 — Connect to Google Sheets
    console.log('\n[2/4] Connecting to Google Sheets...');
    const sheets = await getSheetsClient();
    await ensureHeaderRow(sheets);
    console.log('  Connected successfully');

    // Step 3 — Remove duplicates
    console.log('\n[3/4] Checking for duplicates...');
    const existing = await getExistingBusinessNames(sheets);
    const newLeads = rawLeads.filter(lead => {
      const key = lead.businessName.toLowerCase();
      return key && !existing.has(key);
    });

    console.log(`  Rows already in sheet: ${existing.size}`);
    console.log(`  New unique leads: ${newLeads.length}`);

    if (newLeads.length === 0) {
      console.log('\n  All returned businesses are already in your sheet. No rows added.');
      console.log('  Apollo may need different city/page parameters to find fresh results.');
      return;
    }

    // Step 4 — Write to sheet
    console.log(`\n[4/4] Writing ${newLeads.length} leads to Google Sheets...`);
    await appendLeadsToSheet(sheets, newLeads);

    console.log(`\n✓ Done — ${newLeads.length} new HVAC leads added.`);
    console.log(`  Spreadsheet: https://docs.google.com/spreadsheets/d/${process.env.SPREADSHEET_ID}/edit\n`);

  } catch (err) {
    await sendErrorAlert(
      'Lead generation run failed with an unhandled error',
      `Error: ${err.message}\n\nStack:\n${err.stack}`
    );
  }
}

// ─── Connection Verification ──────────────────────────────────────────────────

async function verifyConnections() {
  console.log('\n── Verifying API Connections ──\n');
  let apolloOk = false;
  let sheetsOk = false;

  // Test Apollo
  process.stdout.write('Apollo.io API key ... ');
  try {
    const res = await axios.get('https://api.apollo.io/v1/auth/health', {
      headers: { 'x-api-key': process.env.APOLLO_API_KEY },
      timeout: 10000,
    });
    if (res.status === 200) {
      console.log('✓ Connected');
      apolloOk = true;
    } else {
      console.log(`✗ Unexpected status ${res.status}`);
    }
  } catch (err) {
    // Apollo's health endpoint returns 401 for bad keys, 200 for valid
    const status = err.response?.status;
    if (status === 401 || status === 403) {
      console.log('✗ Invalid API key — check APOLLO_API_KEY in .env');
    } else {
      // 200-range errors from health check still mean the key reached Apollo
      // Try a minimal search call instead
      try {
        await axios.post('https://api.apollo.io/v1/mixed_people/search',
          { page: 1, per_page: 1, person_titles: ['Owner'] },
          { headers: { 'x-api-key': process.env.APOLLO_API_KEY }, timeout: 10000 }
        );
        console.log('✓ Connected (via search probe)');
        apolloOk = true;
      } catch (e2) {
        const s = e2.response?.status;
        if (s === 401 || s === 403) {
          console.log('✗ Invalid or expired API key');
        } else {
          console.log(`✗ ${e2.message}`);
        }
      }
    }
  }

  // Test Google Sheets
  process.stdout.write('Google Sheets        ... ');
  try {
    const sheets = await getSheetsClient();
    const res = await sheets.spreadsheets.get({
      spreadsheetId: process.env.SPREADSHEET_ID,
      fields: 'spreadsheetId,properties.title',
    });
    console.log(`✓ Connected — "${res.data.properties.title}"`);
    sheetsOk = true;
  } catch (err) {
    if (err.message.includes('GOOGLE_SERVICE_ACCOUNT_KEY')) {
      console.log(`✗ ${err.message}`);
    } else if (err.code === 403) {
      console.log('✗ Permission denied — share the spreadsheet with your service account email');
    } else if (err.code === 404) {
      console.log('✗ Spreadsheet not found — check SPREADSHEET_ID in .env');
    } else {
      console.log(`✗ ${err.message}`);
    }
  }

  console.log('\n' + '─'.repeat(40));
  if (apolloOk && sheetsOk) {
    console.log('✓ All connections verified. Ready to run.\n');
    console.log('  Start the scheduler:  npm start');
    console.log('  Run once right now:   npm test\n');
  } else {
    console.log('✗ Fix the issues above before starting the scheduler.\n');
    process.exit(1);
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function validateEnv() {
  const required = ['APOLLO_API_KEY', 'GOOGLE_SERVICE_ACCOUNT_KEY', 'SPREADSHEET_ID'];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length > 0) {
    console.error(`\nMissing required environment variables: ${missing.join(', ')}`);
    console.error('Copy .env.example to .env and fill in the values.\n');
    process.exit(1);
  }
}

// ─── Entry Point ──────────────────────────────────────────────────────────────

validateEnv();

const args = process.argv.slice(2);

if (args.includes('--verify')) {
  verifyConnections();
} else if (args.includes('--test')) {
  // Run the full workflow once immediately — no schedule
  console.log('Test mode: running one full cycle now...');
  runLeadGeneration().then(() => process.exit(0)).catch(err => {
    console.error(err);
    process.exit(1);
  });
} else {
  // Production: schedule at 7:00 AM Eastern daily and keep the process alive
  console.log('Lead generation scheduler started.');
  console.log('Scheduled: 7:00 AM Eastern Time, every day.');
  console.log('Run  node lead-gen.js --test    to trigger immediately.');
  console.log('Run  node lead-gen.js --verify  to check API connections.\n');

  cron.schedule('0 7 * * *', runLeadGeneration, {
    timezone: 'America/New_York',
    scheduled: true,
  });
}
