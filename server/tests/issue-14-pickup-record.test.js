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

test('buildPickupRecord handles posted state with no claim or handoff actors', () => {
  const record = buildPickupRecord({
    status: 'posted',
    area: 'Indiranagar',
    pickup_by: '2026-11-23 01:00:00',
    posted_at: '2026-11-22 22:00:00',
  });

  assert.deepEqual(record, {
    status: 'posted',
    area: 'Indiranagar',
    pickup_by: '2026-11-23 01:00:00',
    posted_at: '2026-11-22 22:00:00',
    claimed_at: null,
    collected_at: null,
    delivered_at: null,
    volunteer_id: null,
    volunteer_name: null,
    receiver_id: null,
    receiver_name: null,
  });
});

test('buildPickupRecord handles claimed state with volunteer and receiver assigned', () => {
  const record = buildPickupRecord({
    status: 'claimed',
    area: 'Jayanagar',
    pickup_by: '2026-11-23 02:00:00',
    posted_at: '2026-11-22 22:00:00',
    claimed_at: '2026-11-22 22:15:00',
    volunteer_id: 'V3',
    volunteer_name: 'Karthik M',
    receiver_id: 'R1',
    receiver_name: 'Care Home',
  });

  assert.equal(record.status, 'claimed');
  assert.equal(record.claimed_at, '2026-11-22 22:15:00');
  assert.equal(record.collected_at, null);
  assert.equal(record.delivered_at, null);
  assert.equal(record.volunteer_id, 'V3');
  assert.equal(record.volunteer_name, 'Karthik M');
  assert.equal(record.receiver_id, 'R1');
  assert.equal(record.receiver_name, 'Care Home');
});

test('buildPickupRecord handles collected state with claimed_at and collected_at set', () => {
  const record = buildPickupRecord({
    status: 'collected',
    area: 'Koramangala',
    pickup_by: '2026-11-23 00:30:00',
    posted_at: '2026-11-22 21:00:00',
    claimed_at: '2026-11-22 21:20:00',
    collected_at: '2026-11-22 21:55:00',
    delivered_at: null,
    claimed_by_volunteer_id: 'V2',
    claimed_by_volunteer_name: 'Meera Nair',
    claimed_by_receiver_id: 'R4',
    claimed_by_receiver_name: 'Seva Kitchen',
  });

  assert.equal(record.status, 'collected');
  assert.equal(record.claimed_at, '2026-11-22 21:20:00');
  assert.equal(record.collected_at, '2026-11-22 21:55:00');
  assert.equal(record.delivered_at, null);
  assert.equal(record.volunteer_id, 'V2');
  assert.equal(record.receiver_id, 'R4');
});

test('buildPickupRecord handles delivered state with complete timestamp chain', () => {
  const record = buildPickupRecord({
    status: 'delivered',
    area: 'HSR Layout',
    pickup_by: '2026-11-23 01:30:00',
    posted_at: '2026-11-22 20:00:00',
    claimed_at: '2026-11-22 20:10:00',
    collected_at: '2026-11-22 20:40:00',
    delivered_at: '2026-11-22 21:05:00',
    claimed_by_volunteer_id: 'V1',
    claimed_by_volunteer_name: 'Asha Rao',
    claimed_by_receiver_id: 'R2',
    claimed_by_receiver_name: 'Hope Shelter',
  });

  assert.equal(record.status, 'delivered');
  assert.equal(record.posted_at, '2026-11-22 20:00:00');
  assert.equal(record.claimed_at, '2026-11-22 20:10:00');
  assert.equal(record.collected_at, '2026-11-22 20:40:00');
  assert.equal(record.delivered_at, '2026-11-22 21:05:00');
  assert.equal(record.volunteer_name, 'Asha Rao');
  assert.equal(record.receiver_name, 'Hope Shelter');
});

test('buildPickupRecord handles expired state with null lifecycle handoff fields', () => {
  const record = buildPickupRecord({
    status: 'expired',
    area: 'Whitefield',
    pickup_by: '2026-11-22 18:00:00',
    posted_at: '2026-11-22 15:00:00',
    claimed_at: null,
    collected_at: null,
    delivered_at: null,
    claimed_by_volunteer_id: null,
    claimed_by_receiver_id: null,
  });

  assert.deepEqual(record, {
    status: 'expired',
    area: 'Whitefield',
    pickup_by: '2026-11-22 18:00:00',
    posted_at: '2026-11-22 15:00:00',
    claimed_at: null,
    collected_at: null,
    delivered_at: null,
    volunteer_id: null,
    volunteer_name: null,
    receiver_id: null,
    receiver_name: null,
  });
});
