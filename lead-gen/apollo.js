/**
 * Apollo.io API client
 *
 * Searches for HVAC / plumbing / mechanical contracting company contacts
 * in Southwest Michigan. Returns contacts that have at least one phone number.
 *
 * API docs: https://apolloio.github.io/apollo-api-docs/
 */

const axios = require('axios');
const config = require('./config');

const BASE_URL = 'https://api.apollo.io/v1';

// Pick the best available phone number for a person record
function pickPhone(person) {
  // Apollo exposes phone data at different depths depending on account plan
  if (person.mobile_phone) return person.mobile_phone;

  if (person.phone_numbers && person.phone_numbers.length > 0) {
    const nums = person.phone_numbers;
    const mobile = nums.find(p => p.type === 'mobile');
    const direct = nums.find(p => p.type === 'direct');
    const best = mobile || direct || nums[0];
    return best.sanitized_number || best.raw_number || '';
  }

  // Some plan levels return phone on the contact object directly
  if (person.direct_dial_phone) return person.direct_dial_phone;
  if (person.phone) return person.phone;

  return '';
}

// Map a raw Apollo person object to the fields we care about
function extractLead(person) {
  const org = person.organization || person.account || {};

  return {
    businessName: (org.name || person.organization_name || '').trim(),
    firstName: (person.first_name || '').trim(),
    lastName: (person.last_name || '').trim(),
    phone: pickPhone(person),
    city: (person.city || org.city || '').trim(),
    website: (org.website_url || org.primary_domain || '').trim(),
  };
}

async function searchPage(page) {
  const { apollo } = config;

  const payload = {
    page,
    per_page: 50, // fetch 50 at a time; we'll stop once we hit maxLeadsPerRun
    person_titles: apollo.jobTitles,
    q_organization_industries: apollo.industries,
    organization_locations: [apollo.location],
    organization_num_employees_ranges: apollo.employeeRange,
    // Prefer contacts with any activity signal (more likely to have enriched data)
    sort_by_field: 'contact_last_activity_date',
    sort_ascending: false,
  };

  const response = await axios.post(`${BASE_URL}/mixed_people/search`, payload, {
    headers: {
      'Content-Type': 'application/json',
      'Api-Key': apollo.apiKey,
      'Cache-Control': 'no-cache',
    },
    timeout: 30000,
  });

  return response.data;
}

async function fetchLeads() {
  const { apollo } = config;

  if (!apollo.apiKey) {
    throw new Error(
      'APOLLO_API_KEY is not set. Add it to your .env file (see .env.example).'
    );
  }

  console.log('[Apollo] Searching for HVAC leads in Southwest Michigan...');
  console.log(`[Apollo] Filters — Industries: ${apollo.industries.join(', ')}`);
  console.log(`[Apollo] Filters — Titles: ${apollo.jobTitles.join(', ')}`);
  console.log(`[Apollo] Filters — Employees: ${apollo.employeeRange[0]}, Location: ${apollo.location}`);

  const leads = [];
  let page = 1;

  while (leads.length < apollo.maxLeadsPerRun) {
    let data;
    try {
      data = await searchPage(page);
    } catch (err) {
      const status = err.response?.status;
      const body = JSON.stringify(err.response?.data || {}).slice(0, 300);

      if (status === 401) throw new Error('Apollo API key is invalid or expired.');
      if (status === 403) throw new Error('Apollo account does not have access to this endpoint. Check your plan.');
      if (status === 429) throw new Error('Apollo API rate limit hit. Try again later or reduce frequency.');

      throw new Error(`Apollo API error (HTTP ${status}): ${body}`);
    }

    const people = data.people || [];
    const totalEntries = data.pagination?.total_entries ?? people.length;

    console.log(`[Apollo] Page ${page}: ${people.length} results (${totalEntries} total available)`);

    if (people.length === 0) break;

    for (const person of people) {
      if (leads.length >= apollo.maxLeadsPerRun) break;

      const lead = extractLead(person);

      // Only keep contacts that have a phone number
      if (!lead.phone) continue;
      // Only keep contacts that have a business name
      if (!lead.businessName) continue;

      leads.push(lead);
    }

    // Stop if we've exhausted all pages
    const perPage = data.pagination?.per_page || 50;
    if (page * perPage >= totalEntries || people.length < perPage) break;

    page++;
  }

  console.log(`[Apollo] Collected ${leads.length} leads with phone numbers.`);
  return leads;
}

module.exports = { fetchLeads };
