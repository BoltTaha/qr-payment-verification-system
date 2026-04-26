const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const Transaction = require('../models/Transaction');
const { hashFile } = require('../services/hashService');
const { analyzeImage } = require('../services/geminiService');
const { applyBusinessRules, reconcileGeminiFraudAssessment } = require('../services/fraudService');
const {
  computePerceptualHash,
  inspectImageForensics,
  findNearDuplicateByPerceptualHash,
} = require('../services/imageForensicsService');
const { calculateRisk } = require('../services/riskScoringService');

/** Copy OCR fields from the first submission that used this image (hash duplicate path skips Gemini). */
const extractionSnapshotFromDuplicate = (doc) => ({
  transaction_id: doc.transaction_id ?? null,
  date: doc.date ?? null,
  time: doc.time ?? null,
  amount: doc.amount ?? null,
  currency: doc.currency ?? null,
  sender_name: doc.sender_name ?? null,
  receiver_name: doc.receiver_name ?? null,
  payment_method: doc.payment_method ?? null,
  payment_status: doc.payment_status ?? null,
});

/**
 * Gemini + business rules + forensics + weighted risk score.
 * Runs after HTTP response for normal uploads.
 */
const runPipelineAfterUpload = async ({
  mongoId,
  imagePath,
  merchantRef,
  expectedAmount,
  submissionId,
}) => {
  try {
    const [perceptualHash, forensic, geminiResult] = await Promise.all([
      computePerceptualHash(imagePath),
      inspectImageForensics(imagePath),
      analyzeImage(imagePath),
    ]);

    const nearDuplicate = await findNearDuplicateByPerceptualHash({
      perceptualHash,
      merchantRef,
      excludeMongoId: mongoId,
    });

    const { extracted, fraud_assessment: rawFraud } = geminiResult;
    const fraud_assessment = reconcileGeminiFraudAssessment(extracted, rawFraud);

    const businessRules = await applyBusinessRules(extracted, expectedAmount, mongoId, merchantRef);

    const isSamePaymentDuplicate = Boolean(businessRules.duplicate_of);
    const allFraudReasons = [...(fraud_assessment.reasons || []), ...businessRules.reasons];

    if (nearDuplicate) {
      allFraudReasons.push(
        `Near-duplicate screenshot detected via perceptual hash (matched ${nearDuplicate.submission_id}, distance=${nearDuplicate.distance}).`
      );
    }

    let finalConfidence = fraud_assessment.confidence || 'low';
    if (businessRules.is_suspicious && finalConfidence === 'low') finalConfidence = 'medium';

    let parsedDate = null;
    if (extracted.date) {
      const d = new Date(extracted.date);
      if (!isNaN(d.getTime())) parsedDate = d;
    }

    const risk = calculateRisk({
      duplicateType: null,
      nearDuplicate,
      fraudAssessment: fraud_assessment,
      businessRules,
      forensic,
    });

    const isSuspicious =
      fraud_assessment.is_suspicious ||
      businessRules.is_suspicious ||
      Boolean(nearDuplicate) ||
      risk.review_required;

    await Transaction.findByIdAndUpdate(mongoId, {
      status: isSuspicious ? 'fraud' : 'completed',
      transaction_id: extracted.transaction_id || null,
      date: parsedDate,
      time: extracted.time || null,
      amount: extracted.amount ? parseFloat(extracted.amount) : null,
      currency: extracted.currency || null,
      sender_name: extracted.sender_name || null,
      receiver_name: extracted.receiver_name || null,
      payment_method: extracted.payment_method || null,
      payment_status: extracted.payment_status || null,
      perceptual_hash: perceptualHash,
      forensic_meta: {
        file_size_bytes: forensic.file_size_bytes ?? null,
        mime_type: forensic.mime_type ?? null,
        width: forensic.width ?? null,
        height: forensic.height ?? null,
        orientation_tag: forensic.orientation_tag ?? null,
        software_tag: forensic.software_tag ?? null,
        exif_present: Boolean(forensic.exif_present),
      },
      risk_score: risk.score,
      risk_level: risk.level,
      review_required: risk.review_required,
      risk_factors: risk.factors,
      is_suspicious: isSuspicious,
      fraud_confidence: isSuspicious ? finalConfidence : null,
      fraud_reasons: allFraudReasons,
      is_duplicate: isSamePaymentDuplicate || Boolean(nearDuplicate),
      duplicate_of: businessRules.duplicate_of || nearDuplicate?.submission_id || null,
    });
  } catch (err) {
    console.error(`[upload] Async pipeline failed submission_id=${submissionId}`, err.message);
    await Transaction.findByIdAndUpdate(mongoId, { status: 'error' }).catch(() => {});
    if (imagePath && fs.existsSync(imagePath)) {
      try {
        fs.unlinkSync(imagePath);
      } catch (_) {
        /* ignore */
      }
    }
  }
};

const processUpload = async (req, res, next) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No image file provided' });
  }

  const submissionId = uuidv4();
  const imagePath = req.file.path;
  const merchantRef = req.query.ref || req.body.ref || null;
  const expectedAmount = req.query.amount || req.body.expected_amount || null;

  let transaction;

  try {
    const imageHash = hashFile(imagePath);

    const duplicate = await Transaction.findOne({ image_hash: imageHash });
    if (duplicate) {
      const fromOriginal = extractionSnapshotFromDuplicate(duplicate);
      const risk = calculateRisk({ duplicateType: 'exact_hash' });

      transaction = await Transaction.create({
        submission_id: submissionId,
        merchant_ref: merchantRef || duplicate.merchant_ref || null,
        image_path: req.file.filename,
        image_hash: imageHash,
        perceptual_hash: duplicate.perceptual_hash || null,
        status: 'fraud',
        is_suspicious: true,
        is_duplicate: true,
        duplicate_of: duplicate.submission_id,
        fraud_confidence: 'high',
        fraud_reasons: [
          'Exact duplicate screenshot — same image was submitted previously.',
          'Amount, sender, and reference shown below are copied from that first submission (this upload did not call Gemini again).',
        ],
        risk_score: risk.score,
        risk_level: risk.level,
        review_required: true,
        risk_factors: risk.factors,
        ...fromOriginal,
      });

      return res.status(200).json({
        submission_id: submissionId,
        status: 'fraud',
        is_duplicate: true,
        duplicate_of: duplicate.submission_id,
        message: 'Duplicate screenshot detected',
        async: false,
      });
    }

    transaction = await Transaction.create({
      submission_id: submissionId,
      merchant_ref: merchantRef,
      image_path: req.file.filename,
      image_hash: imageHash,
      status: 'processing',
      risk_score: 0,
      risk_level: 'low',
      review_required: false,
    });

    /** Respond immediately; verification continues on the server. */
    res.status(202).json({
      submission_id: submissionId,
      status: 'processing',
      async: true,
      message:
        'Screenshot received. Verification (AI + rules) is running on the server — you can stay on this page while we finish.',
      poll_url: `/api/upload/status/${submissionId}`,
    });

    setImmediate(() => {
      runPipelineAfterUpload({
        mongoId: transaction._id,
        imagePath,
        merchantRef,
        expectedAmount,
        submissionId,
      });
    });
  } catch (err) {
    if (transaction) {
      await Transaction.findByIdAndUpdate(transaction._id, { status: 'error' }).catch(() => {});
    }
    if (imagePath && fs.existsSync(imagePath)) {
      fs.unlinkSync(imagePath);
    }
    next(err);
  }
};

/** Public poll endpoint for the upload portal (submission_id = UUID). */
const getUploadStatus = async (req, res, next) => {
  try {
    const t = await Transaction.findOne({ submission_id: req.params.submission_id });
    if (!t) return res.status(404).json({ error: 'Submission not found' });
    const row = typeof t.toObject === 'function' ? t.toObject() : t;

    const done = row.status !== 'processing';
    let message = '';
    if (row.status === 'processing') {
      message = 'Verification in progress…';
    } else if (row.status === 'completed') {
      message = 'Payment screenshot processed successfully.';
    } else if (row.status === 'fraud') {
      message = row.is_duplicate
        ? 'Recorded as duplicate or matching an earlier payment.'
        : 'Submission received but flagged as suspicious.';
    } else if (row.status === 'error') {
      message = 'Processing failed. Please try uploading again.';
    } else {
      message = `Status: ${row.status}`;
    }

    res.json({
      submission_id: row.submission_id,
      status: row.status,
      done,
      is_suspicious: Boolean(row.is_suspicious),
      is_duplicate: Boolean(row.is_duplicate),
      duplicate_of: row.duplicate_of || null,
      risk_score: row.risk_score || 0,
      risk_level: row.risk_level || 'low',
      review_required: Boolean(row.review_required),
      message,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = { processUpload, getUploadStatus };
