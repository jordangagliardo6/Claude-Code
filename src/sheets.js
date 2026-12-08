/**
 * Google Sheets integration.
 *
 * Uses a service account (credentials.json) to read and append rows to
 * the "HVAC Leads - Southwest Michigan" spreadsheet.
 *
 * To set up service account access:
 * 1. Create a project in Google Cloud Console
 * 2. Enable the Google Sheets API
 * 3. Create a service account, download credentials.json to this project root
 * 4. Share the spreadsheet with the service account's email (Editor access)
 */

const { google } = require('googleapis');
const path = require('path');

const CREDENTIALS_PATH = path.join(__dirname, '..', 'credentials.json');

/**
 * Build an authenticated Google Sheets client using service account credentials.
 */
async function getSheetsClient() {
  const auth = new google.auth.GoogleAuth({
    keyFile: CREDENTIALS_PATH,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const authClient = await auth.getClient();
  return google.sheets({ version: 'v4', auth: authClient });
}

/**
 * Ensure the header row exists. If the sheet is empty, writes the column headers.
 */
async function ensureHeaders(sheets, spreadsheetId, sheetName, columns) {
  const range = `${sheetName}!A1:Z1`;
  const result = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  const rows = result.data.values || [];

  if (rows.length === 0 || rows[0].length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range,
      valueInputOption: 'RAW',
      requestBody: { values: [columns] },
    });
    console.log('Headers written to spreadsheet.');
  }
}

/**
 * Read all existing Business Names from column B (index 1) to detect duplicates.
 * Returns a Set of lowercase names for case-insensitive comparison.
 */
async function getExistingBusinessNames(sheets, spreadsheetId, sheetName) {
  const range = `${sheetName}!B2:B`;
  const result = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  const rows = result.data.values || [];

  const names = new Set();
  for (const row of rows) {
    if (row[0]) names.add(row[0].toLowerCase().trim());
  }
  return names;
}

/**
 * Append new lead rows to the spreadsheet, skipping duplicates.
 *
 * @param {object[]} leads          - normalized lead objects from apollo.js
 * @param {object}   config         - from src/config.js
 * @returns {{ added: number, skipped: number }}
 */
async function appendLeads(leads, config) {
  const sheets = await getSheetsClient();
  const { SPREADSHEET_ID, SHEET_NAME, COLUMNS } = config;

  await ensureHeaders(sheets, SPREADSHEET_ID, SHEET_NAME, COLUMNS);

  const existing = await getExistingBusinessNames(sheets, SPREADSHEET_ID, SHEET_NAME);

  const today = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'America/New_York',
  });

  const newRows = [];
  let skipped = 0;

  for (const lead of leads) {
    const normalizedName = lead.businessName.toLowerCase().trim();

    if (!normalizedName) {
      skipped++;
      continue;
    }

    if (existing.has(normalizedName)) {
      console.log(`  Skipping duplicate: ${lead.businessName}`);
      skipped++;
      continue;
    }

    // Add to dedup set so multiple hits for the same company in one run are also caught
    existing.add(normalizedName);

    // Row order must match COLUMNS in config.js
    newRows.push([
      today,              // Date Added
      lead.businessName,  // Business Name
      lead.firstName,     // Owner First Name
      lead.lastName,      // Owner Last Name
      lead.phone,         // Phone Number
      lead.city,          // City
      lead.website,       // Website
      '',                 // Called (blank — user fills in)
      '',                 // Notes  (blank — user fills in)
    ]);
  }

  if (newRows.length > 0) {
    const appendRange = `${SHEET_NAME}!A:I`;
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: appendRange,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: newRows },
    });
  }

  return { added: newRows.length, skipped };
}

/**
 * Quick connectivity test — reads sheet metadata and returns the sheet title.
 */
async function testConnection(spreadsheetId) {
  const sheets = await getSheetsClient();
  const result = await sheets.spreadsheets.get({ spreadsheetId });
  return result.data.properties.title;
}

module.exports = { appendLeads, testConnection };
