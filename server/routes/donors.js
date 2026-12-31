const express = require('express');
const { getDb } = require('../db/connection');
const { notFound } = require('../middleware/validate');
const { applyExpiry } = require('../services/expiry');
const { listDonors, getDonorHistory } = require('../services/donorHistory');

const router = express.Router();

// GET /api/donors
router.get('/', (req, res) => {
  const donors = listDonors(getDb());
  res.status(200).json(donors);
});

// GET /api/donors/:id/history
router.get('/:id/history', (req, res) => {
  const donorId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!donorId) {
    return res.status(400).json({ error: 'donor id is required', field: 'id' });
  }

  const db = getDb();
  applyExpiry(db);
  const history = getDonorHistory(db, donorId);
  if (!history) {
    return notFound(res, 'donor not found');
  }

  res.status(200).json(history);
});

module.exports = router;
