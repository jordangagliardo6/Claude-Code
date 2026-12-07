/**
 * Apollo.io API client for HVAC lead searches in Southwest Michigan.
 * Docs: https://apolloio.github.io/apollo-api-docs/
 */

const axios = require('axios');

const APOLLO_BASE_URL = 'https://api.apollo.io/v1';

// SW Michigan zip codes to bias results toward the target region
const SW_MICHIGAN_ZIPS = [
  '49022', '49085', // St. Joseph / Benton Harbor
  '49001', '49006', '49007', '49008', '49009', '49048', '49077', // Kalamazoo
  '49423', '49424', '49422', // Holland
  '49417', '49460', // Grand Haven
  '49440', '49441', '49442', '49444', '49445', '49457', // Muskegon
  '49090', // South Haven
];

// Job titles in priority order
const TARGET_TITLES = [
  'Owner',
  'President',
  'Founder',
  'Co-Founder',
  'General Manager',
];

// Industries to target
const TARGET_INDUSTRIES = [
  'HVAC',
  'Heating and Air Conditioning',
  'Plumbing',
  'Mechanical Contracting',
];

/**
 * Search Apollo.io for HVAC leads in SW Michigan.
 * Returns up to `limit` contacts with phone numbers.
 */
async function searchLeads(limit = 25) {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) throw new Error('APOLLO_API_KEY environment variable is not set');

  const payload = {
    api_key: apiKey,
    q_organization_keyword_tags: TARGET_INDUSTRIES,
    person_titles: TARGET_TITLES,
    contact_email_status: [],
    // Location filters
    organization_locations: ['Michigan, United States'],
    // Company size 1-25
    organization_num_employees_ranges: ['1,25'],
    // Require a phone number
    contact_phone_numbers_quality_filter: 'has_number',
    per_page: limit,
    page: 1,
  };

  try {
    const response = await axios.post(
      `${APOLLO_BASE_URL}/mixed_people/search`,
      payload,
      {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache',
        },
        timeout: 30000,
      }
    );

    const contacts = response.data.people || [];
    return contacts.map(normalizeContact);
  } catch (err) {
    const status = err.response?.status;
    const detail = err.response?.data?.error || err.message;
    throw new Error(`Apollo API error (HTTP ${status}): ${detail}`);
  }
}

/**
 * Normalize a raw Apollo contact record into our lead schema.
 */
function normalizeContact(person) {
  const org = person.organization || {};

  // Pick the best phone: direct first, then mobile, then work
  const phones = person.phone_numbers || [];
  const direct = phones.find(p => p.type === 'direct_phone');
  const mobile = phones.find(p => p.type === 'mobile_phone');
  const work = phones.find(p => p.type === 'work_phone');
  const phone = (direct || mobile || work || phones[0] || {}).sanitized_number || '';

  // Prefer SW Michigan city; fall back to org city
  const city =
    person.city ||
    org.city ||
    '';

  return {
    businessName: org.name || '',
    firstName: person.first_name || '',
    lastName: person.last_name || '',
    phone,
    city,
    website: org.website_url || '',
  };
}

module.exports = { searchLeads };
