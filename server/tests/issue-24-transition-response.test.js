const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const LISTINGS_ROUTE_PATH = path.resolve(__dirname, '..', 'routes', 'listings.js');

function createFakeDb(initialListings) {
  const listings = new Map(initialListings.map((row) => [row.id, { ...row }]));
  const impactEvents = [];
  const payments = [];

  const db = {
    transaction(fn) {
      return (...args) => fn(...args);
    },
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        get(...params) {
          if (normalized.startsWith('SELECT status, quantity_value, quantity_unit FROM listings WHERE id = ?')) {
            const row = listings.get(params[0]);
            if (!row) return undefined;
            return {
              status: row.status,
              quantity_value: row.quantity_value,
              quantity_unit: row.quantity_unit,
            };
          }
          if (normalized.startsWith('SELECT collected_at, delivered_at FROM listings WHERE id = ?')) {
            const row = listings.get(params[0]);
            if (!row) return undefined;
            return {
              collected_at: row.collected_at ?? null,
              delivered_at: row.delivered_at ?? null,
            };
          }
          throw new Error(`Unexpected get SQL: ${normalized}`);
        },
        run(...params) {
          const updateMatch = normalized.match(
            /^UPDATE listings SET status = \?, (collected_at|delivered_at) = datetime\('now'\) WHERE id = \? AND status = \?$/
          );
          if (updateMatch) {
            const [, column] = updateMatch;
            const [to, id, from] = params;
            const row = listings.get(id);
            if (!row || row.status !== from) return { changes: 0 };
            row.status = to;
            row[column] = column === 'collected_at' ? '2026-11-22 22:55:00' : '2026-11-22 23:10:00';
            return { changes: 1 };
          }
          if (normalized.startsWith('INSERT INTO impact_events')) {
            impactEvents.push(params);
            return { changes: 1 };
          }
          if (normalized.startsWith('INSERT INTO payments')) {
            payments.push(params);
            return { changes: 1 };
          }
          throw new Error(`Unexpected run SQL: ${normalized}`);
        },
        all() {
          throw new Error(`Unexpected all SQL: ${normalized}`);
        },
      };
    },
    _state: { listings, impactEvents, payments },
  };

  return db;
}

function loadTransitionHandler(fakeDb) {
  const routes = new Map();
  const fakeRouter = {
    post(routePath, ...handlers) {
      routes.set(`POST ${routePath}`, handlers[handlers.length - 1]);
    },
    get(routePath, ...handlers) {
      routes.set(`GET ${routePath}`, handlers[handlers.length - 1]);
    },
  };

  const originalLoad = Module._load;
  delete require.cache[LISTINGS_ROUTE_PATH];

  Module._load = function mockedLoad(request, parent, isMain) {
    if (request === 'express') {
      return { Router: () => fakeRouter };
    }
    if (request === '../db/connection') {
      return { getDb: () => fakeDb };
    }
    if (request === '../middleware/validate') {
      return {
        validateListing: (_req, _res, next) => next(),
        notFound: (res, error) => res.status(404).json({ error }),
      };
    }
    if (request === '../services/matching') {
      return {
        scoreFor: () => ({ score: 0, components: {} }),
        parseUtc: (s) => Date.parse(s),
        toSqlDatetime: (ms) => new Date(ms).toISOString(),
      };
    }
    if (request === '../services/expiry') {
      return { applyExpiry: () => {} };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    require(LISTINGS_ROUTE_PATH);
  } finally {
    Module._load = originalLoad;
  }

  const handler = routes.get('POST /:id/transition');
  assert.ok(handler, 'POST /:id/transition handler should be registered');
  return handler;
}

function invoke(handler, { id, body }) {
  const result = { statusCode: null, jsonBody: null };
  const req = { params: { id }, body };
  const res = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(payload) {
      result.jsonBody = payload;
      return this;
    },
  };
  handler(req, res);
  return result;
}

test('collected transition returns collected_at and echoed actor_id', () => {
  const fakeDb = createFakeDb([
    {
      id: 'L2',
      status: 'claimed',
      quantity_value: 25,
      quantity_unit: 'meals',
      collected_at: null,
      delivered_at: null,
    },
  ]);
  const handler = loadTransitionHandler(fakeDb);

  const res = invoke(handler, {
    id: 'L2',
    body: { to: 'collected', actor_id: 'V1' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.jsonBody, {
    listing_id: 'L2',
    status: 'collected',
    collected_at: '2026-11-22 22:55:00',
    actor_id: 'V1',
  });
});

test('delivered transition returns delivered_at (not collected_at) and echoed actor_id', () => {
  const fakeDb = createFakeDb([
    {
      id: 'L3',
      status: 'collected',
      quantity_value: 40,
      quantity_unit: 'meals',
      collected_at: '2026-11-22 22:55:00',
      delivered_at: null,
    },
  ]);
  const handler = loadTransitionHandler(fakeDb);

  const res = invoke(handler, {
    id: 'L3',
    body: { to: 'delivered', actor_id: 'D1' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.jsonBody, {
    listing_id: 'L3',
    status: 'delivered',
    delivered_at: '2026-11-22 23:10:00',
    actor_id: 'D1',
  });
  assert.equal('collected_at' in res.jsonBody, false);
  assert.equal(fakeDb._state.impactEvents.length, 4);
  assert.equal(fakeDb._state.payments.length, 1);
});

test('missing actor_id defaults to null in transition response', () => {
  const fakeDb = createFakeDb([
    {
      id: 'L4',
      status: 'claimed',
      quantity_value: 10,
      quantity_unit: 'meals',
      collected_at: null,
      delivered_at: null,
    },
  ]);
  const handler = loadTransitionHandler(fakeDb);

  const res = invoke(handler, {
    id: 'L4',
    body: { to: 'collected' },
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.jsonBody.actor_id, null);
});

test('collected transition omits delivered_at key', () => {
  const fakeDb = createFakeDb([
    {
      id: 'L5',
      status: 'claimed',
      quantity_value: 12,
      quantity_unit: 'meals',
      collected_at: null,
      delivered_at: null,
    },
  ]);
  const handler = loadTransitionHandler(fakeDb);

  const res = invoke(handler, {
    id: 'L5',
    body: { to: 'collected', actor_id: 'V1' },
  });

  assert.equal(res.statusCode, 200);
  assert.equal('collected_at' in res.jsonBody, true);
  assert.equal('delivered_at' in res.jsonBody, false);
});

test('empty or whitespace-only actor_id normalizes to null', () => {
  for (const [idx, actor_id] of ['', '   ', '\t\n '].entries()) {
    const id = `L-ws-${idx}`;
    const fakeDb = createFakeDb([
      {
        id,
        status: 'claimed',
        quantity_value: 5,
        quantity_unit: 'meals',
        collected_at: null,
        delivered_at: null,
      },
    ]);
    const handler = loadTransitionHandler(fakeDb);

    const res = invoke(handler, {
      id,
      body: { to: 'collected', actor_id },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.jsonBody.actor_id, null);
  }
});

test('non-string actor_id values normalize to null', () => {
  const invalidValues = [null, 123, 0, true, false, { id: 'V1' }, ['V1']];
  for (const [idx, actor_id] of invalidValues.entries()) {
    const id = `L-non-str-${idx}`;
    const fakeDb = createFakeDb([
      {
        id,
        status: 'claimed',
        quantity_value: 5,
        quantity_unit: 'meals',
        collected_at: null,
        delivered_at: null,
      },
    ]);
    const handler = loadTransitionHandler(fakeDb);

    const res = invoke(handler, {
      id,
      body: { to: 'collected', actor_id },
    });

    assert.equal(res.statusCode, 200);
    assert.equal(res.jsonBody.actor_id, null);
  }
});

test('valid actor_id with surrounding whitespace is trimmed', () => {
  const fakeDb = createFakeDb([
    {
      id: 'L-trim',
      status: 'collected',
      quantity_value: 8,
      quantity_unit: 'meals',
      collected_at: '2026-11-22 22:55:00',
      delivered_at: null,
    },
  ]);
  const handler = loadTransitionHandler(fakeDb);

  const res = invoke(handler, {
    id: 'L-trim',
    body: { to: 'delivered', actor_id: '  V1  ' },
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.jsonBody.actor_id, 'V1');
  assert.equal(res.jsonBody.delivered_at, '2026-11-22 23:10:00');
  assert.equal('collected_at' in res.jsonBody, false);
});

test('missing req.body returns 422 without crashing on actor_id lookup', () => {
  const fakeDb = createFakeDb([
    {
      id: 'L-nobody',
      status: 'claimed',
      quantity_value: 15,
      quantity_unit: 'meals',
      collected_at: null,
      delivered_at: null,
    },
  ]);
  const handler = loadTransitionHandler(fakeDb);

  const res = invoke(handler, {
    id: 'L-nobody',
    body: undefined,
  });

  assert.equal(res.statusCode, 422);
  assert.equal(res.jsonBody.field, 'to');
});

test('illegal transition still returns 422 regardless of actor_id', () => {
  const fakeDb = createFakeDb([
    {
      id: 'L-illegal',
      status: 'posted',
      quantity_value: 15,
      quantity_unit: 'meals',
      collected_at: null,
      delivered_at: null,
    },
  ]);
  const handler = loadTransitionHandler(fakeDb);

  const res = invoke(handler, {
    id: 'L-illegal',
    body: { to: 'delivered', actor_id: 999 },
  });

  assert.equal(res.statusCode, 422);
  assert.equal(res.jsonBody.error, 'cannot transition from posted to delivered');
});
