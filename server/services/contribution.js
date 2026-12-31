const { haversine } = require('./matching');

const BASE_FEE_INR = 20;
const PER_KM_FEE_INR = 5;
const LARGE_DONOR_TYPES = new Set(['caterer', 'hotel', 'cloud_kitchen', 'event_organiser']);
const RECEIVER_TYPES = new Set(['ngo', 'shelter', 'community_kitchen', 'receiver']);

const round2 = (x) => Math.round(x * 100) / 100;

function haversineKm(lat1, lng1, lat2, lng2) {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return 0;
  }
  return round2(haversine(lat1, lng1, lat2, lng2));
}

function normalizeDistanceKm(distanceKm) {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return 0;
  }
  return round2(distanceKm);
}

function calculateSuggestedContribution({ donorType, distanceKm = 0, partyType = 'donor' } = {}) {
  const normalizedDistanceKm = normalizeDistanceKm(distanceKm);
  const normalizedDonorType = typeof donorType === 'string' ? donorType.trim().toLowerCase() : '';
  const isReceiver =
    (typeof partyType === 'string' && partyType.trim().toLowerCase() === 'receiver') ||
    RECEIVER_TYPES.has(normalizedDonorType);

  if (isReceiver) {
    return {
      amount_inr: 0,
      base_inr: 0,
      per_km_inr: 0,
      distance_km: normalizedDistanceKm,
      is_optional: true,
      receiver_charge_inr: 0,
      formula: '₹0 (receivers always pay ₹0)',
    };
  }

  if (!LARGE_DONOR_TYPES.has(normalizedDonorType)) {
    return {
      amount_inr: 0,
      base_inr: 0,
      per_km_inr: 0,
      distance_km: normalizedDistanceKm,
      is_optional: true,
      receiver_charge_inr: 0,
      formula: '₹0 (free to post for small donors)',
    };
  }

  const amountInr = round2(BASE_FEE_INR + normalizedDistanceKm * PER_KM_FEE_INR);
  return {
    amount_inr: amountInr,
    base_inr: BASE_FEE_INR,
    per_km_inr: PER_KM_FEE_INR,
    distance_km: normalizedDistanceKm,
    is_optional: true,
    receiver_charge_inr: 0,
    formula: `₹${BASE_FEE_INR} base + ₹${PER_KM_FEE_INR}/km × ${normalizedDistanceKm} km`,
  };
}

module.exports = {
  BASE_FEE_INR,
  PER_KM_FEE_INR,
  LARGE_DONOR_TYPES,
  haversineKm,
  calculateSuggestedContribution,
};
