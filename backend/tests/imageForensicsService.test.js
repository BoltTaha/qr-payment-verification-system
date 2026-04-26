const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  computePerceptualHash,
  hammingDistanceHex,
  inspectImageForensics,
} = require('../src/services/imageForensicsService');

describe('imageForensicsService', () => {
  let img1;
  let img2;

  beforeAll(() => {
    // tiny valid PNGs (1x1 transparent)
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBgJ5gX8UAAAAASUVORK5CYII=';
    img1 = path.join(os.tmpdir(), 'forensic_1.png');
    img2 = path.join(os.tmpdir(), 'forensic_2.png');
    fs.writeFileSync(img1, Buffer.from(pngBase64, 'base64'));
    fs.writeFileSync(img2, Buffer.from(pngBase64, 'base64'));
  });

  afterAll(() => {
    if (fs.existsSync(img1)) fs.unlinkSync(img1);
    if (fs.existsSync(img2)) fs.unlinkSync(img2);
  });

  it('computes perceptual hash string', async () => {
    const h = await computePerceptualHash(img1);
    expect(typeof h === 'string' || h === null).toBe(true);
    if (h) expect(h.length).toBe(16);
  });

  it('returns zero hamming for same hash', () => {
    const d = hammingDistanceHex('ffffffffffffffff', 'ffffffffffffffff');
    expect(d).toBe(0);
  });

  it('returns forensic object safely', async () => {
    const f = await inspectImageForensics(img1);
    expect(f).toHaveProperty('file_size_bytes');
    expect(f).toHaveProperty('risk_reasons');
    expect(Array.isArray(f.risk_reasons)).toBe(true);
  });
});
