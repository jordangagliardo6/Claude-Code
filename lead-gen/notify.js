/**
 * Error notification — logs to console and optionally sends an email alert.
 * Configure NOTIFICATION_EMAIL, SMTP_USER, and SMTP_PASS in .env to enable email.
 */
const nodemailer = require('nodemailer');

async function sendErrorNotification(error) {
  const timestamp = new Date().toISOString();
  const body =
    `Lead generation run FAILED at ${timestamp}\n\n` +
    `Error: ${error.message}\n\n` +
    `Stack trace:\n${error.stack}`;

  // Always log to console so it's visible in any host's log stream
  console.error('\n[ERROR NOTIFICATION]\n' + body + '\n');

  const to = process.env.NOTIFICATION_EMAIL;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!to || !user || !pass) {
    console.warn(
      '[WARN] Email alerts not configured. ' +
      'Set NOTIFICATION_EMAIL, SMTP_USER, SMTP_PASS in .env to enable them.'
    );
    return;
  }

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
    });

    await transporter.sendMail({
      from: `"HVAC Lead Gen" <${user}>`,
      to,
      subject: '[ALERT] HVAC Lead Gen Run Failed',
      text: body,
    });

    console.log(`[OK] Error alert emailed to ${to}`);
  } catch (mailErr) {
    console.error(`[WARN] Could not send email alert: ${mailErr.message}`);
  }
}

module.exports = { sendErrorNotification };
