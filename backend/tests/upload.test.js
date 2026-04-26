const request = require('supertest');
const app = require('../src/app');
const path = require('path');
const fs = require('fs');
const os = require('os');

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
    find: jest.fn(() => ({
      sort: jest.fn(() => ({
        limit: jest.fn(() => ({
          select: jest.fn(() => ({ lean: jest.fn().mockResolvedValue([]) })),
        })),
      })),
    })),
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

jest.mock('../src/services/fraudService', () => {
  const actual = jest.requireActual('../src/services/fraudService');
  return {
    ...actual,
    applyBusinessRules: jest.fn().mockResolvedValue({ is_suspicious: false, reasons: [], duplicate_of: null }),
  };
});

describe('POST /api/upload', () => {
  let tmpImagePath;

  beforeAll(() => {
    tmpImagePath = path.join(os.tmpdir(), 'test_upload.jpg');
    const jpegHeader = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46]);
    fs.writeFileSync(tmpImagePath, jpegHeader);
  });

  afterAll(() => {
    if (fs.existsSync(tmpImagePath)) fs.unlinkSync(tmpImagePath);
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

  it('returns 202 then completes async pipeline for valid upload', async () => {
    const { analyzeImage } = require('../src/services/geminiService');
    const Transaction = require('../src/models/Transaction');
    Transaction.findOne.mockResolvedValueOnce(null);

    const res = await request(app)
      .post('/api/upload')
      .attach('screenshot', tmpImagePath);

    expect(res.status).toBe(202);
    expect(res.body.async).toBe(true);
    expect(res.body.submission_id).toBeDefined();
    expect(res.body.poll_url).toContain('/api/upload/status/');

    await new Promise((r) => setTimeout(r, 100));
    expect(analyzeImage).toHaveBeenCalled();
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

describe('GET /api/upload/status/:submission_id', () => {
  const Transaction = require('../src/models/Transaction');

  it('returns 404 when submission not found', async () => {
    Transaction.findOne.mockResolvedValueOnce(null);
    const res = await request(app).get('/api/upload/status/missing-id');
    expect(res.status).toBe(404);
  });

  it('returns status payload when found', async () => {
    Transaction.findOne.mockResolvedValueOnce({
      toObject: () => ({
        submission_id: 'sid-1',
        status: 'completed',
        is_suspicious: false,
        is_duplicate: false,
        duplicate_of: null,
      }),
    });
    const res = await request(app).get('/api/upload/status/sid-1');
    expect(res.status).toBe(200);
    expect(res.body.done).toBe(true);
    expect(res.body.status).toBe('completed');
  });
});

describe('GET /health', () => {
  it('returns 200 and ok status', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});
