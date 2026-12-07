/**
 * Google Sheets integration for the HVAC lead tracker.
 *
 * Authentication: uses a Google Service Account JSON file.
 * Set GOOGLE_SERVICE_ACCOUNT_PATH to the path of that file (default: ./credentials.json).
 * Share the target spreadsheet with the service account's email address.
 *
 * Column layout (A–I):
 *   A: Date Added | B: Business Name | C: Owner First Name | D: Owner Last Name
 *   E: Phone Number | F: City | G: Website | H: Called | I: Notes
 */

const { google } = require('googleapis');
const path = require('path');

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U';
const SHEET_NAME = process.env.SHEET_NAME || 'Sheet1';

const HEADERS = [
  'Date Added',
  'Business Name',
  'Owner First Name',
  'Owner Last Name',
  'Phone Number',
  'City',
  'Website',
  'Called',
  'Notes',
];

let _sheetsClient = null;

async function getSheetsClient() {
  if (_sheetsClient) return _sheetsClient;

  const credPath = process.env.GOOGLE_SERVICE_ACCOUNT_PATH || path.join(process.cwd(), 'credentials.json');
  const auth = new google.auth.GoogleAuth({
    keyFile: credPath,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  _sheetsClient = google.sheets({ version: 'v4', auth });
  return _sheetsClient;
}

/** Read all rows (including header) from the sheet. */
async function getAllRows() {
  const sheets = await getSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A:I`,
  });
  return res.data.values || [];
}

/** Ensure the header row exists; create it if the sheet is empty. */
async function ensureHeaders() {
  const rows = await getAllRows();
  if (rows.length === 0 || rows[0][0] !== 'Date Added') {
    const sheets = await getSheetsClient();
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_NAME}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: [HEADERS] },
    });
    console.log('Headers written to sheet.');
    return [];
  }
  return rows.slice(1); // skip header
}

/**
 * Returns the set of business names already in the sheet (lowercase, trimmed).
 * Used to prevent duplicate entries.
 */
async function getExistingBusinessNames() {
  const rows = await getAllRows();
  if (rows.length <= 1) return new Set();
  // Business Name is column B (index 1)
  return new Set(rows.slice(1).map(r => (r[1] || '').toLowerCase().trim()));
}

/**
 * Append new leads to the sheet, skipping duplicates.
 * Returns the number of rows actually appended.
 */
async function appendLeads(leads) {
  if (!leads || leads.length === 0) return 0;

  await ensureHeaders();
  const existing = await getExistingBusinessNames();

  const today = new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    timeZone: 'America/New_York',
  });

  const newRows = [];
  const skipped = [];

  for (const lead of leads) {
    const key = (lead.businessName || '').toLowerCase().trim();
    if (!key) continue;
    if (existing.has(key)) {
      skipped.push(lead.businessName);
      continue;
    }
    newRows.push([
      today,
      lead.businessName,
      lead.firstName,
      lead.lastName,
      lead.phone,
      lead.city,
      lead.website,
      '', // Called — blank
      '', // Notes — blank
    ]);
    existing.add(key); // prevent dups within the same batch
  }

  if (skipped.length > 0) {
    console.log(`Skipped ${skipped.length} duplicate(s): ${skipped.join(', ')}`);
  }

  if (newRows.length === 0) {
    console.log('No new leads to append.');
    return 0;
  }

  const sheets = await getSheetsClient();
  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A:I`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: newRows },
  });

  console.log(`Appended ${newRows.length} new lead(s) to the sheet.`);
  return newRows.length;
}

module.exports = { appendLeads, ensureHeaders, getExistingBusinessNames };
