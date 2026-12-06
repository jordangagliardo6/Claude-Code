require('dotenv').config();

module.exports = {
  apollo: {
    apiKey: process.env.APOLLO_API_KEY,
    maxLeadsPerRun: 25,

    // Add or remove cities here to change the target geography
    cities: [
      'St. Joseph', 'Benton Harbor', 'Kalamazoo',
      'Holland', 'Grand Haven', 'Muskegon', 'South Haven',
    ],

    // Industries Apollo.io uses internally (lowercase)
    industries: [
      'hvac', 'heating and air conditioning',
      'plumbing', 'mechanical contracting',
    ],

    // Job titles in priority order — Owner is most valuable
    jobTitles: ['Owner', 'President', 'Founder', 'Co-Founder', 'General Manager'],

    // 1–25 employees = owner-operated; adjust if you want slightly larger shops
    employeeRange: ['1,25'],

    location: 'Michigan, United States',
  },

  google: {
    // The spreadsheet already exists in your Drive — ID pulled from env or hardcoded fallback
    spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID || '1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U',
    sheetName: 'Sheet1',
    credentialsPath: process.env.GOOGLE_CREDENTIALS_PATH || './credentials/service-account.json',
  },

  email: {
    to: process.env.EMAIL_TO || 'jgagliardo98@gmail.com',
    from: process.env.EMAIL_FROM || 'jgagliardo98@gmail.com',
    smtpHost: process.env.SMTP_HOST || 'smtp.gmail.com',
    smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
    smtpUser: process.env.SMTP_USER,
    smtpPass: process.env.SMTP_PASS,
  },

  schedule: {
    // 7:00 AM Eastern Time daily — timezone set in the cron call, not here
    cronExpression: process.env.CRON_EXPRESSION || '0 7 * * *',
  },
};
