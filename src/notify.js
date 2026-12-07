/**
 * Error notifications via email (nodemailer / Gmail SMTP) or console fallback.
 * Set ALERT_EMAIL to enable email alerts.
 * Set SMTP_USER and SMTP_PASS for Gmail app-password auth.
 */

const ALERT_EMAIL = process.env.ALERT_EMAIL || '';

async function sendErrorAlert(subject, body) {
  const timestamp = new Date().toISOString();
  const fullMessage = `[HVAC Lead Workflow ERROR — ${timestamp}]\n\n${subject}\n\n${body}`;

  // Always log to console
  console.error('\n========================================');
  console.error('ALERT:', subject);
  console.error(fullMessage);
  console.error('========================================\n');

  if (!ALERT_EMAIL) return;

  try {
    // nodemailer is optional — only loaded when SMTP credentials are present
    const nodemailer = require('nodemailer'); // eslint-disable-line
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to: ALERT_EMAIL,
      subject: `[HVAC Leads] Error: ${subject}`,
      text: fullMessage,
    });

    console.log(`Error alert emailed to ${ALERT_EMAIL}`);
  } catch (err) {
    console.error('Failed to send email alert:', err.message);
    console.error('(Check SMTP_USER and SMTP_PASS in your .env file)');
  }
}

module.exports = { sendErrorAlert };
