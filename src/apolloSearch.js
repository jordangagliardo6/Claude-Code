'use strict';

require('dotenv').config();
const axios = require('axios');
const logger = require('./logger');

const APOLLO_BASE = 'https://api.apollo.io/api/v1';

// ─────────────────────────────────────────────
// CONFIGURATION — edit cities or industries here
// ─────────────────────────────────────────────

// Southwest Michigan target cities (add/remove as needed)
const TARGET_CITIES = [
  'St. Joseph',
  'Benton Harbor',
  'Kalamazoo',
  'Holland',
  'Grand Haven',
  'Muskegon',
  'South Haven',
];

// Apollo industry keywords to match against
const TARGET_INDUSTRIES = [
  'HVAC',
  'Heating and Air Conditioning',
  'Plumbing',
  'Mechanical Contracting',
  'Heating, Ventilating & Air Conditioning',
  'Heating, Air Conditioning, and Refrigeration Mechanics and Installers',
];

// Job titles in priority order (Owner first)
const TARGET_TITLES = [
  'Owner',
  'President',
  'Founder',
  'Co-Founder',
  'General Manager',
];

// Company size range: 1–25 employees
const EMPLOYEE_RANGES = ['1,25'];

/**
 * Search Apollo.io for HVAC decision-makers in Southwest Michigan.
 * Returns an array of normalized lead objects.
 *
 * @param {number} maxLeads  Maximum contacts to return (default 25)
 * @returns {Promise<Array>}
 */
async function searchHvacLeads(maxLeads = 25) {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) {
    throw new Error('APOLLO_API_KEY is not set in environment variables.');
  }

  logger.info(`Searching Apollo.io for up to ${maxLeads} HVAC leads in SW Michigan…`);

  // Build a location string Apollo can parse: "City, Michigan, US"
  const locationStrings = TARGET_CITIES.map((city) => `${city}, Michigan, US`);

  const payload = {
    api_key: apiKey,
    // People filters
    person_titles: TARGET_TITLES,
    contact_email_status: [],           // accept any email status
    // Organization filters
    organization_locations: locationStrings,
    organization_num_employees_ranges: EMPLOYEE_RANGES,
    q_organization_industries: TARGET_INDUSTRIES,
    // Sort by relevance, paginate
    page: 1,
    per_page: Math.min(maxLeads, 25),   // Apollo max per page is 25 on most plans
  };

  let people = [];
  let page = 1;
  let totalFetched = 0;

  // Paginate until we have enough leads
  while (totalFetched < maxLeads) {
    payload.page = page;
    payload.per_page = Math.min(maxLeads - totalFetched, 25);

    logger.info(`Requesting Apollo page ${page} (${payload.per_page} per page)…`);

    let response;
    try {
      response = await axios.post(
        `${APOLLO_BASE}/mixed_people/search`,
        payload,
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-cache',
          },
          timeout: 30000,
        }
      );
    } catch (err) {
      const status = err.response?.status;
      const detail = err.response?.data?.error || err.message;
      throw new Error(`Apollo API request failed (HTTP ${status}): ${detail}`);
    }

    const { people: batch = [], pagination = {} } = response.data;

    if (!batch.length) {
      logger.info('Apollo returned no more results.');
      break;
    }

    people = people.concat(batch);
    totalFetched += batch.length;

    logger.info(`Fetched ${batch.length} contacts (total so far: ${totalFetched})`);

    // Stop if Apollo says there are no more pages
    if (pagination.total_pages && page >= pagination.total_pages) break;
    if (totalFetched >= maxLeads) break;

    page++;
  }

  logger.info(`Apollo search complete — ${people.length} raw contacts retrieved.`);
  return normalizePeople(people);
}

/**
 * Map raw Apollo person objects to the columns our sheet needs.
 * Skips any contact with no phone number.
 */
function normalizePeople(people) {
  const leads = [];

  for (const person of people) {
    // Pick best phone: mobile first, then direct, then any work phone
    const phone = pickBestPhone(person);
    if (!phone) continue;  // skip contacts with no phone

    const org = person.organization || {};

    leads.push({
      businessName:  org.name        || '',
      firstName:     person.first_name || '',
      lastName:      person.last_name  || '',
      phone,
      city:          extractCity(person, org),
      website:       org.website_url  || '',
    });
  }

  logger.info(`${leads.length} leads have a phone number after filtering.`);
  return leads;
}

function pickBestPhone(person) {
  // Apollo exposes phone_numbers as an array with { sanitized_number, type }
  const phones = person.phone_numbers || [];

  const mobile = phones.find((p) =>
    p.type && p.type.toLowerCase().includes('mobile')
  );
  if (mobile?.sanitized_number) return mobile.sanitized_number;

  const direct = phones.find((p) =>
    p.type && p.type.toLowerCase().includes('direct')
  );
  if (direct?.sanitized_number) return direct.sanitized_number;

  // Fall back to first available number
  const first = phones.find((p) => p.sanitized_number);
  return first?.sanitized_number || null;
}

function extractCity(person, org) {
  // Try organization city first, then person city
  if (org.city) return org.city;
  if (person.city) return person.city;

  // Fall back: check if any target city appears in the org's location string
  const loc = (org.raw_address || '').toLowerCase();
  for (const city of TARGET_CITIES) {
    if (loc.includes(city.toLowerCase())) return city;
  }
  return '';
}

module.exports = { searchHvacLeads, TARGET_CITIES, TARGET_INDUSTRIES, TARGET_TITLES };
