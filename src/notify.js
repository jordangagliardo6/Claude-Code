/**
 * Error notification helper.
 *
 * Logs errors to the console and optionally sends an email alert via SMTP
 * when ALERT_EMAIL, SMTP_USER, and SMTP_PASS are set in the environment.
 *
 * Gmail users: generate an App Password at
 * https://support.google.com/accounts/answer/185833
 */

const nodemailer = require('nodemailer');

let _transporter = null;

function getTransporter() {
  if (_transporter) return _transporter;

  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!user || !pass) return null;

  _transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });

  return _transporter;
}

/**
 * Logs an error and sends an email alert if SMTP credentials are configured.
 *
 * @param {string} subject  Short description of what failed
 * @param {Error|string} error  The error object or message
 */
async function alertError(subject, error) {
  const message = error instanceof Error
    ? `${error.message}\n\n${error.stack || ''}`
    : String(error);

  console.error(`[LEADGEN ERROR] ${subject}`);
  console.error(message);

  const alertEmail = process.env.ALERT_EMAIL;
  const transporter = getTransporter();

  if (!alertEmail || !transporter) {
    console.warn('[LEADGEN] No email alert configured — set ALERT_EMAIL, SMTP_USER, SMTP_PASS to enable.');
    return;
  }

  try {
    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to: alertEmail,
      subject: `[LeadGen Alert] ${subject}`,
      text: [
        `Time: ${new Date().toISOString()}`,
        ``,
        `Error: ${subject}`,
        ``,
        message,
      ].join('\n'),
    });
    console.log(`[LEADGEN] Alert email sent to ${alertEmail}`);
  } catch (mailErr) {
    console.error('[LEADGEN] Failed to send alert email:', mailErr.message);
  }
}

/**
 * Logs a summary of a completed run to the console.
 */
function logRunSummary({ added, skipped, totalFetched, durationMs }) {
  const duration = (durationMs / 1000).toFixed(1);
  console.log(`[LEADGEN] Run complete — ${added} new leads added, ${skipped} duplicates skipped, ${totalFetched} fetched from Apollo. (${duration}s)`);
}

module.exports = { alertError, logRunSummary };
