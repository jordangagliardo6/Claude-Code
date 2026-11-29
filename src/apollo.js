'use strict';

const axios = require('axios');

// ── Target cities for Southwest Michigan ─────────────────────────────────────
// Add or remove cities here to change the geographic focus
const SW_MICHIGAN_CITIES = [
  'St. Joseph, Michigan',
  'Benton Harbor, Michigan',
  'Kalamazoo, Michigan',
  'Holland, Michigan',
  'Grand Haven, Michigan',
  'Muskegon, Michigan',
  'South Haven, Michigan',
];

// ── Job titles to target, in priority order ───────────────────────────────────
// Apollo searches for anyone matching ANY of these titles
const TARGET_TITLES = [
  'owner',
  'president',
  'founder',
  'co-founder',
  'general manager',
];

// ── Industry keywords ─────────────────────────────────────────────────────────
// These map to Apollo.io's keyword search across company name and description.
// To use Apollo's precise industry tag IDs instead (more accurate), replace
// q_keywords below with:  q_organization_industry_tag_ids: [5567, 5568, ...]
// You can find tag IDs via Apollo's UI filters → inspect the network request.
const INDUSTRY_KEYWORDS = 'HVAC heating cooling air conditioning plumbing mechanical contractor';

const APOLLO_BASE_URL = 'https://api.apollo.io/v1';

/**
 * Search Apollo.io for HVAC decision-makers in SW Michigan.
 * Returns an array of normalized lead objects.
 *
 * @param {number} maxResults  - Cap on how many leads to return this run
 * @returns {Promise<Array>}
 */
async function searchLeads(maxResults = 25) {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) throw new Error('APOLLO_API_KEY is not set in environment');

  const leads = [];
  let page = 1;
  const perPage = Math.min(maxResults, 25); // Apollo max per page is 25 on free tier

  console.log(`[Apollo] Searching for HVAC leads in SW Michigan (max ${maxResults})...`);

  while (leads.length < maxResults) {
    const remaining = maxResults - leads.length;

    const payload = {
      api_key: apiKey,
      page,
      per_page: Math.min(perPage, remaining),

      // ── Location ────────────────────────────────────────────────────────────
      // Apollo matches against company location; we pass each city separately
      // so the OR logic works at the state level as a fallback
      organization_locations: SW_MICHIGAN_CITIES,

      // ── Company size: 1–25 employees (owner-operated) ───────────────────────
      num_employees_ranges: ['1,25'],

      // ── Industry: keyword search ─────────────────────────────────────────────
      // Searches across company name, description, and industry tags
      q_keywords: INDUSTRY_KEYWORDS,

      // ── Decision-maker titles ────────────────────────────────────────────────
      person_titles: TARGET_TITLES,

      // ── Only return contacts that have a phone number ─────────────────────────
      contact_phone_numbers_exists: true,
    };

    let response;
    try {
      response = await axios.post(`${APOLLO_BASE_URL}/mixed_people/search`, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 15000,
      });
    } catch (err) {
      const status = err.response?.status;
      const msg = err.response?.data?.error || err.message;
      throw new Error(`Apollo API error (HTTP ${status}): ${msg}`);
    }

    const people = response.data?.people || [];
    console.log(`[Apollo] Page ${page}: got ${people.length} results`);

    if (people.length === 0) break; // No more results

    for (const person of people) {
      if (leads.length >= maxResults) break;
      const lead = normalizePerson(person);
      if (lead) leads.push(lead);
    }

    // Stop paginating if Apollo returned fewer results than requested
    if (people.length < perPage) break;
    page++;
  }

  console.log(`[Apollo] Found ${leads.length} qualifying leads`);
  return leads;
}

/**
 * Map an Apollo person object to a flat lead record matching our sheet columns.
 * Returns null if the record is missing required fields.
 */
function normalizePerson(person) {
  const org = person.organization || {};

  // Extract the best available phone number (mobile preferred over direct)
  const phone = extractBestPhone(person);
  if (!phone) return null; // Skip contacts with no phone

  const businessName = org.name || '';
  if (!businessName) return null;

  return {
    businessName: businessName.trim(),
    firstName: (person.first_name || '').trim(),
    lastName: (person.last_name || '').trim(),
    phone,
    city: extractCity(person, org),
    website: normalizeUrl(org.website_url || ''),
  };
}

/**
 * Returns the best phone number for a person.
 * Priority: mobile_phone → phone → organization phone
 */
function extractBestPhone(person) {
  // Apollo exposes phone numbers under different fields depending on tier
  const candidates = [
    person.mobile_phone,
    person.phone,
    ...(person.phone_numbers || []).map((p) => p.sanitized_number || p.raw_number),
    person.organization?.phone,
  ];

  for (const num of candidates) {
    const clean = sanitizePhone(num);
    if (clean) return clean;
  }
  return null;
}

function sanitizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits[0] === '1') return digits.slice(1);
  return null;
}

function extractCity(person, org) {
  // Try person's city first, fall back to organization city
  return (
    person.city ||
    org.city ||
    (person.location || '').split(',')[0] ||
    ''
  ).trim();
}

function normalizeUrl(url) {
  if (!url) return '';
  if (!url.startsWith('http')) return `https://${url}`;
  return url;
}

module.exports = { searchLeads };
