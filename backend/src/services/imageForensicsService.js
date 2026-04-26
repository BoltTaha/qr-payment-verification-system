const fs = require('fs');
const JimpModule = require('jimp');
const exifr = require('exifr');
const Transaction = require('../models/Transaction');

const Jimp = JimpModule.Jimp || JimpModule;

const PHASH_DISTANCE_MAX = parseInt(process.env.PHASH_DISTANCE_MAX || '8', 10);
const PHASH_CANDIDATE_LIMIT = parseInt(process.env.PHASH_CANDIDATE_LIMIT || '120', 10);

const toHexFromBinary = (bits) =>
  bits
    .match(/.{1,4}/g)
    .map((n) => parseInt(n, 2).toString(16))
    .join('');

const hammingDistanceBinary = (a, b) => {
  if (!a || !b || a.length !== b.length) return Number.MAX_SAFE_INTEGER;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) d += 1;
  return d;
};

const hammingDistanceHex = (ha, hb) => {
  if (!ha || !hb || ha.length !== hb.length) return Number.MAX_SAFE_INTEGER;
  const a = ha
    .split('')
    .map((h) => parseInt(h, 16).toString(2).padStart(4, '0'))
    .join('');
  const b = hb
    .split('')
    .map((h) => parseInt(h, 16).toString(2).padStart(4, '0'))
    .join('');
  return hammingDistanceBinary(a, b);
};

/**
 * Lightweight perceptual hash (aHash 8x8 -> 16 hex chars) for near-duplicate checks.
 */
const computePerceptualHash = async (imagePath) => {
  try {
    const img = await Jimp.read(imagePath);
    img.resize(8, 8).grayscale();

    const pixels = [];
    let sum = 0;
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const rgba = Jimp.intToRGBA(img.getPixelColor(x, y));
        const val = rgba.r;
        pixels.push(val);
        sum += val;
      }
    }
    const mean = sum / pixels.length;
    const bits = pixels.map((p) => (p >= mean ? '1' : '0')).join('');
    return toHexFromBinary(bits);
  } catch {
    return null;
  }
};

const inspectImageForensics = async (imagePath) => {
  const forensic = {
    file_size_bytes: null,
    mime_type: null,
    width: null,
    height: null,
    orientation_tag: null,
    software_tag: null,
    exif_present: false,
    risk_reasons: [],
  };

  try {
    const st = fs.statSync(imagePath);
    forensic.file_size_bytes = st.size;
  } catch {
    // ignore
  }

  try {
    const img = await Jimp.read(imagePath);
    forensic.width = img.bitmap?.width || null;
    forensic.height = img.bitmap?.height || null;
    forensic.mime_type = img.mime || null;
  } catch {
    // keep nulls; do not fail pipeline
  }

  try {
    const exif = await exifr.parse(imagePath, {
      tiff: true,
      ifd0: true,
      exif: true,
      gps: false,
      xmp: false,
      icc: false,
      iptc: false,
      interop: false,
      makerNote: false,
    });
    if (exif && Object.keys(exif).length > 0) {
      forensic.exif_present = true;
      if (exif.Orientation) forensic.orientation_tag = String(exif.Orientation);
      if (exif.Software) forensic.software_tag = String(exif.Software);
    }
  } catch {
    // many screenshots have no EXIF; ignore
  }

  if (forensic.width && forensic.height && forensic.width < 480 && forensic.height < 480) {
    forensic.risk_reasons.push('Image dimensions are unusually small for a phone screenshot.');
  }

  const sw = (forensic.software_tag || '').toLowerCase();
  if (sw && /(photoshop|gimp|canva|lightroom|snapseed|pixlr|photopea)/i.test(sw)) {
    forensic.risk_reasons.push(`EXIF software tag suggests editing tool usage: ${forensic.software_tag}`);
  }

  if (!forensic.exif_present && (forensic.mime_type || '').includes('jpeg')) {
    forensic.risk_reasons.push('JPEG has no EXIF metadata (weak signal only).');
  }

  return forensic;
};

/**
 * Compare perceptual hash against recent rows for near-duplicate detection.
 */
const findNearDuplicateByPerceptualHash = async ({
  perceptualHash,
  merchantRef,
  excludeMongoId,
}) => {
  if (!perceptualHash || !excludeMongoId) return null;

  const query = {
    _id: { $ne: excludeMongoId },
    perceptual_hash: { $ne: null },
    status: { $ne: 'error' },
  };
  const refTrim = merchantRef != null ? String(merchantRef).trim() : '';
  if (refTrim) query.merchant_ref = refTrim;

  const candidates = await Transaction.find(query)
    .sort({ created_at: -1 })
    .limit(PHASH_CANDIDATE_LIMIT)
    .select('submission_id perceptual_hash')
    .lean();

  let best = null;
  for (const row of candidates) {
    const distance = hammingDistanceHex(perceptualHash, row.perceptual_hash);
    if (Number.isFinite(distance) && (best == null || distance < best.distance)) {
      best = {
        submission_id: row.submission_id,
        distance,
      };
    }
  }

  if (!best || best.distance > PHASH_DISTANCE_MAX) return null;
  return best;
};

module.exports = {
  computePerceptualHash,
  inspectImageForensics,
  findNearDuplicateByPerceptualHash,
  hammingDistanceHex,
  PHASH_DISTANCE_MAX,
};
