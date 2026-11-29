'use strict';

const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');

// Path to the token file saved by setup-auth.js
const TOKEN_PATH = path.join(__dirname, '..', 'credentials', 'token.json');
const CREDENTIALS_PATH = path.join(__dirname, '..', 'credentials', 'credentials.json');

// Column layout — change order here to match your sheet
const COLUMNS = [
  'Date Added',       // A
  'Business Name',    // B
  'Owner First Name', // C
  'Owner Last Name',  // D
  'Phone Number',     // E
  'City',             // F
  'Website',          // G
  'Called',           // H  (left blank)
  'Notes',            // I  (left blank)
];

/**
 * Build an authenticated Google Sheets client using saved OAuth2 tokens.
 */
async function getSheetsClient() {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error(
      `Google credentials not found at ${CREDENTIALS_PATH}.\n` +
      'Run: node scripts/setup-auth.js'
    );
  }
  if (!fs.existsSync(TOKEN_PATH)) {
    throw new Error(
      `Google token not found at ${TOKEN_PATH}.\n` +
      'Run: node scripts/setup-auth.js'
    );
  }

  const credentials = JSON.parse(fs.readFileSync(CREDENTIALS_PATH));
  const { client_secret, client_id, redirect_uris } = credentials.installed;
  const auth = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);

  const token = JSON.parse(fs.readFileSync(TOKEN_PATH));
  auth.setCredentials(token);

  // Auto-save refreshed tokens so they don't expire
  auth.on('tokens', (tokens) => {
    if (tokens.refresh_token) {
      token.refresh_token = tokens.refresh_token;
    }
    token.access_token = tokens.access_token;
    token.expiry_date = tokens.expiry_date;
    fs.writeFileSync(TOKEN_PATH, JSON.stringify(token, null, 2));
  });

  return google.sheets({ version: 'v4', auth });
}

/**
 * Read all existing Business Names from column B to use for dedup.
 * Returns a Set of lowercase business names for fast lookup.
 */
async function getExistingBusinessNames(sheets) {
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  const tab = process.env.GOOGLE_SHEET_TAB || 'Sheet1';
  const range = `${tab}!B:B`; // Business Name column

  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  const rows = res.data.values || [];

  // Skip header row (row 1), lowercase all names for case-insensitive comparison
  return new Set(
    rows
      .slice(1)
      .map((row) => (row[0] || '').toLowerCase().trim())
      .filter(Boolean)
  );
}

/**
 * Ensure the header row exists. If the sheet is empty, write the headers first.
 */
async function ensureHeaders(sheets) {
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  const tab = process.env.GOOGLE_SHEET_TAB || 'Sheet1';

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${tab}!A1:I1`,
  });

  const existingHeaders = res.data.values?.[0] || [];
  if (existingHeaders.length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${tab}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: [COLUMNS] },
    });
    console.log('[Sheets] Header row written');
  }
}

/**
 * Append an array of lead objects to the spreadsheet.
 * Skips any lead whose Business Name is already in existingNames.
 *
 * @param {Array}  leads          - Normalized lead objects from Apollo
 * @param {Set}    existingNames  - Lowercase set from getExistingBusinessNames()
 * @returns {{ added: number, skipped: number }}
 */
async function appendLeads(leads, existingNames) {
  const sheets = await getSheetsClient();
  await ensureHeaders(sheets);

  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  const tab = process.env.GOOGLE_SHEET_TAB || 'Sheet1';
  const today = new Date().toLocaleDateString('en-US');

  const newRows = [];
  let skipped = 0;

  for (const lead of leads) {
    const key = lead.businessName.toLowerCase().trim();
    if (existingNames.has(key)) {
      skipped++;
      console.log(`[Sheets] Skipping duplicate: ${lead.businessName}`);
      continue;
    }
    existingNames.add(key); // Prevent dupes within the same batch

    newRows.push([
      today,
      lead.businessName,
      lead.firstName,
      lead.lastName,
      lead.phone,
      lead.city,
      lead.website,
      '', // Called — left blank for manual entry
      '', // Notes — left blank for manual entry
    ]);
  }

  if (newRows.length === 0) {
    console.log('[Sheets] No new rows to add');
    return { added: 0, skipped };
  }

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${tab}!A:I`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: newRows },
  });

  console.log(`[Sheets] Appended ${newRows.length} new leads`);
  return { added: newRows.length, skipped };
}

/**
 * Full write operation: connect, dedup-check, and append.
 * Returns stats for logging.
 */
async function writeLeads(leads) {
  const sheets = await getSheetsClient();
  const existingNames = await getExistingBusinessNames(sheets);
  console.log(`[Sheets] Found ${existingNames.size} existing entries`);
  return appendLeads(leads, existingNames);
}

module.exports = { writeLeads };
