/**
 * HVAC Lead Generator
 *
 * Searches Apollo.io for HVAC owners in Southwest Michigan and appends
 * new leads to a Google Sheets spreadsheet every morning at 7am Eastern.
 *
 * Usage:
 *   node index.js --setup   → test both API connections, then exit
 *   node index.js           → run once immediately, then start the scheduler
 */

require('dotenv').config();
const axios = require('axios');
const { google } = require('googleapis');
const cron = require('node-cron');

// ─── Configuration ─────────────────────────────────────────────────────────────
// Edit these arrays to change cities, titles, or industries without touching
// the core logic below.

const SW_MICHIGAN_CITIES = [
  'St. Joseph, Michigan, United States',
  'Benton Harbor, Michigan, United States',
  'Kalamazoo, Michigan, United States',
  'Holland, Michigan, United States',
  'Grand Haven, Michigan, United States',
  'Muskegon, Michigan, United States',
  'South Haven, Michigan, United States',
];

// Priority order: Owner first, then President, etc.
const TARGET_TITLES = [
  'Owner',
  'President',
  'Founder',
  'Co-Founder',
  'General Manager',
];

// Keywords used to filter by industry (Apollo searches these across org profiles)
const INDUSTRY_KEYWORDS = 'HVAC OR "Heating and Air Conditioning" OR "Mechanical Contracting" OR Plumbing';

// Max companies per daily run — keeps the list manageable
const MAX_LEADS_PER_RUN = 25;

// Google Sheet column order — must match your spreadsheet exactly
const SHEET_COLUMNS = [
  'Date Added',      // A
  'Business Name',   // B  ← used for duplicate checking
  'Owner First Name',// C
  'Owner Last Name', // D
  'Phone Number',    // E
  'City',            // F
  'Website',         // G
  'Called',          // H  ← left blank for you to fill in
  'Notes',           // I  ← left blank
];

// Which tab inside the spreadsheet to write to
const SHEET_TAB = process.env.GOOGLE_SHEET_TAB || 'Sheet1';

// ─── Apollo.io API ─────────────────────────────────────────────────────────────

/**
 * Searches Apollo.io for HVAC decision-makers in SW Michigan.
 * Iterates over cities to spread the search and maximise unique results.
 */
async function searchApolloLeads() {
  if (!process.env.APOLLO_API_KEY) {
    throw new Error('APOLLO_API_KEY is not set in your .env file.');
  }

  const leads = [];
  const seenOrgs = new Set(); // prevent same company appearing twice from different city searches

  for (const city of SW_MICHIGAN_CITIES) {
    if (leads.length >= MAX_LEADS_PER_RUN) break;

    const remaining = MAX_LEADS_PER_RUN - leads.length;

    try {
      const response = await axios.post(
        'https://api.apollo.io/v1/mixed_people/search',
        {
          q_keywords: INDUSTRY_KEYWORDS,
          person_titles: TARGET_TITLES,
          // 1–25 employees covers owner-operated small businesses
          organization_num_employees_ranges: ['1,25'],
          q_organization_locations: [city],
          page: 1,
          per_page: Math.min(remaining, 25),
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache',
            'X-Api-Key': process.env.APOLLO_API_KEY,
          },
          timeout: 15000,
        }
      );

      const contacts = response.data?.people || [];

      for (const contact of contacts) {
        if (leads.length >= MAX_LEADS_PER_RUN) break;

        const orgName = contact.organization?.name?.trim();
        if (!orgName || seenOrgs.has(orgName.toLowerCase())) continue;

        // Prefer mobile over direct line; skip if no phone found at all
        const phone =
          contact.mobile_phone ||
          contact.phone_numbers?.[0]?.sanitized_number ||
          null;
        if (!phone) continue;

        seenOrgs.add(orgName.toLowerCase());
        leads.push({
          businessName: orgName,
          firstName:    contact.first_name?.trim()  || '',
          lastName:     contact.last_name?.trim()   || '',
          phone:        phone,
          city:         contact.organization?.city  || city.split(',')[0],
          website:      contact.organization?.website_url || '',
        });
      }
    } catch (err) {
      const detail = err.response?.data?.message || err.message;
      console.error(`  Apollo search failed for ${city}: ${detail}`);
      // Continue to next city rather than aborting the whole run
    }
  }

  return leads;
}

// ─── Google Sheets ──────────────────────────────────────────────────────────────

function buildGoogleAuth() {
  const credPath = process.env.GOOGLE_CREDENTIALS_PATH || './credentials.json';
  return new google.auth.GoogleAuth({
    keyFile: credPath,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

/**
 * Reads column B (Business Name) from row 2 downward and returns
 * a Set of lowercased names already in the sheet.
 */
async function getExistingBusinessNames(sheets, spreadsheetId) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${SHEET_TAB}!B2:B`,
  });
  const rows = res.data.values || [];
  return new Set(rows.flat().map((v) => v.toLowerCase().trim()));
}

/**
 * Ensures the header row exists. If the sheet is completely empty it
 * writes the column headers first so the structure is correct.
 */
async function ensureHeaders(sheets, spreadsheetId) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${SHEET_TAB}!A1:I1`,
  });
  const existing = res.data.values?.[0] || [];
  if (existing.length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${SHEET_TAB}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: [SHEET_COLUMNS] },
    });
    console.log('  Created header row in spreadsheet.');
  }
}

/**
 * De-duplicates against existing rows, then appends new leads.
 * Returns the count of rows actually written.
 */
async function appendLeads(leads) {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error('GOOGLE_SHEET_ID is not set in your .env file.');

  const auth   = buildGoogleAuth();
  const sheets = google.sheets({ version: 'v4', auth });

  await ensureHeaders(sheets, spreadsheetId);

  const existingNames = await getExistingBusinessNames(sheets, spreadsheetId);

  const today = new Date().toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
  });

  const newRows = leads
    .filter((lead) => {
      const key = lead.businessName.toLowerCase().trim();
      if (!key) return false;
      if (existingNames.has(key)) {
        console.log(`  Skipping duplicate: ${lead.businessName}`);
        return false;
      }
      return true;
    })
    .map((lead) => [
      today,
      lead.businessName,
      lead.firstName,
      lead.lastName,
      lead.phone,
      lead.city,
      lead.website,
      '', // Called  — left blank
      '', // Notes   — left blank
    ]);

  if (newRows.length === 0) {
    console.log('  No new leads to add (all were duplicates or had empty names).');
    return 0;
  }

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${SHEET_TAB}!A:I`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: newRows },
  });

  return newRows.length;
}

// ─── Error Notification ─────────────────────────────────────────────────────────

/**
 * Called whenever a run fails. Logs to console and optionally sends an email.
 * To enable email alerts, set ALERT_EMAIL in your .env and uncomment the
 * nodemailer block below (requires `npm install nodemailer`).
 */
async function notifyError(message) {
  console.error(`\n⚠️  HVAC Lead Generator ERROR: ${message}\n`);

  // ── Optional: email alert via Gmail SMTP ──────────────────────────────────
  // Uncomment this block and add GMAIL_USER / GMAIL_APP_PASSWORD to your .env.
  //
  // const nodemailer = require('nodemailer');
  // const transporter = nodemailer.createTransport({
  //   service: 'gmail',
  //   auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
  // });
  // await transporter.sendMail({
  //   from: process.env.GMAIL_USER,
  //   to:   process.env.ALERT_EMAIL,
  //   subject: 'HVAC Lead Generator — Run Failed',
  //   text: `The scheduled lead generation run failed.\n\nError: ${message}\n\nCheck the server logs for details.`,
  // }).catch((e) => console.error('  (email alert also failed:', e.message, ')'));
}

// ─── Main Workflow ──────────────────────────────────────────────────────────────

async function runWorkflow() {
  const startedAt = new Date();
  console.log(`\n[${startedAt.toISOString()}] ── HVAC lead generation run started ──`);

  try {
    // 1. Pull leads from Apollo.io
    console.log('Searching Apollo.io for SW Michigan HVAC leads...');
    const leads = await searchApolloLeads();

    if (leads.length === 0) {
      await notifyError(
        'Apollo.io returned 0 results. The API key may be invalid, your plan quota may be exhausted, ' +
        'or the search filters returned no matches. Check APOLLO_API_KEY and your Apollo plan.'
      );
      return;
    }
    console.log(`  Found ${leads.length} leads from Apollo.io.`);

    // 2. Write new leads to Google Sheet
    console.log('Writing to Google Sheet...');
    const added = await appendLeads(leads);

    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`\n✓ Done in ${elapsed}s — added ${added} new lead(s) to the spreadsheet.`);

  } catch (err) {
    await notifyError(err.message);
    console.error(err.stack);
  }
}

// ─── Setup / Connection Test ────────────────────────────────────────────────────

async function runSetup() {
  console.log('\n══════════════════════════════════════════════════');
  console.log('  HVAC Lead Generator — First-Run Connection Test  ');
  console.log('══════════════════════════════════════════════════\n');

  let allOk = true;

  // ── Apollo.io ──────────────────────────────────────────────────────────────
  console.log('1. Testing Apollo.io...');
  if (!process.env.APOLLO_API_KEY) {
    console.error('   ✗ APOLLO_API_KEY is missing from your .env file.');
    allOk = false;
  } else {
    try {
      const leads = await searchApolloLeads();
      console.log(`   ✓ Apollo.io connected — found ${leads.length} sample lead(s).`);
      if (leads[0]) {
        const l = leads[0];
        console.log(`     First result: ${l.firstName} ${l.lastName} @ ${l.businessName} (${l.city}) — ${l.phone}`);
      }
    } catch (err) {
      console.error(`   ✗ Apollo.io error: ${err.response?.data?.message || err.message}`);
      allOk = false;
    }
  }

  // ── Google Sheets ──────────────────────────────────────────────────────────
  console.log('\n2. Testing Google Sheets...');
  if (!process.env.GOOGLE_SHEET_ID) {
    console.error('   ✗ GOOGLE_SHEET_ID is missing from your .env file.');
    allOk = false;
  } else {
    try {
      const auth   = buildGoogleAuth();
      const sheets = google.sheets({ version: 'v4', auth });
      const meta   = await sheets.spreadsheets.get({
        spreadsheetId: process.env.GOOGLE_SHEET_ID,
      });
      console.log(`   ✓ Google Sheets connected.`);
      console.log(`     Spreadsheet: "${meta.data.properties.title}"`);
      console.log(`     Tabs: ${meta.data.sheets.map((s) => s.properties.title).join(', ')}`);
    } catch (err) {
      console.error(`   ✗ Google Sheets error: ${err.message}`);
      console.error('     Make sure credentials.json exists and the service account has edit access to the sheet.');
      allOk = false;
    }
  }

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════════════════════');
  if (allOk) {
    console.log('  ✓ All connections OK. Run `node index.js` to start the scheduler.');
  } else {
    console.log('  ✗ One or more connections failed. Fix the errors above, then re-run `npm run setup`.');
  }
  console.log('══════════════════════════════════════════════════\n');
}

// ─── Entry Point ───────────────────────────────────────────────────────────────

if (process.argv.includes('--setup')) {
  // Connection test mode — run checks and exit
  runSetup().catch((err) => {
    console.error('Unexpected setup error:', err.message);
    process.exit(1);
  });
} else {
  // Normal mode: run once now, then schedule daily at 7:00 AM Eastern
  runWorkflow();

  // node-cron uses the IANA timezone name to handle EST/EDT automatically
  cron.schedule('0 7 * * *', runWorkflow, {
    timezone: 'America/New_York',
  });

  console.log('Scheduler active — next run at 7:00 AM Eastern Time.');
  console.log('Keep this process running (use PM2 or a systemd service for reliability).');
}
