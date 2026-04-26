const Transaction = require('../models/Transaction');

/** Calendar validation for Pakistan (PKT); override via env if needed. */
const VALIDATION_TZ = process.env.VALIDATION_TIMEZONE || 'Asia/Karachi';

/**
 * Today's calendar date YYYY-MM-DD in VALIDATION_TZ (for receipt checks).
 */
const getTodayYmdInValidationTz = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: VALIDATION_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/**
 * Normalize receipt date to YYYY-MM-DD calendar form.
 * Prefer leading ISO date (treat as receipt calendar day, not UTC midnight).
 */
const parseTransactionCalendarYmd = (dateStr) => {
  if (dateStr == null) return null;
  const s = String(dateStr).trim();
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VALIDATION_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(t));
};

/** Add signed calendar days to YYYY-MM-DD (no DST in Pakistan). */
const addCalendarDaysYmd = (ymd, deltaDays) => {
  const [y, mo, d] = ymd.split('-').map(Number);
  const utc = Date.UTC(y, mo - 1, d) + deltaDays * 86400000;
  return new Date(utc).toISOString().slice(0, 10);
};

/** Stored Mongo date → calendar YYYY-MM-DD in validation TZ (aligns with receipt day). */
const dateValueToYmdInTz = (dateVal, tz) => {
  if (dateVal == null) return null;
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
};

/**
 * Normalize receipt time to HH:MM (24h) for fingerprint compare; seconds ignored.
 */
const normalizeReceiptTime = (raw) => {
  if (raw == null || typeof raw !== 'string') return null;
  const s = raw.trim().replace(/\./g, '').replace(/\s+/g, ' ');
  if (!s) return null;

  const ampm = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const min = parseInt(ampm[2], 10);
    const ap = ampm[3].toUpperCase();
    if (h < 1 || h > 12 || min > 59) return null;
    if (ap === 'PM' && h !== 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }

  const h24 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24) {
    const h = parseInt(h24[1], 10);
    const min = parseInt(h24[2], 10);
    if (h > 23 || min > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }

  return null;
};

/** Strong fraud signals — keep the reason even if it also mentions compression etc. */
const STRONG_FRAUD_SIGNAL =
  /duplicate|impossible layout|wrong (?:app|logo|branding)|mismatched (?:logo|branding)|copy-?paste|composite|layer edge|floating text|not a real|counterfeit|screenshot of a different|inconsistent (?:logo|header|navigation)|impossible (?:amount|balance)/i;

/**
 * Typical LLM false positives on real screenshots — drop unless strong signal present.
 */
const isVagueScreenshotArtifactReason = (reason) => {
  const s = String(reason);
  if (STRONG_FRAUD_SIGNAL.test(s)) return false;
  return (
    /anti-aliasing|content-aware|font rendering|font weight|inconsisten.*\bfont\b|\bfont\b.*inconsisten|subtle blur|pixelation|jpeg|compression artifact|moiré|moire|potential digital editing|suggesting potential|digital editing\.?$/i.test(
      s
    )
  );
};

/**
 * After Gemini: fix mistaken "future date" claims; drop vague artifact-only reasons
 * (real screenshots always have compression / anti-alias).
 */
const reconcileGeminiFraudAssessment = (extracted, fraud_assessment) => {
  const out = {
    is_suspicious: Boolean(fraud_assessment?.is_suspicious),
    confidence: fraud_assessment?.confidence || 'low',
    reasons: [...(fraud_assessment?.reasons || [])],
  };

  const txYmd = parseTransactionCalendarYmd(extracted?.date);
  const todayYmd = getTodayYmdInValidationTz();
  if (txYmd && todayYmd && txYmd <= todayYmd) {
    const futureDatePattern =
      /\b(in the future|future date|after today|ahead of today|later than today|is future|dated?\s+in\s+the\s+future|next year|tomorrow)\b/i;
    out.reasons = out.reasons.filter((r) => !futureDatePattern.test(String(r)));
  }

  out.reasons = out.reasons.filter((r) => !isVagueScreenshotArtifactReason(r));

  if (out.reasons.length === 0) {
    out.is_suspicious = false;
    out.confidence = 'low';
  }
  return out;
};

/**
 * Layer 3: Business rule validation.
 * Returns { is_suspicious, reasons } based on business logic.
 *
 * @param {object} extracted - extracted fields from Gemini
 * @param {string|null} expectedAmount - from QR URL query param
 * @param {object|string|null} excludeMongoId - current submission _id (exclude from lookups)
 * @param {string|null} merchantRef - when set, fingerprint duplicate is scoped to same QR / merchant ref
 * @returns {{ is_suspicious: boolean, reasons: string[], duplicate_of: string|null }}
 */
const applyBusinessRules = async (
  extracted,
  expectedAmount = null,
  excludeMongoId = null,
  merchantRef = null
) => {
  const reasons = [];
  let duplicate_of = null;

  if (expectedAmount !== null && extracted.amount !== null && extracted.amount !== undefined) {
    const expected = parseFloat(expectedAmount);
    const actual = parseFloat(extracted.amount);
    if (!isNaN(expected) && !isNaN(actual)) {
      const diff = Math.abs(expected - actual) / expected;
      if (diff > 0.01) {
        reasons.push(`Amount mismatch: expected ${expected}, got ${actual}`);
      }
    }
  }

  if (extracted.payment_status) {
    const status = extracted.payment_status.toLowerCase();
    if (!['success', 'successful', 'completed'].includes(status)) {
      reasons.push(`Payment status is not successful: ${extracted.payment_status}`);
    }
  }

  const txYmd = parseTransactionCalendarYmd(extracted.date);
  const todayYmd = getTodayYmdInValidationTz();
  if (txYmd && todayYmd && txYmd > todayYmd) {
    reasons.push(
      `Transaction calendar date is after today (${todayYmd} ${VALIDATION_TZ}): ${extracted.date}`
    );
  }

  if (txYmd && todayYmd) {
    const cutoffYmd = addCalendarDaysYmd(todayYmd, -30);
    if (txYmd < cutoffYmd) {
      reasons.push(`Transaction date is more than 30 days before today (${todayYmd} ${VALIDATION_TZ}): ${extracted.date}`);
    }
  }

  if (extracted.transaction_id) {
    const existing = await Transaction.findOne({
      transaction_id: extracted.transaction_id,
      status: { $ne: 'error' },
    });
    if (existing) {
      duplicate_of = existing.submission_id || null;
      reasons.push(`Duplicate transaction ID already exists: ${extracted.transaction_id}`);
    }
  }

  // Same payment, possibly edited reference: amount + calendar date + clock time match an earlier row.
  if (!duplicate_of && excludeMongoId != null) {
    const amountNum =
      extracted.amount !== null && extracted.amount !== undefined
        ? parseFloat(extracted.amount)
        : NaN;
    const dayYmd = parseTransactionCalendarYmd(extracted.date);
    const timeKey = normalizeReceiptTime(extracted.time);
    if (!Number.isNaN(amountNum) && dayYmd && timeKey) {
      const query = {
        _id: { $ne: excludeMongoId },
        amount: amountNum,
        status: { $ne: 'error' },
      };
      const refTrim = merchantRef != null ? String(merchantRef).trim() : '';
      if (refTrim) query.merchant_ref = refTrim;

      const candidates = await Transaction.find(query).sort({ created_at: 1 }).limit(80);
      for (const doc of candidates) {
        const docYmd = dateValueToYmdInTz(doc.date, VALIDATION_TZ);
        const docTime = normalizeReceiptTime(doc.time);
        if (docYmd === dayYmd && docTime === timeKey) {
          duplicate_of = doc.submission_id || null;
          reasons.push(
            `Same payment fingerprint as submission ${duplicate_of}: amount (${amountNum}), date (${dayYmd}), and time (${timeKey}) match an earlier upload${refTrim ? ` for this merchant ref` : ''}. Transaction or reference text may have been altered.`
          );
          break;
        }
      }
    }
  }

  return {
    is_suspicious: reasons.length > 0,
    reasons,
    duplicate_of,
  };
};

module.exports = {
  applyBusinessRules,
  reconcileGeminiFraudAssessment,
  parseTransactionCalendarYmd,
  getTodayYmdInValidationTz,
  normalizeReceiptTime,
};
