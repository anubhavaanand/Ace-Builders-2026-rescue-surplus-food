const test = require('node:test');
const assert = require('node:assert/strict');
const { listDonors, getDonorHistory } = require('../services/donorHistory');

function createMockDb({ donors = [], listings = [] } = {}) {
  return {
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        get(param) {
          if (/FROM donors WHERE id = \?/i.test(normalized)) {
            return donors.find((d) => d.id === param);
          }
          throw new Error(`Unexpected get SQL: ${normalized}`);
        },
        all(param) {
          if (/FROM donors\b/i.test(normalized)) {
            return [...donors].sort((a, b) => a.name.localeCompare(b.name));
          }
          if (/FROM listings\b/i.test(normalized)) {
            // Deliberately return unsorted rows so the service must enforce chronological order.
            return listings.filter((l) => l.donor_id === param);
          }
          throw new Error(`Unexpected all SQL: ${normalized}`);
        },
      };
    },
  };
}

const SAMPLE_DONORS = [
  { id: 'D2', name: 'Spice Garden Restaurant', type: 'restaurant', area: 'Indiranagar', lat: 12.9784, lng: 77.6408, is_verified: 1 },
  { id: 'D1', name: 'Meera Catering Co', type: 'caterer', area: 'Koramangala', lat: 12.9352, lng: 77.6245, is_verified: 1 },
];

const SAMPLE_LISTINGS = [
  {
    id: 'L1',
    donor_id: 'D1',
    food_type: 'veg',
    quantity_value: 20,
    quantity_unit: 'meals',
    status: 'delivered',
    posted_at: '2026-12-01 10:00:00',
    delivered_at: '2026-12-01 12:00:00',
    expires_at: '2026-12-01 13:00:00',
    allergens: '[]',
    receiver_name: 'Asha Community Kitchen',
    volunteer_name: 'Arvind Kumar',
  },
  {
    id: 'L3',
    donor_id: 'D1',
    food_type: 'veg',
    quantity_value: 10,
    quantity_unit: 'meals',
    status: 'expired',
    posted_at: '2026-12-03 08:00:00',
    delivered_at: null,
    expires_at: '2026-12-03 10:00:00',
    allergens: '["gluten"]',
    receiver_name: null,
    volunteer_name: null,
  },
  {
    id: 'L2',
    donor_id: 'D1',
    food_type: 'egg',
    quantity_value: 10,
    quantity_unit: 'kg',
    status: 'delivered',
    posted_at: '2026-12-02 09:00:00',
    delivered_at: '2026-12-02 11:00:00',
    expires_at: '2026-12-02 12:00:00',
    allergens: '["egg"]',
    receiver_name: 'Hope NGO',
    volunteer_name: 'Sunita Devi',
  },
  {
    id: 'L4',
    donor_id: 'D1',
    food_type: 'non_veg',
    quantity_value: 15,
    quantity_unit: 'meals',
    status: 'posted',
    posted_at: '2026-12-04 07:00:00',
    delivered_at: null,
    expires_at: '2026-12-04 11:00:00',
    allergens: '[]',
    receiver_name: null,
    volunteer_name: null,
  },
  {
    id: 'L9',
    donor_id: 'D2',
    food_type: 'veg',
    quantity_value: 50,
    quantity_unit: 'meals',
    status: 'delivered',
    posted_at: '2026-12-04 06:00:00',
    delivered_at: '2026-12-04 08:00:00',
    expires_at: '2026-12-04 09:00:00',
    allergens: '[]',
    receiver_name: 'Hope NGO',
    volunteer_name: 'Arvind Kumar',
  },
];

test('listDonors returns donors ordered by name', () => {
  const db = createMockDb({ donors: SAMPLE_DONORS, listings: SAMPLE_LISTINGS });
  const donors = listDonors(db);
  assert.deepEqual(
    donors.map((d) => d.id),
    ['D1', 'D2']
  );
});

test('getDonorHistory computes summary stats and sorts listings newest first', () => {
  const db = createMockDb({ donors: SAMPLE_DONORS, listings: SAMPLE_LISTINGS });
  const result = getDonorHistory(db, 'D1');

  assert.ok(result);
  assert.equal(result.donor.id, 'D1');
  assert.equal(result.donor.name, 'Meera Catering Co');

  // L1 (20 meals) + L2 (10 kg = 25 meals) delivered = 45 meals, 18 kg diverted, 45 kg CO2e avoided
  assert.deepEqual(result.summary, {
    total_posted: 4,
    total_delivered: 2,
    total_expired: 1,
    total_active: 1,
    meals_rescued: 45,
    kg_diverted: 18,
    co2e_avoided_kg: 45,
  });

  // Chronological (newest posted_at first) and excludes D2's listing L9
  assert.deepEqual(
    result.listings.map((l) => l.id),
    ['L4', 'L3', 'L2', 'L1']
  );
  assert.deepEqual(result.listings[1].allergens, ['gluten']);
  assert.equal(result.listings[2].receiver_name, 'Hope NGO');
});

test('getDonorHistory returns null for missing or invalid donor ids', () => {
  const db = createMockDb({ donors: SAMPLE_DONORS, listings: SAMPLE_LISTINGS });
  assert.equal(getDonorHistory(db, 'DOES_NOT_EXIST'), null);
  assert.equal(getDonorHistory(db, ''), null);
  assert.equal(getDonorHistory(db, '   '), null);
  assert.equal(getDonorHistory(db, null), null);
  assert.equal(getDonorHistory(db, undefined), null);
  assert.equal(getDonorHistory(db, 123), null);
});

test('getDonorHistory handles donor with no listings', () => {
  const db = createMockDb({
    donors: [{ id: 'D9', name: 'Empty Kitchen', type: 'restaurant', area: 'Koramangala', lat: 12.9, lng: 77.6, is_verified: 0 }],
    listings: SAMPLE_LISTINGS,
  });
  const result = getDonorHistory(db, 'D9');
  assert.ok(result);
  assert.equal(result.donor.id, 'D9');
  assert.deepEqual(result.summary, {
    total_posted: 0,
    total_delivered: 0,
    total_expired: 0,
    total_active: 0,
    meals_rescued: 0,
    kg_diverted: 0,
    co2e_avoided_kg: 0,
  });
  assert.deepEqual(result.listings, []);
});

test('getDonorHistory trims donorId, counts claimed/collected as active, and falls back on malformed allergens', () => {
  const db = createMockDb({
    donors: SAMPLE_DONORS,
    listings: [
      {
        id: 'L10',
        donor_id: 'D2',
        food_type: 'veg',
        quantity_value: 10,
        quantity_unit: 'meals',
        status: 'claimed',
        posted_at: '2026-12-05 10:00:00',
        allergens: '{bad json',
      },
      {
        id: 'L11',
        donor_id: 'D2',
        food_type: 'egg',
        quantity_value: 12,
        quantity_unit: 'meals',
        status: 'collected',
        posted_at: '2026-12-05 10:00:00',
        allergens: ['egg'],
      },
      {
        id: 'L12',
        donor_id: 'D2',
        food_type: 'non_veg',
        quantity_value: 4,
        quantity_unit: 'kg',
        status: 'delivered',
        posted_at: 'invalid-date',
        allergens: null,
      },
    ],
  });

  const result = getDonorHistory(db, '  D2  ');
  assert.ok(result);
  assert.deepEqual(result.summary, {
    total_posted: 3,
    total_delivered: 1,
    total_expired: 0,
    total_active: 2,
    meals_rescued: 10,
    kg_diverted: 4,
    co2e_avoided_kg: 10,
  });
  // Valid dates come before invalid-date; ties break by id DESC.
  assert.deepEqual(
    result.listings.map((l) => l.id),
    ['L11', 'L10', 'L12']
  );
  assert.deepEqual(result.listings[0].allergens, ['egg']);
  assert.deepEqual(result.listings[1].allergens, []);
  assert.deepEqual(result.listings[2].allergens, []);
});

test('listDonors returns empty array when no donors exist', () => {
  const db = createMockDb({ donors: [], listings: [] });
  assert.deepEqual(listDonors(db), []);
});

