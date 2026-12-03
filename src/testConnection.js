/**
 * Run this after authorization to verify both APIs are working.
 *
 * Usage:
 *   npm run test-connection
 *
 * Checks:
 *  1. Apollo.io API key is valid and can reach the people-search endpoint
 *  2. Google Sheets can read from (and optionally write to) your spreadsheet
 */

'use strict';

require('dotenv').config();
const axios = require('axios');
const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const logger = require('./logger');

async function testApollo() {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) {
    console.error('  ✗ APOLLO_API_KEY not set in .env');
    return false;
  }

  try {
    const res = await axios.post(
      'https://api.apollo.io/api/v1/mixed_people/search',
      {
        api_key: apiKey,
        person_titles: ['Owner'],
        organization_locations: ['Kalamazoo, Michigan, US'],
        q_organization_industries: ['HVAC'],
        organization_num_employees_ranges: ['1,25'],
        page: 1,
        per_page: 1,
      },
      { timeout: 15000 }
    );

    const count = res.data.people?.length ?? 0;
    const total = res.data.pagination?.total_entries ?? 'unknown';
    console.log(`  ✓ Apollo.io connected — test query returned ${count} contact(s), ${total} total available.`);
    return true;
  } catch (err) {
    const status = err.response?.status;
    const detail = err.response?.data?.error || err.message;
    console.error(`  ✗ Apollo.io failed (HTTP ${status}): ${detail}`);
    return false;
  }
}

async function testGoogleSheets() {
  const sheetId  = process.env.GOOGLE_SHEET_ID;
  const tabName  = process.env.GOOGLE_SHEET_TAB || 'Leads';
  const credPath = path.resolve(process.env.GOOGLE_CREDENTIALS_PATH || './credentials/google-credentials.json');
  const tokenPath = path.resolve(process.env.GOOGLE_TOKEN_PATH || './credentials/google-token.json');

  if (!sheetId) {
    console.error('  ✗ GOOGLE_SHEET_ID not set in .env');
    return false;
  }
  if (!fs.existsSync(credPath)) {
    console.error(`  ✗ Google credentials not found at ${credPath}`);
    return false;
  }
  if (!fs.existsSync(tokenPath)) {
    console.error(`  ✗ Google token not found at ${tokenPath} — run: node src/authorize.js`);
    return false;
  }

  try {
    const credentials = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    const token       = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
    const { client_secret, client_id, redirect_uris } =
      credentials.installed || credentials.web;

    const auth = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);
    auth.setCredentials(token);
    const sheets = google.sheets({ version: 'v4', auth });

    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: `${tabName}!A1:I1`,
    });

    const header = (res.data.values || [])[0] || [];
    if (header.length) {
      console.log(`  ✓ Google Sheets connected — header row: [${header.join(' | ')}]`);
    } else {
      console.log(`  ✓ Google Sheets connected — sheet "${tabName}" is empty (headers will be written on first run).`);
    }
    return true;
  } catch (err) {
    const status = err.response?.status;
    const detail = err.response?.data?.error?.message || err.message;
    console.error(`  ✗ Google Sheets failed (HTTP ${status}): ${detail}`);
    return false;
  }
}

(async () => {
  console.log('\n══════════════════════════════════════════');
  console.log('  HVAC Lead Bot — Connection Test');
  console.log('══════════════════════════════════════════\n');

  console.log('1. Testing Apollo.io…');
  const apolloOk = await testApollo();

  console.log('\n2. Testing Google Sheets…');
  const sheetsOk = await testGoogleSheets();

  console.log('\n──────────────────────────────────────────');
  if (apolloOk && sheetsOk) {
    console.log('  ALL SYSTEMS GO — both connections verified.\n');
    console.log('  Next steps:');
    console.log('    npm run run-once   ← pull leads right now (manual test)');
    console.log('    npm start          ← start the 7am daily scheduler\n');
  } else {
    console.log('  One or more connections failed. Fix the errors above, then re-run:\n');
    console.log('    npm run test-connection\n');
    process.exit(1);
  }
})();
