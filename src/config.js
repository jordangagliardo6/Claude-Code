/**
 * Central configuration — edit cities, titles, or columns here without touching other files.
 */

module.exports = {
  // Target spreadsheet — "HVAC Leads - Southwest Michigan"
  SPREADSHEET_ID: process.env.SPREADSHEET_ID || '1DlHTE9DN8NZfd309DTKxqcADH7FAY0CiYVX7_QhYL0U',
  SHEET_NAME: 'Sheet1',

  // Add or remove cities here to broaden / narrow the search
  CITIES: [
    'St. Joseph, Michigan, United States',
    'Benton Harbor, Michigan, United States',
    'Kalamazoo, Michigan, United States',
    'Holland, Michigan, United States',
    'Grand Haven, Michigan, United States',
    'Muskegon, Michigan, United States',
    'South Haven, Michigan, United States',
  ],

  // Priority order matters — Apollo returns the highest-matching title first
  JOB_TITLES: ['Owner', 'President', 'Founder', 'Co-Founder', 'General Manager'],

  // Apollo keyword tags for industry filtering
  INDUSTRY_KEYWORDS: ['hvac', 'heating and air conditioning', 'plumbing', 'mechanical contracting'],

  // 1–25 employees (owner-operated small businesses)
  EMPLOYEE_RANGE: '1,25',

  // Max leads pulled per scheduled run — keeps the call list manageable
  MAX_LEADS_PER_RUN: 25,

  // Spreadsheet column headers — order must match the row-building logic in sheets.js
  COLUMNS: [
    'Date Added',
    'Business Name',
    'Owner First Name',
    'Owner Last Name',
    'Phone Number',
    'City',
    'Website',
    'Called',
    'Notes',
  ],

  // Email address for error alerts
  NOTIFICATION_EMAIL: process.env.NOTIFICATION_EMAIL || 'jgagliardo98@gmail.com',

  // Cron schedule: 7:00 AM Eastern every day
  CRON_SCHEDULE: '0 7 * * *',
  CRON_TIMEZONE: 'America/New_York',
};
