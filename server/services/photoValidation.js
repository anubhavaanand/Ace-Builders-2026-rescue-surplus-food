const MAX_PHOTO_DATA_URL_LENGTH = 500 * 1024;
const PHOTO_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * Validates an optional base64 image data URL for listing photos.
 * Only JPEG, PNG, and WebP base64 payloads are accepted to avoid XSS (e.g. SVG/HTML).
 */
function validatePhotoDataUrl(value) {
  if (value === undefined || value === null || value === '') {
    return { valid: true, value: null };
  }
  if (typeof value !== 'string') {
    return { valid: false, error: 'photo_data_url must be a base64 image data URL string' };
  }
  if (value.length > MAX_PHOTO_DATA_URL_LENGTH) {
    return { valid: false, error: 'photo_data_url exceeds the 500 KB maximum size' };
  }
  if (!PHOTO_DATA_URL_RE.test(value)) {
    return {
      valid: false,
      error: 'photo_data_url must be a valid base64 data URL for JPEG, PNG, or WebP',
    };
  }
  return { valid: true, value };
}

module.exports = { MAX_PHOTO_DATA_URL_LENGTH, validatePhotoDataUrl };
