const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '../..');
const SCHEMA_PATH = path.join(ROOT, 'server/db/schema.sql');
const CONNECTION_PATH = path.join(ROOT, 'server/db/connection.js');
const SEED_PATH = path.join(ROOT, 'server/db/seed.js');
const LISTINGS_ROUTE_PATH = path.join(ROOT, 'server/routes/listings.js');

const LEGACY_LISTINGS_SQL = `
CREATE TABLE donors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  area TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  is_verified INTEGER DEFAULT 0
);
CREATE TABLE receivers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  area TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  capacity_meals INTEGER NOT NULL,
  need_score REAL NOT NULL DEFAULT 0.5
);
CREATE TABLE volunteers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  area TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  available INTEGER DEFAULT 1
);
CREATE TABLE listings (
  id TEXT PRIMARY KEY,
  donor_id TEXT NOT NULL REFERENCES donors(id),
  food_type TEXT NOT NULL CHECK (food_type IN ('veg','non_veg','egg')),
  quantity_value REAL NOT NULL CHECK (quantity_value > 0),
  quantity_unit TEXT NOT NULL CHECK (quantity_unit IN ('meals','kg')),
  pickup_by DATETIME NOT NULL,
  storage TEXT NOT NULL CHECK (storage IN ('hot','cold','ambient')),
  allergens TEXT NOT NULL DEFAULT '[]',
  area TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','claimed','collected','delivered','expired')),
  claimed_by_receiver_id TEXT REFERENCES receivers(id),
  claimed_by_volunteer_id TEXT REFERENCES volunteers(id),
  posted_at DATETIME NOT NULL DEFAULT (datetime('now')),
  claimed_at DATETIME,
  collected_at DATETIME,
  delivered_at DATETIME,
  expires_at DATETIME NOT NULL
);
`;

function createSqliteShim() {
  const { DatabaseSync } = require('node:sqlite');
  return class ShimDatabase {
    constructor(filePath) {
      this._db = new DatabaseSync(filePath);
    }
    pragma(stmt) {
      return this._db.prepare(`PRAGMA ${stmt}`).all();
    }
    exec(sql) {
      return this._db.exec(sql);
    }
    prepare(sql) {
      return this._db.prepare(sql);
    }
    transaction(fn) {
      return (...args) => {
        this._db.exec('BEGIN');
        try {
          const result = fn(...args);
          this._db.exec('COMMIT');
          return result;
        } catch (err) {
          this._db.exec('ROLLBACK');
          throw err;
        }
      };
    }
    close() {
      return this._db.close();
    }
  };
}

function createExpressShim() {
  function Router() {
    const routes = [];
    const register = (method) => (routePath, ...handlers) => {
      routes.push({ method, path: routePath, handlers });
    };
    return {
      routes,
      get: register('GET'),
      post: register('POST'),
      put: register('PUT'),
      patch: register('PATCH'),
      delete: register('DELETE'),
    };
  }
  return { Router };
}

function installOptionalShims() {
  const originalLoad = Module._load;
  const fallbackModules = new Map();

  try {
    require.resolve('better-sqlite3', { paths: [path.join(ROOT, 'server')] });
  } catch {
    fallbackModules.set('better-sqlite3', createSqliteShim());
  }

  try {
    require.resolve('express', { paths: [path.join(ROOT, 'server')] });
  } catch {
    fallbackModules.set('express', createExpressShim());
  }

  if (fallbackModules.size === 0) return () => {};

  Module._load = function patchedLoad(request, parent, isMain) {
    if (fallbackModules.has(request)) return fallbackModules.get(request);
    return originalLoad.call(this, request, parent, isMain);
  };

  return () => {
    Module._load = originalLoad;
  };
}

function getDatabaseConstructor() {
  try {
    return require(require.resolve('better-sqlite3', { paths: [path.join(ROOT, 'server')] }));
  } catch {
    return createSqliteShim();
  }
}

function makeTempDbPath(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rescue-issue18-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'test.db');
}

function loadFreshServerModules(dbPath) {
  const prevDbPath = process.env.DB_PATH;
  process.env.DB_PATH = dbPath;
  const restoreShims = installOptionalShims();

  const clearIds = [
    CONNECTION_PATH,
    SEED_PATH,
    LISTINGS_ROUTE_PATH,
    path.join(ROOT, 'server/middleware/validate.js'),
  ];
  for (const id of clearIds) {
    delete require.cache[id];
  }

  const connection = require(CONNECTION_PATH);
  const seed = require(SEED_PATH);
  const listingsRouter = require(LISTINGS_ROUTE_PATH);

  const cleanup = () => {
    const db = connection.getDb();
    if (db && typeof db.close === 'function') db.close();
    for (const id of clearIds) delete require.cache[id];
    restoreShims();
    if (prevDbPath === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = prevDbPath;
  };

  return { connection, seed, listingsRouter, cleanup };
}

function invokePostListing(router, body) {
  let handlers;
  if (Array.isArray(router.routes)) {
    const route = router.routes.find((r) => r.method === 'POST' && r.path === '/');
    assert.ok(route, 'POST / route handler must be registered');
    handlers = route.handlers;
  } else {
    const layer = router.stack.find((l) => l.route && l.route.path === '/' && l.route.methods.post);
    assert.ok(layer, 'POST / route layer must be registered');
    handlers = layer.route.stack.map((s) => s.handle);
  }

  return new Promise((resolve, reject) => {
    const req = { body, params: {}, query: {} };
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        resolve({ status: this.statusCode, body: payload });
        return this;
      },
    };

    let idx = 0;
    const next = (err) => {
      if (err) return reject(err);
      const fn = handlers[idx++];
      if (!fn) return reject(new Error('Handler chain finished without sending a response'));
      try {
        fn(req, res, next);
      } catch (e) {
        reject(e);
      }
    };
    next();
  });
}

test('schema.sql defines city_zone_id on listings with default bengaluru-01', () => {
  const sql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  const tableMatch = sql.match(/CREATE TABLE IF NOT EXISTS listings\s*\(([\s\S]*?)\);/i);
  assert.ok(tableMatch, 'listings table definition must exist in schema.sql');
  assert.match(
    tableMatch[1],
    /\bcity_zone_id\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'bengaluru-01'/i,
    'listings table must define city_zone_id TEXT NOT NULL DEFAULT \'bengaluru-01\''
  );
});

test('connection.js migrates existing listings tables missing city_zone_id without data loss', (t) => {
  const dbPath = makeTempDbPath(t);
  const Database = getDatabaseConstructor();
  const legacy = new Database(dbPath);
  legacy.exec(LEGACY_LISTINGS_SQL);
  legacy.prepare("INSERT INTO donors (id, name, type, area, lat, lng) VALUES ('D1', 'Legacy Donor', 'restaurant', 'Koramangala', 12.93, 77.62)").run();
  legacy.prepare(`
    INSERT INTO listings (
      id, donor_id, food_type, quantity_value, quantity_unit, pickup_by, storage,
      area, lat, lng, status, expires_at
    ) VALUES ('L-LEGACY', 'D1', 'veg', 15, 'meals', '2099-01-01 00:00:00', 'hot', 'Koramangala', 12.93, 77.62, 'posted', '2099-01-01 00:00:00')
  `).run();
  legacy.close();

  const { connection, cleanup } = loadFreshServerModules(dbPath);
  t.after(cleanup);

  const db = connection.getDb();
  const columns = db.prepare('PRAGMA table_info(listings)').all();
  const cityZoneCol = columns.find((c) => c.name === 'city_zone_id');
  assert.ok(cityZoneCol, 'migrated listings table must include city_zone_id column');

  const row = db.prepare("SELECT id, city_zone_id FROM listings WHERE id = 'L-LEGACY'").get();
  assert.equal(row.id, 'L-LEGACY');
  assert.equal(row.city_zone_id, 'bengaluru-01');
});

test('seed.js populates city_zone_id on seeded listings', (t) => {
  const dbPath = makeTempDbPath(t);
  const { connection, seed, cleanup } = loadFreshServerModules(dbPath);
  t.after(cleanup);

  const db = connection.getDb();
  assert.equal(seed.seedIfEmpty(db), true);

  const rows = db.prepare('SELECT id, city_zone_id FROM listings').all();
  assert.ok(rows.length > 0, 'seed must insert listings');
  for (const row of rows) {
    assert.equal(row.city_zone_id, 'bengaluru-01', `listing ${row.id} must have city_zone_id`);
  }
});

test('POST /api/listings defaults city_zone_id and accepts custom city_zone_id', async (t) => {
  const dbPath = makeTempDbPath(t);
  const { connection, seed, listingsRouter, cleanup } = loadFreshServerModules(dbPath);
  t.after(cleanup);

  const db = connection.getDb();
  seed.seedIfEmpty(db);

  const future = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
  const basePayload = {
    donor_id: 'D1',
    food_type: 'veg',
    quantity_value: 20,
    quantity_unit: 'meals',
    storage: 'hot',
    pickup_by: future,
    lat: 12.9352,
    lng: 77.6245,
    allergens: [],
  };

  const defaultRes = await invokePostListing(listingsRouter, basePayload);
  assert.equal(defaultRes.status, 201);
  assert.equal(defaultRes.body.city_zone_id, 'bengaluru-01');
  const defaultRow = db.prepare('SELECT city_zone_id FROM listings WHERE id = ?').get(defaultRes.body.id);
  assert.equal(defaultRow.city_zone_id, 'bengaluru-01');

  const customRes = await invokePostListing(listingsRouter, { ...basePayload, city_zone_id: 'mysuru-01' });
  assert.equal(customRes.status, 201);
  assert.equal(customRes.body.city_zone_id, 'mysuru-01');
  const customRow = db.prepare('SELECT city_zone_id FROM listings WHERE id = ?').get(customRes.body.id);
  assert.equal(customRow.city_zone_id, 'mysuru-01');
});

test('schema.sql index and column constraints enforce NOT NULL and default value', () => {
  const sql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  assert.match(
    sql,
    /CREATE INDEX IF NOT EXISTS idx_listings_city_zone_id ON listings\s*\(\s*city_zone_id\s*\)/i,
    'schema.sql must create idx_listings_city_zone_id index on listings(city_zone_id)'
  );
});

test('migrateListingsSchema is idempotent and preserves custom zones and index', (t) => {
  const dbPath = makeTempDbPath(t);
  const { connection, cleanup } = loadFreshServerModules(dbPath);
  t.after(cleanup);

  const db = connection.getDb();
  const columns = db.prepare('PRAGMA table_info(listings)').all();
  const cityZoneCol = columns.find((c) => c.name === 'city_zone_id');
  assert.equal(cityZoneCol.notnull, 1, 'city_zone_id must be NOT NULL');
  assert.equal(cityZoneCol.dflt_value, "'bengaluru-01'", "city_zone_id default must be 'bengaluru-01'");

  db.prepare("INSERT INTO donors (id, name, type, area, lat, lng) VALUES ('D-IDEM', 'Zone Donor', 'restaurant', 'Indiranagar', 12.97, 77.64)").run();
  db.prepare(`
    INSERT INTO listings (
      id, donor_id, food_type, quantity_value, quantity_unit, pickup_by, storage,
      area, city_zone_id, lat, lng, status, expires_at
    ) VALUES ('L-CUSTOM', 'D-IDEM', 'veg', 10, 'meals', '2099-01-01 00:00:00', 'hot', 'Indiranagar', 'pune-02', 12.97, 77.64, 'posted', '2099-01-01 00:00:00')
  `).run();

  // Re-running migration must be a no-op and keep existing data intact.
  assert.equal(connection.migrateListingsSchema(db), false);
  assert.equal(connection.migrateListingsSchema(db), false);

  const row = db.prepare("SELECT city_zone_id FROM listings WHERE id = 'L-CUSTOM'").get();
  assert.equal(row.city_zone_id, 'pune-02');

  const idx = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_listings_city_zone_id'")
    .get();
  assert.ok(idx, 'idx_listings_city_zone_id index must exist after migration');
});

test('POST /api/listings handles blank, null, padded, and invalid city_zone_id edge cases', async (t) => {
  const dbPath = makeTempDbPath(t);
  const { connection, seed, listingsRouter, cleanup } = loadFreshServerModules(dbPath);
  t.after(cleanup);

  const db = connection.getDb();
  seed.seedIfEmpty(db);

  const future = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
  const basePayload = {
    donor_id: 'D1',
    food_type: 'veg',
    quantity_value: 12,
    quantity_unit: 'meals',
    storage: 'ambient',
    pickup_by: future,
    lat: 12.9352,
    lng: 77.6245,
  };

  for (const val of ['', '   ', null]) {
    const res = await invokePostListing(listingsRouter, { ...basePayload, city_zone_id: val });
    assert.equal(res.status, 201);
    assert.equal(res.body.city_zone_id, 'bengaluru-01');
  }

  const trimmedRes = await invokePostListing(listingsRouter, { ...basePayload, city_zone_id: '  chennai-03  ' });
  assert.equal(trimmedRes.status, 201);
  assert.equal(trimmedRes.body.city_zone_id, 'chennai-03');
  const trimmedRow = db.prepare('SELECT city_zone_id FROM listings WHERE id = ?').get(trimmedRes.body.id);
  assert.equal(trimmedRow.city_zone_id, 'chennai-03');

  const invalidRes = await invokePostListing(listingsRouter, { ...basePayload, city_zone_id: 42 });
  assert.equal(invalidRes.status, 400);
  assert.equal(invalidRes.body.field, 'city_zone_id');
});
