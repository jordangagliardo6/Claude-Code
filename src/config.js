/**
 * Central configuration — edit cities, industries, and job titles here.
 * Changes take effect on the next scheduled run; no other files need editing.
 */

module.exports = {
  // ── Target Geography ─────────────────────────────────────────────────────────
  // Apollo accepts "City, State" or "State, Country" strings.
  targetLocations: [
    'St. Joseph, Michigan',
    'Benton Harbor, Michigan',
    'Kalamazoo, Michigan',
    'Holland, Michigan',
    'Grand Haven, Michigan',
    'Muskegon, Michigan',
    'South Haven, Michigan',
    'Southwest Michigan',
  ],

  // ── Industry Keywords ─────────────────────────────────────────────────────────
  // Used as Apollo `q_keywords` for organization-level filtering.
  industryKeywords: [
    'HVAC',
    'heating and air conditioning',
    'plumbing',
    'mechanical contracting',
  ],

  // ── Job Title Priority ────────────────────────────────────────────────────────
  // Apollo fuzzy-matches these strings against contact titles.
  // Listed in priority order; the workflow keeps the highest-priority title found.
  jobTitles: [
    'Owner',
    'President',
    'Founder',
    'Co-Founder',
    'General Manager',
  ],

  // ── Company Size ──────────────────────────────────────────────────────────────
  employeeSizeRange: '1,25',

  // ── Spreadsheet Column Order ──────────────────────────────────────────────────
  // Must match the headers in your Google Sheet exactly (row 1).
  sheetColumns: [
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

  // Name of the tab (sheet) inside your spreadsheet
  sheetTabName: 'Leads',

  // Column letter that holds Business Name — used for duplicate detection
  businessNameColumn: 'B',

  // ── Run Limits ────────────────────────────────────────────────────────────────
  maxLeadsPerRun: parseInt(process.env.MAX_LEADS_PER_RUN || '25', 10),
};
