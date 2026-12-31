const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const SERVER_DIR = path.resolve(__dirname, '..');
const CONNECTION_PATH = path.join(SERVER_DIR, 'db', 'connection.js');
const VALIDATE_PATH = path.join(SERVER_DIR, 'middleware', 'validate.js');
const LISTINGS_PATH = path.join(SERVER_DIR, 'routes', 'listings.js');

function createHarness(seed = {}) {
  const donors = new Map((seed.donors || [{ id: 'D1', area: 'Koramangala' }]).map((d) => [d.id, d]));
  const receivers = seed.receivers || [];
  const listings = new Map((seed.listings || []).map((l) => [l.id, { ...l }]));
  const insertedListings = [];

  const fakeDb = {
    transaction(fn) {
      return (...args) => fn(...args);
    },
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT id, area FROM donors WHERE id = ?')) {
        return { get: (id) => donors.get(id) };
      }
      if (normalized.startsWith('SELECT type FROM donors WHERE id = ?')) {
        return { get: (id) => donors.get(id) };
      }
      if (normalized === 'SELECT * FROM receivers') {
        return { all: () => receivers };
      }
      if (normalized.startsWith('INSERT INTO listings')) {
        return {
          run: (id, donor_id, food_type, quantity_value, quantity_unit, pickup_by, storage, allergens, photo_data_url, area, city_zone_id, lat, lng, expires_at) => {
            insertedListings.push({
              id,
              donor_id,
              food_type,
              quantity_value,
              quantity_unit,
              pickup_by,
              storage,
              allergens,
              photo_data_url,
              area,
              city_zone_id,
              lat,
              lng,
              expires_at,
            });
            return { changes: 1 };
          },
        };
      }
      if (normalized.startsWith('INSERT INTO matches')) {
        return { run: () => ({ changes: 1 }) };
      }
      if (normalized.startsWith('SELECT status, quantity_value, quantity_unit FROM listings WHERE id = ?')) {
        return { get: (id) => listings.get(id) };
      }
      if (normalized.startsWith('SELECT l.*, d.name AS donor_name')) {
        return { get: (id) => listings.get(id) };
      }
      if (normalized.startsWith('SELECT r.lat, r.lng FROM matches m JOIN receivers r ON r.id = m.receiver_id WHERE m.listing_id = ? ORDER BY m.score DESC LIMIT 1')) {
        return { get: () => undefined };
      }
      throw new Error(`Unexpected SQL in test harness: ${normalized}`);
    },
  };

  const routes = [];
  const fakeExpress = {
    Router() {
      const router = {};
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        router[method] = (routePath, ...handlers) => {
          routes.push({ method: method.toUpperCase(), path: routePath, handlers });
        };
      }
      return router;
    },
  };

  const originalLoad = Module._load;
  const savedConnection = require.cache[CONNECTION_PATH];
  const savedValidate = require.cache[VALIDATE_PATH];
  const savedListings = require.cache[LISTINGS_PATH];

  delete require.cache[VALIDATE_PATH];
  delete require.cache[LISTINGS_PATH];
  require.cache[CONNECTION_PATH] = {
    id: CONNECTION_PATH,
    filename: CONNECTION_PATH,
    loaded: true,
    exports: { getDb: () => fakeDb },
  };

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'express') return fakeExpress;
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    require(LISTINGS_PATH);
  } finally {
    Module._load = originalLoad;
    if (savedConnection) require.cache[CONNECTION_PATH] = savedConnection;
    else delete require.cache[CONNECTION_PATH];
    if (savedValidate) require.cache[VALIDATE_PATH] = savedValidate;
    else delete require.cache[VALIDATE_PATH];
    if (savedListings) require.cache[LISTINGS_PATH] = savedListings;
    else delete require.cache[LISTINGS_PATH];
  }

  async function invoke(method, routePath, { body, params = {}, query = {} } = {}) {
    const route = routes.find((r) => r.method === method && r.path === routePath);
    assert.ok(route, `Route ${method} ${routePath} should be registered`);

    const req = { body, params, query };
    let statusCode = 200;
    let payload;
    let ended = false;
    const res = {
      status(code) {
        statusCode = code;
        return res;
      },
      json(data) {
        payload = data;
        ended = true;
        return res;
      },
    };

    for (const handler of route.handlers) {
      let nextCalled = false;
      handler(req, res, () => {
        nextCalled = true;
      });
      if (ended || !nextCalled) break;
    }

    return { statusCode, payload };
  }

  return { invoke, insertedListings };
}

function futureIso() {
  return new Date(Date.now() + 60 * 60 * 1000).toISOString();
}

function validListingBody(overrides = {}) {
  return {
    donor_id: 'D1',
    food_type: 'veg',
    quantity_value: 20,
    quantity_unit: 'meals',
    pickup_by: futureIso(),
    storage: 'hot',
    allergens: [],
    lat: 12.9352,
    lng: 77.6245,
    ...overrides,
  };
}

test('T8: POST /api/listings/:id/transition returns lowercase "listing not found" on 404', async () => {
  const { invoke } = createHarness();
  const res = await invoke('POST', '/:id/transition', {
    params: { id: 'missing-id' },
    body: { to: 'collected' },
  });
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.payload, { error: 'listing not found' });
});

test('T9: POST /api/listings/:id/transition returns contract wording on illegal transition (422)', async () => {
  const { invoke } = createHarness({
    listings: [{ id: 'L1', status: 'posted', quantity_value: 20, quantity_unit: 'meals' }],
  });
  const res = await invoke('POST', '/:id/transition', {
    params: { id: 'L1' },
    body: { to: 'delivered' },
  });
  assert.equal(res.statusCode, 422);
  assert.deepEqual(res.payload, { error: 'cannot transition from posted to delivered' });
});

test('E9: POST /api/listings uses trimmed body.area when provided, else falls back to donor.area', async () => {
  const { invoke, insertedListings } = createHarness({
    donors: [{ id: 'D1', area: 'Koramangala' }],
  });

  const withArea = await invoke('POST', '/', {
    body: validListingBody({ area: '  Indiranagar  ' }),
  });
  assert.equal(withArea.statusCode, 201);
  assert.equal(insertedListings[0].area, 'Indiranagar');

  const withoutArea = await invoke('POST', '/', {
    body: validListingBody(),
  });
  assert.equal(withoutArea.statusCode, 201);
  assert.equal(insertedListings[1].area, 'Koramangala');

  const blankArea = await invoke('POST', '/', {
    body: validListingBody({ area: '   ' }),
  });
  assert.equal(blankArea.statusCode, 201);
  assert.equal(insertedListings[2].area, 'Koramangala');
});

test('D7: GET /api/listings/:id returns contract hot storage_instruction and preserves cold/ambient defaults', async () => {
  const expiresAt = futureIso();
  const base = {
    donor_id: 'D1',
    donor_name: 'Meera Catering Co',
    donor_type: 'caterer',
    allergens: '[]',
    area: 'Koramangala',
    status: 'posted',
    expires_at: expiresAt,
  };
  const { invoke } = createHarness({
    listings: [
      { id: 'L-hot', storage: 'hot', ...base },
      { id: 'L-cold', storage: 'cold', ...base },
      { id: 'L-ambient', storage: 'ambient', ...base },
    ],
  });

  const hot = await invoke('GET', '/:id', { params: { id: 'L-hot' } });
  assert.equal(hot.statusCode, 200);
  assert.equal(hot.payload.handling.storage_instruction, 'Keep hot. Do not leave unattended above 2 hours.');

  const cold = await invoke('GET', '/:id', { params: { id: 'L-cold' } });
  assert.equal(cold.statusCode, 200);
  assert.equal(cold.payload.handling.storage_instruction, 'Keep at or below 5°C');

  const ambient = await invoke('GET', '/:id', { params: { id: 'L-ambient' } });
  assert.equal(ambient.statusCode, 200);
  assert.equal(ambient.payload.handling.storage_instruction, 'Store in a dry, cool place');
});

test('E11: POST /api/listings returns exact message when pickup_by is missing and preserves invalid/past message', async () => {
  const { invoke } = createHarness();
  for (const missing of [undefined, null, '']) {
    const res = await invoke('POST', '/', {
      body: validListingBody({ pickup_by: missing }),
    });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.payload, { error: 'pickup_by is required', field: 'pickup_by' });
  }

  const past = await invoke('POST', '/', {
    body: validListingBody({ pickup_by: new Date(Date.now() - 60_000).toISOString() }),
  });
  assert.equal(past.statusCode, 400);
  assert.deepEqual(past.payload, {
    error: 'pickup_by must be a valid date-time that is now or in the future',
    field: 'pickup_by',
  });
});

test('E12: POST /api/listings returns exact message when quantity_value <= 0', async () => {
  const { invoke } = createHarness();
  for (const badQty of [0, -5]) {
    const res = await invoke('POST', '/', {
      body: validListingBody({ quantity_value: badQty }),
    });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.payload, { error: 'quantity must be greater than 0', field: 'quantity_value' });
  }
});

test('E13: POST /api/listings returns exact message when food_type is invalid', async () => {
  const { invoke } = createHarness();
  const res = await invoke('POST', '/', {
    body: validListingBody({ food_type: 'vegan' }),
  });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.payload, { error: 'food_type must be veg, non_veg, or egg', field: 'food_type' });
});
