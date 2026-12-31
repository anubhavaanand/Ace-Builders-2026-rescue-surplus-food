const express = require('express');
const { getDb } = require('../db/connection');
const { getImpact } = require('../services/impact');
const { getCsrSummary } = require('../services/csrSummary');

const router = express.Router();

// GET /api/impact
router.get('/', (req, res) => {
  const { metrics, formula_meta, funding_split } = getImpact(getDb());
  res.status(200).json({ metrics, formula_meta, funding_split });
});

// GET /api/impact/csr
router.get('/csr', (req, res) => {
  res.status(200).json(getCsrSummary(getDb()));
});

module.exports = router;
