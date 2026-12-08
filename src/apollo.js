/**
 * Apollo.io People Search API wrapper.
 *
 * Uses the v1 mixed_people/search endpoint to find HVAC decision-makers
 * in Southwest Michigan with phone numbers available.
 *
 * API docs: https://apolloio.github.io/apollo-api-docs/?shell#people-search
 */

const axios = require('axios');

const APOLLO_BASE_URL = 'https://api.apollo.io/v1';

/**
 * Search Apollo for leads matching the configured filters.
 * Returns an array of normalized lead objects.
 *
 * @param {object} config - from src/config.js
 * @param {number} page   - pagination page (default 1)
 */
async function searchLeads(config, page = 1) {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) throw new Error('APOLLO_API_KEY environment variable is not set');

  const payload = {
    api_key: apiKey,
    page,
    per_page: config.MAX_LEADS_PER_RUN,

    // Job title filter — highest-priority titles listed first
    person_titles: config.JOB_TITLES,

    // Geographic filter — Southwest Michigan cities
    person_locations: config.CITIES,

    // Company size: 1–25 employees
    organization_num_employees_ranges: [config.EMPLOYEE_RANGE],

    // Industry keyword tags
    q_organization_keyword_tags: config.INDUSTRY_KEYWORDS,

    // Only return contacts Apollo has phone data for
    contact_phone_exists: true,
  };

  const response = await axios.post(`${APOLLO_BASE_URL}/mixed_people/search`, payload, {
    headers: { 'Content-Type': 'application/json' },
    timeout: 30000,
  });

  if (!response.data || !Array.isArray(response.data.people)) {
    throw new Error(`Unexpected Apollo response shape: ${JSON.stringify(response.data)}`);
  }

  return normalizeResults(response.data.people);
}

/**
 * Map raw Apollo person records to the flat shape the rest of the app uses.
 * Drops contacts with no usable phone number.
 */
function normalizeResults(people) {
  const leads = [];

  for (const person of people) {
    const phone = extractBestPhone(person.phone_numbers);
    if (!phone) continue; // skip — no usable phone

    leads.push({
      businessName: person.organization_name || person.employment_history?.[0]?.organization_name || '',
      firstName: person.first_name || '',
      lastName: person.last_name || '',
      phone,
      city: person.city || person.present_raw_address?.split(',')[0] || '',
      website: extractWebsite(person),
    });
  }

  return leads;
}

/**
 * Pick the best phone number from Apollo's phone_numbers array.
 * Prefers mobile > direct_phone > work > any available.
 */
function extractBestPhone(phoneNumbers) {
  if (!Array.isArray(phoneNumbers) || phoneNumbers.length === 0) return null;

  const priority = ['mobile', 'direct_phone', 'work_hq', 'work', 'other'];

  for (const type of priority) {
    const match = phoneNumbers.find(
      (p) => p.type === type && p.sanitized_number
    );
    if (match) return match.sanitized_number;
  }

  // Fall back to the first number with any value
  return phoneNumbers[0]?.sanitized_number || phoneNumbers[0]?.raw_number || null;
}

/**
 * Extract the company website from various places Apollo might store it.
 */
function extractWebsite(person) {
  return (
    person.organization?.website_url ||
    person.website_url ||
    person.employment_history?.[0]?.organization_website_url ||
    ''
  );
}

module.exports = { searchLeads };
