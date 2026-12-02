/**
 * Google Sheets integration.
 *
 * Reads existing business names for duplicate detection, then appends new
 * leads in the column order defined in config.sheetColumns.
 *
 * Authentication: service account JSON key file pointed to by
 * GOOGLE_CREDENTIALS_PATH (default: ./google-credentials.json).
 * Share your spreadsheet with the service account's client_email address
 * and grant it Editor access.
 */

const { google } = require('googleapis');
const path = require('path');
const config = require('./config');

let _sheets = null;

/**
 * Returns an authenticated Google Sheets client (lazy singleton).
 */
async function getSheetsClient() {
  if (_sheets) return _sheets;

  const credPath = path.resolve(
    process.env.GOOGLE_CREDENTIALS_PATH || './google-credentials.json'
  );

  const auth = new google.auth.GoogleAuth({
    keyFile: credPath,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  _sheets = google.sheets({ version: 'v4', auth });
  return _sheets;
}

/**
 * Reads all values from a single column in the sheet.
 * Returns a Set of lowercase strings for fast lookup.
 *
 * @param {string} column  Column letter, e.g. 'B'
 * @returns {Set<string>}
 */
async function readColumn(column) {
  const sheets = await getSheetsClient();
  const sheetId = process.env.GOOGLE_SHEET_ID;
  if (!sheetId) throw new Error('GOOGLE_SHEET_ID is not set in environment');

  const range = `${config.sheetTabName}!${column}:${column}`;
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range,
  });

  const rows = res.data.values || [];
  // Skip header row (index 0), collect non-empty values
  return new Set(
    rows
      .slice(1)
      .map(r => (r[0] || '').toLowerCase().trim())
      .filter(Boolean)
  );
}

/**
 * Ensures the header row exists in the sheet.
 * Only writes if row 1 is completely empty to avoid overwriting data.
 */
async function ensureHeaders() {
  const sheets = await getSheetsClient();
  const sheetId = process.env.GOOGLE_SHEET_ID;

  const range = `${config.sheetTabName}!A1:${columnLetter(config.sheetColumns.length)}1`;
  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range,
  });

  if ((existing.data.values || []).length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: sheetId,
      range,
      valueInputOption: 'RAW',
      requestBody: { values: [config.sheetColumns] },
    });
    console.log('Headers written to sheet.');
  }
}

/**
 * Appends an array of lead objects to the sheet, skipping duplicates.
 *
 * @param {object[]} leads  Normalized lead objects from apollo.js
 * @returns {{ added: number, skipped: number }}
 */
async function appendLeads(leads) {
  const sheets = await getSheetsClient();
  const sheetId = process.env.GOOGLE_SHEET_ID;

  await ensureHeaders();

  // Load existing business names for dedup
  const existingNames = await readColumn(config.businessNameColumn);

  const newRows = [];
  let skipped = 0;

  for (const lead of leads) {
    const nameKey = lead.businessName.toLowerCase().trim();
    if (!nameKey || existingNames.has(nameKey)) {
      skipped++;
      continue;
    }
    existingNames.add(nameKey); // prevent dupes within this batch
    newRows.push(leadToRow(lead));
  }

  if (newRows.length > 0) {
    const range = `${config.sheetTabName}!A:${columnLetter(config.sheetColumns.length)}`;
    await sheets.spreadsheets.values.append({
      spreadsheetId: sheetId,
      range,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: newRows },
    });
  }

  return { added: newRows.length, skipped };
}

/**
 * Maps a lead object to an ordered array matching config.sheetColumns.
 */
function leadToRow(lead) {
  return [
    lead.dateAdded,
    lead.businessName,
    lead.firstName,
    lead.lastName,
    lead.phone,
    lead.city,
    lead.website,
    lead.called,
    lead.notes,
  ];
}

/**
 * Converts a 1-based column index to a letter (1→A, 2→B, … 26→Z, 27→AA).
 */
function columnLetter(n) {
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

module.exports = { appendLeads, readColumn };
