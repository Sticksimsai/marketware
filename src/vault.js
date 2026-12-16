// Project wallet keys are stored AES-256-GCM encrypted with MASTER_KEY.
const crypto = require('crypto');
const { Keypair } = require('@solana/web3.js');
const cfg = require('./config');

function key() {
  if (/^[0-9a-f]{64}$/i.test(cfg.MASTER_KEY)) return Buffer.from(cfg.MASTER_KEY, 'hex');
  // Any other long secret (such as one Render generates) is hashed down to a 32-byte key.
  if (cfg.MASTER_KEY.length >= 32) return crypto.createHash('sha256').update(cfg.MASTER_KEY).digest();
  if (cfg.DRY_RUN) return Buffer.alloc(32, 7);
  throw new Error('MASTER_KEY must be set (64 hex chars, or any secret of 32+ characters)');
}

function seal(secretKey) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(Buffer.from(secretKey)), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

function open(sealed) {
  const [iv, tag, enc] = sealed.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Keypair.fromSecretKey(Buffer.concat([d.update(enc), d.final()]));
}

function newWallet() {
  const kp = Keypair.generate();
  return { pubkey: kp.publicKey.toBase58(), sealed: seal(kp.secretKey) };
}

module.exports = { newWallet, open, seal };
