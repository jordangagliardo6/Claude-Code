/**
 * Run the lead generation workflow immediately — no scheduler, exits when done.
 * Use this for one-off runs or to verify everything is working.
 *
 *   node src/run-once.js
 *   npm run run-once
 */

require('dotenv').config();

const config = require('./config');
const { searchLeads } = require('./apollo');
const { appendLeads } = require('./sheets');
const { sendAlert } = require('./notify');

(async () => {
  console.log('Running HVAC lead generation once...\n');

  let leads;
  try {
    leads = await searchLeads(config);
    console.log(`Apollo returned ${leads.length} contacts with phone numbers.`);
    if (leads.length === 0) {
      console.warn('No leads returned — check city list and industry keywords in config.js.');
      process.exit(0);
    }
  } catch (err) {
    console.error('Apollo error:', err.message);
    await sendAlert('Apollo API error (run-once)', err.message, config.NOTIFICATION_EMAIL);
    process.exit(1);
  }

  try {
    const { added, skipped } = await appendLeads(leads, config);
    console.log(`Done — ${added} new lead(s) added, ${skipped} duplicate(s) skipped.`);
  } catch (err) {
    console.error('Sheets error:', err.message);
    await sendAlert('Sheets write error (run-once)', err.message, config.NOTIFICATION_EMAIL);
    process.exit(1);
  }
})();
