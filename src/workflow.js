/**
 * Main workflow: search Apollo.io for HVAC leads, deduplicate, write to Google Sheets.
 */

require('dotenv').config();

const { searchLeads } = require('./apollo');
const { appendLeads } = require('./sheets');
const { sendErrorAlert } = require('./notify');

const MAX_LEADS_PER_RUN = parseInt(process.env.MAX_LEADS_PER_RUN || '25', 10);

async function runWorkflow() {
  const startTime = new Date().toISOString();
  console.log(`\n[${startTime}] Starting HVAC lead generation run...`);

  let leads = [];

  // --- Step 1: Fetch leads from Apollo ---
  try {
    console.log(`Searching Apollo.io for up to ${MAX_LEADS_PER_RUN} leads...`);
    leads = await searchLeads(MAX_LEADS_PER_RUN);
    console.log(`Apollo returned ${leads.length} contact(s).`);

    if (leads.length === 0) {
      const msg = 'Apollo.io returned 0 results for HVAC leads in SW Michigan.';
      console.warn('WARNING:', msg);
      await sendErrorAlert('Apollo returned 0 results', msg);
      return { status: 'warn', added: 0, reason: msg };
    }
  } catch (err) {
    const msg = `Apollo search failed: ${err.message}`;
    console.error('ERROR:', msg);
    await sendErrorAlert('Apollo search failed', msg);
    return { status: 'error', added: 0, reason: msg };
  }

  // --- Step 2: Write to Google Sheets ---
  let added = 0;
  try {
    added = await appendLeads(leads);
  } catch (err) {
    const msg = `Google Sheets write failed: ${err.message}`;
    console.error('ERROR:', msg);
    await sendErrorAlert('Google Sheets write failed', msg);
    return { status: 'error', added: 0, reason: msg };
  }

  const endTime = new Date().toISOString();
  console.log(`[${endTime}] Run complete. ${added} new lead(s) added.\n`);
  return { status: 'ok', added };
}

module.exports = { runWorkflow };

// Run immediately if called directly: `node src/workflow.js`
if (require.main === module) {
  runWorkflow()
    .then(result => {
      console.log('Result:', result);
      process.exit(result.status === 'error' ? 1 : 0);
    })
    .catch(err => {
      console.error('Unhandled error:', err);
      process.exit(1);
    });
}
