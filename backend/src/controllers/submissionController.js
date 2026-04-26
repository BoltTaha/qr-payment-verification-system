const Transaction = require('../models/Transaction');

/**
 * When a row duplicates another (`duplicate_of`), attach the source row's `image_path`
 * so the admin UI can show "View full image" for the original slip.
 */
const enrichDuplicateSource = async (doc) => {
  if (!doc?.duplicate_of) return doc;
  try {
    const src = await Transaction.findOne({ submission_id: doc.duplicate_of })
      .select('image_path submission_id')
      .lean();
    return {
      ...doc,
      duplicate_source_image_path: src?.image_path ?? null,
    };
  } catch {
    return { ...doc, duplicate_source_image_path: null };
  }
};

const getSubmissions = async (req, res, next) => {
  try {
    const {
      page = 1,
      limit = 20,
      fraud,
      status,
      merchant_ref,
      search,
      date_from,
      date_to,
    } = req.query;

    const filter = {};
    if (fraud !== undefined) filter.is_suspicious = fraud === 'true';
    if (status) filter.status = status;
    if (merchant_ref) filter.merchant_ref = merchant_ref;
    if (date_from || date_to) {
      filter.created_at = {};
      if (date_from) filter.created_at.$gte = new Date(date_from);
      if (date_to) filter.created_at.$lte = new Date(date_to);
    }
    if (search) {
      filter.$or = [
        { transaction_id: { $regex: search, $options: 'i' } },
        { sender_name: { $regex: search, $options: 'i' } },
        { receiver_name: { $regex: search, $options: 'i' } },
      ];
    }

    const total = await Transaction.countDocuments(filter);
    const submissions = await Transaction.find(filter)
      .sort({ created_at: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .lean();

    const data = await Promise.all(submissions.map((row) => enrichDuplicateSource(row)));

    res.json({
      data,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
};

const getSubmission = async (req, res, next) => {
  try {
    let submission = await Transaction.findOne({
      submission_id: req.params.id,
    }).lean();

    if (!submission) return res.status(404).json({ error: 'Submission not found' });
    submission = await enrichDuplicateSource(submission);
    res.json(submission);
  } catch (err) {
    next(err);
  }
};

const updateSubmission = async (req, res, next) => {
  try {
    const { status, admin_notes, reviewed_by } = req.body;
    const allowed = ['completed', 'fraud', 'reviewed'];

    if (status && !allowed.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${allowed.join(', ')}` });
    }

    const updated = await Transaction.findOneAndUpdate(
      { submission_id: req.params.id },
      { ...(status && { status }), ...(admin_notes && { admin_notes }), ...(reviewed_by && { reviewed_by }) },
      { new: true, lean: true }
    );

    if (!updated) return res.status(404).json({ error: 'Submission not found' });
    const payload = await enrichDuplicateSource(updated);
    res.json(payload);
  } catch (err) {
    next(err);
  }
};

const deleteSubmission = async (req, res, next) => {
  try {
    const result = await Transaction.findOneAndDelete({ submission_id: req.params.id });
    if (!result) return res.status(404).json({ error: 'Submission not found' });
    res.json({ message: 'Deleted successfully' });
  } catch (err) {
    next(err);
  }
};

const getStats = async (req, res, next) => {
  try {
    const [total, fraud, completed, processing] = await Promise.all([
      Transaction.countDocuments(),
      Transaction.countDocuments({ is_suspicious: true }),
      Transaction.countDocuments({ status: 'completed' }),
      Transaction.countDocuments({ status: 'processing' }),
    ]);
    res.json({ total, fraud, completed, processing, reviewed: total - fraud - completed - processing });
  } catch (err) {
    next(err);
  }
};

module.exports = { getSubmissions, getSubmission, updateSubmission, deleteSubmission, getStats };
