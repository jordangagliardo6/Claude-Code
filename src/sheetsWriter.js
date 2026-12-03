'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const logger = require('./logger');

// OAuth2 scopes needed
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

// Column index (0-based) for Business Name — used for duplicate checking
const BUSINESS_NAME_COL = 1; // Column B (0-indexed)

// Sheet column order (must match the spreadsheet header row exactly)
// Date Added | Business Name | Owner First | Owner Last | Phone | City | Website | Called | Notes
const COLUMNS = [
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

/**
 * Build an authenticated Google Sheets client using stored OAuth2 token.
 * Throws if credentials or token file are missing.
 */
function buildSheetsClient() {
  const credPath = path.resolve(
    process.env.GOOGLE_CREDENTIALS_PATH || './credentials/google-credentials.json'
  );
  const tokenPath = path.resolve(
    process.env.GOOGLE_TOKEN_PATH || './credentials/google-token.json'
  );

  if (!fs.existsSync(credPath)) {
    throw new Error(
      `Google credentials file not found at ${credPath}.\n` +
      'Run: node src/authorize.js  to generate it.'
    );
  }
  if (!fs.existsSync(tokenPath)) {
    throw new Error(
      `Google token file not found at ${tokenPath}.\n` +
      'Run: node src/authorize.js  to complete OAuth and save the token.'
    );
  }

  const credentials = JSON.parse(fs.readFileSync(credPath, 'utf8'));
  const token = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));

  const { client_secret, client_id, redirect_uris } = credentials.installed || credentials.web;
  const auth = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);
  auth.setCredentials(token);

  return google.sheets({ version: 'v4', auth });
}

/**
 * Read all existing Business Names from the sheet.
 * Returns a Set of lowercase names for fast duplicate lookup.
 */
async function fetchExistingBusinessNames(sheets, sheetId, tabName) {
  const range = `${tabName}!B:B`; // Business Name is column B

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range,
  });

  const rows = res.data.values || [];
  const names = new Set();

  // Skip header row (row 0)
  for (let i = 1; i < rows.length; i++) {
    const name = (rows[i][0] || '').trim().toLowerCase();
    if (name) names.add(name);
  }

  logger.info(`Found ${names.size} existing businesses in sheet.`);
  return names;
}

/**
 * Ensure the sheet has the correct header row in row 1.
 * Only writes headers if the sheet is completely empty.
 */
async function ensureHeaders(sheets, sheetId, tabName) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range: `${tabName}!A1:I1`,
  });

  const firstRow = (res.data.values || [])[0] || [];
  if (firstRow.length === 0) {
    logger.info('Sheet appears empty — writing header row.');
    await sheets.spreadsheets.values.update({
      spreadsheetId: sheetId,
      range: `${tabName}!A1:I1`,
      valueInputOption: 'RAW',
      requestBody: { values: [COLUMNS] },
    });
  }
}

/**
 * Append new leads to the Google Sheet.
 * Deduplicates against existing Business Names.
 *
 * @param {Array}  leads   Normalized lead objects from apolloSearch.js
 * @returns {number}       Number of rows actually appended
 */
async function appendLeads(leads) {
  const sheetId  = process.env.GOOGLE_SHEET_ID;
  const tabName  = process.env.GOOGLE_SHEET_TAB || 'Leads';

  if (!sheetId) {
    throw new Error('GOOGLE_SHEET_ID is not set in environment variables.');
  }

  const sheets = buildSheetsClient();
  await ensureHeaders(sheets, sheetId, tabName);

  const existing = await fetchExistingBusinessNames(sheets, sheetId, tabName);

  const today = new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    timeZone: 'America/New_York',
  });

  const newRows = [];
  const skipped = [];

  for (const lead of leads) {
    const key = lead.businessName.trim().toLowerCase();
    if (existing.has(key)) {
      skipped.push(lead.businessName);
      continue;
    }
    // Build row in COLUMNS order
    newRows.push([
      today,              // Date Added
      lead.businessName,  // Business Name
      lead.firstName,     // Owner First Name
      lead.lastName,      // Owner Last Name
      lead.phone,         // Phone Number
      lead.city,          // City
      lead.website,       // Website
      '',                 // Called (blank)
      '',                 // Notes (blank)
    ]);
    // Add to existing set so the same name from this batch won't be added twice
    existing.add(key);
  }

  if (skipped.length) {
    logger.info(`Skipped ${skipped.length} duplicate(s): ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''}`);
  }

  if (!newRows.length) {
    logger.info('No new leads to append — all were duplicates.');
    return 0;
  }

  logger.info(`Appending ${newRows.length} new lead(s) to "${tabName}" tab…`);

  await sheets.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: `${tabName}!A:I`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: newRows },
  });

  logger.info(`Successfully appended ${newRows.length} new lead(s).`);
  return newRows.length;
}

module.exports = { appendLeads, COLUMNS };
