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
