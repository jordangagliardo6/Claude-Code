'use strict';

require('dotenv').config();
const { searchHvacLeads } = require('./apolloSearch');
const { appendLeads }     = require('./sheetsWriter');
const { sendErrorAlert }  = require('./emailAlert');
const logger              = require('./logger');

/**
 * Core workflow: search Apollo → deduplicate → write to Sheets.
 * Called by both the scheduler (index.js) and the one-shot runner (runOnce.js).
 *
 * @returns {{ fetched: number, appended: number, error: string|null }}
 */
async function runWorkflow() {
  const maxLeads = parseInt(process.env.MAX_LEADS_PER_RUN || '25', 10);

  logger.info('═════════════════════════════════════════');
  logger.info('  HVAC Lead Generation — Run Starting');
  logger.info(`  Max leads this run: ${maxLeads}`);
  logger.info('═════════════════════════════════════════');

  let leads = [];

  // ── Step 1: Fetch leads from Apollo ───────────────────────────────────────
  try {
    leads = await searchHvacLeads(maxLeads);
  } catch (err) {
    const msg = `Apollo.io search failed: ${err.message}`;
    logger.error(msg);
    await sendErrorAlert('Apollo search failed', `${msg}\n\nFull error:\n${err.stack}`);
    return { fetched: 0, appended: 0, error: msg };
  }

  if (!leads.length) {
    const msg = 'Apollo returned 0 leads with phone numbers for the current filters.';
    logger.warn(msg);
    await sendErrorAlert('No leads found', msg);
    return { fetched: 0, appended: 0, error: msg };
  }

  logger.info(`Apollo returned ${leads.length} leads with phone numbers.`);

  // ── Step 2: Write to Google Sheets ────────────────────────────────────────
  let appended = 0;
  try {
    appended = await appendLeads(leads);
  } catch (err) {
    const msg = `Google Sheets write failed: ${err.message}`;
    logger.error(msg);
    await sendErrorAlert('Google Sheets write failed', `${msg}\n\nFull error:\n${err.stack}`);
    return { fetched: leads.length, appended: 0, error: msg };
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  logger.info('─────────────────────────────────────────');
  logger.info(`  Run complete.`);
  logger.info(`  Leads fetched from Apollo : ${leads.length}`);
  logger.info(`  New rows added to sheet   : ${appended}`);
  logger.info(`  Duplicates skipped        : ${leads.length - appended}`);
  logger.info('─────────────────────────────────────────');

  return { fetched: leads.length, appended, error: null };
}

module.exports = { runWorkflow };
