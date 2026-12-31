const KG_PER_MEAL = 0.4;

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

// Synthetic demo sponsor pool for transparent CSR logistics-gap attribution.
// Fictional names only — represents illustrative shares of aggregate csr_coverage.
const SYNTHETIC_SPONSORS = [
  { id: 'demo-alpha', name: 'Aurora Foods Foundation (Demo)', tier: 'Anchor', weight: 0.5 },
  { id: 'demo-beta', name: 'GreenWheel Logistics Trust (Demo)', tier: 'Logistics', weight: 0.3 },
  { id: 'demo-gamma', name: 'CivicHarvest CSR Pool (Demo)', tier: 'Community', weight: 0.2 },
];

function buildSponsorBreakdown(totalCsrCoverage, mealsSponsored) {
  if (totalCsrCoverage <= 0) {
    return SYNTHETIC_SPONSORS.map((s) => ({
      id: s.id,
      name: s.name,
      tier: s.tier,
      share_pct: 0,
      amount_covered: 0,
      meals_sponsored: 0,
    }));
  }

  let allocatedAmount = 0;
  let allocatedMeals = 0;

  return SYNTHETIC_SPONSORS.map((sponsor, idx) => {
    const isLast = idx === SYNTHETIC_SPONSORS.length - 1;
    const amountCovered = isLast
      ? r2(Math.max(0, totalCsrCoverage - allocatedAmount))
      : r2(totalCsrCoverage * sponsor.weight);
    const mealsShare = isLast
      ? Math.max(0, mealsSponsored - allocatedMeals)
      : Math.round(mealsSponsored * sponsor.weight);

    allocatedAmount = r2(allocatedAmount + amountCovered);
    allocatedMeals += mealsShare;

    return {
      id: sponsor.id,
      name: sponsor.name,
      tier: sponsor.tier,
      share_pct: r1(sponsor.weight * 100),
      amount_covered: amountCovered,
      meals_sponsored: mealsShare,
    };
  });
}

function getCsrSummary(db) {
  const mealsSaved = r2(
    db.prepare(`
      SELECT COALESCE(SUM(
        CASE WHEN quantity_unit = 'kg' THEN quantity_value / ${KG_PER_MEAL} ELSE quantity_value END
      ), 0) AS total
      FROM listings WHERE status = 'delivered'
    `).get().total
  );

  const funding = db
    .prepare(`
      SELECT
        COALESCE(SUM(p.donor_contribution), 0) AS donor_contribution,
        COALESCE(SUM(p.csr_coverage), 0) AS csr_coverage,
        COALESCE(SUM(p.receiver_charge), 0) AS receiver_charge,
        COUNT(DISTINCT CASE WHEN p.csr_coverage > 0 THEN l.id END) AS sponsored_deliveries
      FROM payments p
      JOIN listings l ON l.id = p.listing_id
      WHERE l.status = 'delivered'
    `)
    .get();

  const totalDonorContribution = r2(funding.donor_contribution);
  const totalCsrCoverage = r2(funding.csr_coverage);
  const totalFunding = r2(totalDonorContribution + totalCsrCoverage);
  const mealsSponsored = Math.round(mealsSaved);
  const sponsoredDeliveries = Number(funding.sponsored_deliveries) || 0;

  const effectiveCostPerMeal = mealsSaved > 0 ? r2(totalFunding / mealsSaved) : 0;
  const csrCostPerMeal = mealsSaved > 0 ? r2(totalCsrCoverage / mealsSaved) : 0;
  const csrSharePct = totalFunding > 0 ? r1((totalCsrCoverage / totalFunding) * 100) : 0;
  const donorSharePct = totalFunding > 0 ? r1(100 - csrSharePct) : 0;

  return {
    total_csr_coverage: totalCsrCoverage,
    total_donor_contribution: totalDonorContribution,
    total_funding: totalFunding,
    receiver_paid: 0,
    sponsored_deliveries: sponsoredDeliveries,
    meals_sponsored: mealsSponsored,
    effective_cost_per_meal: effectiveCostPerMeal,
    csr_cost_per_meal: csrCostPerMeal,
    csr_share_pct: csrSharePct,
    donor_share_pct: donorSharePct,
    ratio: {
      csr_spent: totalCsrCoverage,
      meals_saved: mealsSponsored,
    },
    is_synthetic_breakdown: true,
    sponsors: buildSponsorBreakdown(totalCsrCoverage, mealsSponsored),
  };
}

module.exports = { getCsrSummary };
