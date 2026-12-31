const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const LISTINGS_ROUTE_PATH = path.resolve(__dirname, '../routes/listings.js');

function loadTransitionHandler() {
  const routes = new Map();
  const mockRouter = {
    get(routePath, ...handlers) {
      routes.set(`GET ${routePath}`, handlers.at(-1));
    },
    post(routePath, ...handlers) {
      routes.set(`POST ${routePath}`, handlers.at(-1));
    },
  };
  const mockExpress = { Router: () => mockRouter };

  let dbQueryCount = 0;
  const mockDb = {
    prepare() {
      dbQueryCount += 1;
      throw new Error('Unexpected database query during invalid transition validation');
    },
  };

  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'express') return mockExpress;
    if (request === '../db/connection') return { getDb: () => mockDb };
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    delete require.cache[LISTINGS_ROUTE_PATH];
    require(LISTINGS_ROUTE_PATH);
  } finally {
    Module._load = originalLoad;
  }

  const handler = routes.get('POST /:id/transition');
  assert.equal(typeof handler, 'function', 'POST /:id/transition handler should be registered');

  return {
    handler,
    getDbQueryCount: () => dbQueryCount,
  };
}

function invokeTransition(handler, body) {
  let statusCode = null;
  let jsonBody = null;
  const req = { params: { id: 'L1' }, body };
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      jsonBody = payload;
      return this;
    },
  };
  handler(req, res);
  return { statusCode, jsonBody };
}

describe('POST /api/listings/:id/transition status code for unknown/missing `to` (§11.9)', () => {
  it('returns 422 with field error when `to` is an unknown status', () => {
    const { handler, getDbQueryCount } = loadTransitionHandler();
    const { statusCode, jsonBody } = invokeTransition(handler, { to: 'archived' });

    assert.equal(statusCode, 422);
    assert.deepEqual(jsonBody, {
      error: 'to must be collected or delivered',
      field: 'to',
    });
    assert.equal(getDbQueryCount(), 0);
  });

  it('returns 422 with field error when `to` is missing from body', () => {
    const { handler, getDbQueryCount } = loadTransitionHandler();
    const { statusCode, jsonBody } = invokeTransition(handler, {});

    assert.equal(statusCode, 422);
    assert.deepEqual(jsonBody, {
      error: 'to must be collected or delivered',
      field: 'to',
    });
    assert.equal(getDbQueryCount(), 0);
  });
});
