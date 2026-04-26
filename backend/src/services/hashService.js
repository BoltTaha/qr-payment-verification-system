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
