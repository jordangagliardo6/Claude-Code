/**
 * Pre-flight verification script.
 *
 * Run this BEFORE the first scheduled run to confirm:
 *   1. APOLLO_API_KEY is valid and returns at least one result
 *   2. Google Sheets credentials are valid and the spreadsheet is accessible
 *   3. The header row is set up correctly
 *
 * Usage:  node src/verify.js
 *
 * A green checkmark ✓ means the check passed.
 * A red ✗ means you need to fix something before the scheduler runs.
 */

require('dotenv').config();

const axios = require('axios');
const { google } = require('googleapis');
const path = require('path');
const config = require('./config');

const PASS = '✓';
const FAIL = '✗';

async function main() {
  console.log('\n══════════════════════════════════════════════');
  console.log(' LeadGen Pre-Flight Verification');
  console.log('══════════════════════════════════════════════\n');

  let allPassed = true;

  // ── Check 1: Environment Variables ─────────────────────────────────────────
  console.log('1. Checking environment variables...');
  const required = ['APOLLO_API_KEY', 'GOOGLE_SHEET_ID'];
  for (const key of required) {
    if (process.env[key]) {
      console.log(`   ${PASS} ${key} is set`);
    } else {
      console.log(`   ${FAIL} ${key} is NOT set — add it to your .env file`);
      allPassed = false;
    }
  }

  const credPath = path.resolve(
    process.env.GOOGLE_CREDENTIALS_PATH || './google-credentials.json'
  );
  try {
    require('fs').accessSync(credPath);
    console.log(`   ${PASS} Google credentials file found: ${credPath}`);
  } catch {
    console.log(`   ${FAIL} Google credentials file NOT found at: ${credPath}`);
    console.log(`      → Copy google-credentials.example.json → google-credentials.json and fill in your service account key`);
    allPassed = false;
  }

  // ── Check 2: Apollo.io API ──────────────────────────────────────────────────
  console.log('\n2. Testing Apollo.io connection...');
  try {
    const response = await axios.post(
      'https://api.apollo.io/v1/mixed_people/search',
      {
        api_key: process.env.APOLLO_API_KEY,
        person_titles: ['Owner'],
        person_locations: ['Michigan, United States'],
        organization_num_employees_ranges: ['1,25'],
        q_keywords: 'HVAC',
        page: 1,
        per_page: 1,
      },
      {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
        timeout: 15_000,
      }
    );

    const count = response.data?.pagination?.total_entries ?? response.data?.people?.length ?? 0;
    console.log(`   ${PASS} Apollo API key is valid`);
    console.log(`   ${PASS} Test search returned ${count} total results`);

    if (count === 0) {
      console.log(`   ⚠  Apollo returned 0 results for the test query.`);
      console.log(`      This might be a quota issue — your plan may have limited free searches.`);
    }
  } catch (err) {
    const status = err.response?.status;
    const msg = err.response?.data?.message || err.message;
    console.log(`   ${FAIL} Apollo API test failed (${status || 'no response'}): ${msg}`);
    if (status === 401 || status === 403) {
      console.log(`      → Check that APOLLO_API_KEY is correct at https://developer.apollo.io`);
    }
    allPassed = false;
  }

  // ── Check 3: Google Sheets ──────────────────────────────────────────────────
  console.log('\n3. Testing Google Sheets connection...');
  try {
    const auth = new google.auth.GoogleAuth({
      keyFile: credPath,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    const sheets = google.sheets({ version: 'v4', auth });
    const sheetId = process.env.GOOGLE_SHEET_ID;

    const meta = await sheets.spreadsheets.get({ spreadsheetId: sheetId });
    const title = meta.data.properties?.title || '(no title)';
    console.log(`   ${PASS} Google credentials are valid`);
    console.log(`   ${PASS} Spreadsheet found: "${title}"`);

    // Check that the tab exists
    const tabs = meta.data.sheets?.map(s => s.properties?.title) || [];
    if (tabs.includes(config.sheetTabName)) {
      console.log(`   ${PASS} Tab "${config.sheetTabName}" exists`);
    } else {
      console.log(`   ${FAIL} Tab "${config.sheetTabName}" NOT found — available tabs: ${tabs.join(', ')}`);
      console.log(`      → Rename your first sheet tab to "${config.sheetTabName}"`);
      allPassed = false;
    }

    // Check/write headers
    const range = `${config.sheetTabName}!A1:I1`;
    const existing = await sheets.spreadsheets.values.get({ spreadsheetId: sheetId, range });
    const existingHeaders = (existing.data.values || [[]])[0] || [];
    const expectedHeaders = config.sheetColumns;

    if (existingHeaders.length === 0) {
      console.log(`   ⚠  Row 1 is empty — headers will be written on first run`);
    } else if (JSON.stringify(existingHeaders) === JSON.stringify(expectedHeaders)) {
      console.log(`   ${PASS} Column headers match expected layout`);
    } else {
      console.log(`   ⚠  Existing headers don't match expected layout:`);
      console.log(`      Found:    ${existingHeaders.join(' | ')}`);
      console.log(`      Expected: ${expectedHeaders.join(' | ')}`);
      console.log(`      → This is a warning — the workflow will still run, but check your sheet layout`);
    }

  } catch (err) {
    const msg = err.message || String(err);
    console.log(`   ${FAIL} Google Sheets test failed: ${msg}`);
    if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
      console.log(`      → Share your spreadsheet with the service account email in google-credentials.json`);
      console.log(`        and grant it Editor access`);
    }
    allPassed = false;
  }

  // ── Summary ─────────────────────────────────────────────────────────────────
  console.log('\n══════════════════════════════════════════════');
  if (allPassed) {
    console.log(` ${PASS} All checks passed! You're ready to run.\n`);
    console.log('  To start the scheduler:   npm start');
    console.log('  To run once right now:     node src/workflow.js');
  } else {
    console.log(` ${FAIL} Some checks failed. Fix the issues above, then re-run:\n`);
    console.log('  node src/verify.js');
  }
  console.log('══════════════════════════════════════════════\n');

  process.exit(allPassed ? 0 : 1);
}

main().catch(err => {
  console.error('Verification script error:', err);
  process.exit(1);
});
