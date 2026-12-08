/**
 * Email notification helper.
 *
 * Sends an alert when Apollo returns no results or a Sheets write fails.
 * Uses Gmail SMTP with an app password (set GMAIL_USER and GMAIL_PASS in .env).
 *
 * To generate a Gmail app password:
 * myaccount.google.com/apppasswords  (requires 2FA to be enabled)
 */

const nodemailer = require('nodemailer');

/**
 * Send an error alert email.
 *
 * @param {string} subject - email subject
 * @param {string} message - plain-text body
 * @param {string} to      - recipient address
 */
async function sendAlert(subject, message, to) {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_PASS;

  if (!user || !pass) {
    // Graceful fallback — log to console instead of crashing the job
    console.error('[ALERT] Gmail credentials not set. Email not sent.');
    console.error(`[ALERT] Subject: ${subject}`);
    console.error(`[ALERT] Body: ${message}`);
    return;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });

  await transporter.sendMail({
    from: `HVAC Lead Bot <${user}>`,
    to,
    subject: `[HVAC Lead Bot] ${subject}`,
    text: `${message}\n\n---\nSent by hvac-lead-generator running on ${new Date().toISOString()}`,
  });

  console.log(`Alert email sent to ${to}: ${subject}`);
}

module.exports = { sendAlert };
