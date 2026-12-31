const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_PHOTO_DATA_URL_LENGTH,
  validatePhotoDataUrl,
} = require('../services/photoValidation');

test('MAX_PHOTO_DATA_URL_LENGTH is 500 KB', () => {
  assert.equal(MAX_PHOTO_DATA_URL_LENGTH, 500 * 1024);
});

test('allows omitted, null, and empty photo_data_url values', () => {
  assert.deepEqual(validatePhotoDataUrl(undefined), { valid: true, value: null });
  assert.deepEqual(validatePhotoDataUrl(null), { valid: true, value: null });
  assert.deepEqual(validatePhotoDataUrl(''), { valid: true, value: null });
});

test('accepts valid jpeg, png, and webp base64 data URLs', () => {
  const validSamples = [
    'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    'data:image/webp;base64,UklGRh4AAABXRUJQVlA4',
  ];

  for (const sample of validSamples) {
    assert.deepEqual(validatePhotoDataUrl(sample), { valid: true, value: sample });
  }
});

test('rejects SVG and HTML data URLs to prevent XSS', () => {
  const dangerousSamples = [
    'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  ];

  for (const sample of dangerousSamples) {
    const result = validatePhotoDataUrl(sample);
    assert.equal(result.valid, false);
    assert.equal(typeof result.error, 'string');
  }
});

test('rejects non-data URLs and unsupported MIME types or encodings', () => {
  const invalidSamples = [
    'https://example.com/photo.jpg',
    'http://example.com/photo.png',
    'javascript:alert(1)',
    'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
    'data:image/png,raw-not-base64',
    'data:image/jpeg;base64,',
    'data:image/jpeg;base64,not valid base64!@#',
  ];

  for (const sample of invalidSamples) {
    const result = validatePhotoDataUrl(sample);
    assert.equal(result.valid, false);
    assert.equal(typeof result.error, 'string');
  }
});

test('rejects non-string values', () => {
  for (const bad of [123, true, {}, []]) {
    const result = validatePhotoDataUrl(bad);
    assert.equal(result.valid, false);
    assert.equal(typeof result.error, 'string');
  }
});

test('rejects payloads exceeding MAX_PHOTO_DATA_URL_LENGTH and accepts exact limit', () => {
  const prefix = 'data:image/png;base64,';
  const atLimit = prefix + 'A'.repeat(MAX_PHOTO_DATA_URL_LENGTH - prefix.length);
  const overLimit = prefix + 'A'.repeat(MAX_PHOTO_DATA_URL_LENGTH - prefix.length + 1);

  assert.deepEqual(validatePhotoDataUrl(atLimit), { valid: true, value: atLimit });

  const result = validatePhotoDataUrl(overLimit);
  assert.equal(result.valid, false);
  assert.match(result.error, /500 KB|size|exceed/i);
});
