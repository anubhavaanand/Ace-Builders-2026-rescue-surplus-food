const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { buildPickupRecord } = require('../services/pickupRecord');

const EXPECTED_KEYS = [
  'status',
  'area',
  'pickup_by',
  'posted_at',
  'claimed_at',
  'collected_at',
  'delivered_at',
  'volunteer_id',
  'volunteer_name',
  'receiver_id',
  'receiver_name',
];

test('buildPickupRecord returns the standardized pickup_record shape with expected keys', () => {
  const row = {
    id: 'L1',
    status: 'claimed',
    area: 'Koramangala',
    pickup_by: '2026-11-22 23:30:00',
    posted_at: '2026-11-22 21:30:00',
    claimed_at: '2026-11-22 21:45:00',
    collected_at: null,
    delivered_at: null,
    claimed_by_volunteer_id: 'V1',
    claimed_by_volunteer_name: 'Asha Rao',
    claimed_by_receiver_id: 'R2',
    claimed_by_receiver_name: 'Hope Shelter',
  };

  const record = buildPickupRecord(row);

  assert.deepEqual(Object.keys(record), EXPECTED_KEYS);
  assert.deepEqual(record, {
    status: 'claimed',
    area: 'Koramangala',
    pickup_by: '2026-11-22 23:30:00',
    posted_at: '2026-11-22 21:30:00',
    claimed_at: '2026-11-22 21:45:00',
    collected_at: null,
    delivered_at: null,
    volunteer_id: 'V1',
    volunteer_name: 'Asha Rao',
    receiver_id: 'R2',
    receiver_name: 'Hope Shelter',
  });
});

test('buildPickupRecord throws a TypeError when listing is missing or not an object', () => {
  assert.throws(() => buildPickupRecord(null), TypeError);
  assert.throws(() => buildPickupRecord(undefined), TypeError);
  assert.throws(() => buildPickupRecord('L1'), TypeError);
});

test('GET /api/listings/:id wires pickup_record additively via buildPickupRecord', () => {
  const routePath = path.resolve(__dirname, '..', 'routes', 'listings.js');
  const source = fs.readFileSync(routePath, 'utf8');

  assert.match(source, /require\('\.\.\/services\/pickupRecord'\)/);
  assert.match(source, /pickup_record:\s*buildPickupRecord\(listing\)/);
  assert.match(source, /claimed_by_receiver_name/);
});
