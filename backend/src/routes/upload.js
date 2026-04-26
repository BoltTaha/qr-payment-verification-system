const express = require('express');
const router = express.Router();
const upload = require('../middleware/multerConfig');
const { uploadLimiter } = require('../middleware/rateLimiter');
const { processUpload, getUploadStatus } = require('../controllers/uploadController');

router.get('/status/:submission_id', getUploadStatus);
router.post('/', uploadLimiter, upload.single('screenshot'), processUpload);

module.exports = router;
