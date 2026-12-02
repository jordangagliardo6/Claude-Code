/**
 * Scheduler entry point.
 *
 * Runs the lead generation workflow on the cron schedule defined by
 * CRON_SCHEDULE (default: 0 7 * * * = 7:00 AM daily).
 *
 * The cron expression is interpreted in Eastern Time (America/New_York).
 *
 * Usage:
 *   node src/index.js          — start the scheduler (runs continuously)
 *   node src/workflow.js       — run once immediately (for testing)
 *   node src/verify.js         — verify API connections before first run
 */

require('dotenv').config();

const cron = require('node-cron');
const { run } = require('./workflow');

const schedule = process.env.CRON_SCHEDULE || '0 7 * * *';

// Validate cron expression before scheduling
if (!cron.validate(schedule)) {
  console.error(`[LEADGEN] Invalid cron schedule: "${schedule}"`);
  process.exit(1);
}

console.log(`[LEADGEN] Scheduler started. Next run: ${getNextRunTime(schedule)}`);
console.log(`[LEADGEN] Schedule: "${schedule}" (America/New_York — 7:00 AM Eastern daily by default)`);
console.log(`[LEADGEN] Max leads per run: ${process.env.MAX_LEADS_PER_RUN || 25}`);
console.log(`[LEADGEN] Press Ctrl+C to stop.\n`);

cron.schedule(schedule, async () => {
  console.log(`\n[LEADGEN] Scheduled run triggered at ${new Date().toISOString()}`);
  await run();
  console.log(`[LEADGEN] Next run: ${getNextRunTime(schedule)}`);
}, {
  timezone: 'America/New_York',
});

/**
 * Returns a human-readable string for when the cron next fires.
 * This is an approximation — node-cron doesn't expose a "next fire" method.
 */
function getNextRunTime(expression) {
  // Parse "minute hour * * *" for the common daily case
  const parts = expression.trim().split(/\s+/);
  if (parts.length === 5) {
    const [min, hour] = parts;
    if (!isNaN(hour) && !isNaN(min)) {
      const now = new Date();
      const next = new Date();
      next.setHours(parseInt(hour, 10), parseInt(min, 10), 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      return next.toLocaleString('en-US', { timeZone: 'America/New_York' }) + ' Eastern';
    }
  }
  return '(see cron expression)';
}
