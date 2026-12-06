/**
 * HVAC Lead Generation — Southwest Michigan
 *
 * Runs at 7:00 AM Eastern daily via node-cron.
 * Pulls up to 25 owner/decision-maker contacts from Apollo.io
 * and appends new ones to your Google Sheet.
 *
 * Usage:
 *   node index.js           — start the scheduler (runs 7 AM ET daily)
 *   node index.js --test    — verify Apollo + Google Sheets connections
 *   node index.js --now     — run one cycle immediately, then exit
 */

require('dotenv').config();
const cron = require('node-cron');
const { fetchLeads } = require('./apollo');
const { appendLeads } = require('./sheets');
const { sendErrorNotification } = require('./notify');
const config = require('./config');

async function runLeadGen() {
  const start = new Date();
  const startLabel = start.toLocaleString('en-US', { timeZone: 'America/New_York' });

  console.log('\n' + '═'.repeat(60));
  console.log(`HVAC Lead Gen  |  ${startLabel} ET`);
  console.log('═'.repeat(60));

  try {
    // ── Step 1: Fetch leads from Apollo.io ───────────────────────
    const leads = await fetchLeads();

    if (leads.length === 0) {
      await sendErrorNotification(
        'Apollo returned 0 leads',
        'No contacts matched the current filters (industry + size + location + phone required).',
        'Check your Apollo account credits, adjust filters in config.js, or verify the API key.'
      );
      return;
    }

    // ── Step 2: Write new leads to Google Sheets (skip dupes) ────
    const result = await appendLeads(leads);

    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    console.log(
      `\n✓ Done in ${elapsed}s — ${result.added} added, ${result.skipped} skipped (duplicates)`
    );

  } catch (err) {
    let detail = err.message || String(err);
    if (err.response) {
      detail += `\nHTTP ${err.response.status}: ${JSON.stringify(err.response.data || {}).slice(0, 500)}`;
    }

    console.error('\n✗ Run failed:', detail);

    try {
      await sendErrorNotification('Lead gen run failed', detail);
    } catch (notifyErr) {
      console.error('Also failed to send error email:', notifyErr.message);
    }
  }
}

async function testConnections() {
  console.log('\n── Connection Test ──────────────────────────────────────\n');

  // Test Apollo
  console.log('1/2  Apollo.io API...');
  try {
    const leads = await fetchLeads();
    console.log(`     ✓ Connected — ${leads.length} leads returned`);
    if (leads.length > 0) {
      const s = leads[0];
      console.log(`     Sample: ${s.businessName} | ${s.firstName} ${s.lastName} | ${s.phone} | ${s.city}`);
    }
  } catch (err) {
    console.error(`     ✗ Failed: ${err.message}`);
  }

  // Test Google Sheets (dry run with empty array — just tests auth + sheet access)
  console.log('\n2/2  Google Sheets...');
  try {
    await appendLeads([]);
    console.log(`     ✓ Connected — sheet is reachable`);
    console.log(`     Sheet: https://docs.google.com/spreadsheets/d/${config.google.spreadsheetId}/edit`);
  } catch (err) {
    console.error(`     ✗ Failed: ${err.message}`);
  }

  console.log('\n────────────────────────────────────────────────────────');
  console.log('If both show ✓ you are ready. Run "node index.js" to start the scheduler.\n');
}

// ── Entry point ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);

if (args.includes('--test')) {
  testConnections();

} else if (args.includes('--now')) {
  // One-shot run: useful for cron systems that handle their own scheduling
  runLeadGen().then(() => process.exit(0)).catch(() => process.exit(1));

} else {
  // Persistent scheduler: 7:00 AM Eastern Time every day
  const expr = config.schedule.cronExpression;
  console.log(`\nHVAC Lead Gen scheduler started.`);
  console.log(`Schedule: "${expr}" — fires at 7:00 AM Eastern daily`);
  console.log(`Sheet: https://docs.google.com/spreadsheets/d/${config.google.spreadsheetId}/edit`);
  console.log('Press Ctrl+C to stop.\n');

  cron.schedule(expr, runLeadGen, { timezone: 'America/New_York' });
}
