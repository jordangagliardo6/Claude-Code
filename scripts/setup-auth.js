'use strict';

/**
 * One-time Google OAuth2 setup.
 *
 * Run this once before the first scheduled execution:
 *   node scripts/setup-auth.js
 *
 * It will:
 *   1. Read credentials/credentials.json (you download this from Google Cloud)
 *   2. Open an authorization URL in your terminal
 *   3. Ask you to paste the code from your browser
 *   4. Save credentials/token.json for future use
 */

require('dotenv').config();

const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const CREDENTIALS_PATH = path.join(__dirname, '..', 'credentials', 'credentials.json');
const TOKEN_PATH = path.join(__dirname, '..', 'credentials', 'token.json');
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

async function main() {
  // ── 1. Load credentials ────────────────────────────────────────────────────
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    console.error(`\nERROR: credentials.json not found at:\n  ${CREDENTIALS_PATH}\n`);
    console.error('Please follow these steps:\n');
    console.error('  1. Go to https://console.cloud.google.com/');
    console.error('  2. Create a project (or select an existing one)');
    console.error('  3. Enable the "Google Sheets API" for the project');
    console.error('  4. Go to "APIs & Services" → "Credentials"');
    console.error('  5. Click "Create Credentials" → "OAuth client ID"');
    console.error('  6. Application type: Desktop app');
    console.error('  7. Download the JSON and save it as:');
    console.error(`     ${CREDENTIALS_PATH}\n`);
    process.exit(1);
  }

  const credentials = JSON.parse(fs.readFileSync(CREDENTIALS_PATH));
  const { client_secret, client_id, redirect_uris } = credentials.installed;
  const auth = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);

  // ── 2. Already authorized? ─────────────────────────────────────────────────
  if (fs.existsSync(TOKEN_PATH)) {
    console.log('\ntoken.json already exists. Testing connection...');
    auth.setCredentials(JSON.parse(fs.readFileSync(TOKEN_PATH)));
    await testConnection(auth);
    return;
  }

  // ── 3. Generate authorization URL ─────────────────────────────────────────
  const authUrl = auth.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent', // Force consent screen to get refresh_token
  });

  console.log('\n' + '═'.repeat(60));
  console.log('GOOGLE AUTHORIZATION REQUIRED');
  console.log('═'.repeat(60));
  console.log('\n1. Open this URL in your browser:\n');
  console.log('   ' + authUrl);
  console.log('\n2. Sign in with your Google account');
  console.log('3. Click "Allow"');
  console.log('4. Copy the authorization code from the browser\n');

  // ── 4. Prompt for the code ─────────────────────────────────────────────────
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const code = await new Promise((resolve) => {
    rl.question('Paste the authorization code here: ', (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });

  // ── 5. Exchange code for tokens ────────────────────────────────────────────
  let tokens;
  try {
    const { tokens: t } = await auth.getToken(code);
    tokens = t;
  } catch (err) {
    console.error('\nERROR: Failed to exchange code for tokens:', err.message);
    console.error('Make sure you copied the full code and try again.\n');
    process.exit(1);
  }

  auth.setCredentials(tokens);
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  console.log(`\n✓ Token saved to ${TOKEN_PATH}`);

  // ── 6. Test the connection ─────────────────────────────────────────────────
  await testConnection(auth);
}

async function testConnection(auth) {
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  if (!spreadsheetId) {
    console.log('\nWarning: GOOGLE_SPREADSHEET_ID not set in .env — skipping connection test');
    return;
  }

  const sheets = google.sheets({ version: 'v4', auth });
  try {
    const res = await sheets.spreadsheets.get({ spreadsheetId });
    console.log('\n' + '═'.repeat(60));
    console.log('CONNECTION TEST PASSED');
    console.log('═'.repeat(60));
    console.log(`\n✓ Connected to Google Sheets`);
    console.log(`✓ Spreadsheet: "${res.data.properties.title}"`);
    console.log(`✓ URL: https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`);
    console.log('\nYou are ready to run the workflow:');
    console.log('  node index.js --now    ← Test run immediately');
    console.log('  node index.js          ← Start the daily 7am scheduler\n');
  } catch (err) {
    console.error('\nERROR: Connected to Google but could not access the spreadsheet.');
    console.error(`Spreadsheet ID: ${spreadsheetId}`);
    console.error(`Error: ${err.message}`);
    console.error('\nMake sure GOOGLE_SPREADSHEET_ID in .env is correct.\n');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('\n[Setup Error]', err.message);
  process.exit(1);
});
