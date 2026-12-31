const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const LISTINGS_ROUTE_PATH = path.join(REPO_ROOT, 'server', 'routes', 'listings.js');
const DISCLAIMER_COMPONENT_PATH = path.join(REPO_ROOT, 'client', 'src', 'components', 'Disclaimer.jsx');
const README_PATH = path.join(REPO_ROOT, 'README.md');
const PROMPT_LOG_PATH = path.join(REPO_ROOT, 'PROMPT-LOG.md');

const EXPECTED_DISCLAIMER =
  'Rescue the Surplus connects donors and receivers. We do not inspect, certify, or guarantee the safety of any food item. Handle all food with standard hygiene practices.';

function extractStringConstant(source, pattern, label) {
  const match = source.match(pattern);
  assert.ok(match, `Could not find ${label}`);
  return match[2];
}

function readServerDisclaimer() {
  const source = fs.readFileSync(LISTINGS_ROUTE_PATH, 'utf8');
  return extractStringConstant(
    source,
    /const\s+DISCLAIMER\s*=\s*(['"])((?:\\.|(?!\1).)*)\1\s*;/s,
    'DISCLAIMER constant in server/routes/listings.js'
  );
}

function readClientDisclaimer() {
  const source = fs.readFileSync(DISCLAIMER_COMPONENT_PATH, 'utf8');
  return extractStringConstant(
    source,
    /export\s+const\s+DISCLAIMER_TEXT\s*=\s*(['"])((?:\\.|(?!\1).)*)\1\s*;/s,
    'DISCLAIMER_TEXT constant in client/src/components/Disclaimer.jsx'
  );
}

function loadListingsRouterWithStubs(fakeListingRow) {
  const routes = [];
  const fakeRouter = {
    get(routePath, ...handlers) {
      routes.push({ method: 'GET', path: routePath, handler: handlers.at(-1) });
    },
    post(routePath, ...handlers) {
      routes.push({ method: 'POST', path: routePath, handler: handlers.at(-1) });
    },
  };
  const fakeDb = {
    prepare() {
      return {
        get() {
          return fakeListingRow;
        },
        all() {
          return [];
        },
      };
    },
  };

  const originalLoad = Module._load;
  delete require.cache[LISTINGS_ROUTE_PATH];
  Module._load = function stubbedLoad(request, parent, isMain) {
    if (request === 'express') {
      return { Router: () => fakeRouter };
    }
    if (request === '../db/connection') {
      return { getDb: () => fakeDb };
    }
    if (request === '../middleware/validate') {
      return {
        validateListing: (_req, _res, next) => next(),
        notFound: (res, message) => res.status(404).json({ error: message }),
      };
    }
    if (request === '../services/matching') {
      return {
        scoreFor: () => ({ score: 0, components: null }),
        parseUtc: (val) => Date.parse(val),
        toSqlDatetime: (ms) => new Date(ms).toISOString(),
      };
    }
    if (request === '../services/expiry') {
      return { applyExpiry: () => {} };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    const router = require(LISTINGS_ROUTE_PATH);
    return { router, routes };
  } finally {
    Module._load = originalLoad;
    delete require.cache[LISTINGS_ROUTE_PATH];
  }
}

test('server DISCLAIMER matches the verbatim API contract spec wording', () => {
  assert.equal(readServerDisclaimer(), EXPECTED_DISCLAIMER);
});

test('server DISCLAIMER matches client Disclaimer.jsx wording', () => {
  assert.equal(readServerDisclaimer(), readClientDisclaimer());
});

test('PROMPT-LOG.md API contract example matches EXPECTED_DISCLAIMER', () => {
  const promptLog = fs.readFileSync(PROMPT_LOG_PATH, 'utf8');
  const match = promptLog.match(/"disclaimer"\s*:\s*"([^"]+)"/);
  assert.ok(match, 'Could not find disclaimer field in PROMPT-LOG.md API contract example');
  assert.equal(match[1], EXPECTED_DISCLAIMER);
});

test('README.md quotes the verbatim disclaimer wording', () => {
  const readme = fs.readFileSync(README_PATH, 'utf8');
  assert.ok(
    readme.includes(`*"${EXPECTED_DISCLAIMER}"*`),
    'README.md should quote the exact verbatim disclaimer wording'
  );
});

test('listings router exports DISCLAIMER and GET /:id returns verbatim disclaimer', () => {
  const { router, routes } = loadListingsRouterWithStubs({
    id: 'L1',
    donor_name: 'Meera Catering Co',
    area: 'Koramangala',
    storage: 'hot',
    allergens: '[]',
    expires_at: '2099-01-01T00:00:00Z',
  });

  assert.equal(router.DISCLAIMER, EXPECTED_DISCLAIMER);

  const detailRoute = routes.find((r) => r.method === 'GET' && r.path === '/:id');
  assert.ok(detailRoute, 'GET /:id handler should be registered');

  let statusCode = null;
  let jsonBody = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      jsonBody = body;
      return this;
    },
  };

  detailRoute.handler({ params: { id: 'L1' }, query: {} }, res);

  assert.equal(statusCode, 200);
  assert.equal(jsonBody.disclaimer, EXPECTED_DISCLAIMER);
});
