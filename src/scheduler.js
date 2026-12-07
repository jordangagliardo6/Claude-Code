/**
 * Cron scheduler — runs the lead workflow every morning at 7:00 AM Eastern.
 *
 * Usage:
 *   node src/scheduler.js          # starts the long-running scheduler process
 *   node src/workflow.js           # run once immediately (for testing)
 *
 * To keep this running in production use pm2:
 *   pm2 start src/scheduler.js --name hvac-leads
 *   pm2 save && pm2 startup
 */

require('dotenv').config();
const cron = require('node-cron');
const { runWorkflow } = require('./workflow');

// 7:00 AM Eastern Time every day
// Cron runs in the server's local timezone unless TZ is set.
// Set TZ=America/New_York in your .env or system environment.
const CRON_SCHEDULE = process.env.CRON_SCHEDULE || '0 7 * * *';

console.log('HVAC Lead Scheduler starting...');
console.log(`Schedule: "${CRON_SCHEDULE}" (TZ=${process.env.TZ || 'system default'})`);
console.log('Next run will execute at 7:00 AM Eastern. Press Ctrl+C to stop.\n');

cron.schedule(CRON_SCHEDULE, async () => {
  try {
    await runWorkflow();
  } catch (err) {
    console.error('Scheduler caught unhandled error:', err);
  }
}, {
  timezone: 'America/New_York',
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Scheduler shutting down (SIGTERM)');
  process.exit(0);
});
process.on('SIGINT', () => {
  console.log('\nScheduler stopped.');
  process.exit(0);
});
