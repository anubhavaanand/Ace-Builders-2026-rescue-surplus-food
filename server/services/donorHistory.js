const { parseUtc } = require('./matching');

const KG_PER_MEAL = 0.4;
const CO2E_PER_KG = 2.5;

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

function parseAllergens(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function listDonors(db) {
  return db
    .prepare('SELECT id, name, type, area, lat, lng, is_verified FROM donors ORDER BY name ASC')
    .all();
}

function getDonorHistory(db, donorId) {
  if (typeof donorId !== 'string' || donorId.trim() === '') return null;
  const trimmedId = donorId.trim();

  const donor = db
    .prepare('SELECT id, name, type, area, lat, lng, is_verified FROM donors WHERE id = ?')
    .get(trimmedId);
  if (!donor) return null;

  const rows = db
    .prepare(`
      SELECT l.*, r.name AS receiver_name, v.name AS volunteer_name
      FROM listings l
      LEFT JOIN receivers r ON r.id = l.claimed_by_receiver_id
      LEFT JOIN volunteers v ON v.id = l.claimed_by_volunteer_id
      WHERE l.donor_id = ?
      ORDER BY l.posted_at DESC, l.id DESC
    `)
    .all(trimmedId);

  const listings = rows
    .map((row) => ({
      ...row,
      allergens: parseAllergens(row.allergens),
    }))
    .sort((a, b) => {
      const ta = parseUtc(a.posted_at);
      const tb = parseUtc(b.posted_at);
      const aValid = Number.isFinite(ta);
      const bValid = Number.isFinite(tb);
      if (aValid && bValid && ta !== tb) return tb - ta;
      if (aValid !== bValid) return aValid ? -1 : 1;
      return String(b.id).localeCompare(String(a.id));
    });

  let totalDelivered = 0;
  let totalExpired = 0;
  let totalActive = 0;
  let rawMealsRescued = 0;

  for (const l of listings) {
    if (l.status === 'delivered') {
      totalDelivered += 1;
      const qty = Number(l.quantity_value) || 0;
      rawMealsRescued += l.quantity_unit === 'kg' ? qty / KG_PER_MEAL : qty;
    } else if (l.status === 'expired') {
      totalExpired += 1;
    } else {
      totalActive += 1;
    }
  }

  const mealsSavedExact = r2(rawMealsRescued);
  const kgDiverted = r1(mealsSavedExact * KG_PER_MEAL);
  const co2eAvoidedKg = r1(kgDiverted * CO2E_PER_KG);

  return {
    donor,
    summary: {
      total_posted: listings.length,
      total_delivered: totalDelivered,
      total_expired: totalExpired,
      total_active: totalActive,
      meals_rescued: Math.round(mealsSavedExact),
      kg_diverted: kgDiverted,
      co2e_avoided_kg: co2eAvoidedKg,
    },
    listings,
  };
}

module.exports = { listDonors, getDonorHistory };
