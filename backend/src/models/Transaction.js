const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
  submission_id: { type: String, required: true, unique: true },
  merchant_ref: { type: String, default: null },
  image_path: { type: String, required: true },
  image_hash: { type: String, required: true },
  status: {
    type: String,
    enum: ['processing', 'completed', 'fraud', 'reviewed', 'error'],
    default: 'processing',
  },
  transaction_id: { type: String, default: null },
  date: { type: Date, default: null },
  time: { type: String, default: null },
  amount: { type: Number, default: null },
  currency: { type: String, default: null },
  sender_name: { type: String, default: null },
  receiver_name: { type: String, default: null },
  payment_method: { type: String, default: null },
  payment_status: { type: String, default: null },
  is_suspicious: { type: Boolean, default: false },
  fraud_confidence: { type: String, enum: ['low', 'medium', 'high', null], default: null },
  fraud_reasons: { type: [String], default: [] },
  is_duplicate: { type: Boolean, default: false },
  duplicate_of: { type: String, default: null },
  // Near-duplicate and forensic metadata
  perceptual_hash: { type: String, default: null },
  forensic_meta: {
    file_size_bytes: { type: Number, default: null },
    mime_type: { type: String, default: null },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    orientation_tag: { type: String, default: null },
    software_tag: { type: String, default: null },
    exif_present: { type: Boolean, default: false },
  },
  risk_score: { type: Number, default: 0 },
  risk_level: { type: String, enum: ['low', 'medium', 'high'], default: 'low' },
  review_required: { type: Boolean, default: false },
  risk_factors: {
    type: [{ code: String, weight: Number, detail: String }],
    default: [],
  },
  admin_notes: { type: String, default: null },
  reviewed_by: { type: String, default: null },
}, { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

transactionSchema.index({ created_at: -1 });
transactionSchema.index({ is_suspicious: 1 });
transactionSchema.index({ image_hash: 1 });
transactionSchema.index({ merchant_ref: 1 });
transactionSchema.index({ transaction_id: 1 });
transactionSchema.index({ perceptual_hash: 1 });
transactionSchema.index({ risk_level: 1 });

module.exports = mongoose.model('Transaction', transactionSchema);
