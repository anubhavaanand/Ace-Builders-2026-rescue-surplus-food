const test = require('node:test');
const assert = require('node:assert/strict');
const { getImpact } = require('../services/impact');

function createMockDb({
  totalMeals = 0,
  donorContribution = 0,
  csrCoverage = 0,
  receiverCharge = 0,
  deliveredCount = 0,
}) {
  return {
    prepare(sql) {
      return {
        get() {
          if (sql.includes('quantity_unit')) {
            return { total: totalMeals };
          }
          if (sql.includes('FROM payments')) {
            return {
              donor_contribution: donorContribution,
              csr_coverage: csrCoverage,
              receiver_charge: receiverCharge,
            };
          }
          if (sql.includes('COUNT(*)')) {
            return { n: deliveredCount };
          }
          throw new Error(`Unexpected SQL query in mock db: ${sql}`);
        },
      };
    },
  };
}

test('formula_meta.cost_per_meal_saved matches API contract formula and input keys', () => {
  const db = createMockDb({
    totalMeals: 1247,
    donorContribution: 4280,
    csrCoverage: 10480,
    receiverCharge: 0,
    deliveredCount: 42,
  });

  const result = getImpact(db);

  assert.equal(
    result.formula_meta.cost_per_meal_saved.formula,
    'total_logistics_spend ÷ meals_delivered'
  );
  assert.deepEqual(result.formula_meta.cost_per_meal_saved.inputs, {
    total_logistics_spend: 14760,
    meals_delivered: 1247,
  });
  assert.equal(result.metrics.cost_per_meal_saved, 11.84);
  assert.deepEqual(result.funding_split, {
    donor_contributed: 4280,
    csr_coverage: 10480,
    receiver_paid: 0,
  });
});
