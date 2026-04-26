const express = require('express');
const router = express.Router();
const { generateQR, getQRInfo } = require('../controllers/qrController');

router.get('/generate', generateQR);
router.get('/info', getQRInfo);

module.exports = router;
