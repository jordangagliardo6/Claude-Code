/**
 * Google Sheets integration
 *
 * Reads the existing lead list, deduplicates by Business Name,
 * and appends new rows with today's date.
 *
 * Authentication: Google service account JSON stored at GOOGLE_CREDENTIALS_PATH.
 * See README.md → "Google Sheets Setup" for how to create one.
 */

const { google } = require('googleapis');
const fs = require('fs');
const config = require('./config');

// Column layout — do not reorder without also updating appendLeads()
const HEADERS = [
  'Date Added',       // A
  'Business Name',    // B
  'Owner First Name', // C
  'Owner Last Name',  // D
  'Phone Number',     // E
  'City',             // F
  'Website',          // G
  'Called',           // H  (left blank for you to fill in)
  'Notes',            // I  (left blank for you to fill in)
];

function buildAuth() {
  const credPath = config.google.credentialsPath;

  if (!fs.existsSync(credPath)) {
    throw new Error(
      `Google credentials file not found at "${credPath}".\n` +
      'Follow the "Google Sheets Setup" section in README.md to create a service account.'
    );
  }

  let credentials;
  try {
    credentials = JSON.parse(fs.readFileSync(credPath, 'utf8'));
  } catch (e) {
    throw new Error(`Could not parse credentials file at "${credPath}": ${e.message}`);
  }

  return new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

async function getSheetsClient() {
  return google.sheets({ version: 'v4', auth: buildAuth() });
}

// Write the header row if the sheet is blank or headers are missing
async function ensureHeaders(sheets) {
  const { spreadsheetId, sheetName } = config.google;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetName}!A1:I1`,
  });

  const firstRow = (res.data.values || [])[0] || [];

  if (firstRow[0] !== 'Date Added') {
    console.log('[Sheets] Sheet is empty — writing header row...');
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${sheetName}!A1:I1`,
      valueInputOption: 'RAW',
      requestBody: { values: [HEADERS] },
    });
  }
}

// Return a Set of business names already in the sheet (lowercase, trimmed)
async function loadExistingNames(sheets) {
  const { spreadsheetId, sheetName } = config.google;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetName}!B:B`, // Business Name column
  });

  const rows = res.data.values || [];
  // Row 0 is the header "Business Name" — skip it
  return new Set(rows.slice(1).map(r => (r[0] || '').toLowerCase().trim()));
}

/**
 * Append newLeads to the spreadsheet, skipping duplicates.
 * Returns { added, skipped } counts.
 */
async function appendLeads(newLeads) {
  const sheets = await getSheetsClient();
  const { spreadsheetId, sheetName } = config.google;

  await ensureHeaders(sheets);

  const existingNames = await loadExistingNames(sheets);
  console.log(`[Sheets] ${existingNames.size} existing entries loaded.`);

  if (newLeads.length === 0) {
    console.log('[Sheets] No leads to append.');
    return { added: 0, skipped: 0 };
  }

  const today = new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  });

  const rows = [];
  let skipped = 0;

  for (const lead of newLeads) {
    const key = lead.businessName.toLowerCase().trim();

    if (!key || existingNames.has(key)) {
      skipped++;
      continue;
    }

    rows.push([
      today,
      lead.businessName,
      lead.firstName,
      lead.lastName,
      lead.phone,
      lead.city,
      lead.website,
      '', // Called — left blank
      '', // Notes — left blank
    ]);

    existingNames.add(key); // prevent within-batch dupes
  }

  if (skipped > 0) {
    console.log(`[Sheets] Skipped ${skipped} duplicate(s).`);
  }

  if (rows.length === 0) {
    console.log('[Sheets] All leads were duplicates — nothing new to add.');
    return { added: 0, skipped };
  }

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${sheetName}!A:I`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: rows },
  });

  console.log(`[Sheets] ✓ Appended ${rows.length} new lead(s).`);
  return { added: rows.length, skipped };
}

module.exports = { appendLeads };
