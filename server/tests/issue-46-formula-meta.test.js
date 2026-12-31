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
});
