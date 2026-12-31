const test = require('node:test');
const assert = require('node:assert/strict');
const { getImpact } = require('../services/impact');

function createMockDb({
  totalMeals = 0,
  donorContribution = 0,
  csrCoverage = 0,
  receiverCharge = 0,
  deliveredCount = 0,
  queries = null,
}) {
  return {
    prepare(sql) {
      if (queries) queries.push(sql);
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

test('handles zero deliveries without division by zero', () => {
  const emptyDb = createMockDb({
    totalMeals: 0,
    donorContribution: 0,
    csrCoverage: 0,
    receiverCharge: 0,
    deliveredCount: 0,
  });

  const emptyResult = getImpact(emptyDb);
  assert.equal(emptyResult.metrics.meals_saved, 0);
  assert.equal(emptyResult.metrics.cost_per_meal_saved, 0);
  assert.equal(
    emptyResult.formula_meta.cost_per_meal_saved.formula,
    'total_logistics_spend ÷ meals_delivered'
  );
  assert.deepEqual(emptyResult.formula_meta.cost_per_meal_saved.inputs, {
    total_logistics_spend: 0,
    meals_delivered: 0,
  });

  const zeroMealsWithSpendDb = createMockDb({
    totalMeals: 0,
    donorContribution: 500,
    csrCoverage: 250,
    receiverCharge: 0,
    deliveredCount: 0,
  });

  const zeroMealsResult = getImpact(zeroMealsWithSpendDb);
  assert.equal(zeroMealsResult.metrics.cost_per_meal_saved, 0);
  assert.deepEqual(zeroMealsResult.formula_meta.cost_per_meal_saved.inputs, {
    total_logistics_spend: 750,
    meals_delivered: 0,
  });
});

test('uses kg-to-meals conversion for mixed meals and kg deliveries', () => {
  const queries = [];
  // 10 meals + 5 kg (5 / 0.4 = 12.5 meals) = 22.5 total delivered meals
  const db = createMockDb({
    totalMeals: 22.5,
    donorContribution: 100,
    csrCoverage: 170,
    receiverCharge: 0,
    deliveredCount: 2,
    queries,
  });

  const result = getImpact(db);

  assert.ok(
    queries.some((sql) =>
      sql.includes("CASE WHEN quantity_unit = 'kg' THEN quantity_value / 0.4 ELSE quantity_value END")
    ),
    'expected delivered meals query to convert kg quantities to meals using 0.4 kg/meal'
  );
  assert.equal(result.metrics.meals_saved, 23);
  assert.equal(result.metrics.kg_diverted, 9);
  assert.equal(result.metrics.co2e_avoided_kg, 22.5);
  assert.equal(result.metrics.cost_per_meal_saved, 12);
  assert.deepEqual(result.formula_meta.cost_per_meal_saved.inputs, {
    total_logistics_spend: 270,
    meals_delivered: 22.5,
  });
});

test('rounds total_logistics_spend, meals_delivered, and cost_per_meal_saved to 2 decimals', () => {
  const roundDownResult = getImpact(
    createMockDb({
      totalMeals: 3,
      donorContribution: 10,
      csrCoverage: 21,
      receiverCharge: 0,
      deliveredCount: 1,
    })
  );
  assert.equal(roundDownResult.metrics.cost_per_meal_saved, 10.33);
  assert.deepEqual(roundDownResult.formula_meta.cost_per_meal_saved.inputs, {
    total_logistics_spend: 31,
    meals_delivered: 3,
  });

  const roundUpQuotientResult = getImpact(
    createMockDb({
      totalMeals: 3,
      donorContribution: 10.25,
      csrCoverage: 21.75,
      receiverCharge: 0,
      deliveredCount: 1,
    })
  );
  assert.equal(roundUpQuotientResult.metrics.cost_per_meal_saved, 10.67);

  const roundInputsResult = getImpact(
    createMockDb({
      totalMeals: 12.346,
      donorContribution: 50.114,
      csrCoverage: 73.388,
      receiverCharge: 0,
      deliveredCount: 2,
    })
  );
  assert.deepEqual(roundInputsResult.formula_meta.cost_per_meal_saved.inputs, {
    total_logistics_spend: 123.5,
    meals_delivered: 12.35,
  });
  assert.equal(roundInputsResult.metrics.cost_per_meal_saved, 10);
});
