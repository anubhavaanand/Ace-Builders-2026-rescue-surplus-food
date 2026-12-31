'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { seedIfEmpty, getSeedCounts } = require('../db/seed');

function createMockDb(initialDonors = 0) {
  const inserts = {
    donors: [],
    receivers: [],
    volunteers: [],
    listings: [],
    matches: [],
    impact_events: [],
    payments: [],
  };

  const receiverRows = [];

  const db = {
    inserts,
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized === 'SELECT COUNT(*) AS n FROM donors') {
        return {
          get() {
            return { n: initialDonors + inserts.donors.length };
          },
        };
      }

      if (normalized === 'SELECT * FROM receivers') {
        return {
          all() {
            return receiverRows;
          },
        };
      }

      const match = normalized.match(/^INSERT INTO (\w+)/);
      if (match) {
        const table = match[1];
        return {
          run(...args) {
            if (!inserts[table]) {
              throw new Error(`Unexpected table in mock db: ${table}`);
            }
            inserts[table].push(args);

            if (table === 'receivers') {
              const [id, name, type, area, lat, lng, capacity_meals, need_score] = args;
              receiverRows.push({ id, name, type, area, lat, lng, capacity_meals, need_score });
            }

            return { changes: 1 };
          },
        };
      }

      throw new Error(`Unhandled SQL in mock db: ${normalized}`);
    },
    transaction(fn) {
      return (...args) => fn(...args);
    },
  };

  return db;
}

test('seedIfEmpty creates 30 daily history listings, 30 history payments, and 120 impact_events', () => {
  const db = createMockDb();

  const seeded = seedIfEmpty(db);
  assert.equal(seeded, true);

  const historyListings = db.inserts.listings.filter((row) => row[0].startsWith('hist-'));
  const baseListings = db.inserts.listings.filter((row) => !row[0].startsWith('hist-'));
  assert.equal(historyListings.length, 30, 'expected 30 daily history listings (hist-01..hist-30)');
  assert.equal(baseListings.length, 8, 'expected 8 base listings (L1..L8)');
  assert.equal(db.inserts.listings.length, 38, 'expected 38 total listings');

  const historyListingIds = new Set(historyListings.map((row) => row[0]));

  const historyPayments = db.inserts.payments.filter((row) => historyListingIds.has(row[1]));
  const basePayments = db.inserts.payments.filter((row) => !historyListingIds.has(row[1]));
  assert.equal(historyPayments.length, 30, 'expected 30 history payments (one per daily listing)');
  assert.equal(basePayments.length, 2, 'expected 2 base payments (for delivered L4 and L7)');
  assert.equal(db.inserts.payments.length, 32, 'expected 32 total payments');

  assert.equal(
    db.inserts.impact_events.length,
    120,
    'expected 120 impact_events (30 daily history records x 4 metric kinds)'
  );
  for (const event of db.inserts.impact_events) {
    assert.ok(
      historyListingIds.has(event[1]),
      `expected impact_event ${event[0]} to reference a history listing, got ${event[1]}`
    );
  }
});

test('getSeedCounts matches actual seeded row counts and per-kind distribution', () => {
  const counts = getSeedCounts();
  assert.deepEqual(counts.impactEventKinds, [
    'meals_saved',
    'kg_diverted',
    'co2e_avoided',
    'cost_per_meal',
  ]);
  assert.equal(counts.historyDays, 30);
  assert.equal(counts.impactEventsPerHistoryDay, 4);
  assert.equal(counts.impactEvents, counts.historyDays * counts.impactEventsPerHistoryDay);
  assert.equal(counts.impactEvents, 120);

  const db = createMockDb();
  assert.equal(seedIfEmpty(db), true);

  assert.equal(db.inserts.donors.length, counts.donors);
  assert.equal(db.inserts.receivers.length, counts.receivers);
  assert.equal(db.inserts.volunteers.length, counts.volunteers);
  assert.equal(db.inserts.listings.length, counts.totalListings);
  assert.equal(db.inserts.payments.length, counts.totalPayments);
  assert.equal(db.inserts.impact_events.length, counts.impactEvents);

  const perKind = new Map();
  const perListingKinds = new Map();
  for (const [, listingId, kind] of db.inserts.impact_events) {
    perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
    if (!perListingKinds.has(listingId)) perListingKinds.set(listingId, new Set());
    perListingKinds.get(listingId).add(kind);
  }

  assert.equal(perKind.size, counts.impactEventsPerHistoryDay);
  for (const kind of counts.impactEventKinds) {
    assert.equal(perKind.get(kind), counts.historyDays, `expected ${counts.historyDays} ${kind} events`);
  }

  assert.equal(perListingKinds.size, counts.historyListings);
  for (const [listingId, kinds] of perListingKinds) {
    assert.equal(kinds.size, counts.impactEventsPerHistoryDay, `expected all 4 kinds for ${listingId}`);
  }
});

test('seedIfEmpty is idempotent and does not duplicate rows on subsequent calls', () => {
  const db = createMockDb();
  assert.equal(seedIfEmpty(db), true);

  const snapshot = Object.fromEntries(
    Object.entries(db.inserts).map(([table, rows]) => [table, rows.length])
  );

  assert.equal(seedIfEmpty(db), false);
  for (const [table, expectedCount] of Object.entries(snapshot)) {
    assert.equal(
      db.inserts[table].length,
      expectedCount,
      `expected ${table} count to stay ${expectedCount} after second seedIfEmpty call`
    );
  }

  const preseededDb = createMockDb(1);
  assert.equal(seedIfEmpty(preseededDb), false);
  for (const [table, rows] of Object.entries(preseededDb.inserts)) {
    assert.equal(rows.length, 0, `expected zero inserts into ${table} when donors is non-empty`);
  }
});
