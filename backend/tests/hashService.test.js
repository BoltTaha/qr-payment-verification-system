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
