const test = require('node:test');
const assert = require('node:assert/strict');
const { getCsrSummary } = require('../services/csrSummary');

function createMockDb({ mealsTotal = 0, fundingRow = {} } = {}) {
  return {
    prepare(sql) {
      return {
        get() {
          if (/FROM\s+listings\s+WHERE\s+status\s*=\s*'delivered'/i.test(sql) && !/JOIN\s+listings/i.test(sql)) {
            return { total: mealsTotal };
          }
          if (/FROM\s+payments\s+p\s+JOIN\s+listings\s+l/i.test(sql)) {
            return {
              donor_contribution: 0,
              csr_coverage: 0,
              receiver_charge: 0,
              sponsored_deliveries: 0,
              ...fundingRow,
            };
          }
          throw new Error(`Unexpected SQL in mock db: ${sql}`);
        },
      };
    },
  };
}

test('getCsrSummary computes logistics-gap totals, cost per meal, and receiver ₹0 guarantee', () => {
  const db = createMockDb({
    mealsTotal: 120,
    fundingRow: {
      donor_contribution: 120,
      csr_coverage: 360,
      receiver_charge: 0,
      sponsored_deliveries: 2,
    },
  });

  const summary = getCsrSummary(db);

  assert.equal(summary.total_csr_coverage, 360);
  assert.equal(summary.total_donor_contribution, 120);
  assert.equal(summary.total_funding, 480);
  assert.equal(summary.receiver_paid, 0);
  assert.equal(summary.sponsored_deliveries, 2);
  assert.equal(summary.meals_sponsored, 120);
  assert.equal(summary.effective_cost_per_meal, 4);
  assert.equal(summary.csr_cost_per_meal, 3);
  assert.equal(summary.csr_share_pct, 75);
  assert.equal(summary.donor_share_pct, 25);
});

test('getCsrSummary builds synthetic sponsor allocation breakdown summing to totals', () => {
  const db = createMockDb({
    mealsTotal: 100,
    fundingRow: {
      donor_contribution: 100,
      csr_coverage: 300,
      receiver_charge: 0,
      sponsored_deliveries: 3,
    },
  });

  const summary = getCsrSummary(db);

  assert.equal(summary.is_synthetic_breakdown, true);
  assert.ok(Array.isArray(summary.sponsors));
  assert.equal(summary.sponsors.length, 3);

  const amountSum = Math.round(summary.sponsors.reduce((s, sp) => s + sp.amount_covered, 0) * 100) / 100;
  const mealsSum = summary.sponsors.reduce((s, sp) => s + sp.meals_sponsored, 0);
  const pctSum = Math.round(summary.sponsors.reduce((s, sp) => s + sp.share_pct, 0) * 10) / 10;

  assert.equal(amountSum, 300);
  assert.equal(mealsSum, 100);
  assert.equal(pctSum, 100);

  for (const sponsor of summary.sponsors) {
    assert.ok(typeof sponsor.id === 'string' && sponsor.id.length > 0);
    assert.ok(typeof sponsor.name === 'string' && sponsor.name.includes('Demo'));
    assert.ok(sponsor.amount_covered > 0);
    assert.ok(sponsor.meals_sponsored >= 0);
    assert.ok(sponsor.share_pct > 0);
  }
});

test('getCsrSummary keeps receiver_paid at 0 even if non-zero charge is present in raw data', () => {
  const db = createMockDb({
    mealsTotal: 50,
    fundingRow: {
      donor_contribution: 40,
      csr_coverage: 160,
      receiver_charge: 25,
      sponsored_deliveries: 1,
    },
  });

  const summary = getCsrSummary(db);
  assert.equal(summary.receiver_paid, 0);
});

test('getCsrSummary rounds non-integer meal counts and monetary ratios accurately', () => {
  const db = createMockDb({
    mealsTotal: 75.4,
    fundingRow: {
      donor_contribution: 80.5,
      csr_coverage: 200.33,
      receiver_charge: 0,
      sponsored_deliveries: 2,
    },
  });

  const summary = getCsrSummary(db);
  assert.equal(summary.meals_sponsored, 75);
  assert.equal(summary.total_csr_coverage, 200.33);
  assert.equal(summary.total_donor_contribution, 80.5);
  assert.equal(summary.total_funding, 280.83);
  assert.equal(summary.effective_cost_per_meal, 3.72);
  assert.equal(summary.csr_cost_per_meal, 2.66);

  const amountSum = Math.round(summary.sponsors.reduce((s, sp) => s + sp.amount_covered, 0) * 100) / 100;
  const mealsSum = summary.sponsors.reduce((s, sp) => s + sp.meals_sponsored, 0);
  assert.equal(amountSum, 200.33);
  assert.equal(mealsSum, 75);
});

test('getCsrSummary handles zero delivered listings without NaN or divide-by-zero', () => {
  const db = createMockDb({
    mealsTotal: 0,
    fundingRow: {
      donor_contribution: 0,
      csr_coverage: 0,
      receiver_charge: 0,
      sponsored_deliveries: 0,
    },
  });

  const summary = getCsrSummary(db);

  assert.equal(summary.total_csr_coverage, 0);
  assert.equal(summary.total_donor_contribution, 0);
  assert.equal(summary.total_funding, 0);
  assert.equal(summary.receiver_paid, 0);
  assert.equal(summary.sponsored_deliveries, 0);
  assert.equal(summary.meals_sponsored, 0);
  assert.equal(summary.effective_cost_per_meal, 0);
  assert.equal(summary.csr_cost_per_meal, 0);
  assert.equal(summary.csr_share_pct, 0);
  assert.equal(summary.donor_share_pct, 0);
  assert.deepEqual(summary.ratio, { csr_spent: 0, meals_saved: 0 });
  assert.equal(summary.is_synthetic_breakdown, true);
  assert.equal(summary.sponsors.length, 3);
  for (const sponsor of summary.sponsors) {
    assert.equal(sponsor.share_pct, 0);
    assert.equal(sponsor.amount_covered, 0);
    assert.equal(sponsor.meals_sponsored, 0);
  }
});

test('getCsrSummary handles delivered meals when CSR coverage is zero', () => {
  const db = createMockDb({
    mealsTotal: 60,
    fundingRow: {
      donor_contribution: 180,
      csr_coverage: 0,
      receiver_charge: 0,
      sponsored_deliveries: 0,
    },
  });

  const summary = getCsrSummary(db);

  assert.equal(summary.total_csr_coverage, 0);
  assert.equal(summary.total_donor_contribution, 180);
  assert.equal(summary.total_funding, 180);
  assert.equal(summary.meals_sponsored, 60);
  assert.equal(summary.effective_cost_per_meal, 3);
  assert.equal(summary.csr_cost_per_meal, 0);
  assert.equal(summary.csr_share_pct, 0);
  assert.equal(summary.donor_share_pct, 100);
  assert.equal(summary.receiver_paid, 0);
  for (const sponsor of summary.sponsors) {
    assert.equal(sponsor.amount_covered, 0);
    assert.equal(sponsor.meals_sponsored, 0);
    assert.equal(sponsor.share_pct, 0);
  }
});
