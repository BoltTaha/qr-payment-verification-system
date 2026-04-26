const express = require('express');
const router = express.Router();
const { getUsage } = require('../services/geminiService');

router.get('/usage', (req, res) => {
  res.json(getUsage());
});

module.exports = router;
