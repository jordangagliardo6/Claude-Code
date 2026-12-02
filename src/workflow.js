/**
 * Core workflow: fetch leads from Apollo → deduplicate → write to Google Sheets.
 *
 * Run once manually:  node src/workflow.js --once
 * Called by scheduler: require('./workflow').run()
 */

require('dotenv').config();

const { fetchLeads } = require('./apollo');
const { appendLeads } = require('./sheets');
const { alertError, logRunSummary } = require('./notify');
const config = require('./config');

/**
 * Runs one full lead generation cycle.
 * Returns a summary object; never throws — errors are logged and alerted instead.
 */
async function run() {
  const startTime = Date.now();
  console.log(`[LEADGEN] Starting run at ${new Date().toISOString()}`);

  let leads = [];
  let result = { added: 0, skipped: 0, totalFetched: 0, error: null };

  // ── Step 1: Fetch from Apollo ───────────────────────────────────────────────
  try {
    leads = await fetchLeads(config.maxLeadsPerRun);
    result.totalFetched = leads.length;
    console.log(`[LEADGEN] Apollo returned ${leads.length} qualifying contacts`);

    if (leads.length === 0) {
      await alertError(
        'Apollo returned 0 results',
        'The search returned no HVAC contacts in SW Michigan. This may indicate a quota limit, API key issue, or Apollo search filters need adjustment.'
      );
      result.error = 'Apollo returned 0 results';
      return result;
    }
  } catch (err) {
    await alertError('Apollo.io API request failed', err);
    result.error = err.message;
    return result;
  }

  // ── Step 2: Write to Google Sheets ─────────────────────────────────────────
  try {
    const { added, skipped } = await appendLeads(leads);
    result.added = added;
    result.skipped = skipped;
  } catch (err) {
    await alertError('Google Sheets write failed', err);
    result.error = err.message;
    return result;
  }

  // ── Step 3: Summary ─────────────────────────────────────────────────────────
  result.durationMs = Date.now() - startTime;
  logRunSummary(result);
  return result;
}

// Allow running directly: node src/workflow.js --once
if (require.main === module) {
  run().then(result => {
    if (result.error) process.exit(1);
  });
}

module.exports = { run };
