/**
 * Apollo.io People Search client.
 *
 * Uses the v1 mixed_people/search endpoint to find owner-level contacts at
 * small HVAC / plumbing companies in SW Michigan.
 *
 * API docs: https://apolloio.github.io/apollo-api-docs/#people-search
 */

const axios = require('axios');
const config = require('./config');

const APOLLO_BASE = 'https://api.apollo.io/v1';

// Title priority lookup (lower index = higher priority)
const TITLE_PRIORITY = Object.fromEntries(
  config.jobTitles.map((t, i) => [t.toLowerCase(), i])
);

/**
 * Returns the priority score (lower = better) for a job title string.
 * Titles not in the priority list get a low-priority fallback score.
 */
function titleScore(title = '') {
  const lower = title.toLowerCase();
  for (const [keyword, score] of Object.entries(TITLE_PRIORITY)) {
    if (lower.includes(keyword)) return score;
  }
  return config.jobTitles.length;
}

/**
 * Picks the best phone number from an Apollo contact object.
 * Prefers mobile > direct > any available number.
 */
function bestPhone(person) {
  const phones = person.phone_numbers || [];

  const mobile = phones.find(p => p.type === 'mobile');
  if (mobile?.sanitized_number) return mobile.sanitized_number;

  const direct = phones.find(p => p.type === 'direct_phone');
  if (direct?.sanitized_number) return direct.sanitized_number;

  const any = phones.find(p => p.sanitized_number);
  if (any) return any.sanitized_number;

  // Fall back to the top-level phone field if present
  return person.phone || person.sanitized_phone || null;
}

/**
 * Searches Apollo for owner-level contacts at small HVAC companies in SW Michigan.
 *
 * @param {number} page  1-based page number (25 results per page)
 * @returns {{ people: object[], totalPages: number }}
 */
async function searchPeople(page = 1) {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) throw new Error('APOLLO_API_KEY is not set in environment');

  const payload = {
    api_key: apiKey,
    // Fuzzy-match job titles
    person_titles: config.jobTitles,
    // State-level location; city-level is passed separately as q_keywords to widen reach
    person_locations: ['Michigan, United States'],
    // Employee count 1–25
    organization_num_employees_ranges: [config.employeeSizeRange],
    // Industry keywords embedded in q_keywords alongside city names
    q_keywords: [
      ...config.industryKeywords,
      ...config.targetLocations,
    ].join(' OR '),
    page,
    per_page: 25,
  };

  const response = await axios.post(
    `${APOLLO_BASE}/mixed_people/search`,
    payload,
    {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
      },
      timeout: 30_000,
    }
  );

  const { people = [], pagination = {} } = response.data;
  const totalEntries = pagination.total_entries || people.length;
  const perPage = pagination.per_page || 25;
  const totalPages = Math.ceil(totalEntries / perPage);

  return { people, totalPages };
}

/**
 * Fetches up to `limit` leads from Apollo, filtered to contacts that have a
 * phone number and sorted by job title priority.
 *
 * @param {number} limit  Maximum number of qualified leads to return
 * @returns {object[]}    Array of normalized lead objects
 */
async function fetchLeads(limit = config.maxLeadsPerRun) {
  const leads = [];
  let page = 1;
  let totalPages = 1;

  while (leads.length < limit && page <= totalPages) {
    const { people, totalPages: tp } = await searchPeople(page);
    totalPages = tp;

    for (const person of people) {
      if (leads.length >= limit) break;

      const phone = bestPhone(person);
      if (!phone) continue; // skip contacts with no phone

      leads.push(normalizeLead(person, phone));
    }

    page++;
  }

  // Sort by job title priority so owners come before general managers
  leads.sort((a, b) => titleScore(a.titleRaw) - titleScore(b.titleRaw));

  return leads.slice(0, limit);
}

/**
 * Converts a raw Apollo person object into a flat lead record.
 */
function normalizeLead(person, phone) {
  const org = person.organization || {};
  const city =
    person.city ||
    org.city ||
    (person.present_raw_address || '').split(',')[0]?.trim() ||
    '';

  return {
    // Fields saved to the spreadsheet
    dateAdded: new Date().toLocaleDateString('en-US'),
    businessName: org.name || person.account?.name || '',
    firstName: person.first_name || '',
    lastName: person.last_name || '',
    phone,
    city,
    website: org.website_url || org.primary_domain ? `https://${org.primary_domain}` : '',
    called: '',
    notes: '',
    // Internal fields (not written to sheet)
    titleRaw: person.title || '',
    apolloId: person.id,
  };
}

module.exports = { fetchLeads };
