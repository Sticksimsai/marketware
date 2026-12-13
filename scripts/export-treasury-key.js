// Prints the treasury wallet's private key. Run it yourself in the Render Shell:
//   node scripts/export-treasury-key.js
// Anyone who sees the output controls the treasury. Do not paste it into chats, tickets or logs.
process.env.NO_ENGINE = '1';
const db = require('../src/db');
const vault = require('../src/vault');
const b58 = require('bs58');
const enc = (b58.default || b58).encode;
(async () => {
  await db.init();
  const [r] = await db.q("select v from settings where k='treasury'");
  if (!r) throw new Error('No treasury wallet has been created yet');
  const kp = vault.open(r.v);
  console.log('\nTreasury address: ' + kp.publicKey.toBase58());
  console.log('Private key (base58, for Phantom or Solflare "Import private key"):\n');
  console.log(enc(kp.secretKey) + '\n');
  process.exit(0);
})().catch((e) => { console.error('Could not export:', e.message); process.exit(1); });
