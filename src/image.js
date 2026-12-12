// Stored small (512px WebP, under 90 KB) so serving a new coin's picture to every bot stays cheap.
async function shrinkImage(buf) {
  const sharp = require('sharp');
  for (const [size, q] of [[512, 82], [512, 70], [400, 70], [320, 65], [256, 60]]) {
    const out = await sharp(buf, { animated: false }).resize(size, size, { fit: 'cover' }).webp({ quality: q }).toBuffer();
    if (out.length <= 90 * 1024) return out;
  }
  throw new Error('Image could not be made small enough');
}

module.exports = { shrinkImage };
