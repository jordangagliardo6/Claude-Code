// HVAC Lead Scraper — Apollo.io + Google Sheets
// Finds SW Michigan HVAC business owners via Apollo.io and appends them to your Leads sheet.
//
// Usage:
//   node index.js --auth     → one-time Google OAuth2 setup (run this first)
//   node index.js --verify   → test both API connections before the first scheduled run
//   node index.js --run      → manual one-off run (for testing)
//   node index.js            → start the cron scheduler (runs daily at 7 AM Eastern)

'use strict';
require('dotenv').config();

const cron       = require('node-cron');
const axios      = require('axios');
const { google } = require('googleapis');
const readline   = require('readline');
const fs         = require('fs');
const path       = require('path');
const nodemailer = require('nodemailer');

// ═══════════════════════════════════════════════════════════════
//  CONFIGURATION — edit this block to change cities or filters
// ═══════════════════════════════════════════════════════════════
const CONFIG = {
  // Target spreadsheet — ID comes from the Google Sheets URL
  spreadsheetId: process.env.SPREADSHEET_ID || '1cdu__7qG63DLTMAtJ9DXv78hYUSIZUzkz2mQO7dSL-I',
  sheetName:     process.env.SHEET_NAME     || 'Untitled',

  // Max leads to add per scheduled run — keeps the daily inbox manageable
  maxLeadsPerRun: 25,

  // Southwest Michigan cities — add or remove cities here
  targetCities: [
    'St. Joseph',
    'Saint Joseph',
    'Benton Harbor',
    'Kalamazoo',
    'Holland',
    'Grand Haven',
    'Muskegon',
    'South Haven',
  ],

  // Job title priority order — first matched title wins when a person has multiple
  targetTitles: ['Owner', 'President', 'Founder', 'Co-Founder', 'General Manager'],

  // Apollo keyword search — matches company descriptions, industry tags, etc.
  searchKeywords: 'HVAC heating cooling "air conditioning" plumbing "mechanical contractor"',

  // Employee count range (string "min,max") — targets owner-operated small businesses
  employeeRange: '1,25',
};

// ═══════════════════════════════════════════════════════════════
//  GOOGLE OAUTH2
// ═══════════════════════════════════════════════════════════════
const SCOPES      = ['https://www.googleapis.com/auth/spreadsheets'];
const TOKENS_FILE = path.join(__dirname, 'tokens.json');

function buildOAuthClient() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    throw new Error('Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in .env');
  }
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI || 'urn:ietf:wg:oauth:2.0:oob',
  );
}

async function getAuthenticatedClient() {
  const client = buildOAuthClient();

  // Env-var refresh token takes priority — preferred for production / cron environments
  if (process.env.GOOGLE_REFRESH_TOKEN) {
    client.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
    return client;
  }

  // Fall back to tokens.json saved during --auth flow
  if (fs.existsSync(TOKENS_FILE)) {
    client.setCredentials(JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf-8')));
    return client;
  }

  throw new Error('No Google credentials found.\nRun: node index.js --auth');
}

// Interactive one-time authorization flow
async function runAuthFlow() {
  console.log('\n╔══════════════════════════════════════════════════╗');
  console.log('║   Google OAuth2 Authorization — one-time setup   ║');
  console.log('╚══════════════════════════════════════════════════╝\n');

  const client  = buildOAuthClient();
  const authUrl = client.generateAuthUrl({
    access_type: 'offline',
    scope:       SCOPES,
    prompt:      'consent', // forces refresh_token to be returned on every auth
  });

  console.log('1. Open this URL in your browser:\n');
  console.log('   ' + authUrl);
  console.log('\n2. Sign in with the Google account that owns the spreadsheet.');
  console.log('3. Click "Allow", then copy the authorization code shown.\n');

  const rl   = readline.createInterface({ input: process.stdin, output: process.stdout });
  const code = await new Promise(r => rl.question('4. Paste the code here: ', r));
  rl.close();

  const { tokens } = await client.getToken(code.trim());
  client.setCredentials(tokens);
  fs.writeFileSync(TOKENS_FILE, JSON.stringify(tokens, null, 2));

  console.log('\n✓  tokens.json saved.\n');
  if (tokens.refresh_token) {
    console.log('   For a server/cron environment you can skip tokens.json entirely.');
    console.log('   Add this line to your .env instead:');
    console.log(`   GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`);
  }

  return client;
}

// ═══════════════════════════════════════════════════════════════
//  GOOGLE SHEETS HELPERS
// ═══════════════════════════════════════════════════════════════

// Returns a Set of lowercase business names already in column B (skips the header row)
async function getExistingBusinessNames(auth) {
  const sheets = google.sheets({ version: 'v4', auth });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: CONFIG.spreadsheetId,
    range:         `${CONFIG.sheetName}!B:B`,
  });
  const rows = res.data.values || [];
  return new Set(rows.slice(1).map(r => (r[0] || '').toLowerCase().trim()));
}

// Appends an array of lead objects as new rows in the sheet
async function appendLeads(auth, leads) {
  if (!leads.length) return;
  const sheets = google.sheets({ version: 'v4', auth });

  const today = new Date().toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    month: '2-digit', day: '2-digit', year: 'numeric',
  });

  // Map each lead to the column order: A–I
  const rows = leads.map(l => [
    today,            // A: Date Added
    l.businessName,   // B: Business Name
    l.firstName,      // C: Owner First Name
    l.lastName,       // D: Owner Last Name
    l.phone,          // E: Phone Number
    l.city,           // F: City
    l.website || '',  // G: Website
    '',               // H: Called  (blank — user fills in)
    '',               // I: Notes   (blank — user fills in)
  ]);

  await sheets.spreadsheets.values.append({
    spreadsheetId: CONFIG.spreadsheetId,
    range:         `${CONFIG.sheetName}!A:I`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: rows },
  });
}

// ═══════════════════════════════════════════════════════════════
//  APOLLO.IO SEARCH
// ═══════════════════════════════════════════════════════════════

// Returns the best phone number, preferring mobile > direct > work
function pickBestPhone(phoneNumbers = [], orgPhone = null) {
  const priority = { mobile: 0, direct_phone: 1, work_hq: 2, other: 3 };
  const sorted = [...phoneNumbers].sort(
    (a, b) => (priority[a.type] ?? 3) - (priority[b.type] ?? 3),
  );
  return sorted[0]?.sanitized_number || orgPhone || null;
}

// Maps an Apollo person record to our lead shape; returns null if the contact is unusable
function mapPersonToLead(person) {
  const phone = pickBestPhone(
    person.phone_numbers,
    person.organization?.phone,
  );
  if (!phone) return null; // skip contacts with no phone

  const city = person.city || person.organization?.city || '';

  // Only keep contacts in SW Michigan target cities
  const cityLower = city.toLowerCase();
  const isTargetCity = CONFIG.targetCities.some(c =>
    cityLower.includes(c.toLowerCase()),
  );
  if (!isTargetCity) return null;

  return {
    businessName: (person.organization_name || person.organization?.name || '').trim(),
    firstName:    (person.first_name || '').trim(),
    lastName:     (person.last_name  || '').trim(),
    phone,
    city,
    website: person.organization?.website_url || '',
  };
}

// Fetches one page from the Apollo people search API
async function searchApolloPage(page = 1) {
  const { data } = await axios.post(
    'https://api.apollo.io/api/v1/mixed_people/search',
    {
      api_key:  process.env.APOLLO_API_KEY,
      q_keywords: CONFIG.searchKeywords,
      person_titles: CONFIG.targetTitles,
      // Build city-level location strings for each SW Michigan city
      person_locations: CONFIG.targetCities.map(c => `${c}, Michigan, United States`),
      organization_num_employees_ranges: [CONFIG.employeeRange],
      // reveal_phone_number: true uses enrichment credits to surface phone numbers
      reveal_phone_number: true,
      page,
      per_page: 50,
    },
    { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' } },
  );
  return data;
}

// Accumulates up to maxCount de-duped new leads, paginating Apollo as needed
async function fetchNewLeads(existingNames, maxCount) {
  const leads = [];
  let page = 1;

  while (leads.length < maxCount) {
    const data = await searchApolloPage(page);
    // The mixed search endpoint returns "people"; the contacts endpoint returns "contacts"
    const people = data.people || data.contacts || [];

    if (!people.length) {
      console.log('[Apollo] No results on page', page);
      break;
    }

    for (const person of people) {
      if (leads.length >= maxCount) break;

      const lead = mapPersonToLead(person);
      if (!lead) continue;

      const key = lead.businessName.toLowerCase().trim();
      if (!key || existingNames.has(key)) continue;

      leads.push(lead);
      existingNames.add(key); // prevent duplicates within the same batch
    }

    const totalPages = data.pagination?.total_pages ?? 1;
    if (page >= totalPages) break;
    page++;
  }

  return leads;
}

// ═══════════════════════════════════════════════════════════════
//  ERROR EMAIL NOTIFICATION (optional — Gmail SMTP)
// ═══════════════════════════════════════════════════════════════
async function sendErrorEmail(errorMessage) {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    console.warn('[Notify] Email alerts not configured — set GMAIL_USER + GMAIL_APP_PASSWORD in .env to enable.');
    return;
  }
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
  });
  await transporter.sendMail({
    from:    process.env.GMAIL_USER,
    to:      process.env.NOTIFICATION_EMAIL || process.env.GMAIL_USER,
    subject: '[HVAC Leads] Scraper error — manual check required',
    text:    `The HVAC lead scraper encountered an error:\n\n${errorMessage}\n\nTimestamp: ${new Date().toISOString()}\n\nCheck the server logs for details.`,
  });
  console.log('[Notify] Error alert sent to', process.env.NOTIFICATION_EMAIL || process.env.GMAIL_USER);
}

// ═══════════════════════════════════════════════════════════════
//  CONNECTION VERIFICATION  (run with --verify before first cron)
// ═══════════════════════════════════════════════════════════════
async function verifyConnections() {
  console.log('\n╔══════════════════════════════════════════╗');
  console.log('║   Connection Verification                 ║');
  console.log('╚══════════════════════════════════════════╝\n');

  let apolloOk = false;
  let sheetsOk = false;

  // ── Apollo.io ───────────────────────────────────────────────
  process.stdout.write('  Apollo.io API  ... ');
  try {
    if (!process.env.APOLLO_API_KEY) throw new Error('APOLLO_API_KEY not set in .env');
    const { data } = await axios.post(
      'https://api.apollo.io/api/v1/mixed_people/search',
      { api_key: process.env.APOLLO_API_KEY, q_keywords: 'HVAC', per_page: 1, page: 1 },
      { headers: { 'Content-Type': 'application/json' } },
    );
    const count = (data.people || data.contacts || []).length;
    console.log(`✓ Connected — got ${count} sample result(s)`);
    apolloOk = true;
  } catch (err) {
    console.log('✗ FAILED');
    console.error('    Error:', err.response?.data?.error || err.message);
  }

  // ── Google Sheets ────────────────────────────────────────────
  process.stdout.write('  Google Sheets  ... ');
  try {
    const auth   = await getAuthenticatedClient();
    const sheets = google.sheets({ version: 'v4', auth });
    const res    = await sheets.spreadsheets.get({ spreadsheetId: CONFIG.spreadsheetId });
    console.log(`✓ Connected — "${res.data.properties.title}"`);
    sheetsOk = true;
  } catch (err) {
    console.log('✗ FAILED');
    console.error('    Error:', err.message);
  }

  const allOk = apolloOk && sheetsOk;
  console.log('\n' + (allOk
    ? '✓ Both connections verified. Safe to start the scheduler:\n  node index.js'
    : '✗ One or more connections failed — fix the errors above, then re-run --verify.'
  ) + '\n');

  return allOk;
}

// ═══════════════════════════════════════════════════════════════
//  MAIN WORKFLOW
// ═══════════════════════════════════════════════════════════════
async function runWorkflow() {
  const startedAt = new Date().toLocaleString('en-US', { timeZone: 'America/New_York' });
  console.log(`\n${'─'.repeat(50)}`);
  console.log(`[${startedAt}] HVAC Lead Scraper starting`);
  console.log('─'.repeat(50));

  try {
    const auth = await getAuthenticatedClient();

    console.log('[Sheets] Reading existing business names...');
    const existingNames = await getExistingBusinessNames(auth);
    console.log(`[Sheets] ${existingNames.size} businesses already in sheet — duplicates will be skipped`);

    console.log('[Apollo] Searching for new HVAC leads in SW Michigan...');
    const newLeads = await fetchNewLeads(existingNames, CONFIG.maxLeadsPerRun);
    console.log(`[Apollo] ${newLeads.length} new unique leads with phone numbers found`);

    if (!newLeads.length) {
      console.log('[Done] No new leads to add this run.\n');
      return;
    }

    console.log('[Sheets] Writing leads to spreadsheet...');
    await appendLeads(auth, newLeads);

    console.log(`[Done] Added ${newLeads.length} leads:\n`);
    newLeads.forEach((l, i) => {
      console.log(`  ${String(i + 1).padStart(2)}. ${l.businessName}`);
      console.log(`      ${l.firstName} ${l.lastName}  |  ${l.phone}  |  ${l.city}`);
    });
    console.log('');

  } catch (err) {
    const detail = err.response?.data
      ? JSON.stringify(err.response.data, null, 2)
      : err.message;
    console.error(`\n[ERROR] ${detail}\n`);
    await sendErrorEmail(detail).catch(() => {});
  }
}

// ═══════════════════════════════════════════════════════════════
//  ENTRY POINT
// ═══════════════════════════════════════════════════════════════
(async () => {
  const args = new Set(process.argv.slice(2));

  if (args.has('--auth')) {
    await runAuthFlow().catch(err => { console.error('[Auth Error]', err.message); process.exit(1); });
    process.exit(0);
  }

  if (args.has('--verify')) {
    const ok = await verifyConnections();
    process.exit(ok ? 0 : 1);
  }

  if (args.has('--run')) {
    await runWorkflow();
    process.exit(0);
  }

  // Default: start the cron scheduler
  console.log('\nHVAC Lead Scraper — scheduler mode');
  console.log('  Schedule : every day at 7:00 AM Eastern Time');
  console.log('  Cities   :', CONFIG.targetCities.filter(c => c !== 'Saint Joseph').join(', '));
  console.log('  Sheet    :', CONFIG.spreadsheetId);
  console.log('\nPress Ctrl+C to stop.\n');

  cron.schedule('0 7 * * *', runWorkflow, {
    scheduled: true,
    timezone:  'America/New_York',
  });
})();
