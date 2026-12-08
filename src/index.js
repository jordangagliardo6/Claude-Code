/**
 * HVAC Lead Generator — main entry point.
 *
 * Schedules the lead-fetch workflow to run every morning at 7:00 AM Eastern.
 * Run `npm start` to start the scheduler.
 * Run `npm run run-once` to execute immediately without waiting for the schedule.
 */

require('dotenv').config();

const cron = require('node-cron');
const config = require('./config');
const { searchLeads } = require('./apollo');
const { appendLeads } = require('./sheets');
const { sendAlert } = require('./notify');

/**
 * Core workflow — called by the scheduler each morning.
 * Pulls leads from Apollo, deduplicates against the sheet, and appends new rows.
 */
async function runWorkflow() {
  const startTime = new Date().toLocaleString('en-US', { timeZone: 'America/New_York' });
  console.log(`\n[${startTime}] Starting HVAC lead generation run...`);

  let leads = [];

  // --- Step 1: Fetch leads from Apollo.io ---
  try {
    console.log('Searching Apollo.io for HVAC contacts in Southwest Michigan...');
    leads = await searchLeads(config);
    console.log(`Apollo returned ${leads.length} contacts with phone numbers.`);

    if (leads.length === 0) {
      const msg =
        'Apollo.io returned 0 results with phone numbers for the current search criteria. ' +
        'You may want to widen the city list or industry keywords in src/config.js.';
      console.warn('[WARN]', msg);
      await sendAlert('Apollo returned 0 leads', msg, config.NOTIFICATION_EMAIL);
      return;
    }
  } catch (err) {
    const msg = `Apollo.io search failed: ${err.message}`;
    console.error('[ERROR]', msg);
    await sendAlert('Apollo API error', `${msg}\n\nStack:\n${err.stack}`, config.NOTIFICATION_EMAIL);
    return;
  }

  // --- Step 2: Append new leads to Google Sheets ---
  try {
    const { added, skipped } = await appendLeads(leads, config);
    const summary = `Run complete — ${added} new lead(s) added, ${skipped} duplicate(s) skipped.`;
    console.log(summary);

    if (added === 0) {
      await sendAlert(
        'No new leads added (all duplicates)',
        `All ${leads.length} Apollo results were already in the sheet. ` +
          'The lead list may be exhausted for the current filters.',
        config.NOTIFICATION_EMAIL
      );
    }
  } catch (err) {
    const msg = `Google Sheets write failed: ${err.message}`;
    console.error('[ERROR]', msg);
    await sendAlert('Sheets write error', `${msg}\n\nStack:\n${err.stack}`, config.NOTIFICATION_EMAIL);
  }
}

// --- Scheduler ---
console.log(
  `HVAC Lead Generator started. Scheduled to run at ${config.CRON_SCHEDULE} (${config.CRON_TIMEZONE}).`
);

cron.schedule(config.CRON_SCHEDULE, runWorkflow, {
  timezone: config.CRON_TIMEZONE,
});

// Keep the process alive so the scheduler keeps firing
process.on('SIGINT', () => {
  console.log('\nShutting down scheduler. Goodbye.');
  process.exit(0);
});
