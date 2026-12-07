/**
 * Setup & connection test script.
 *
 * Run this BEFORE starting the scheduler to confirm both Apollo.io and
 * Google Sheets are configured correctly:
 *
 *   node setup.js
 *
 * What it checks:
 *  1. Required environment variables are present
 *  2. Apollo.io API key is valid (fires a 1-result test search)
 *  3. Google Sheets connection and write permission
 *  4. Header row exists (creates it if the sheet is empty)
 */

require('dotenv').config();
const { searchLeads } = require('./src/apollo');
const { ensureHeaders } = require('./src/sheets');

const REQUIRED_ENV = ['APOLLO_API_KEY', 'GOOGLE_SERVICE_ACCOUNT_PATH'];

async function main() {
  console.log('\n============================');
  console.log(' HVAC Lead Workflow — Setup');
  console.log('============================\n');

  // --- 1. Check env vars ---
  console.log('Step 1: Checking environment variables...');
  const missing = REQUIRED_ENV.filter(k => !process.env[k]);
  if (missing.length > 0) {
    console.error(`ERROR: Missing required env vars: ${missing.join(', ')}`);
    console.error('Copy .env.example to .env and fill in the values, then re-run setup.js\n');
    process.exit(1);
  }
  console.log('  ✓ APOLLO_API_KEY is set');
  console.log(`  ✓ GOOGLE_SERVICE_ACCOUNT_PATH = ${process.env.GOOGLE_SERVICE_ACCOUNT_PATH}`);
  if (process.env.ALERT_EMAIL) console.log(`  ✓ ALERT_EMAIL = ${process.env.ALERT_EMAIL}`);
  console.log();

  // --- 2. Test Apollo ---
  console.log('Step 2: Testing Apollo.io connection (1-result test query)...');
  try {
    const leads = await searchLeads(1);
    console.log(`  ✓ Apollo.io connected. Sample result: ${leads.length > 0 ? leads[0].businessName || '(unnamed)' : '(no results returned — check filters)'}`);
  } catch (err) {
    console.error(`  ✗ Apollo.io test failed: ${err.message}`);
    console.error('  Check your APOLLO_API_KEY in .env\n');
    process.exit(1);
  }
  console.log();

  // --- 3. Test Google Sheets ---
  console.log('Step 3: Testing Google Sheets connection...');
  const credPath = process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
  const fs = require('fs');
  if (!fs.existsSync(credPath)) {
    console.error(`  ✗ Credentials file not found at: ${credPath}`);
    console.error('  Download your service account JSON from Google Cloud Console and set GOOGLE_SERVICE_ACCOUNT_PATH\n');
    process.exit(1);
  }

  try {
    await ensureHeaders();
    const sheetId = process.env.SPREADSHEET_ID || '1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U';
    console.log(`  ✓ Google Sheets connected. Spreadsheet ID: ${sheetId}`);
    console.log(`  ✓ Header row verified.`);
  } catch (err) {
    console.error(`  ✗ Google Sheets test failed: ${err.message}`);
    console.error('  Make sure the service account has Editor access to the spreadsheet.\n');
    process.exit(1);
  }
  console.log();

  console.log('============================');
  console.log(' All checks passed!');
  console.log('============================');
  console.log('\nTo run the workflow once right now:');
  console.log('  node src/workflow.js\n');
  console.log('To start the daily 7 AM scheduler:');
  console.log('  node src/scheduler.js\n');
  console.log('To run as a background service (recommended):');
  console.log('  npm install -g pm2');
  console.log('  pm2 start src/scheduler.js --name hvac-leads');
  console.log('  pm2 save && pm2 startup\n');
}

main().catch(err => {
  console.error('Unexpected error during setup:', err);
  process.exit(1);
});
