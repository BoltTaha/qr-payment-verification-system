# QR Payment Verification System — Cursor Build Prompt

> **Instructions for Cursor:** Read this entire document first, then build the complete system exactly as specified. Do not ask for clarification — make all decisions yourself based on the spec below. After scaffolding, run all unit tests automatically.

---

## What You Are Building

A full-stack web system where:
1. A business displays a QR code
2. A user scans it on their phone → lands on a mobile upload page
3. User uploads a screenshot of their payment (JazzCash, EasyPaisa, bank transfer, etc.)
4. The backend sends the image to Google Gemini 1.5 Flash (vision) which extracts transaction data AND checks for fraud
5. Everything is saved to MongoDB
6. An admin dashboard lets the business view all submissions, screenshots, and fraud flags

---

## Project Structure to Create

```
qr-payment-system/
├── backend/
│   ├── src/
│   │   ├── app.js
│   │   ├── routes/
│   │   │   ├── upload.js
│   │   │   ├── submissions.js
│   │   │   └── qr.js
│   │   ├── controllers/
│   │   │   ├── uploadController.js
│   │   │   ├── submissionController.js
│   │   │   └── qrController.js
│   │   ├── services/
│   │   │   ├── geminiService.js
│   │   │   ├── hashService.js
│   │   │   └── fraudService.js
│   │   ├── models/
│   │   │   └── Transaction.js
│   │   └── middleware/
│   │       ├── multerConfig.js
│   │       ├── rateLimiter.js
│   │       └── errorHandler.js
│   ├── tests/
│   │   ├── upload.test.js
│   │   ├── geminiService.test.js
│   │   ├── hashService.test.js
│   │   ├── fraudService.test.js
│   │   └── submissions.test.js
│   ├── uploads/               ← created automatically at runtime
│   ├── .env.example
│   ├── .gitignore
│   ├── package.json
│   └── jest.config.js
├── upload-portal/
│   ├── index.html
│   ├── style.css
│   └── upload.js
└── admin-dashboard/
    ├── src/
    │   ├── main.jsx
    │   ├── App.jsx
    │   ├── components/
    │   │   ├── StatsCards.jsx
    │   │   ├── SubmissionTable.jsx
    │   │   ├── DetailPanel.jsx
    │   │   ├── FraudBadge.jsx
    │   │   └── Filters.jsx
    │   ├── pages/
    │   │   └── Dashboard.jsx
    │   └── api/
    │       └── client.js
    ├── index.html
    ├── vite.config.js
    └── package.json
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 18, Express.js |
| File Upload | Multer |
| Database | MongoDB + Mongoose |
| LLM / Vision | Google Gemini 1.5 Flash (free tier) |
| QR Code | qrcode (npm) |
| Image Hashing | Node.js built-in `crypto` (MD5) |
| Rate Limiting | express-rate-limit |
| Process Manager | PM2 (for production) |
| Admin Frontend | React 18 + Vite + Tailwind CSS |
| Upload Portal | Plain HTML/CSS/JS (no framework) |
| Testing | Jest + Supertest |

---

## Backend — Full Implementation

### `backend/package.json`

```json
{
  "name": "qr-payment-backend",
  "version": "1.0.0",
  "main": "src/app.js",
  "scripts": {
    "start": "node src/app.js",
    "dev": "nodemon src/app.js",
    "test": "jest --runInBand --forceExit",
    "test:coverage": "jest --coverage --runInBand --forceExit"
  },
  "dependencies": {
    "axios": "^1.7.0",
    "cors": "^2.8.5",
    "dotenv": "^16.4.0",
    "express": "^4.19.0",
    "express-rate-limit": "^7.3.0",
    "mongoose": "^8.4.0",
    "multer": "^1.4.5-lts.1",
    "qrcode": "^1.5.3",
    "uuid": "^10.0.0"
  },
  "devDependencies": {
    "jest": "^29.7.0",
    "nodemon": "^3.1.0",
    "supertest": "^7.0.0"
  }
}
```

### `backend/.env.example`

```
PORT=5000
MONGODB_URI=mongodb://localhost:27017/qr_payments
GEMINI_API_KEY=your_gemini_api_key_here
UPLOAD_DIR=./uploads
MAX_FILE_SIZE_MB=10
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
NODE_ENV=development
```

### `backend/jest.config.js`

```js
module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  collectCoverageFrom: ['src/**/*.js'],
  setupFiles: ['<rootDir>/tests/setup.js'],
};
```

Create `backend/tests/setup.js`:
```js
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/qr_payments_test';
process.env.GEMINI_API_KEY = 'test_key';
process.env.UPLOAD_DIR = './uploads_test';
process.env.PORT = '5001';
```

### `backend/src/app.js`

```js
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const mongoose = require('mongoose');
const { errorHandler } = require('./middleware/errorHandler');
const uploadRoutes = require('./routes/upload');
const submissionRoutes = require('./routes/submissions');
const qrRoutes = require('./routes/qr');

const app = express();

app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || '*',
}));
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, '..', process.env.UPLOAD_DIR || './uploads')));

app.use('/api/upload', uploadRoutes);
app.use('/api/submissions', submissionRoutes);
app.use('/api/qr', qrRoutes);

app.get('/health', (req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));

app.use(errorHandler);

const connectDB = async () => {
  if (process.env.NODE_ENV !== 'test') {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('MongoDB connected');
  }
};

const PORT = process.env.PORT || 5000;

if (require.main === module) {
  connectDB().then(() => {
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  });
}

module.exports = app;
```

### `backend/src/models/Transaction.js`

```js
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
  // Extracted fields
  transaction_id: { type: String, default: null },
  date: { type: Date, default: null },
  time: { type: String, default: null },
  amount: { type: Number, default: null },
  currency: { type: String, default: null },
  sender_name: { type: String, default: null },
  receiver_name: { type: String, default: null },
  payment_method: { type: String, default: null },
  payment_status: { type: String, default: null },
  // Fraud detection
  is_suspicious: { type: Boolean, default: false },
  fraud_confidence: { type: String, enum: ['low', 'medium', 'high', null], default: null },
  fraud_reasons: { type: [String], default: [] },
  is_duplicate: { type: Boolean, default: false },
  duplicate_of: { type: String, default: null },
  // Admin
  admin_notes: { type: String, default: null },
  reviewed_by: { type: String, default: null },
}, { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

// Indexes
transactionSchema.index({ created_at: -1 });
transactionSchema.index({ is_suspicious: 1 });
transactionSchema.index({ image_hash: 1 });
transactionSchema.index({ merchant_ref: 1 });
transactionSchema.index({ transaction_id: 1 });

module.exports = mongoose.model('Transaction', transactionSchema);
```

### `backend/src/middleware/multerConfig.js`

```js
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

const UPLOAD_DIR = process.env.UPLOAD_DIR || './uploads';

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPEG, PNG and WEBP images are allowed'), false);
  }
};

const MAX_MB = parseInt(process.env.MAX_FILE_SIZE_MB || '10');

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_MB * 1024 * 1024 },
});

module.exports = upload;
```

### `backend/src/middleware/rateLimiter.js`

```js
const rateLimit = require('express-rate-limit');

// Gemini free tier: 15 RPM. We allow 5 uploads/min per IP to stay safe.
const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  message: { error: 'Too many uploads. Please wait a minute and try again.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: { error: 'Too many requests. Please slow down.' },
});

module.exports = { uploadLimiter, apiLimiter };
```

### `backend/src/middleware/errorHandler.js`

```js
const errorHandler = (err, req, res, next) => {
  console.error(err.stack);

  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File too large. Max size is 10MB.' });
  }
  if (err.message && err.message.includes('Only JPEG')) {
    return res.status(400).json({ error: err.message });
  }

  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
  });
};

module.exports = { errorHandler };
```

### `backend/src/services/hashService.js`

```js
const crypto = require('crypto');
const fs = require('fs');

/**
 * Compute MD5 hash of a file at the given path.
 * @param {string} filePath
 * @returns {string} hex MD5 hash
 */
const hashFile = (filePath) => {
  const buffer = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(buffer).digest('hex');
};

module.exports = { hashFile };
```

### `backend/src/services/geminiService.js`

```js
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent';

const EXTRACTION_PROMPT = `You are a payment verification assistant. You will receive a screenshot of a payment transaction made via a mobile banking app or payment service (such as JazzCash, EasyPaisa, bank transfer, etc).

TASK 1 — DATA EXTRACTION:
Extract the following fields from the image. If a field is not visible or cannot be determined, set it to null.
- transaction_id: the unique transaction or reference number
- date: the transaction date in ISO 8601 format (YYYY-MM-DD) if possible, otherwise as shown
- time: the transaction time as shown
- amount: the numeric amount only (no currency symbol, no commas)
- currency: the currency code or name (e.g. PKR, USD)
- sender_name: the name of the person sending money
- receiver_name: the name of the person receiving money
- payment_method: the platform or method (e.g. JazzCash, EasyPaisa, HBL, Meezan Bank, etc.)
- payment_status: the status shown (e.g. Success, Successful, Failed, Pending)

TASK 2 — FRAUD DETECTION:
Carefully examine the screenshot for signs that it has been digitally edited or is fake. Look specifically for:
- Inconsistent or mismatched fonts (different fonts within the same UI element)
- Pixelation, blurring, or sharpening artifacts around numbers or text (signs of content-aware editing)
- Color gradients or shadows that do not match the rest of the UI
- Misaligned UI elements or text that is not properly centered/padded
- Copy-paste artifacts (doubled edges, halos around text)
- Impossible or suspicious values (amount of 0, future date, year before 2010)
- UI elements that do not match the genuine app's design (wrong logo, wrong layout)
- Any other signs of digital manipulation

IMPORTANT: Return ONLY a valid JSON object with no markdown formatting, no code blocks, no explanation text before or after. The response must be parseable by JSON.parse() directly.

Required JSON format:
{
  "extracted": {
    "transaction_id": null,
    "date": null,
    "time": null,
    "amount": null,
    "currency": null,
    "sender_name": null,
    "receiver_name": null,
    "payment_method": null,
    "payment_status": null
  },
  "fraud_assessment": {
    "is_suspicious": false,
    "confidence": "low",
    "reasons": []
  }
}`;

/**
 * Send image to Gemini 1.5 Flash for extraction + fraud detection.
 * Implements exponential backoff with jitter for 429 rate limit errors.
 *
 * @param {string} imagePath - absolute path to the image file
 * @param {number} retries - number of retries remaining
 * @returns {Promise<{extracted: object, fraud_assessment: object}>}
 */
const analyzeImage = async (imagePath, retries = 3) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'test_key') {
    // Return mock data in test environment
    return getMockResponse();
  }

  const imageBuffer = fs.readFileSync(imagePath);
  const base64Image = imageBuffer.toString('base64');
  const ext = path.extname(imagePath).toLowerCase().replace('.', '');
  const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;

  const requestBody = {
    contents: [{
      parts: [
        { text: EXTRACTION_PROMPT },
        {
          inline_data: {
            mime_type: mimeType,
            data: base64Image,
          },
        },
      ],
    }],
    generationConfig: {
      temperature: 0.1,        // Low temp for consistent structured output
      maxOutputTokens: 1024,
    },
  };

  try {
    const response = await axios.post(
      `${GEMINI_URL}?key=${apiKey}`,
      requestBody,
      { timeout: 30000 }
    );

    const rawText = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) throw new Error('Empty response from Gemini');

    // Strip any accidental markdown fences
    const cleaned = rawText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const parsed = JSON.parse(cleaned);

    // Validate shape
    if (!parsed.extracted || !parsed.fraud_assessment) {
      throw new Error('Invalid response shape from Gemini');
    }

    return parsed;

  } catch (err) {
    // Handle rate limiting (429) with exponential backoff + jitter
    if (err.response?.status === 429 && retries > 0) {
      const attempt = 4 - retries; // 0, 1, 2
      const baseDelay = Math.pow(2, attempt) * 1000; // 1s, 2s, 4s
      const jitter = Math.random() * 500;             // 0-500ms jitter
      const delay = baseDelay + jitter;

      console.warn(`Gemini 429 rate limit hit. Retrying in ${Math.round(delay)}ms... (${retries} retries left)`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return analyzeImage(imagePath, retries - 1);
    }

    // Handle quota exhausted (daily RPD limit)
    if (err.response?.status === 429) {
      throw new Error('GEMINI_QUOTA_EXHAUSTED: Daily request limit reached. Try again after midnight Pacific Time.');
    }

    throw new Error(`Gemini API error: ${err.message}`);
  }
};

const getMockResponse = () => ({
  extracted: {
    transaction_id: 'TXN-MOCK-001',
    date: '2025-01-01',
    time: '12:00 PM',
    amount: 1000,
    currency: 'PKR',
    sender_name: 'Test User',
    receiver_name: 'Merchant',
    payment_method: 'JazzCash',
    payment_status: 'Success',
  },
  fraud_assessment: {
    is_suspicious: false,
    confidence: 'low',
    reasons: [],
  },
});

module.exports = { analyzeImage, getMockResponse };
```

### `backend/src/services/fraudService.js`

```js
const Transaction = require('../models/Transaction');

/**
 * Layer 3: Business rule validation.
 * Returns { is_suspicious, reasons } based on business logic.
 *
 * @param {object} extracted - extracted fields from Gemini
 * @param {string|null} expectedAmount - from QR URL query param
 * @returns {{ is_suspicious: boolean, reasons: string[] }}
 */
const applyBusinessRules = async (extracted, expectedAmount = null) => {
  const reasons = [];

  // Rule 1: Amount mismatch with expected (from QR URL param)
  if (expectedAmount !== null && extracted.amount !== null) {
    const expected = parseFloat(expectedAmount);
    const actual = parseFloat(extracted.amount);
    if (!isNaN(expected) && !isNaN(actual)) {
      const diff = Math.abs(expected - actual) / expected;
      if (diff > 0.01) {
        reasons.push(`Amount mismatch: expected ${expected}, got ${actual}`);
      }
    }
  }

  // Rule 2: Payment status is not Success
  if (extracted.payment_status) {
    const status = extracted.payment_status.toLowerCase();
    if (!['success', 'successful', 'completed'].includes(status)) {
      reasons.push(`Payment status is not successful: ${extracted.payment_status}`);
    }
  }

  // Rule 3: Date is in the future
  if (extracted.date) {
    const txDate = new Date(extracted.date);
    if (!isNaN(txDate.getTime()) && txDate > new Date()) {
      reasons.push(`Transaction date is in the future: ${extracted.date}`);
    }
  }

  // Rule 4: Date is more than 30 days in the past
  if (extracted.date) {
    const txDate = new Date(extracted.date);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    if (!isNaN(txDate.getTime()) && txDate < thirtyDaysAgo) {
      reasons.push(`Transaction date is more than 30 days old: ${extracted.date}`);
    }
  }

  // Rule 5: Duplicate transaction_id in database
  if (extracted.transaction_id) {
    const existing = await Transaction.findOne({
      transaction_id: extracted.transaction_id,
      status: { $ne: 'error' },
    });
    if (existing) {
      reasons.push(`Duplicate transaction ID already exists: ${extracted.transaction_id}`);
    }
  }

  return {
    is_suspicious: reasons.length > 0,
    reasons,
  };
};

module.exports = { applyBusinessRules };
```

### `backend/src/controllers/uploadController.js`

```js
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const Transaction = require('../models/Transaction');
const { hashFile } = require('../services/hashService');
const { analyzeImage } = require('../services/geminiService');
const { applyBusinessRules } = require('../services/fraudService');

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
    // Step 1: Hash image for duplicate detection
    const imageHash = hashFile(imagePath);

    // Step 2: Check for duplicate image hash
    const duplicate = await Transaction.findOne({ image_hash: imageHash });
    if (duplicate) {
      // Save record but immediately mark as fraud/duplicate
      transaction = await Transaction.create({
        submission_id: submissionId,
        merchant_ref: merchantRef,
        image_path: req.file.filename,
        image_hash: imageHash,
        status: 'fraud',
        is_suspicious: true,
        is_duplicate: true,
        duplicate_of: duplicate.submission_id,
        fraud_confidence: 'high',
        fraud_reasons: ['Exact duplicate screenshot — same image was submitted previously'],
      });

      return res.status(200).json({
        submission_id: submissionId,
        status: 'fraud',
        is_duplicate: true,
        duplicate_of: duplicate.submission_id,
        message: 'Duplicate screenshot detected',
      });
    }

    // Step 3: Create pending DB record
    transaction = await Transaction.create({
      submission_id: submissionId,
      merchant_ref: merchantRef,
      image_path: req.file.filename,
      image_hash: imageHash,
      status: 'processing',
    });

    // Step 4: Call Gemini API (extraction + LLM fraud detection)
    const geminiResult = await analyzeImage(imagePath);
    const { extracted, fraud_assessment } = geminiResult;

    // Step 5: Apply business rule validation (Layer 3)
    const businessRules = await applyBusinessRules(extracted, expectedAmount);

    // Step 6: Merge fraud signals
    const isSuspicious = fraud_assessment.is_suspicious || businessRules.is_suspicious;
    const allFraudReasons = [...(fraud_assessment.reasons || []), ...businessRules.reasons];

    // Determine final confidence
    let finalConfidence = fraud_assessment.confidence || 'low';
    if (businessRules.is_suspicious && finalConfidence === 'low') finalConfidence = 'medium';

    // Parse date safely
    let parsedDate = null;
    if (extracted.date) {
      const d = new Date(extracted.date);
      if (!isNaN(d.getTime())) parsedDate = d;
    }

    // Step 7: Update DB record
    await Transaction.findByIdAndUpdate(transaction._id, {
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
      is_suspicious: isSuspicious,
      fraud_confidence: isSuspicious ? finalConfidence : null,
      fraud_reasons: allFraudReasons,
    });

    return res.status(200).json({
      submission_id: submissionId,
      status: isSuspicious ? 'fraud' : 'completed',
      is_suspicious: isSuspicious,
      message: isSuspicious
        ? 'Submission received but flagged as suspicious'
        : 'Payment screenshot processed successfully',
    });

  } catch (err) {
    // Update DB record to error state if it was created
    if (transaction) {
      await Transaction.findByIdAndUpdate(transaction._id, { status: 'error' }).catch(() => {});
    }
    // Clean up uploaded file on error
    if (imagePath && fs.existsSync(imagePath)) {
      fs.unlinkSync(imagePath);
    }
    next(err);
  }
};

module.exports = { processUpload };
```

### `backend/src/controllers/submissionController.js`

```js
const Transaction = require('../models/Transaction');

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

    res.json({
      data: submissions,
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
    const submission = await Transaction.findOne({
      submission_id: req.params.id,
    }).lean();

    if (!submission) return res.status(404).json({ error: 'Submission not found' });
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
      { new: true }
    );

    if (!updated) return res.status(404).json({ error: 'Submission not found' });
    res.json(updated);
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
```

### `backend/src/controllers/qrController.js`

```js
const QRCode = require('qrcode');

const generateQR = async (req, res, next) => {
  try {
    const { ref, amount, format = 'png' } = req.query;
    const BASE_URL = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`;

    const params = new URLSearchParams();
    if (ref) params.set('ref', ref);
    if (amount) params.set('amount', amount);

    const uploadUrl = `${BASE_URL}/upload${params.toString() ? '?' + params.toString() : ''}`;

    if (format === 'svg') {
      const svg = await QRCode.toString(uploadUrl, { type: 'svg', errorCorrectionLevel: 'H' });
      res.set('Content-Type', 'image/svg+xml');
      return res.send(svg);
    }

    // Default: PNG buffer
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
    const { ref, amount } = req.query;
    const BASE_URL = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`;
    const params = new URLSearchParams();
    if (ref) params.set('ref', ref);
    if (amount) params.set('amount', amount);
    const uploadUrl = `${BASE_URL}/upload${params.toString() ? '?' + params.toString() : ''}`;
    res.json({ url: uploadUrl, ref: ref || null, amount: amount || null });
  } catch (err) {
    next(err);
  }
};

module.exports = { generateQR, getQRInfo };
```

### `backend/src/routes/upload.js`

```js
const express = require('express');
const router = express.Router();
const upload = require('../middleware/multerConfig');
const { uploadLimiter } = require('../middleware/rateLimiter');
const { processUpload } = require('../controllers/uploadController');

router.post('/', uploadLimiter, upload.single('screenshot'), processUpload);

module.exports = router;
```

### `backend/src/routes/submissions.js`

```js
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
```

### `backend/src/routes/qr.js`

```js
const express = require('express');
const router = express.Router();
const { generateQR, getQRInfo } = require('../controllers/qrController');

router.get('/generate', generateQR);
router.get('/info', getQRInfo);

module.exports = router;
```

---

## Unit Tests — Full Implementation

### `backend/tests/hashService.test.js`

```js
const path = require('path');
const fs = require('fs');
const os = require('os');
const { hashFile } = require('../src/services/hashService');

describe('hashService', () => {
  let tmpFile;

  beforeAll(() => {
    tmpFile = path.join(os.tmpdir(), 'test_hash_image.jpg');
    fs.writeFileSync(tmpFile, Buffer.from('fake image content for hashing test'));
  });

  afterAll(() => {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  it('should return a 32-character MD5 hex string', () => {
    const hash = hashFile(tmpFile);
    expect(hash).toMatch(/^[a-f0-9]{32}$/);
  });

  it('should return the same hash for the same file', () => {
    const hash1 = hashFile(tmpFile);
    const hash2 = hashFile(tmpFile);
    expect(hash1).toBe(hash2);
  });

  it('should return different hashes for different content', () => {
    const tmpFile2 = path.join(os.tmpdir(), 'test_hash_image2.jpg');
    fs.writeFileSync(tmpFile2, Buffer.from('completely different content here'));
    const hash1 = hashFile(tmpFile);
    const hash2 = hashFile(tmpFile2);
    expect(hash1).not.toBe(hash2);
    fs.unlinkSync(tmpFile2);
  });

  it('should throw if file does not exist', () => {
    expect(() => hashFile('/nonexistent/path/image.jpg')).toThrow();
  });
});
```

### `backend/tests/geminiService.test.js`

```js
const { analyzeImage, getMockResponse } = require('../src/services/geminiService');

describe('geminiService', () => {
  it('getMockResponse returns correct shape', () => {
    const result = getMockResponse();
    expect(result).toHaveProperty('extracted');
    expect(result).toHaveProperty('fraud_assessment');
    expect(result.extracted).toHaveProperty('transaction_id');
    expect(result.extracted).toHaveProperty('amount');
    expect(result.fraud_assessment).toHaveProperty('is_suspicious');
    expect(result.fraud_assessment).toHaveProperty('confidence');
    expect(Array.isArray(result.fraud_assessment.reasons)).toBe(true);
  });

  it('getMockResponse returns non-suspicious result', () => {
    const result = getMockResponse();
    expect(result.fraud_assessment.is_suspicious).toBe(false);
  });

  it('analyzeImage uses mock in test environment (GEMINI_API_KEY=test_key)', async () => {
    const path = require('path');
    const fs = require('fs');
    const os = require('os');
    const tmpFile = path.join(os.tmpdir(), 'test_gemini.jpg');
    fs.writeFileSync(tmpFile, Buffer.from('fake'));

    const result = await analyzeImage(tmpFile);
    expect(result).toHaveProperty('extracted');
    expect(result).toHaveProperty('fraud_assessment');
    fs.unlinkSync(tmpFile);
  });
});
```

### `backend/tests/fraudService.test.js`

```js
const { applyBusinessRules } = require('../src/services/fraudService');

// Mock Transaction model
jest.mock('../src/models/Transaction', () => ({
  findOne: jest.fn().mockResolvedValue(null),
}));

const Transaction = require('../src/models/Transaction');

describe('fraudService — applyBusinessRules', () => {
  beforeEach(() => {
    Transaction.findOne.mockResolvedValue(null);
  });

  it('returns no flags for a clean extraction', async () => {
    const extracted = {
      transaction_id: 'TXN-001',
      date: new Date().toISOString().split('T')[0],
      amount: 1000,
      payment_status: 'Success',
    };
    const result = await applyBusinessRules(extracted, null);
    expect(result.is_suspicious).toBe(false);
    expect(result.reasons).toHaveLength(0);
  });

  it('flags amount mismatch when expected amount differs by more than 1%', async () => {
    const extracted = { amount: 900, payment_status: 'Success', date: new Date().toISOString().split('T')[0] };
    const result = await applyBusinessRules(extracted, '1000');
    expect(result.is_suspicious).toBe(true);
    expect(result.reasons.some(r => r.includes('Amount mismatch'))).toBe(true);
  });

  it('does not flag amount when difference is within 1%', async () => {
    const extracted = { amount: 1005, payment_status: 'Success', date: new Date().toISOString().split('T')[0] };
    const result = await applyBusinessRules(extracted, '1000');
    expect(result.reasons.some(r => r.includes('Amount mismatch'))).toBe(false);
  });

  it('flags non-successful payment status', async () => {
    const extracted = { payment_status: 'Failed', date: new Date().toISOString().split('T')[0] };
    const result = await applyBusinessRules(extracted, null);
    expect(result.is_suspicious).toBe(true);
    expect(result.reasons.some(r => r.includes('not successful'))).toBe(true);
  });

  it('flags future transaction date', async () => {
    const futureDate = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    const extracted = { date: futureDate, payment_status: 'Success' };
    const result = await applyBusinessRules(extracted, null);
    expect(result.is_suspicious).toBe(true);
    expect(result.reasons.some(r => r.includes('future'))).toBe(true);
  });

  it('flags transaction date older than 30 days', async () => {
    const oldDate = new Date(Date.now() - 40 * 86400000).toISOString().split('T')[0];
    const extracted = { date: oldDate, payment_status: 'Success' };
    const result = await applyBusinessRules(extracted, null);
    expect(result.is_suspicious).toBe(true);
    expect(result.reasons.some(r => r.includes('30 days'))).toBe(true);
  });

  it('flags duplicate transaction_id', async () => {
    Transaction.findOne.mockResolvedValueOnce({ submission_id: 'EXISTING-001' });
    const extracted = { transaction_id: 'TXN-DUP', payment_status: 'Success' };
    const result = await applyBusinessRules(extracted, null);
    expect(result.is_suspicious).toBe(true);
    expect(result.reasons.some(r => r.includes('Duplicate transaction ID'))).toBe(true);
  });
});
```

### `backend/tests/upload.test.js`

```js
const request = require('supertest');
const app = require('../src/app');
const path = require('path');
const fs = require('fs');
const os = require('os');
const mongoose = require('mongoose');

// Mock Mongoose model methods
jest.mock('../src/models/Transaction', () => {
  const mockDoc = {
    _id: 'mock_id',
    submission_id: 'test-uuid',
    status: 'processing',
    save: jest.fn(),
  };
  const MockModel = {
    create: jest.fn().mockResolvedValue(mockDoc),
    findOne: jest.fn().mockResolvedValue(null),
    findByIdAndUpdate: jest.fn().mockResolvedValue(mockDoc),
    countDocuments: jest.fn().mockResolvedValue(0),
  };
  return MockModel;
});

jest.mock('../src/services/geminiService', () => ({
  analyzeImage: jest.fn().mockResolvedValue({
    extracted: {
      transaction_id: 'TXN-123',
      date: '2025-01-01',
      time: '10:00 AM',
      amount: 1000,
      currency: 'PKR',
      sender_name: 'Ali Hassan',
      receiver_name: 'Merchant XYZ',
      payment_method: 'JazzCash',
      payment_status: 'Success',
    },
    fraud_assessment: { is_suspicious: false, confidence: 'low', reasons: [] },
  }),
  getMockResponse: jest.fn(),
}));

jest.mock('../src/services/fraudService', () => ({
  applyBusinessRules: jest.fn().mockResolvedValue({ is_suspicious: false, reasons: [] }),
}));

describe('POST /api/upload', () => {
  let tmpImagePath;

  beforeAll(() => {
    // Create a minimal valid JPEG file (just enough bytes)
    tmpImagePath = path.join(os.tmpdir(), 'test_upload.jpg');
    // Minimal JPEG magic bytes
    const jpegHeader = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46]);
    fs.writeFileSync(tmpImagePath, jpegHeader);
  });

  afterAll(() => {
    if (fs.existsSync(tmpImagePath)) fs.unlinkSync(tmpImagePath);
    // Clean up any test uploads
    const uploadDir = process.env.UPLOAD_DIR || './uploads_test';
    if (fs.existsSync(uploadDir)) {
      fs.readdirSync(uploadDir).forEach(f => fs.unlinkSync(path.join(uploadDir, f)));
    }
  });

  it('returns 400 when no file is attached', async () => {
    const res = await request(app).post('/api/upload');
    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it('returns 200 with submission_id on valid upload', async () => {
    const Transaction = require('../src/models/Transaction');
    Transaction.findOne.mockResolvedValueOnce(null); // no duplicate

    const res = await request(app)
      .post('/api/upload')
      .attach('screenshot', tmpImagePath);

    expect(res.status).toBe(200);
    expect(res.body.submission_id).toBeDefined();
    expect(res.body.status).toBeDefined();
  });

  it('returns fraud status when duplicate hash is detected', async () => {
    const Transaction = require('../src/models/Transaction');
    Transaction.findOne.mockResolvedValueOnce({
      submission_id: 'original-submission-id',
      image_hash: 'abc123',
    });

    const res = await request(app)
      .post('/api/upload')
      .attach('screenshot', tmpImagePath);

    expect(res.status).toBe(200);
    expect(res.body.is_duplicate).toBe(true);
  });

  it('returns 400 when a non-image file is uploaded', async () => {
    const tmpTxt = path.join(os.tmpdir(), 'test.txt');
    fs.writeFileSync(tmpTxt, 'not an image');

    const res = await request(app)
      .post('/api/upload')
      .attach('screenshot', tmpTxt, { contentType: 'text/plain' });

    expect([400, 500]).toContain(res.status);
    fs.unlinkSync(tmpTxt);
  });
});

describe('GET /health', () => {
  it('returns 200 and ok status', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});
```

### `backend/tests/submissions.test.js`

```js
const request = require('supertest');
const app = require('../src/app');

const mockSubmissions = [
  {
    submission_id: 'sub-001',
    amount: 1000,
    sender_name: 'Alice',
    is_suspicious: false,
    status: 'completed',
    created_at: new Date(),
  },
  {
    submission_id: 'sub-002',
    amount: 500,
    sender_name: 'Bob',
    is_suspicious: true,
    status: 'fraud',
    created_at: new Date(),
  },
];

jest.mock('../src/models/Transaction', () => {
  const query = {
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue([]),
  };
  return {
    find: jest.fn().mockReturnValue(query),
    findOne: jest.fn().mockResolvedValue(null),
    findOneAndUpdate: jest.fn().mockResolvedValue(null),
    findOneAndDelete: jest.fn().mockResolvedValue(null),
    countDocuments: jest.fn().mockResolvedValue(0),
  };
});

const Transaction = require('../src/models/Transaction');

describe('GET /api/submissions', () => {
  it('returns 200 with data and pagination', async () => {
    Transaction.countDocuments.mockResolvedValue(2);
    Transaction.find().lean.mockResolvedValue(mockSubmissions);

    const res = await request(app).get('/api/submissions');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('pagination');
  });
});

describe('GET /api/submissions/stats', () => {
  it('returns stats object', async () => {
    Transaction.countDocuments.mockResolvedValue(5);
    const res = await request(app).get('/api/submissions/stats');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('total');
    expect(res.body).toHaveProperty('fraud');
  });
});

describe('GET /api/submissions/:id', () => {
  it('returns 404 for unknown submission', async () => {
    Transaction.findOne.mockResolvedValue(null);
    const res = await request(app).get('/api/submissions/nonexistent-id');
    expect(res.status).toBe(404);
  });

  it('returns submission when found', async () => {
    Transaction.findOne.mockResolvedValue(mockSubmissions[0]);
    const res = await request(app).get('/api/submissions/sub-001');
    expect(res.status).toBe(200);
    expect(res.body.submission_id).toBe('sub-001');
  });
});

describe('PATCH /api/submissions/:id/review', () => {
  it('returns 400 for invalid status', async () => {
    const res = await request(app)
      .patch('/api/submissions/sub-001/review')
      .send({ status: 'invalid_status' });
    expect(res.status).toBe(400);
  });

  it('returns 404 when submission not found', async () => {
    Transaction.findOneAndUpdate.mockResolvedValue(null);
    const res = await request(app)
      .patch('/api/submissions/nonexistent/review')
      .send({ status: 'reviewed' });
    expect(res.status).toBe(404);
  });
});

describe('GET /api/qr/generate', () => {
  it('returns a PNG image', async () => {
    const res = await request(app).get('/api/qr/generate?ref=merchant1');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
  });

  it('returns SVG when format=svg', async () => {
    const res = await request(app).get('/api/qr/generate?format=svg');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
  });
});
```

---

## Upload Portal — Mobile HTML Page

### `upload-portal/index.html`

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Submit Payment Proof</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <div class="container">
    <div class="card">
      <div class="logo">💳</div>
      <h1>Submit Payment Proof</h1>
      <p class="subtitle">Upload your payment screenshot to confirm your transaction.</p>

      <div id="amount-display" class="amount-box" style="display:none">
        Expected Amount: <strong id="amount-value"></strong>
      </div>

      <form id="upload-form" novalidate>
        <div class="upload-area" id="upload-area">
          <input
            type="file"
            id="screenshot"
            name="screenshot"
            accept="image/*"
            required
            style="display:none"
          />
          <div id="preview-container" style="display:none">
            <img id="preview-img" alt="Preview" />
            <button type="button" id="remove-btn" class="remove-btn">✕ Remove</button>
          </div>
          <div id="placeholder">
            <span class="upload-icon">📷</span>
            <p>Tap to select screenshot</p>
            <p class="hint">JPEG or PNG, max 10MB</p>
          </div>
        </div>

        <button type="submit" id="submit-btn" class="btn-primary" disabled>
          Upload Screenshot
        </button>
      </form>

      <div id="success-msg" class="success-msg" style="display:none">
        <div class="success-icon">✅</div>
        <h2>Submitted Successfully</h2>
        <p>Your payment screenshot has been received.</p>
        <p>Reference: <strong id="ref-id"></strong></p>
      </div>

      <div id="error-msg" class="error-msg" style="display:none"></div>
    </div>
  </div>
  <script src="upload.js"></script>
</body>
</html>
```

### `upload-portal/style.css`

```css
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.container { width: 100%; max-width: 420px; }

.card {
  background: #fff;
  border-radius: 20px;
  padding: 32px 24px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.2);
}

.logo { font-size: 48px; text-align: center; margin-bottom: 12px; }

h1 { font-size: 22px; font-weight: 700; color: #111; text-align: center; margin-bottom: 6px; }

.subtitle { font-size: 14px; color: #666; text-align: center; margin-bottom: 20px; }

.amount-box {
  background: #e8f0fe;
  border: 1px solid #1a56db;
  border-radius: 10px;
  padding: 12px 16px;
  text-align: center;
  color: #1a56db;
  font-size: 15px;
  margin-bottom: 16px;
}

.upload-area {
  border: 2px dashed #d1d5db;
  border-radius: 12px;
  padding: 24px;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
  margin-bottom: 16px;
  min-height: 160px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.upload-area:hover, .upload-area.drag-over {
  border-color: #1a56db;
  background: #f0f4ff;
}

.upload-icon { font-size: 40px; display: block; margin-bottom: 8px; }

.upload-area p { color: #555; font-size: 15px; }

.hint { font-size: 12px; color: #999; margin-top: 4px; }

#preview-img {
  max-width: 100%;
  max-height: 240px;
  border-radius: 8px;
  object-fit: contain;
}

.remove-btn {
  display: block;
  margin: 8px auto 0;
  background: none;
  border: 1px solid #dc2626;
  color: #dc2626;
  border-radius: 6px;
  padding: 4px 12px;
  cursor: pointer;
  font-size: 13px;
}

.btn-primary {
  width: 100%;
  background: #1a56db;
  color: #fff;
  border: none;
  border-radius: 12px;
  padding: 14px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s, opacity 0.2s;
}

.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }

.btn-primary:not(:disabled):hover { background: #1446b8; }

.btn-primary.loading { opacity: 0.7; cursor: wait; }

.success-msg { text-align: center; padding: 16px 0; }
.success-icon { font-size: 48px; margin-bottom: 12px; }
.success-msg h2 { color: #065f46; margin-bottom: 8px; }
.success-msg p { color: #555; font-size: 14px; margin-bottom: 4px; }

.error-msg {
  background: #fee2e2;
  color: #991b1b;
  border-radius: 10px;
  padding: 12px 16px;
  font-size: 14px;
  margin-top: 12px;
}
```

### `upload-portal/upload.js`

```js
(function () {
  const API_BASE = 'http://localhost:5000'; // Change to your production URL

  const params = new URLSearchParams(window.location.search);
  const ref = params.get('ref');
  const amount = params.get('amount');

  // Show expected amount if provided
  if (amount) {
    document.getElementById('amount-display').style.display = 'block';
    document.getElementById('amount-value').textContent = `PKR ${parseFloat(amount).toLocaleString()}`;
  }

  const uploadArea = document.getElementById('upload-area');
  const input = document.getElementById('screenshot');
  const previewContainer = document.getElementById('preview-container');
  const previewImg = document.getElementById('preview-img');
  const placeholder = document.getElementById('placeholder');
  const submitBtn = document.getElementById('submit-btn');
  const form = document.getElementById('upload-form');
  const successMsg = document.getElementById('success-msg');
  const errorMsg = document.getElementById('error-msg');
  const removeBtn = document.getElementById('remove-btn');

  uploadArea.addEventListener('click', () => input.click());

  input.addEventListener('change', () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showError('File is too large. Maximum size is 10MB.');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      previewContainer.style.display = 'block';
      placeholder.style.display = 'none';
      submitBtn.disabled = false;
    };
    reader.readAsDataURL(file);
  });

  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    input.value = '';
    previewContainer.style.display = 'none';
    placeholder.style.display = 'block';
    submitBtn.disabled = true;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = input.files[0];
    if (!file) return;

    submitBtn.disabled = true;
    submitBtn.classList.add('loading');
    submitBtn.textContent = 'Uploading...';
    errorMsg.style.display = 'none';

    const formData = new FormData();
    formData.append('screenshot', file);
    if (ref) formData.append('ref', ref);
    if (amount) formData.append('expected_amount', amount);

    try {
      const url = `${API_BASE}/api/upload${ref ? '?ref=' + ref : ''}${amount ? (ref ? '&' : '?') + 'amount=' + amount : ''}`;
      const res = await fetch(url, { method: 'POST', body: formData });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || 'Upload failed');

      form.style.display = 'none';
      document.getElementById('amount-display').style.display = 'none';
      successMsg.style.display = 'block';
      document.getElementById('ref-id').textContent = data.submission_id;
    } catch (err) {
      showError(err.message || 'Something went wrong. Please try again.');
      submitBtn.disabled = false;
      submitBtn.classList.remove('loading');
      submitBtn.textContent = 'Upload Screenshot';
    }
  });

  function showError(msg) {
    errorMsg.textContent = msg;
    errorMsg.style.display = 'block';
  }
})();
```

---

## Admin Dashboard — React + Vite

### `admin-dashboard/package.json`

```json
{
  "name": "qr-payment-admin",
  "version": "1.0.0",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^18.3.0",
    "react-dom": "^18.3.0"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.3.0",
    "autoprefixer": "^10.4.0",
    "postcss": "^8.4.0",
    "tailwindcss": "^3.4.0",
    "vite": "^5.3.0"
  }
}
```

### `admin-dashboard/vite.config.js`

```js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:5000' } },
  base: '/admin/',
});
```

### `admin-dashboard/src/api/client.js`

```js
const BASE = import.meta.env.VITE_API_URL || '/api';

export const fetchSubmissions = async (params = {}) => {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${BASE}/submissions${qs ? '?' + qs : ''}`);
  if (!res.ok) throw new Error('Failed to fetch submissions');
  return res.json();
};

export const fetchSubmission = async (id) => {
  const res = await fetch(`${BASE}/submissions/${id}`);
  if (!res.ok) throw new Error('Submission not found');
  return res.json();
};

export const fetchStats = async () => {
  const res = await fetch(`${BASE}/submissions/stats`);
  if (!res.ok) throw new Error('Failed to fetch stats');
  return res.json();
};

export const reviewSubmission = async (id, payload) => {
  const res = await fetch(`${BASE}/submissions/${id}/review`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to update submission');
  return res.json();
};

export const deleteSubmission = async (id) => {
  const res = await fetch(`${BASE}/submissions/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete');
  return res.json();
};

export const getImageUrl = (filename) => {
  const base = import.meta.env.VITE_API_URL?.replace('/api', '') || '';
  return `${base}/uploads/${filename}`;
};
```

### `admin-dashboard/src/components/StatsCards.jsx`

```jsx
export default function StatsCards({ stats }) {
  const cards = [
    { label: 'Total', value: stats.total, color: 'bg-blue-50 text-blue-700 border-blue-200' },
    { label: 'Completed', value: stats.completed, color: 'bg-green-50 text-green-700 border-green-200' },
    { label: 'Fraudulent', value: stats.fraud, color: 'bg-red-50 text-red-700 border-red-200' },
    { label: 'Processing', value: stats.processing, color: 'bg-yellow-50 text-yellow-700 border-yellow-200' },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
      {cards.map(c => (
        <div key={c.label} className={`rounded-xl border p-4 ${c.color}`}>
          <div className="text-2xl font-bold">{c.value ?? '—'}</div>
          <div className="text-sm font-medium mt-1">{c.label}</div>
        </div>
      ))}
    </div>
  );
}
```

### `admin-dashboard/src/components/FraudBadge.jsx`

```jsx
export default function FraudBadge({ isSuspicious, isDuplicate }) {
  if (isDuplicate) return <span className="px-2 py-1 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">DUPLICATE</span>;
  if (isSuspicious) return <span className="px-2 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-800">FRAUD</span>;
  return <span className="px-2 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">CLEAR</span>;
}
```

### `admin-dashboard/src/components/Filters.jsx`

```jsx
import { useState } from 'react';

export default function Filters({ onFilter }) {
  const [search, setSearch] = useState('');
  const [fraud, setFraud] = useState('');
  const [status, setStatus] = useState('');

  const apply = () => {
    const params = {};
    if (search) params.search = search;
    if (fraud !== '') params.fraud = fraud;
    if (status) params.status = status;
    onFilter(params);
  };

  const reset = () => {
    setSearch(''); setFraud(''); setStatus('');
    onFilter({});
  };

  return (
    <div className="flex flex-wrap gap-3 mb-4">
      <input
        type="text"
        placeholder="Search by TX ID, name..."
        value={search}
        onChange={e => setSearch(e.target.value)}
        className="border rounded-lg px-3 py-2 text-sm flex-1 min-w-[180px]"
      />
      <select value={fraud} onChange={e => setFraud(e.target.value)} className="border rounded-lg px-3 py-2 text-sm">
        <option value="">All fraud status</option>
        <option value="false">Clean</option>
        <option value="true">Suspicious</option>
      </select>
      <select value={status} onChange={e => setStatus(e.target.value)} className="border rounded-lg px-3 py-2 text-sm">
        <option value="">All statuses</option>
        <option value="completed">Completed</option>
        <option value="fraud">Fraud</option>
        <option value="processing">Processing</option>
        <option value="reviewed">Reviewed</option>
      </select>
      <button onClick={apply} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700">Filter</button>
      <button onClick={reset} className="border px-4 py-2 rounded-lg text-sm hover:bg-gray-50">Reset</button>
    </div>
  );
}
```

### `admin-dashboard/src/components/SubmissionTable.jsx`

```jsx
import FraudBadge from './FraudBadge';

export default function SubmissionTable({ submissions, onSelect }) {
  if (!submissions.length) {
    return <div className="text-center py-16 text-gray-400">No submissions found</div>;
  }

  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-gray-600 uppercase text-xs">
          <tr>
            {['Date', 'Amount', 'Sender', 'Method', 'TX ID', 'Status', 'Fraud'].map(h => (
              <th key={h} className="px-4 py-3 text-left font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {submissions.map(s => (
            <tr
              key={s.submission_id}
              onClick={() => onSelect(s)}
              className={`cursor-pointer hover:bg-gray-50 ${s.is_suspicious ? 'bg-red-50/40' : ''}`}
            >
              <td className="px-4 py-3 text-gray-600">{s.created_at ? new Date(s.created_at).toLocaleDateString() : '—'}</td>
              <td className="px-4 py-3 font-medium">{s.amount ? `${s.currency || ''} ${s.amount.toLocaleString()}` : '—'}</td>
              <td className="px-4 py-3">{s.sender_name || '—'}</td>
              <td className="px-4 py-3">{s.payment_method || '—'}</td>
              <td className="px-4 py-3 font-mono text-xs">{s.transaction_id || '—'}</td>
              <td className="px-4 py-3"><span className="capitalize">{s.status}</span></td>
              <td className="px-4 py-3"><FraudBadge isSuspicious={s.is_suspicious} isDuplicate={s.is_duplicate} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

### `admin-dashboard/src/components/DetailPanel.jsx`

```jsx
import { useState } from 'react';
import { getImageUrl, reviewSubmission } from '../api/client';
import FraudBadge from './FraudBadge';

export default function DetailPanel({ submission, onClose, onUpdate }) {
  const [notes, setNotes] = useState(submission.admin_notes || '');
  const [saving, setSaving] = useState(false);

  const handleReview = async (status) => {
    setSaving(true);
    try {
      const updated = await reviewSubmission(submission.submission_id, { status, admin_notes: notes, reviewed_by: 'admin' });
      onUpdate(updated);
    } catch (e) {
      alert('Update failed: ' + e.message);
    } finally {
      setSaving(false);
    }
  };

  const fields = [
    ['Transaction ID', submission.transaction_id],
    ['Date', submission.date ? new Date(submission.date).toLocaleDateString() : null],
    ['Time', submission.time],
    ['Amount', submission.amount ? `${submission.currency || ''} ${submission.amount.toLocaleString()}` : null],
    ['Sender', submission.sender_name],
    ['Receiver', submission.receiver_name],
    ['Method', submission.payment_method],
    ['Payment Status', submission.payment_status],
    ['Submitted', submission.created_at ? new Date(submission.created_at).toLocaleString() : null],
    ['Ref', submission.merchant_ref],
  ];

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex justify-end" onClick={onClose}>
      <div className="bg-white w-full max-w-lg h-full overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b sticky top-0 bg-white z-10">
          <h2 className="font-bold text-lg">Submission Detail</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 text-xl">✕</button>
        </div>

        {submission.image_path && (
          <div className="p-4 border-b bg-gray-50">
            <img
              src={getImageUrl(submission.image_path)}
              alt="Payment screenshot"
              className="w-full rounded-lg object-contain max-h-72"
            />
          </div>
        )}

        <div className="p-4 border-b">
          <div className="flex items-center gap-2 mb-3">
            <span className="font-semibold text-sm">Fraud Assessment:</span>
            <FraudBadge isSuspicious={submission.is_suspicious} isDuplicate={submission.is_duplicate} />
            {submission.fraud_confidence && (
              <span className="text-xs text-gray-500">({submission.fraud_confidence} confidence)</span>
            )}
          </div>
          {submission.fraud_reasons?.length > 0 && (
            <ul className="text-sm text-red-700 list-disc list-inside space-y-1">
              {submission.fraud_reasons.map((r, i) => <li key={i}>{r}</li>)}
            </ul>
          )}
          {submission.is_duplicate && (
            <p className="text-sm text-purple-700 mt-2">
              Duplicate of: <span className="font-mono">{submission.duplicate_of}</span>
            </p>
          )}
        </div>

        <div className="p-4 border-b">
          <h3 className="font-semibold text-sm mb-3 text-gray-700 uppercase tracking-wide">Extracted Fields</h3>
          <div className="space-y-2">
            {fields.map(([label, value]) => (
              <div key={label} className="flex justify-between text-sm">
                <span className="text-gray-500">{label}</span>
                <span className="font-medium text-right ml-4">{value || <span className="text-gray-300">—</span>}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 border-b">
          <h3 className="font-semibold text-sm mb-2 text-gray-700 uppercase tracking-wide">Admin Notes</h3>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            rows={3}
            className="w-full border rounded-lg px-3 py-2 text-sm"
            placeholder="Add review notes..."
          />
        </div>

        <div className="p-4 flex gap-2">
          <button onClick={() => handleReview('reviewed')} disabled={saving} className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
            Mark Reviewed
          </button>
          <button onClick={() => handleReview('fraud')} disabled={saving} className="flex-1 bg-red-600 text-white py-2 rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-50">
            Flag Fraud
          </button>
          <button onClick={() => handleReview('completed')} disabled={saving} className="flex-1 bg-green-600 text-white py-2 rounded-lg text-sm font-semibold hover:bg-green-700 disabled:opacity-50">
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}
```

### `admin-dashboard/src/pages/Dashboard.jsx`

```jsx
import { useState, useEffect, useCallback } from 'react';
import { fetchSubmissions, fetchStats } from '../api/client';
import StatsCards from '../components/StatsCards';
import SubmissionTable from '../components/SubmissionTable';
import DetailPanel from '../components/DetailPanel';
import Filters from '../components/Filters';

export default function Dashboard() {
  const [submissions, setSubmissions] = useState([]);
  const [stats, setStats] = useState({ total: 0, fraud: 0, completed: 0, processing: 0 });
  const [selected, setSelected] = useState(null);
  const [filters, setFilters] = useState({});
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (params = {}) => {
    setLoading(true);
    try {
      const [data, statsData] = await Promise.all([
        fetchSubmissions({ page: pagination.page, limit: 20, ...params }),
        fetchStats(),
      ]);
      setSubmissions(data.data);
      setPagination(data.pagination);
      setStats(statsData);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [pagination.page]);

  useEffect(() => { load(filters); }, [filters]);

  const handleFilter = (f) => { setFilters(f); setPagination(p => ({ ...p, page: 1 })); };

  const handleUpdate = (updated) => {
    setSubmissions(prev => prev.map(s => s.submission_id === updated.submission_id ? updated : s));
    setSelected(updated);
  };

  return (
    <div className="min-h-screen bg-gray-100">
      <header className="bg-white border-b px-6 py-4 flex items-center justify-between">
        <h1 className="text-xl font-bold text-gray-900">💳 Payment Verification Dashboard</h1>
        <button onClick={() => load(filters)} className="text-sm text-blue-600 hover:underline">Refresh</button>
      </header>

      <main className="p-6 max-w-7xl mx-auto">
        <StatsCards stats={stats} />
        <div className="bg-white rounded-xl shadow-sm p-4">
          <Filters onFilter={handleFilter} />
          {loading ? (
            <div className="text-center py-16 text-gray-400">Loading...</div>
          ) : (
            <SubmissionTable submissions={submissions} onSelect={setSelected} />
          )}
          {pagination.pages > 1 && (
            <div className="flex justify-center gap-2 mt-4">
              {Array.from({ length: pagination.pages }, (_, i) => i + 1).map(p => (
                <button
                  key={p}
                  onClick={() => { setPagination(prev => ({ ...prev, page: p })); load({ ...filters, page: p }); }}
                  className={`px-3 py-1 rounded text-sm ${p === pagination.page ? 'bg-blue-600 text-white' : 'border hover:bg-gray-50'}`}
                >{p}</button>
              ))}
            </div>
          )}
        </div>
      </main>

      {selected && (
        <DetailPanel
          submission={selected}
          onClose={() => setSelected(null)}
          onUpdate={handleUpdate}
        />
      )}
    </div>
  );
}
```

### `admin-dashboard/src/App.jsx`

```jsx
import Dashboard from './pages/Dashboard';
export default function App() { return <Dashboard />; }
```

### `admin-dashboard/src/main.jsx`

```jsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
);
```

Create `admin-dashboard/src/index.css`:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

Create `admin-dashboard/index.html`:
```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Payment Admin</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

Create `admin-dashboard/tailwind.config.js`:
```js
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: { extend: {} },
  plugins: [],
};
```

Create `admin-dashboard/postcss.config.js`:
```js
export default {
  plugins: { tailwindcss: {}, autoprefixer: {} },
};
```

---

## Gemini Rate Limit Strategy

The free tier of Gemini 1.5 Flash has these limits (per project, shared across all API keys):

| Tier | RPM | TPM | RPD | Requirement |
|---|---|---|---|---|
| Free | 15 | 1,000,000 | 1,500 | None (Google AI Studio key) |
| Tier 1 (Paid) | 300 | 1,000,000 | 1,500 | Enable Cloud Billing |
| Tier 2 | 2,000 | 2,000,000+ | Unlimited | $250+ spend & 30 days |

**Implementation already built into `geminiService.js`:**
- **Exponential backoff with jitter** on 429 errors: waits 1s → 2s → 4s + random jitter
- **Upload rate limiter** (`rateLimiter.js`): max 5 uploads/IP/minute to stay within 15 RPM
- **Temperature set to 0.1**: reduces token usage by producing shorter, more direct responses
- **Max output tokens: 1024**: caps response size

**Additional recommendations for production:**
- Monitor live limits at [Google AI Studio Usage Dashboard](https://aistudio.google.com/app/usage)
- If daily 1,500 RPD is hit, queue overnight processing with `bull` or `bee-queue`
- For >50 uploads/day regularly, enable Cloud Billing to move to Tier 1 (300 RPM, removes RPD concern)
- Cache Gemini results by `image_hash` — if same image submitted again, return cached result instantly

---

## Installation & Run Commands

After Cursor generates all files, run these commands:

```bash
# Install backend
cd backend
npm install
cp .env.example .env
# Edit .env and add your GEMINI_API_KEY and MONGODB_URI

# Run tests
npm test

# Start backend (development)
npm run dev

# Install and run admin dashboard
cd ../admin-dashboard
npm install
npm run dev

# The upload portal is static — open upload-portal/index.html directly
# or serve it: npx serve upload-portal
```

---

## EC2 Production Deployment Commands

```bash
# 1. Install Node 18
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# 2. Install Nginx
sudo apt update && sudo apt install nginx -y
sudo systemctl enable nginx && sudo systemctl start nginx

# 3. Clone and setup
git clone https://github.com/your-username/qr-payment-system.git
cd qr-payment-system/backend
npm install
cp .env.example .env && nano .env

# 4. Build admin dashboard
cd ../admin-dashboard && npm install && npm run build

# 5. Start with PM2
sudo npm install -g pm2
cd ../backend
pm2 start src/app.js --name qr-payment-api
pm2 save && pm2 startup

# 6. Configure Nginx (create /etc/nginx/sites-available/qr-payment)
# See nginx config below, then:
sudo ln -s /etc/nginx/sites-available/qr-payment /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# 7. SSL with Certbot
sudo apt install certbot python3-certbot-nginx -y
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
```

### Nginx Config (`/etc/nginx/sites-available/qr-payment`)

```nginx
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;

    client_max_body_size 15M;

    location /uploads/ {
        alias /home/ubuntu/qr-payment-system/backend/uploads/;
    }

    location /admin {
        alias /home/ubuntu/qr-payment-system/admin-dashboard/dist;
        try_files $uri $uri/ /admin/index.html;
    }

    location /api {
        proxy_pass http://localhost:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_cache_bypass $http_upgrade;
    }

    location / {
        root /home/ubuntu/qr-payment-system/upload-portal;
        index index.html;
        try_files $uri $uri/ /index.html;
    }
}
```

---

## .gitignore

```
node_modules/
.env
uploads/
uploads_test/
dist/
coverage/
*.log
```

---

## Done

Cursor should now have everything needed to build the complete system. Run `npm test` in the `backend/` directory to verify all unit tests pass before deploying.
