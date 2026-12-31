const test = require('node:test');
const assert = require('node:assert/strict');
const {
  BASE_FEE_INR,
  PER_KM_FEE_INR,
  LARGE_DONOR_TYPES,
  haversineKm,
  calculateSuggestedContribution,
} = require('../services/contribution');

test('exports ₹20 base fee, ₹5/km rate, and large donor types', () => {
  assert.equal(BASE_FEE_INR, 20);
  assert.equal(PER_KM_FEE_INR, 5);
  for (const type of ['caterer', 'hotel', 'cloud_kitchen', 'event_organiser']) {
    assert.ok(LARGE_DONOR_TYPES.has(type), `expected LARGE_DONOR_TYPES to include ${type}`);
  }
});

test('calculates ₹20 base + ₹5/km for larger donors', () => {
  for (const donorType of ['caterer', 'hotel', 'cloud_kitchen', 'event_organiser']) {
    const result = calculateSuggestedContribution({ donorType, distanceKm: 4 });
    assert.equal(result.amount_inr, 40);
    assert.equal(result.base_inr, 20);
    assert.equal(result.per_km_inr, 5);
    assert.equal(result.distance_km, 4);
    assert.equal(result.is_optional, true);
    assert.equal(result.receiver_charge_inr, 0);
    assert.equal(typeof result.formula, 'string');
    assert.ok(result.formula.length > 0);
  }
});

test('returns ₹0 for small donors', () => {
  for (const donorType of ['restaurant', 'dhaba', 'hostel_mess']) {
    const result = calculateSuggestedContribution({ donorType, distanceKm: 6 });
    assert.equal(result.amount_inr, 0);
    assert.equal(result.base_inr, 0);
    assert.equal(result.per_km_inr, 0);
    assert.equal(result.distance_km, 6);
    assert.equal(result.is_optional, true);
    assert.equal(result.receiver_charge_inr, 0);
  }
});

test('always returns ₹0 for receivers regardless of distance or donorType', () => {
  for (const donorType of ['ngo', 'shelter', 'community_kitchen', 'receiver']) {
    const result = calculateSuggestedContribution({ donorType, distanceKm: 10 });
    assert.equal(result.amount_inr, 0);
    assert.equal(result.receiver_charge_inr, 0);
    assert.equal(result.is_optional, true);
  }

  const explicitReceiver = calculateSuggestedContribution({
    donorType: 'caterer',
    distanceKm: 10,
    partyType: 'receiver',
  });
  assert.equal(explicitReceiver.amount_inr, 0);
  assert.equal(explicitReceiver.base_inr, 0);
  assert.equal(explicitReceiver.per_km_inr, 0);
  assert.equal(explicitReceiver.receiver_charge_inr, 0);
  assert.equal(explicitReceiver.is_optional, true);
});

test('rounds fractional distances and amounts to 2 decimal places', () => {
  const result = calculateSuggestedContribution({ donorType: 'caterer', distanceKm: 2.3456 });
  assert.equal(result.distance_km, 2.35);
  assert.equal(result.amount_inr, 31.75);
  assert.equal(result.base_inr, 20);
  assert.equal(result.per_km_inr, 5);
});

test('handles 0, negative, missing, and non-finite distances gracefully', () => {
  for (const badDistance of [0, -3, undefined, null, NaN, Infinity, -Infinity]) {
    const result = calculateSuggestedContribution({ donorType: 'hotel', distanceKm: badDistance });
    assert.equal(result.distance_km, 0);
    assert.equal(result.amount_inr, 20);
    assert.equal(result.is_optional, true);
    assert.equal(result.receiver_charge_inr, 0);
  }

  const emptyCall = calculateSuggestedContribution();
  assert.equal(emptyCall.amount_inr, 0);
  assert.equal(emptyCall.distance_km, 0);
  assert.equal(emptyCall.is_optional, true);
  assert.equal(emptyCall.receiver_charge_inr, 0);
});

test('formats exact formula strings and normalizes donorType casing/whitespace', () => {
  const large = calculateSuggestedContribution({ donorType: '  Cloud_Kitchen ', distanceKm: 3.5 });
  assert.equal(large.amount_inr, 37.5);
  assert.equal(large.formula, '₹20 base + ₹5/km × 3.5 km');
  assert.equal(large.base_inr + large.per_km_inr * large.distance_km, large.amount_inr);

  const largeZero = calculateSuggestedContribution({ donorType: 'EVENT_ORGANISER', distanceKm: 0 });
  assert.equal(largeZero.amount_inr, 20);
  assert.equal(largeZero.formula, '₹20 base + ₹5/km × 0 km');

  const small = calculateSuggestedContribution({ donorType: ' Dhaba ', distanceKm: 5 });
  assert.equal(small.amount_inr, 0);
  assert.equal(small.formula, '₹0 (free to post for small donors)');

  const receiver = calculateSuggestedContribution({ donorType: 'NGO', distanceKm: 5 });
  assert.equal(receiver.amount_inr, 0);
  assert.equal(receiver.formula, '₹0 (receivers always pay ₹0)');
});

test('haversineKm handles identical points, Bengaluru coordinates, symmetry, and invalid inputs', () => {
  assert.equal(haversineKm(12.9352, 77.6245, 12.9352, 77.6245), 0);

  const d1ToD2 = haversineKm(12.9352, 77.6245, 12.9784, 77.6408);
  const d2ToD1 = haversineKm(12.9784, 77.6408, 12.9352, 77.6245);
  assert.equal(d1ToD2, d2ToD1);
  assert.ok(d1ToD2 > 4.5 && d1ToD2 < 5.5, `expected Koramangala-Indiranagar distance ~5.1 km, got ${d1ToD2}`);

  assert.equal(haversineKm(NaN, 77.6245, 12.9784, 77.6408), 0);
  assert.equal(haversineKm(12.9352, undefined, 12.9784, 77.6408), 0);
  assert.equal(haversineKm(12.9352, 77.6245, Infinity, 77.6408), 0);
  assert.equal(haversineKm(12.9352, 77.6245, 12.9784, null), 0);

  const fromCoords = calculateSuggestedContribution({
    donorType: 'caterer',
    distanceKm: d1ToD2,
  });
  assert.equal(
    fromCoords.amount_inr,
    Math.round((fromCoords.base_inr + fromCoords.per_km_inr * fromCoords.distance_km) * 100) / 100
  );
  assert.equal(fromCoords.is_optional, true);
  assert.equal(fromCoords.receiver_charge_inr, 0);
});
