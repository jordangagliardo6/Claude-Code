/**
 * HVAC Lead Gen — SW Michigan
 *
 * Runs at 7 AM Eastern every day, pulls up to 25 new leads from Apollo.io,
 * and appends them to the Google Sheet (skipping duplicates).
 *
 * Usage:
 *   npm start              — start the scheduler (runs daily at 7am ET)
 *   npm run run-now        — trigger one run immediately and exit
 *   npm run test-connections — verify Apollo + Sheets before first real run
 */

require('dotenv').config();

const cron = require('node-cron');
const { searchLeads, testConnection: testApollo } = require('./apollo');
const { getExistingBusinessNames, appendLeads, testConnection: testSheets } = require('./sheets');
const { sendErrorNotification } = require('./notify');

const MAX_LEADS_PER_RUN = 25;

async function runLeadGeneration() {
  const started = new Date();
  const runDate = started.toLocaleDateString('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  });

  console.log(`\n[${started.toISOString()}] Starting lead generation run…`);

  try {
    // Load existing business names to deduplicate
    const existing = await getExistingBusinessNames();
    console.log(`Sheet has ${existing.size} existing businesses.`);

    // Fetch more than we need so there's room to filter duplicates out
    const fetchLimit = MAX_LEADS_PER_RUN + existing.size + 10;
    console.log(`Querying Apollo.io (up to ${fetchLimit} candidates)…`);
    const rawLeads = await searchLeads(fetchLimit);
    console.log(`Apollo returned ${rawLeads.length} candidates with phone numbers.`);

    // Deduplicate by business name (case-insensitive)
    const newLeads = rawLeads
      .filter(l => l.businessName && !existing.has(l.businessName.toLowerCase()))
      .slice(0, MAX_LEADS_PER_RUN);

    if (newLeads.length === 0) {
      console.log('No new leads to add this run — all results already in sheet.');
      return;
    }

    await appendLeads(newLeads, runDate);
    const elapsed = ((Date.now() - started) / 1000).toFixed(1);
    console.log(`[OK] Added ${newLeads.length} new leads in ${elapsed}s.`);

  } catch (err) {
    console.error(`[FAIL] ${err.message}`);
    await sendErrorNotification(err);
  }
}

async function testConnections() {
  console.log('\nTesting connections…\n');

  // Apollo.io
  try {
    await testApollo();
    console.log('  ✓  Apollo.io  — authenticated');
  } catch (err) {
    console.error(`  ✗  Apollo.io  — ${err.message}`);
    process.exitCode = 1;
  }

  // Google Sheets
  try {
    const title = await testSheets();
    console.log(`  ✓  Google Sheets — connected to "${title}"`);
  } catch (err) {
    console.error(`  ✗  Google Sheets — ${err.message}`);
    process.exitCode = 1;
  }

  if (!process.exitCode) {
    console.log('\nAll connections OK. The scheduler is ready to run.\n');
  } else {
    console.log('\nFix the errors above, then re-run npm run test-connections.\n');
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);

if (args.includes('--test')) {
  testConnections();
} else if (args.includes('--run')) {
  runLeadGeneration().then(() => process.exit(0)).catch(err => {
    console.error(err.message);
    process.exit(1);
  });
} else {
  // Scheduler mode: runs at 7:00 AM Eastern Time every day
  // Cron expression (America/New_York): minute hour day month weekday
  cron.schedule('0 7 * * *', runLeadGeneration, {
    scheduled: true,
    timezone: 'America/New_York',
  });

  console.log('Scheduler started. Next run: today at 7:00 AM Eastern Time.');
  console.log('Use Ctrl+C to stop, or npm run run-now to trigger immediately.\n');
}
