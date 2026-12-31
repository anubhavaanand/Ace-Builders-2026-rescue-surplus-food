const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { getImpact } = require('../services/impact');

function createMockDb({ listings = [], payments = [] } = {}) {
  return {
    prepare(sql) {
      return {
        get() {
          const delivered = listings.filter((l) => l.status === 'delivered');

          if (sql.includes('CASE WHEN quantity_unit')) {
            const total = delivered.reduce((sum, l) => {
              const meals =
                l.quantity_unit === 'kg' ? l.quantity_value / 0.4 : l.quantity_value;
              return sum + meals;
            }, 0);
            return { total };
          }

          if (sql.includes('COUNT(*) AS n')) {
            return { n: delivered.length };
          }

          if (sql.includes('FROM payments p')) {
            const deliveredIds = new Set(delivered.map((l) => l.id));
            return payments
              .filter((p) => deliveredIds.has(p.listing_id))
              .reduce(
                (acc, p) => ({
                  donor_contribution: acc.donor_contribution + (p.donor_contribution || 0),
                  csr_coverage: acc.csr_coverage + (p.csr_coverage || 0),
                  receiver_charge: acc.receiver_charge + (p.receiver_charge || 0),
                }),
                { donor_contribution: 0, csr_coverage: 0, receiver_charge: 0 }
              );
          }

          throw new Error(`Unexpected SQL in mock db: ${sql}`);
        },
      };
    },
  };
}

describe('getImpact formula_meta.meals_saved.inputs (issue #46)', () => {
  it('emits both delivered_listing_count and total_quantity', () => {
    const db = createMockDb({
      listings: [
        { id: 'L1', status: 'delivered', quantity_value: 60, quantity_unit: 'meals' },
        { id: 'L2', status: 'delivered', quantity_value: 40, quantity_unit: 'meals' },
        { id: 'L3', status: 'posted', quantity_value: 25, quantity_unit: 'meals' },
      ],
      payments: [
        { listing_id: 'L1', donor_contribution: 300, csr_coverage: 200, receiver_charge: 0 },
        { listing_id: 'L2', donor_contribution: 100, csr_coverage: 400, receiver_charge: 0 },
      ],
    });

    const result = getImpact(db);
    const { inputs } = result.formula_meta.meals_saved;

    assert.equal(Object.hasOwn(inputs, 'delivered_listing_count'), true);
    assert.equal(Object.hasOwn(inputs, 'total_quantity'), true);
    assert.equal(inputs.delivered_listing_count, 2);
    assert.equal(inputs.total_quantity, 100);
    assert.equal(result.metrics.meals_saved, 100);
  });

  it('returns 0 for delivered_listing_count and total_quantity when no listings are delivered', () => {
    const db = createMockDb({
      listings: [
        { id: 'L1', status: 'posted', quantity_value: 50, quantity_unit: 'meals' },
        { id: 'L2', status: 'claimed', quantity_value: 10, quantity_unit: 'kg' },
      ],
      payments: [],
    });

    const result = getImpact(db);
    const { inputs } = result.formula_meta.meals_saved;

    assert.deepEqual(inputs, { delivered_listing_count: 0, total_quantity: 0 });
    assert.equal(result.metrics.meals_saved, 0);
    assert.equal(result.metrics.kg_diverted, 0);
    assert.equal(result.metrics.co2e_avoided_kg, 0);
    assert.equal(result.metrics.cost_per_meal_saved, 0);
  });

  it('matches r2-rounded fractional kg-to-meals conversion in total_quantity', () => {
    const db = createMockDb({
      listings: [
        { id: 'L1', status: 'delivered', quantity_value: 1.5, quantity_unit: 'kg' }, // 3.75 meals
        { id: 'L2', status: 'delivered', quantity_value: 10, quantity_unit: 'meals' },
        { id: 'L3', status: 'delivered', quantity_value: 0.333, quantity_unit: 'kg' }, // 0.8325 meals
      ],
      payments: [
        { listing_id: 'L1', donor_contribution: 100, csr_coverage: 50, receiver_charge: 0 },
      ],
    });

    // Raw sum = 3.75 + 10 + 0.8325 = 14.5825 -> r2 = 14.58
    const result = getImpact(db);
    const { inputs } = result.formula_meta.meals_saved;

    assert.deepEqual(inputs, { delivered_listing_count: 3, total_quantity: 14.58 });
    assert.equal(result.formula_meta.kg_diverted.inputs.meals_saved, inputs.total_quantity);
    assert.equal(result.metrics.meals_saved, Math.round(inputs.total_quantity));
    assert.equal(result.metrics.meals_saved, 15);
  });

  it('handles large totals accurately and keeps inputs serializable for MetricBox', () => {
    const db = createMockDb({
      listings: [
        { id: 'L1', status: 'delivered', quantity_value: 500000, quantity_unit: 'meals' },
        { id: 'L2', status: 'delivered', quantity_value: 200000, quantity_unit: 'kg' }, // 500000 meals
        { id: 'L3', status: 'delivered', quantity_value: 250000.5, quantity_unit: 'meals' },
      ],
      payments: [
        { listing_id: 'L1', donor_contribution: 1000000, csr_coverage: 500000, receiver_charge: 0 },
      ],
    });

    const result = getImpact(db);
    const { inputs } = result.formula_meta.meals_saved;

    assert.deepEqual(inputs, {
      delivered_listing_count: 3,
      total_quantity: 1250000.5,
    });
    assert.equal(result.metrics.meals_saved, 1250001);
    assert.deepEqual(
      Object.entries(inputs).map(([k, v]) => [k, String(v)]),
      [
        ['delivered_listing_count', '3'],
        ['total_quantity', '1250000.5'],
      ]
    );
  });
});
