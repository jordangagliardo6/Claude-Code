/**
 * Run this ONCE to authorize Google Sheets access.
 *
 * Usage:
 *   node src/authorize.js
 *
 * It opens a URL in the terminal. Visit it, approve access, paste the code back.
 * Your token is saved to credentials/google-token.json.
 */

'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { google } = require('googleapis');

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const credPath = path.resolve(
  process.env.GOOGLE_CREDENTIALS_PATH || './credentials/google-credentials.json'
);
const tokenPath = path.resolve(
  process.env.GOOGLE_TOKEN_PATH || './credentials/google-token.json'
);

if (!fs.existsSync(credPath)) {
  console.error(`\nERROR: Credentials file not found at:\n  ${credPath}\n`);
  console.error('See credentials/SETUP.md for instructions on creating it.\n');
  process.exit(1);
}

const credentials = JSON.parse(fs.readFileSync(credPath, 'utf8'));
const { client_secret, client_id, redirect_uris } =
  credentials.installed || credentials.web;

const oAuth2Client = new google.auth.OAuth2(
  client_id,
  client_secret,
  redirect_uris[0]
);

const authUrl = oAuth2Client.generateAuthUrl({
  access_type: 'offline',
  scope: SCOPES,
});

console.log('\n──────────────────────────────────────────');
console.log('  Google Sheets Authorization');
console.log('──────────────────────────────────────────');
console.log('\nStep 1: Open this URL in your browser:\n');
console.log(authUrl);
console.log('\nStep 2: Sign in and approve access.');
console.log('Step 3: Copy the authorization code and paste it below.\n');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

rl.question('Paste the authorization code here: ', async (code) => {
  rl.close();
  try {
    const { tokens } = await oAuth2Client.getToken(code.trim());
    oAuth2Client.setCredentials(tokens);

    fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
    fs.writeFileSync(tokenPath, JSON.stringify(tokens, null, 2));

    console.log(`\nToken saved to: ${tokenPath}`);
    console.log('\nAuthorization complete! You can now run the workflow:\n');
    console.log('  npm run test-connection   ← verify both APIs work');
    console.log('  npm run run-once          ← run a single manual fetch');
    console.log('  npm start                 ← start the daily scheduler\n');
  } catch (err) {
    console.error('\nFailed to get token:', err.message);
    process.exit(1);
  }
});
