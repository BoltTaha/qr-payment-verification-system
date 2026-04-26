const { calculateRisk } = require('../src/services/riskScoringService');

describe('riskScoringService', () => {
  it('assigns high risk for exact hash duplicate', () => {
    const risk = calculateRisk({ duplicateType: 'exact_hash' });
    expect(risk.score).toBeGreaterThanOrEqual(90);
    expect(risk.level).toBe('high');
    expect(risk.review_required).toBe(true);
  });

  it('assigns medium/high for near duplicate + business reasons', () => {
    const risk = calculateRisk({
      nearDuplicate: { submission_id: 'ABC', distance: 4 },
      businessRules: { reasons: ['Amount mismatch: expected 1000, got 900'] },
      fraudAssessment: { is_suspicious: false, confidence: 'low', reasons: [] },
      forensic: { risk_reasons: [] },
    });
    expect(risk.score).toBeGreaterThanOrEqual(60);
    expect(['medium', 'high']).toContain(risk.level);
    expect(risk.factors.some((f) => f.code === 'duplicate_near_phash')).toBe(true);
  });

  it('keeps low risk for clean signals', () => {
    const risk = calculateRisk({
      fraudAssessment: { is_suspicious: false, confidence: 'low', reasons: [] },
      businessRules: { reasons: [] },
      forensic: { risk_reasons: [] },
    });
    expect(risk.score).toBe(0);
    expect(risk.level).toBe('low');
    expect(risk.review_required).toBe(false);
  });
});
