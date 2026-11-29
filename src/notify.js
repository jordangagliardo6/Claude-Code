'use strict';

const nodemailer = require('nodemailer');

/**
 * Send an error alert email via Gmail.
 * Falls back to console.error if email credentials aren't configured.
 */
async function sendErrorAlert(subject, body) {
  const to = process.env.NOTIFICATION_EMAIL;
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;

  // Always log to console regardless of email config
  console.error(`\n[ALERT] ${subject}`);
  console.error(body);
  console.error('');

  if (!user || !pass || !to) {
    console.error('[Notify] Email not configured — set GMAIL_USER, GMAIL_APP_PASSWORD, NOTIFICATION_EMAIL in .env');
    return;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });

  try {
    await transporter.sendMail({
      from: `"HVAC Lead Bot" <${user}>`,
      to,
      subject: `[HVAC Leads] ${subject}`,
      text: `${body}\n\nTimestamp: ${new Date().toISOString()}`,
    });
    console.log(`[Notify] Alert email sent to ${to}`);
  } catch (err) {
    console.error(`[Notify] Failed to send email: ${err.message}`);
  }
}

module.exports = { sendErrorAlert };
