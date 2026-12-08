/**
 * Pre-flight connection test — verify Apollo.io and Google Sheets are reachable
 * before the first scheduled run.
 *
 *   node src/test-connection.js
 *   npm run test-connection
 */

require('dotenv').config();

const axios = require('axios');
const { testConnection } = require('./sheets');
const config = require('./config');

async function main() {
  let apolloOk = false;
  let sheetsOk = false;

  // --- Test Apollo.io ---
  console.log('Testing Apollo.io API key...');
  try {
    const res = await axios.post(
      'https://api.apollo.io/v1/auth/health',
      { api_key: process.env.APOLLO_API_KEY },
      { headers: { 'Content-Type': 'application/json' }, timeout: 10000 }
    );
    if (res.data?.is_logged_in) {
      console.log('  Apollo.io: CONNECTED');
      apolloOk = true;
    } else {
      console.error('  Apollo.io: auth check returned unexpected response:', res.data);
    }
  } catch (err) {
    console.error('  Apollo.io: FAILED —', err.message);
  }

  // --- Test Google Sheets ---
  console.log('Testing Google Sheets connection...');
  try {
    const title = await testConnection(config.SPREADSHEET_ID);
    console.log(`  Google Sheets: CONNECTED — "${title}"`);
    sheetsOk = true;
  } catch (err) {
    console.error('  Google Sheets: FAILED —', err.message);
    if (err.message.includes('credentials.json')) {
      console.error(
        '  → Make sure credentials.json is in the project root (see README for setup steps).'
      );
    }
    if (err.message.includes('403')) {
      console.error(
        '  → Share the spreadsheet with your service account email (Editor access).'
      );
    }
  }

  console.log('');
  if (apolloOk && sheetsOk) {
    console.log('All connections OK. The scheduler is ready to run.');
  } else {
    console.error('One or more connections failed. Fix the issues above before starting the scheduler.');
    process.exit(1);
  }
}

main();
