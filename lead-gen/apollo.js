/**
 * Apollo.io People Search
 * Docs: https://apolloio.github.io/apollo-api-docs/#mixed-people-api
 */
const axios = require('axios');

const APOLLO_BASE = 'https://api.apollo.io/v1';

// SW Michigan cities to bias results toward
const SW_MICHIGAN_LOCATIONS = [
  'St. Joseph, Michigan, United States',
  'Benton Harbor, Michigan, United States',
  'Kalamazoo, Michigan, United States',
  'Holland, Michigan, United States',
  'Grand Haven, Michigan, United States',
  'Muskegon, Michigan, United States',
  'South Haven, Michigan, United States',
];

// Job title priority order — Apollo returns results weighted by these
const TARGET_TITLES = [
  'Owner',
  'President',
  'Founder',
  'Co-Founder',
  'General Manager',
];

// Keywords matching the requested industries
const INDUSTRY_KEYWORDS = 'HVAC OR "heating and air" OR "air conditioning" OR plumbing OR "mechanical contracting"';

/**
 * Searches Apollo.io for SW Michigan HVAC contacts.
 * Returns up to `maxResults` leads that have a phone number.
 */
async function searchLeads(maxResults = 50) {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) throw new Error('APOLLO_API_KEY not set in environment');

  const leads = [];
  let page = 1;
  const perPage = 25;

  while (leads.length < maxResults) {
    let response;
    try {
      response = await axios.post(
        `${APOLLO_BASE}/mixed_people/search`,
        {
          api_key: apiKey,
          // City-level location targeting for SW Michigan
          q_organization_locations: SW_MICHIGAN_LOCATIONS,
          // State-level fallback ensures we stay in Michigan
          organization_locations: ['Michigan, United States'],
          person_titles: TARGET_TITLES,
          // 1–25 employees = owner-operated small businesses
          organization_num_employees_ranges: ['1,25'],
          q_keywords: INDUSTRY_KEYWORDS,
          // Only return contacts Apollo has not already prospected by this team
          prospected_by_current_team: ['no'],
          per_page: perPage,
          page,
        },
        {
          headers: { 'Content-Type': 'application/json' },
          timeout: 30000,
        }
      );
    } catch (err) {
      const status = err.response?.status;
      const detail = err.response?.data?.error || err.message;
      throw new Error(`Apollo API error (HTTP ${status}): ${detail}`);
    }

    const people = response.data?.people ?? [];
    const pagination = response.data?.pagination ?? {};

    if (people.length === 0) break;

    for (const person of people) {
      // Phone priority: mobile > direct > company mainline
      const phone =
        person.mobile_phone ||
        person.phone ||
        person.organization?.phone ||
        '';

      if (!phone) continue; // skip contacts with no phone number

      const city =
        person.city ||
        person.organization?.city ||
        '';

      leads.push({
        businessName: (person.organization?.name || '').trim(),
        firstName: (person.first_name || '').trim(),
        lastName: (person.last_name || '').trim(),
        phone: phone.trim(),
        city: city.trim(),
        website: (person.organization?.website_url || '').trim(),
      });

      if (leads.length >= maxResults) break;
    }

    if (!pagination.has_next_page || leads.length >= maxResults) break;
    page++;

    // Brief pause to stay within Apollo's rate limits
    await new Promise(r => setTimeout(r, 300));
  }

  return leads;
}

/**
 * Verifies the API key is valid by calling the auth health endpoint.
 */
async function testConnection() {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) throw new Error('APOLLO_API_KEY not set in environment');

  const res = await axios.get(`${APOLLO_BASE}/auth/health`, {
    params: { api_key: apiKey },
    timeout: 10000,
  });

  if (!res.data?.is_logged_in) {
    throw new Error('Apollo returned is_logged_in=false — check your API key');
  }
  return true;
}

module.exports = { searchLeads, testConnection };
