const addFactor = (factors, code, weight, detail) => {
  factors.push({ code, weight, detail });
};

const inferFromBusinessReason = (reason, factors) => {
  const r = String(reason || '');
  if (/Amount mismatch/i.test(r)) addFactor(factors, 'amount_mismatch', 35, r);
  else if (/Payment status is not successful/i.test(r)) addFactor(factors, 'status_not_success', 30, r);
  else if (/after today|future/i.test(r)) addFactor(factors, 'future_date', 35, r);
  else if (/30 days/i.test(r)) addFactor(factors, 'old_date', 10, r);
  else if (/Duplicate transaction ID/i.test(r)) addFactor(factors, 'duplicate_txn_id', 70, r);
  else if (/Same payment fingerprint/i.test(r)) addFactor(factors, 'duplicate_fingerprint', 55, r);
};

const scoreFromGemini = (fraudAssessment, factors) => {
  if (!fraudAssessment?.is_suspicious) return;
  const confidence = String(fraudAssessment.confidence || 'low').toLowerCase();
  const weight = confidence === 'high' ? 50 : confidence === 'medium' ? 35 : 20;
  const reasons = (fraudAssessment.reasons || []).join(' | ') || 'Gemini suspicious assessment';
  addFactor(factors, 'gemini_visual_signal', weight, reasons);
};

const scoreFromForensics = (forensic, factors) => {
  const reasons = forensic?.risk_reasons || [];
  for (const r of reasons) {
    if (/editing tool usage/i.test(r)) addFactor(factors, 'forensic_edit_software', 25, r);
    else if (/unusually small/i.test(r)) addFactor(factors, 'forensic_small_dimensions', 15, r);
    else if (/no EXIF/i.test(r)) addFactor(factors, 'forensic_no_exif_jpeg', 5, r);
  }
};

/**
 * Weighted risk score 0..100 and action policy.
 */
const calculateRisk = ({
  duplicateType = null,
  nearDuplicate = null,
  fraudAssessment = null,
  businessRules = null,
  forensic = null,
}) => {
  const factors = [];

  if (duplicateType === 'exact_hash') {
    addFactor(factors, 'duplicate_exact_hash', 95, 'Exact same image hash as earlier submission');
  }
  if (nearDuplicate) {
    addFactor(
      factors,
      'duplicate_near_phash',
      60,
      `Perceptual hash is very close to submission ${nearDuplicate.submission_id} (distance=${nearDuplicate.distance})`
    );
  }

  scoreFromGemini(fraudAssessment, factors);
  scoreFromForensics(forensic, factors);

  const businessReasons = businessRules?.reasons || [];
  for (const reason of businessReasons) inferFromBusinessReason(reason, factors);

  let raw = factors.reduce((sum, f) => sum + (f.weight || 0), 0);
  if (raw > 100) raw = 100;

  const level = raw >= 60 ? 'high' : raw >= 25 ? 'medium' : 'low';
  const decision = level === 'low' ? 'auto_approve' : 'manual_review';

  return {
    score: raw,
    level,
    decision,
    review_required: decision === 'manual_review',
    factors,
  };
};

module.exports = { calculateRisk };
