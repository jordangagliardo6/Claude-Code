/**
 * Google Sheets API client — reads and appends leads.
 * Auth: OAuth2 with offline token saved to token.json after first run.
 */
const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];
const CREDENTIALS_PATH = path.join(__dirname, 'credentials.json');
const TOKEN_PATH = path.join(__dirname, 'token.json');

function getSpreadsheetId() {
  const id = process.env.SPREADSHEET_ID;
  if (!id) throw new Error('SPREADSHEET_ID not set in environment');
  return id;
}

function loadCredentials() {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error(
      `credentials.json not found at ${CREDENTIALS_PATH}.\n` +
      'Follow SETUP.md Step 2 to download it from Google Cloud Console.'
    );
  }
  return JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf8'));
}

function buildOAuthClient() {
  const creds = loadCredentials();
  const { client_secret, client_id, redirect_uris } =
    creds.installed ?? creds.web;
  return new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);
}

async function getAuthClient() {
  const oAuth2 = buildOAuthClient();

  if (fs.existsSync(TOKEN_PATH)) {
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
    oAuth2.setCredentials(token);
    // Refresh if the token is about to expire
    oAuth2.on('tokens', (newTokens) => {
      const merged = { ...token, ...newTokens };
      fs.writeFileSync(TOKEN_PATH, JSON.stringify(merged));
    });
    return oAuth2;
  }

  return promptForNewToken(oAuth2);
}

function promptForNewToken(oAuth2) {
  return new Promise((resolve, reject) => {
    const authUrl = oAuth2.generateAuthUrl({
      access_type: 'offline',
      scope: SCOPES,
    });

    console.log('\n── Google Auth Required ──────────────────────────────────────');
    console.log('Visit this URL in your browser to authorize the app:\n');
    console.log(authUrl);
    console.log('\nAfter approving, paste the authorization code below.');
    console.log('─────────────────────────────────────────────────────────────\n');

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    rl.question('Authorization code: ', (code) => {
      rl.close();
      oAuth2.getToken(code.trim(), (err, token) => {
        if (err) return reject(new Error('Failed to retrieve token: ' + err.message));
        oAuth2.setCredentials(token);
        fs.writeFileSync(TOKEN_PATH, JSON.stringify(token));
        console.log(`\nToken saved to ${TOKEN_PATH} — you won't be asked again.\n`);
        resolve(oAuth2);
      });
    });
  });
}

/**
 * Returns a Set of lowercase business names already in the sheet
 * (column B, skipping the header row).
 */
async function getExistingBusinessNames() {
  const auth = await getAuthClient();
  const sheets = google.sheets({ version: 'v4', auth });

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: getSpreadsheetId(),
    range: 'B2:B',
  });

  const rows = res.data.values ?? [];
  return new Set(rows.map(r => (r[0] ?? '').toLowerCase().trim()).filter(Boolean));
}

/**
 * Appends an array of lead objects to the sheet.
 * @param {Array}  leads    — objects with { businessName, firstName, lastName, phone, city, website }
 * @param {string} runDate  — formatted date string for the "Date Added" column
 */
async function appendLeads(leads, runDate) {
  const auth = await getAuthClient();
  const sheets = google.sheets({ version: 'v4', auth });

  const rows = leads.map(lead => [
    runDate,
    lead.businessName,
    lead.firstName,
    lead.lastName,
    lead.phone,
    lead.city,
    lead.website,
    '', // Called — left blank
    '', // Notes — left blank
  ]);

  await sheets.spreadsheets.values.append({
    spreadsheetId: getSpreadsheetId(),
    range: 'A:I',
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: rows },
  });
}

/**
 * Verifies read access to the spreadsheet (does not write anything).
 */
async function testConnection() {
  const auth = await getAuthClient();
  const sheets = google.sheets({ version: 'v4', auth });

  const res = await sheets.spreadsheets.get({
    spreadsheetId: getSpreadsheetId(),
    fields: 'spreadsheetId,properties.title',
  });

  return res.data.properties?.title ?? '(untitled)';
}

module.exports = { getExistingBusinessNames, appendLeads, testConnection };
