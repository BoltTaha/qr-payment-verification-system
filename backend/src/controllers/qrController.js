const QRCode = require('qrcode');

/** Path segment for upload page (no leading slash). Generic QR: only ref, never amount — amount comes from LLM on the screenshot. */
const uploadPagePath = () => (process.env.QR_PATH || 'upload').replace(/^\/+/, '').replace(/\/+$/, '');

/** Trailing slash avoids extra 301 from static servers (e.g. /upload-portal?x -> /upload-portal/?x). */
const uploadPathForUrl = () => {
  const p = uploadPagePath();
  if (!p) return '';
  return p.endsWith('/') ? p : `${p}/`;
};

const generateQR = async (req, res, next) => {
  try {
    const { ref, format = 'png' } = req.query;
    const BASE_URL = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`;

    const params = new URLSearchParams();
    if (ref) params.set('ref', ref);

    const pathSeg = uploadPathForUrl();
    const uploadUrl = `${BASE_URL.replace(/\/+$/, '')}/${pathSeg}${params.toString() ? '?' + params.toString() : ''}`;

    if (format === 'svg') {
      const svg = await QRCode.toString(uploadUrl, { type: 'svg', errorCorrectionLevel: 'H' });
      res.set('Content-Type', 'image/svg+xml');
      return res.send(svg);
    }

    const buffer = await QRCode.toBuffer(uploadUrl, {
      errorCorrectionLevel: 'H',
      width: 400,
      margin: 2,
    });

    res.set('Content-Type', 'image/png');
    res.set('Content-Disposition', `attachment; filename="payment-qr${ref ? '-' + ref : ''}.png"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
};

const getQRInfo = async (req, res, next) => {
  try {
    const { ref } = req.query;
    const BASE_URL = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`;
    const params = new URLSearchParams();
    if (ref) params.set('ref', ref);
    const pathSeg = uploadPathForUrl();
    const uploadUrl = `${BASE_URL.replace(/\/+$/, '')}/${pathSeg}${params.toString() ? '?' + params.toString() : ''}`;
    res.json({ url: uploadUrl, ref: ref || null });
  } catch (err) {
    next(err);
  }
};

module.exports = { generateQR, getQRInfo };
