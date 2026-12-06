/**
 * Error notifications via email
 *
 * Uses Gmail SMTP with an App Password (not your Google account password).
 * Configure SMTP_USER and SMTP_PASS in .env to enable.
 * If not configured, errors are logged to console only.
 */

const nodemailer = require('nodemailer');
const config = require('./config');

async function sendErrorNotification(subject, message, hint = '') {
  const { email } = config;

  // Always log to console regardless of email config
  console.error(`[Notify] ⚠️  ${subject}`);
  if (message) console.error(`[Notify]    ${message}`);
  if (hint) console.error(`[Notify]    Hint: ${hint}`);

  if (!email.smtpUser || !email.smtpPass) {
    console.warn('[Notify] Email credentials not set — skipping email alert.');
    console.warn('[Notify] Set SMTP_USER and SMTP_PASS in .env to enable email alerts.');
    return;
  }

  const transporter = nodemailer.createTransport({
    host: email.smtpHost,
    port: email.smtpPort,
    secure: email.smtpPort === 465,
    auth: { user: email.smtpUser, pass: email.smtpPass },
  });

  const timestamp = new Date().toLocaleString('en-US', { timeZone: 'America/New_York' });

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;">
      <h2 style="color:#cc0000;">⚠️ HVAC Lead Gen — Action Required</h2>
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="padding:6px 0;color:#666;">Time</td>
            <td style="padding:6px 0;">${timestamp} ET</td></tr>
        <tr><td style="padding:6px 0;color:#666;">Error</td>
            <td style="padding:6px 0;font-weight:bold;">${subject}</td></tr>
      </table>
      ${message
        ? `<pre style="background:#f5f5f5;padding:12px;border-radius:4px;white-space:pre-wrap;word-break:break-word;">${message}</pre>`
        : ''}
      ${hint
        ? `<p><strong>Suggestion:</strong> ${hint}</p>`
        : ''}
      <hr style="border:none;border-top:1px solid #eee;margin:20px 0;">
      <p style="color:#999;font-size:12px;">HVAC Lead Gen — Southwest Michigan</p>
    </div>
  `;

  await transporter.sendMail({
    from: email.from,
    to: email.to,
    subject: `[Lead Gen Alert] ${subject}`,
    html,
  });

  console.log(`[Notify] Email alert sent to ${email.to}`);
}

module.exports = { sendErrorNotification };
