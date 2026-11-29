'use strict';

require('dotenv').config();

const cron = require('node-cron');
const { searchLeads } = require('./src/apollo');
const { writeLeads } = require('./src/sheets');
const { sendErrorAlert } = require('./src/notify');

const MAX_LEADS = parseInt(process.env.MAX_LEADS_PER_RUN || '25', 10);
const CRON_SCHEDULE = process.env.CRON_SCHEDULE || '0 12 * * *'; // 7:00 AM ET (UTC-5)

// ─────────────────────────────────────────────────────────────────────────────
// Main workflow function
// ─────────────────────────────────────────────────────────────────────────────
async function runWorkflow() {
  const startedAt = new Date().toISOString();
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`[Run] Starting HVAC lead generation — ${startedAt}`);
  console.log(`[Run] Max leads this run: ${MAX_LEADS}`);
  console.log(`${'─'.repeat(60)}`);

  let leads = [];

  // Step 1: Pull leads from Apollo.io
  try {
    leads = await searchLeads(MAX_LEADS);
  } catch (err) {
    await sendErrorAlert(
      'Apollo.io search failed',
      `Error fetching leads from Apollo.io:\n${err.message}\n\nCheck your APOLLO_API_KEY and network connection.`
    );
    return;
  }

  if (leads.length === 0) {
    await sendErrorAlert(
      'Apollo returned no results',
      'The Apollo.io search completed but returned 0 leads.\n\n' +
      'Possible causes:\n' +
      '  • Apollo free tier search limit reached (check your usage dashboard)\n' +
      '  • Search filters are too narrow — consider broadening the city list\n' +
      '  • Apollo index may have sparse coverage for this region today'
    );
    return;
  }

  console.log(`\n[Run] Apollo returned ${leads.length} leads — writing to sheet...`);

  // Step 2: Write to Google Sheets (dedup included)
  let stats;
  try {
    stats = await writeLeads(leads);
  } catch (err) {
    await sendErrorAlert(
      'Google Sheets write failed',
      `Error writing leads to Google Sheets:\n${err.message}\n\n` +
      'Common fixes:\n' +
      '  • Run "node scripts/setup-auth.js" to refresh your Google credentials\n' +
      `  • Confirm GOOGLE_SPREADSHEET_ID is correct: ${process.env.GOOGLE_SPREADSHEET_ID}`
    );
    return;
  }

  // Step 3: Log summary
  const duration = ((Date.now() - new Date(startedAt).getTime()) / 1000).toFixed(1);
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`[Run] Done in ${duration}s`);
  console.log(`[Run] Added:   ${stats.added} new leads`);
  console.log(`[Run] Skipped: ${stats.skipped} duplicates`);
  console.log(`[Run] Sheet:   https://docs.google.com/spreadsheets/d/${process.env.GOOGLE_SPREADSHEET_ID}/edit`);
  console.log(`${'─'.repeat(60)}\n`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Entry point
// ─────────────────────────────────────────────────────────────────────────────
const runNow = process.argv.includes('--now');

if (runNow) {
  // Test / first-run mode: execute immediately and exit
  runWorkflow()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Fatal]', err.message);
      process.exit(1);
    });
} else {
  // Scheduled mode: register cron job and keep process alive
  console.log(`[Scheduler] HVAC lead bot started`);
  console.log(`[Scheduler] Schedule: "${CRON_SCHEDULE}" (UTC)`);
  console.log(`[Scheduler] That's 7:00 AM Eastern Time`);
  console.log(`[Scheduler] Waiting for next run...\n`);

  if (!cron.validate(CRON_SCHEDULE)) {
    console.error(`[Scheduler] Invalid CRON_SCHEDULE: "${CRON_SCHEDULE}"`);
    process.exit(1);
  }

  cron.schedule(CRON_SCHEDULE, () => {
    runWorkflow().catch((err) => {
      console.error('[Fatal unhandled]', err.message);
      sendErrorAlert('Unhandled workflow error', err.stack || err.message).catch(() => {});
    });
  });
}
