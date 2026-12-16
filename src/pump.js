// Pump.fun adapter. Every Agentware coin is created on Pump.fun and quoted in AgenC
// (Pump.fun lets a coin trade against another Pump.fun coin instead of SOL).
const { Connection, PublicKey, Keypair, SystemProgram, ComputeBudgetProgram, TransactionMessage, VersionedTransaction } = require('@solana/web3.js');
const BN = require('bn.js');
const cfg = require('./config');

const conn = new Connection(cfg.RPC_URL, 'confirmed');
const pk = (s) => new PublicKey(s);
const AGENC = () => pk(cfg.AGENC_MINT);
const COIN_DECIMALS = 6;

let sdkP = null;
function sdk() {
  if (!sdkP) sdkP = (async () => { const p = require('@pump-fun/pump-sdk'); return { p, online: new p.OnlinePumpSdk(conn), offline: p.PUMP_SDK || new p.PumpSdk() }; })();
  return sdkP;
}

// What Pump.fun currently allows for a coin quoted in AgenC, read from the chain.
// Cached briefly: the quote's seed follows AgenC's live price.
let quoteCache = { at: 0, v: null };
async function quote() {
  if (quoteCache.v && Date.now() - quoteCache.at < 8000) return quoteCache.v;
  const { online } = await sdk();
  const [global, feeConfig, resolved] = await Promise.all([online.fetchGlobal(), online.fetchFeeConfig().catch(() => null), online.resolveQuoteMint(AGENC())]);
  quoteCache = { at: Date.now(), v: { global, feeConfig, resolved } };
  return quoteCache.v;
}

async function solBalance(addr) { return conn.getBalance(pk(addr)); }
async function agencBalance(owner) {
  const { resolved } = await quote();
  const spl = require('@solana/spl-token');
  const ata = spl.getAssociatedTokenAddressSync(AGENC(), pk(owner), true, resolved.quoteTokenProgram);
  try { return BigInt((await conn.getTokenAccountBalance(ata)).value.amount); } catch { return 0n; }
}

// The unsigned launch: create the coin on Pump.fun quoted in AgenC, optionally buy first with AgenC the
// creator holds, and send the coin's agent wallet the SOL it needs to register on AgenC.
// The creator pays and signs; the new coin's own key signs here.
async function buildLaunch({ user, name, symbol, uri, mintSecret, agentPub, firstBuyAgenc = 0n }) {
  const { p, offline } = await sdk();
  const { global, feeConfig, resolved } = await quote();
  if (resolved.source !== 'pumpCoin' && !resolved.pumpQuote && resolved.source === undefined) throw new Error('Pump.fun does not accept AgenC as a pair right now');
  const creator = pk(user), mintKp = Keypair.fromSecretKey(Uint8Array.from(mintSecret)), mint = mintKp.publicKey;
  const pumpQuote = resolved.pumpQuote ? resolved.pumpQuote.accounts : undefined;
  const common = { mint, name, symbol, uri, creator, user: creator, mayhemMode: false, quoteMint: AGENC(), quoteTokenProgram: resolved.quoteTokenProgram, pumpQuote };
  const make = async (buy) => {
    let ixs;
    if (buy > 0n) {
      const quoteAmount = new BN(buy.toString());
      const amount = p.getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: quoteAmount, quoteMint: AGENC(), pumpQuote: resolved.pumpQuote && resolved.pumpQuote.curve });
      ixs = await offline.createV2AndBuyV2Instructions({ ...common, global, amount, quoteAmount, slippage: 8 });
    } else ixs = [await offline.createV2Instruction(common)];
    const pre = [ComputeBudgetProgram.setComputeUnitLimit({ units: buy > 0n ? 900_000 : 500_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: cfg.LAUNCH_PRIORITY_MICROLAMPORTS })];
    const post = agentPub ? [SystemProgram.transfer({ fromPubkey: creator, toPubkey: pk(agentPub), lamports: cfg.AGENT_FUND_LAMPORTS })] : [];
    const { blockhash } = await conn.getLatestBlockhash('confirmed');
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: creator, recentBlockhash: blockhash, instructions: [...pre, ...ixs, ...post] }).compileToV0Message());
    tx.sign([mintKp]);
    return tx;
  };
  // Dry-run the create on the real chain first, so a launch Pump.fun would refuse never reaches the wallet.
  const probe = await make(0n);
  const sim = await conn.simulateTransaction(probe, { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) {
    const logs = (sim.value.logs || []).filter((l) => /Error|failed|insufficient|custom program/i.test(l)).slice(-3).join(' | ');
    console.error('[launch sim] failed', JSON.stringify(sim.value.err), logs);
    if (/insufficient lamports|insufficient funds/i.test((sim.value.logs || []).join(' '))) throw new Error('Not enough SOL in your wallet to launch. Add a little SOL and try again.');
    throw new Error('Pump.fun would not accept this launch right now. Nothing was spent. ' + logs.slice(0, 180));
  }
  console.log(`[launch sim] ok, ${sim.value.unitsConsumed} CU, ${probe.serialize().length} bytes`);
  const tx = firstBuyAgenc > 0n ? await make(firstBuyAgenc) : probe;
  if (tx.serialize().length > 1232) throw new Error('This launch is too large for one transaction. Try without a first buy.');
  const curve = p.bondingCurvePda ? p.bondingCurvePda(mint).toBase58() : null;
  return { mint: mint.toBase58(), pool: curve, tx: Buffer.from(tx.serialize()).toString('base64') };
}

// Read-only check used before going live: can a coin be launched against AgenC today?
async function preflight() {
  const { p } = await sdk();
  const { global, resolved } = await quote();
  const out = {
    agencMint: cfg.AGENC_MINT, source: resolved.source, decimals: resolved.decimals, quoteTokenProgram: resolved.quoteTokenProgram.toBase58(),
    depth: resolved.pumpQuote ? resolved.pumpQuote.depth : null, maxCurveDepth: global.maxCurveDepth ?? null, createV2Enabled: global.createV2Enabled ?? null,
  };
  try {
    const probeUser = Keypair.generate(), mintKp = Keypair.generate();
    const { offline } = await sdk();
    const ix = await offline.createV2Instruction({ mint: mintKp.publicKey, name: 'Preflight', symbol: 'PRE', uri: 'https://example.com/x.json', creator: probeUser.publicKey, user: probeUser.publicKey, mayhemMode: false, quoteMint: AGENC(), quoteTokenProgram: resolved.quoteTokenProgram, pumpQuote: resolved.pumpQuote ? resolved.pumpQuote.accounts : undefined });
    out.createAccounts = ix.keys.length;
    const { blockhash } = await conn.getLatestBlockhash('confirmed');
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: probeUser.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }), ix] }).compileToV0Message());
    out.bytes = tx.serialize().length;
    const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
    out.simErr = sim.value.err; out.simUnits = sim.value.unitsConsumed; out.simLogs = (sim.value.logs || []).slice(-6);
  } catch (e) { out.buildError = e.message; }
  void p;
  return out;
}

module.exports = { conn, COIN_DECIMALS, buildLaunch, preflight, solBalance, agencBalance, quote };
