const express = require('express');
const router = express.Router();
const { apiLimiter } = require('../middleware/rateLimiter');
const {
  getSubmissions,
  getSubmission,
  updateSubmission,
  deleteSubmission,
  getStats,
} = require('../controllers/submissionController');

router.use(apiLimiter);
router.get('/stats', getStats);
router.get('/', getSubmissions);
router.get('/:id', getSubmission);
router.patch('/:id/review', updateSubmission);
router.delete('/:id', deleteSubmission);

module.exports = router;
