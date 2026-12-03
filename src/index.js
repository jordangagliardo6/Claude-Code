/**
 * HVAC Lead Bot — Daily Scheduler
 *
 * Runs the lead generation workflow on a cron schedule (default: 7am Eastern daily).
 *
 * Usage:
 *   npm start                    ← starts and keeps running
 *   CRON_SCHEDULE="0 9 * * *" npm start   ← override to 9am
 */

'use strict';

require('dotenv').config();
const cron       = require('node-cron');
const { runWorkflow }   = require('./workflow');
const logger     = require('./logger');

// Default: 7:00am every day
// node-cron runs in the server's local timezone.
// If your server is UTC, use "0 12 * * *" for 7am Eastern (UTC-5) or
// "0 11 * * *" for EST (UTC-5) / "0 11 * * *" for EDT (UTC-4).
// Easiest fix: set TZ=America/New_York in your .env or system environment.
const CRON_SCHEDULE = process.env.CRON_SCHEDULE || '0 7 * * *';

logger.info('══════════════════════════════════════════');
logger.info('  HVAC Lead Bot scheduler starting…');
logger.info(`  Schedule  : ${CRON_SCHEDULE}`);
logger.info(`  Timezone  : ${process.env.TZ || 'system default (set TZ=America/New_York)'}`);
logger.info(`  Max leads : ${process.env.MAX_LEADS_PER_RUN || 25} per run`);
logger.info('══════════════════════════════════════════');

if (!cron.validate(CRON_SCHEDULE)) {
  logger.error(`Invalid cron expression: "${CRON_SCHEDULE}" — check CRON_SCHEDULE in .env`);
  process.exit(1);
}

cron.schedule(
  CRON_SCHEDULE,
  async () => {
    logger.info('Cron triggered — starting workflow…');
    try {
      await runWorkflow();
    } catch (err) {
      // runWorkflow handles its own errors; this is a safety net
      logger.error('Unhandled error in scheduled run', err.message);
    }
  },
  {
    timezone: process.env.TZ || 'America/New_York',
  }
);

logger.info('Scheduler is running. Waiting for next scheduled time…');
logger.info('Press Ctrl+C to stop.\n');
