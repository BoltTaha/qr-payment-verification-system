const mongoose = require('mongoose');
const {
  applyBusinessRules,
  reconcileGeminiFraudAssessment,
  normalizeReceiptTime,
} = require('../src/services/fraudService');

jest.mock('../src/models/Transaction', () => ({
  findOne: jest.fn().mockResolvedValue(null),
  find: jest.fn(() => ({
    sort: jest.fn(() => ({
      limit: jest.fn().mockResolvedValue([]),
    })),
  })),
}));

const Transaction = require('../src/models/Transaction');

describe('fraudService — applyBusinessRules', () => {
  beforeEach(() => {
    Transaction.findOne.mockResolvedValue(null);
    Transaction.find.mockImplementation(() => ({
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue([]),
      }),
    }));
  });

  afterEach(() => {
    jest.useRealTimers();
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

  it('flags future transaction date (calendar after today in validation TZ)', async () => {
    const extracted = { date: '2099-12-31', payment_status: 'Success' };
    const result = await applyBusinessRules(extracted, null);
    expect(result.is_suspicious).toBe(true);
    expect(result.reasons.some(r => r.includes('after today') || r.includes('Asia/Karachi'))).toBe(true);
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
    expect(result.duplicate_of).toBe('EXISTING-001');
  });

  it('flags fingerprint duplicate when amount+date+time match prior row but transaction_id differs', async () => {
    const selfId = new mongoose.Types.ObjectId();
    Transaction.findOne.mockResolvedValue(null);
    Transaction.find.mockImplementationOnce(() => ({
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue([
          {
            submission_id: 'EARLIER-SS',
            date: new Date('2026-04-24T00:00:00.000Z'),
            time: '3:45 PM',
            amount: 875,
          },
        ]),
      }),
    }));
    const extracted = {
      transaction_id: 'CHANGED-REF-999',
      date: '2026-04-24',
      time: '3:45 PM',
      amount: 875,
      payment_status: 'Success',
    };
    const result = await applyBusinessRules(extracted, null, selfId, 'shop-a');
    expect(result.is_suspicious).toBe(true);
    expect(result.duplicate_of).toBe('EARLIER-SS');
    expect(result.reasons.some((r) => r.includes('Same payment fingerprint'))).toBe(true);
  });

  it('normalizeReceiptTime maps 12h and 24h to HH:MM', () => {
    expect(normalizeReceiptTime('3:45 PM')).toBe('15:45');
    expect(normalizeReceiptTime('12:30 AM')).toBe('00:30');
    expect(normalizeReceiptTime('15:45')).toBe('15:45');
    expect(normalizeReceiptTime('15:45:00')).toBe('15:45');
  });

  it('reconcileGeminiFraudAssessment removes mistaken future-date reasons when date is not after today', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-04-25T12:00:00Z'));
    const extracted = { date: '2026-04-24' };
    const raw = {
      is_suspicious: true,
      confidence: 'high',
      reasons: [
        "The transaction date 'Apr 24, 2026' is in the future, which is highly suspicious.",
      ],
    };
    const out = reconcileGeminiFraudAssessment(extracted, raw);
    expect(out.reasons).toHaveLength(0);
    expect(out.is_suspicious).toBe(false);
    expect(out.confidence).toBe('low');
    jest.useRealTimers();
  });

  it('reconcileGeminiFraudAssessment removes vague font/blur/artifact reasons (real screenshots)', () => {
    const extracted = { date: '2026-04-24' };
    const raw = {
      is_suspicious: true,
      confidence: 'high',
      reasons: [
        "slight inconsistencies in font rendering and weight are observed for the amount ('PKR 875') and reference number ('493963'), suggesting potential digital editing.",
        'Subtle blurring and anti-aliasing artifacts are present around the amount and date text, which can be a sign of content-aware editing.',
      ],
    };
    const out = reconcileGeminiFraudAssessment(extracted, raw);
    expect(out.reasons).toHaveLength(0);
    expect(out.is_suspicious).toBe(false);
    expect(out.confidence).toBe('low');
  });

  it('reconcileGeminiFraudAssessment keeps non-future reasons', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-04-25T12:00:00Z'));
    const extracted = { date: '2026-04-24' };
    const raw = {
      is_suspicious: true,
      confidence: 'high',
      reasons: [
        'The transaction date is in the future.',
        'Reference number format does not match known issuer patterns.',
      ],
    };
    const out = reconcileGeminiFraudAssessment(extracted, raw);
    expect(out.reasons).toHaveLength(1);
    expect(out.is_suspicious).toBe(true);
    jest.useRealTimers();
  });
});
