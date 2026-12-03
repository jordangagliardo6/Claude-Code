'use strict';

require('dotenv').config();
const nodemailer = require('nodemailer');
const logger = require('./logger');

/**
 * Send an error alert email to ALERT_EMAIL.
 * Silently skips if ALERT_EMAIL or GMAIL credentials are not configured.
 */
async function sendErrorAlert(subject, body) {
  const { ALERT_EMAIL, GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;

  if (!ALERT_EMAIL || !GMAIL_USER || !GMAIL_APP_PASSWORD) {
    logger.warn('Email alerts not configured — skipping alert email.');
    return;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_APP_PASSWORD,
    },
  });

  try {
    await transporter.sendMail({
      from: `"HVAC Lead Bot" <${GMAIL_USER}>`,
      to: ALERT_EMAIL,
      subject: `[Lead Bot] ${subject}`,
      text: body,
    });
    logger.info(`Alert email sent to ${ALERT_EMAIL}`);
  } catch (err) {
    logger.error('Failed to send alert email', err.message);
  }
}

module.exports = { sendErrorAlert };
