/**
 * HVAC Lead Generation Workflow
 * Searches Apollo.io for HVAC companies in Southwest Michigan
 * and appends new leads to a Google Spreadsheet daily at 7am ET.
 *
 * Usage:
 *   node lead-gen.js                   — start scheduler (runs daily 7am ET)
 *   node lead-gen.js --run-now         — trigger one run immediately
 *   node lead-gen.js --test-connection — verify Apollo + Google Sheets credentials
 */

require('dotenv').config();
const axios = require('axios');
const { google } = require('googleapis');
const cron = require('node-cron');
const nodemailer = require('nodemailer');
const path = require('path');

// ============================================================
// CONFIGURATION
// Edit this section to change cities, job titles, or column layout.
// ============================================================

const CONFIG = {
  apollo: {
    apiKey: process.env.APOLLO_API_KEY,
    maxLeadsPerRun: 25,

    // Add or remove cities here to change the search area
    cities: [
      'St. Joseph',
      'Benton Harbor',
      'Kalamazoo',
      'Holland',
      'Grand Haven',
      'Muskegon',
      'South Haven',
    ],

    // Job titles searched in this priority order
    jobTitles: ['Owner', 'President', 'Founder', 'Co-Founder', 'General Manager'],

    // Industries targeted — these map to Apollo keyword/tag filters
    industries: [
      'HVAC',
      'Heating and Air Conditioning',
      'Plumbing',
      'Mechanical Contracting',
    ],

    // "1,25" = 1 to 25 employees
    employeeRange: '1,25',
  },

  sheets: {
    spreadsheetId: process.env.SPREADSHEET_ID,
    sheetName: 'Sheet1',

    // Column order — rearrange this array to reorder spreadsheet columns
    headers: [
      'Date Added',
      'Business Name',
      'Owner First Name',
      'Owner Last Name',
      'Phone Number',
      'City',
      'Website',
      'Called',
      'Notes',
    ],

    credentialsPath:
      process.env.GOOGLE_CREDENTIALS_PATH ||
      path.join(__dirname, 'credentials.json'),
  },

  notifications: {
    email: process.env.NOTIFICATION_EMAIL,
    smtpHost: process.env.SMTP_HOST || 'smtp.gmail.com',
    smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
    smtpUser: process.env.SMTP_USER,
    smtpPass: process.env.SMTP_PASS,
  },

  cronSchedule: '0 7 * * *',      // 7:00 AM every day
  cronTimezone: 'America/New_York', // Eastern Time
};

// ============================================================
// APOLLO.IO — SEARCH FOR LEADS
// ============================================================

/**
 * Searches Apollo.io for HVAC decision-makers in each city.
 * Stops early once maxLeadsPerRun leads with phone numbers are found.
 */
async function searchApolloLeads() {
  if (!CONFIG.apollo.apiKey) {
    throw new Error('APOLLO_API_KEY is not set in your .env file');
  }

  const leads = [];

  for (const city of CONFIG.apollo.cities) {
    if (leads.length >= CONFIG.apollo.maxLeadsPerRun) break;

    const remaining = CONFIG.apollo.maxLeadsPerRun - leads.length;

    try {
      const { data } = await axios.post(
        'https://api.apollo.io/api/v1/mixed_people/search',
        {
          api_key: CONFIG.apollo.apiKey,

          // Job title filters (Apollo matches any of these)
          person_titles: CONFIG.apollo.jobTitles,

          // Company size: 1–25 employees
          organization_num_employees_ranges: [CONFIG.apollo.employeeRange],

          // Geographic filter: specific city in Michigan
          person_locations: [`${city}, Michigan, United States`],

          // Industry keyword tags
          q_organization_keyword_tags: CONFIG.apollo.industries,

          // Require a known/guessed phone number
          has_phone: true,

          page: 1,
          per_page: Math.min(remaining, 25),
        },
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache',
          },
          timeout: 15000,
        }
      );

      const people = data?.people || [];
      console.log(`[Apollo] ${city}: found ${people.length} candidates`);

      for (const person of people) {
        if (leads.length >= CONFIG.apollo.maxLeadsPerRun) break;

        // Extract the best available phone number
        const phone =
          person.sanitized_phone ||
          person.phone_numbers?.find(p => p.type === 'mobile')?.sanitized_number ||
          person.phone_numbers?.[0]?.sanitized_number;

        if (!phone) continue; // skip contacts without a phone number

        leads.push({
          businessName: person.organization?.name || '',
          firstName:    person.first_name || '',
          lastName:     person.last_name  || '',
          phone,
          city:    person.city || city,
          website: person.organization?.website_url || '',
        });
      }
    } catch (err) {
      const detail = err.response?.data?.error || err.response?.data?.message || err.message;
      console.error(`[Apollo] Error searching "${city}": ${detail}`);
      // Continue to the next city rather than aborting the whole run
    }
  }

  return leads;
}

// ============================================================
// GOOGLE SHEETS — READ / WRITE
// ============================================================

async function getAuthClient() {
  const auth = new google.auth.GoogleAuth({
    keyFile: CONFIG.sheets.credentialsPath,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  return auth.getClient();
}

/** Creates the header row on the first run if the sheet is empty. */
async function ensureHeaderRow(sheets) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: CONFIG.sheets.spreadsheetId,
    range: `${CONFIG.sheets.sheetName}!A1:I1`,
  });

  const hasHeaders = res.data.values?.[0]?.length > 0;
  if (!hasHeaders) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: CONFIG.sheets.spreadsheetId,
      range: `${CONFIG.sheets.sheetName}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: [CONFIG.sheets.headers] },
    });
    console.log('[Sheets] Header row written');
  }
}

/** Returns a Set of business names already in the sheet (lowercase). */
async function getExistingBusinessNames(sheets) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: CONFIG.sheets.spreadsheetId,
    range: `${CONFIG.sheets.sheetName}!B:B`, // Business Name column
  });

  const rows = res.data.values || [];
  // Skip row 0 (header) and collect non-empty names
  return new Set(
    rows
      .slice(1)
      .map(r => r[0]?.toLowerCase().trim())
      .filter(Boolean)
  );
}

/** Appends new leads to the spreadsheet. Returns count of rows added. */
async function appendLeads(sheets, newLeads) {
  if (newLeads.length === 0) return 0;

  const today = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'America/New_York',
  });

  const rows = newLeads.map(lead => [
    today,
    lead.businessName,
    lead.firstName,
    lead.lastName,
    lead.phone,
    lead.city,
    lead.website,
    '', // Called  — left blank for manual entry
    '', // Notes   — left blank for manual entry
  ]);

  await sheets.spreadsheets.values.append({
    spreadsheetId: CONFIG.sheets.spreadsheetId,
    range: `${CONFIG.sheets.sheetName}!A:I`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: rows },
  });

  return rows.length;
}

// ============================================================
// ERROR NOTIFICATIONS
// ============================================================

async function sendErrorEmail(subject, body) {
  const { email, smtpUser, smtpPass, smtpHost, smtpPort } = CONFIG.notifications;

  if (!email || !smtpUser || !smtpPass) {
    console.error('[Notify] Email credentials not configured — logging error only');
    console.error(`[Notify] Subject: ${subject}`);
    console.error(`[Notify] Body: ${body}`);
    return;
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: false,
      auth: { user: smtpUser, pass: smtpPass },
    });

    await transporter.sendMail({
      from: smtpUser,
      to: email,
      subject: `[Lead Gen Alert] ${subject}`,
      text: [
        body,
        '',
        `Time: ${new Date().toISOString()}`,
        `Spreadsheet: https://docs.google.com/spreadsheets/d/${CONFIG.sheets.spreadsheetId}`,
      ].join('\n'),
    });

    console.log(`[Notify] Alert sent to ${email}`);
  } catch (err) {
    console.error('[Notify] Failed to send email alert:', err.message);
  }
}

// ============================================================
// MAIN WORKFLOW
// ============================================================

async function runLeadGenWorkflow() {
  const startTime = new Date();
  console.log('\n========================================');
  console.log(`[Workflow] Run started: ${startTime.toISOString()}`);
  console.log('========================================');

  try {
    // Step 1: Search Apollo.io
    console.log('\n[Step 1/4] Searching Apollo.io...');
    const rawLeads = await searchApolloLeads();
    console.log(`[Step 1/4] Apollo returned ${rawLeads.length} leads with phone numbers`);

    if (rawLeads.length === 0) {
      const msg =
        'Apollo.io returned zero results with phone numbers for all searched cities. ' +
        'The API key may be invalid, the search filters may be too narrow, ' +
        'or your Apollo plan may not include phone number access.';
      console.warn('[Workflow] Warning:', msg);
      await sendErrorEmail('No leads returned from Apollo.io', msg);
      return;
    }

    // Step 2: Connect to Google Sheets
    console.log('\n[Step 2/4] Connecting to Google Sheets...');
    const authClient = await getAuthClient();
    const sheets = google.sheets({ version: 'v4', auth: authClient });
    await ensureHeaderRow(sheets);
    console.log('[Step 2/4] Connected to spreadsheet');

    // Step 3: Deduplicate against existing rows
    console.log('\n[Step 3/4] Checking for duplicates...');
    const existingNames = await getExistingBusinessNames(sheets);
    const newLeads = rawLeads.filter(lead => {
      const key = lead.businessName.toLowerCase().trim();
      return key && !existingNames.has(key);
    });

    const skipped = rawLeads.length - newLeads.length;
    console.log(`[Step 3/4] ${skipped} duplicate(s) skipped, ${newLeads.length} new lead(s) to add`);

    // Step 4: Append to spreadsheet
    console.log('\n[Step 4/4] Writing to spreadsheet...');
    const added = await appendLeads(sheets, newLeads);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log('\n========================================');
    console.log(`[Workflow] Complete in ${elapsed}s — ${added} lead(s) added`);
    console.log(`[Workflow] Spreadsheet: https://docs.google.com/spreadsheets/d/${CONFIG.sheets.spreadsheetId}`);
    console.log('========================================\n');
  } catch (err) {
    console.error('\n[Workflow] FATAL ERROR:', err.message);
    await sendErrorEmail(
      'Workflow crashed',
      `The lead generation workflow failed with an error:\n\n${err.message}\n\nStack trace:\n${err.stack}`
    );
  }
}

// ============================================================
// ENTRY POINT
// ============================================================

const args = process.argv.slice(2);

if (args.includes('--run-now')) {
  // Immediate single run (for manual testing)
  runLeadGenWorkflow()
    .then(() => process.exit(0))
    .catch(err => {
      console.error(err);
      process.exit(1);
    });

} else if (args.includes('--test-connection')) {
  // Verify credentials without pulling any leads
  (async () => {
    console.log('Testing connections — no data will be written.\n');
    let allOk = true;

    // Test 1: Apollo.io
    process.stdout.write('1. Apollo.io API key ... ');
    if (!CONFIG.apollo.apiKey) {
      console.log('FAIL — APOLLO_API_KEY not set in .env');
      allOk = false;
    } else {
      try {
        const { data } = await axios.post(
          'https://api.apollo.io/api/v1/mixed_people/search',
          {
            api_key: CONFIG.apollo.apiKey,
            per_page: 1,
            page: 1,
            person_titles: ['Owner'],
            person_locations: ['Kalamazoo, Michigan, United States'],
            has_phone: true,
          },
          { headers: { 'Content-Type': 'application/json' }, timeout: 10000 }
        );
        const total = data?.pagination?.total_entries ?? '?';
        console.log(`OK  (${total} total results available)`);
      } catch (e) {
        const detail = e.response?.data?.error || e.response?.data?.message || e.message;
        console.log(`FAIL — ${detail}`);
        allOk = false;
      }
    }

    // Test 2: Google Sheets
    process.stdout.write('2. Google Sheets access ... ');
    if (!CONFIG.sheets.spreadsheetId) {
      console.log('FAIL — SPREADSHEET_ID not set in .env');
      allOk = false;
    } else {
      try {
        const authClient = await getAuthClient();
        const sheets = google.sheets({ version: 'v4', auth: authClient });
        const { data } = await sheets.spreadsheets.get({
          spreadsheetId: CONFIG.sheets.spreadsheetId,
        });
        console.log(`OK  ("${data.properties.title}")`);

        process.stdout.write('3. Header row check ....... ');
        await ensureHeaderRow(sheets);
        console.log('OK');
      } catch (e) {
        console.log(`FAIL — ${e.message}`);
        allOk = false;
      }
    }

    console.log('');
    if (allOk) {
      console.log('All connections OK. Run "npm run run-now" to pull your first batch of leads.');
    } else {
      console.log('Some checks failed — review the errors above and check SETUP.md.');
    }
  })().then(() => process.exit(0));

} else {
  // Scheduled daemon mode
  console.log('=== HVAC Lead Gen Scheduler ===');
  console.log(`Schedule : 7:00 AM Eastern daily`);
  console.log(`Sheet    : https://docs.google.com/spreadsheets/d/${CONFIG.sheets.spreadsheetId}`);
  console.log('');
  console.log('Commands:');
  console.log('  npm run run-now         — trigger a run right now');
  console.log('  npm run test-connection — verify API credentials');
  console.log('');

  cron.schedule(CONFIG.cronSchedule, runLeadGenWorkflow, {
    timezone: CONFIG.cronTimezone,
  });

  console.log('Scheduler running. Press Ctrl+C to stop.\n');
}
