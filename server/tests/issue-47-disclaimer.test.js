const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const LISTINGS_ROUTE_PATH = path.join(REPO_ROOT, 'server', 'routes', 'listings.js');
const DISCLAIMER_COMPONENT_PATH = path.join(REPO_ROOT, 'client', 'src', 'components', 'Disclaimer.jsx');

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

test('server DISCLAIMER matches the verbatim API contract spec wording', () => {
  assert.equal(readServerDisclaimer(), EXPECTED_DISCLAIMER);
});

test('server DISCLAIMER matches client Disclaimer.jsx wording', () => {
  assert.equal(readServerDisclaimer(), readClientDisclaimer());
});
