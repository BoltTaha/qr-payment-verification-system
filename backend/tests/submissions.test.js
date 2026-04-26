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
    Transaction.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    });
    const res = await request(app).get('/api/submissions/nonexistent-id');
    expect(res.status).toBe(404);
  });

  it('returns submission when found', async () => {
    Transaction.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(mockSubmissions[0]),
    });
    const res = await request(app).get('/api/submissions/sub-001');
    expect(res.status).toBe(200);
    expect(res.body.submission_id).toBe('sub-001');
  });

  it('adds duplicate_source_image_path when duplicate_of references another row', async () => {
    Transaction.findOne
      .mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue({
          submission_id: 'new-sub',
          duplicate_of: 'orig-sub',
          image_path: 'new.jpg',
        }),
      })
      .mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            submission_id: 'orig-sub',
            image_path: 'orig-slip.png',
          }),
        }),
      });
    const res = await request(app).get('/api/submissions/new-sub');
    expect(res.status).toBe(200);
    expect(res.body.duplicate_of).toBe('orig-sub');
    expect(res.body.duplicate_source_image_path).toBe('orig-slip.png');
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
  it(
    'returns a PNG image',
    async () => {
      const res = await request(app).get('/api/qr/generate?ref=merchant1');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('image/png');
    },
    15000
  );

  it(
    'returns SVG when format=svg',
    async () => {
      const res = await request(app).get('/api/qr/generate?format=svg');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('image/svg+xml');
    },
    15000
  );
});
