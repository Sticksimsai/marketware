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
  // The coin's creator fee is set at Pump.fun's ceiling and paid to Agentware's treasury, which funds the agents.
  // The launcher still pays for and signs the launch; only the fee recipient is the treasury.
  const feeBps = Math.min(cfg.CREATOR_FEE_BPS, Number((global.maxConfigurableCreatorFeeBps || 0).toString())), useFee = !!cfg.FEE_WALLET && feeBps > 0 && global.creatorFeeConfigurable;
  const common = { mint, name, symbol, uri, creator: cfg.FEE_WALLET ? pk(cfg.FEE_WALLET) : creator, user: creator, mayhemMode: false, quoteMint: AGENC(), quoteTokenProgram: resolved.quoteTokenProgram, pumpQuote, ...(useFee ? { creatorFeeBps: new BN(feeBps) } : {}) };
  const budget = (units) => [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: cfg.LAUNCH_PRIORITY_MICROLAMPORTS })];
  const fund = agentPub ? [SystemProgram.transfer({ fromPubkey: creator, toPubkey: pk(agentPub), lamports: cfg.AGENT_FUND_LAMPORTS })] : [];
  const { blockhash } = await conn.getLatestBlockhash('confirmed');
  const wrap = (instructions, signers) => { const tx = new VersionedTransaction(new TransactionMessage({ payerKey: creator, recentBlockhash: blockhash, instructions }).compileToV0Message()); if (signers.length) tx.sign(signers); return tx; };
  // A coin quoted in AgenC needs many accounts, so creating it fills one transaction. A first buy
  // therefore goes in its own transaction, sent straight after the create in the same approval.
  let createIx, buyIxs = [];
  if (firstBuyAgenc > 0n) {
    const quoteAmount = new BN(firstBuyAgenc.toString());
    const amount = p.getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: quoteAmount, quoteMint: AGENC(), pumpQuote: resolved.pumpQuote && resolved.pumpQuote.curve, ...(useFee ? { creatorFeeBps: new BN(feeBps) } : {}) });
    const ixs = await offline.createV2AndBuyV2Instructions({ ...common, global, amount, quoteAmount, slippage: 8 });
    createIx = ixs[0]; buyIxs = ixs.slice(1);
  } else createIx = await offline.createV2Instruction(common);
  const createTx = wrap([...budget(500_000), createIx, ...fund], [mintKp]);
  // Dry-run the create on the real chain first, so a launch Pump.fun would refuse never reaches the wallet.
  const sim = await conn.simulateTransaction(createTx, { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) {
    const all = (sim.value.logs || []).join(' ');
    const logs = (sim.value.logs || []).filter((l) => /Error|failed|insufficient|custom program/i.test(l)).slice(-3).join(' | ');
    console.error('[launch sim] failed', JSON.stringify(sim.value.err), logs);
    if (sim.value.err === 'AccountNotFound' || sim.value.err === 'InvalidAccountForFee' || /insufficient lamports|insufficient funds/i.test(all)) throw new Error('Not enough SOL in your wallet to launch. Add a little SOL and try again.');
    throw new Error('Pump.fun would not accept this launch right now. Nothing was spent. ' + logs.slice(0, 180));
  }
  console.log(`[launch sim] ok, ${sim.value.unitsConsumed} CU, ${createTx.serialize().length} bytes${buyIxs.length ? ', first buy follows' : ''}`);
  const txs = [createTx];
  if (buyIxs.length) txs.push(wrap([...budget(500_000), ...buyIxs], []));
  for (const t of txs) if (t.serialize().length > 1232) throw new Error('This launch does not fit in a transaction right now. Try again without a first buy.');
  const curve = p.bondingCurvePda ? p.bondingCurvePda(mint).toBase58() : null;
  return { mint: mint.toBase58(), pool: curve, txs: txs.map((t) => Buffer.from(t.serialize()).toString('base64')) };
}

// Read-only check used before going live: can a coin be launched against AgenC today?
async function preflight(payer = 'DK2SxM5KcjMZWVLXcedXJ8sXbnL3nwX4jAgtP7VSqbgu') {
  const { p } = await sdk();
  const { global, resolved } = await quote();
  const out = {
    agencMint: cfg.AGENC_MINT, source: resolved.source, decimals: resolved.decimals, quoteTokenProgram: resolved.quoteTokenProgram.toBase58(),
    depth: resolved.pumpQuote ? resolved.pumpQuote.depth : null, maxCurveDepth: global.maxCurveDepth ?? null, createV2Enabled: global.createV2Enabled ?? null,
  };
  try {
    const probeUser = { publicKey: pk(payer) }, mintKp = Keypair.generate();
    const { offline } = await sdk();
    const ix = await offline.createV2Instruction({ mint: mintKp.publicKey, name: 'Preflight', symbol: 'PRE', uri: 'https://example.com/x.json', creator: probeUser.publicKey, user: probeUser.publicKey, mayhemMode: false, quoteMint: AGENC(), quoteTokenProgram: resolved.quoteTokenProgram, pumpQuote: resolved.pumpQuote ? resolved.pumpQuote.accounts : undefined });
    out.createAccounts = ix.keys.length;
    const { blockhash } = await conn.getLatestBlockhash('confirmed');
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: probeUser.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: cfg.LAUNCH_PRIORITY_MICROLAMPORTS }), ix, SystemProgram.transfer({ fromPubkey: probeUser.publicKey, toPubkey: Keypair.generate().publicKey, lamports: cfg.AGENT_FUND_LAMPORTS })] }).compileToV0Message());
    out.bytes = tx.serialize().length;
    const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
    out.payer = payer; out.simErr = sim.value.err; out.simUnits = sim.value.unitsConsumed; out.simLogs = (sim.value.logs || []).slice(-6);
    try {
      const { feeConfig } = await quote(); const quoteAmount = new BN('1000000000');
      const amount = p.getBuyTokenAmountFromSolAmount({ global, feeConfig, mintSupply: null, bondingCurve: null, amount: quoteAmount, quoteMint: AGENC(), pumpQuote: resolved.pumpQuote && resolved.pumpQuote.curve });
      const ixs = await offline.createV2AndBuyV2Instructions({ global, mint: mintKp.publicKey, name: 'Preflight', symbol: 'PRE', uri: 'https://example.com/x.json', creator: probeUser.publicKey, user: probeUser.publicKey, mayhemMode: false, quoteMint: AGENC(), quoteTokenProgram: resolved.quoteTokenProgram, pumpQuote: resolved.pumpQuote ? resolved.pumpQuote.accounts : undefined, amount, quoteAmount, slippage: 8 });
      const bt = new VersionedTransaction(new TransactionMessage({ payerKey: probeUser.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }), ...ixs.slice(1)] }).compileToV0Message());
      out.firstBuy = { instructions: ixs.length, buyBytes: bt.serialize().length, tokensPerAgenc1000: amount.toString() };
    } catch (e) { out.firstBuyError = e.message; }
  } catch (e) { out.buildError = e.message; }
  // What Pump.fun would charge, and whether a coin may set its own creator fee and send it to another wallet.
  try {
    const { feeConfig } = await quote(), n = (v) => (v == null ? null : Number(v.toString())), fees = (f) => (f ? { lp: n(f.lpFeeBps), protocol: n(f.protocolFeeBps), creator: n(f.creatorFeeBps) } : null);
    out.fees = { creatorFeeConfigurable: global.creatorFeeConfigurable ?? null, maxConfigurableCreatorFeeBps: n(global.maxConfigurableCreatorFeeBps), flat: fees(feeConfig && feeConfig.flatFees), other: fees(feeConfig && (feeConfig.pumpQuoteFees || feeConfig.otherQuoteFees || feeConfig.tokenQuoteFees)), keys: feeConfig ? Object.keys(feeConfig) : null, firstTier: feeConfig && feeConfig.feeTiers && feeConfig.feeTiers[0] ? fees(feeConfig.feeTiers[0].fees) : null };
    const { offline } = await sdk(), mintKp = Keypair.generate(), user = pk(payer), treasury = pk(cfg.FEE_WALLET);
    for (const bps of [0, cfg.CREATOR_FEE_BPS]) {
      const ix = await offline.createV2Instruction({ mint: mintKp.publicKey, name: 'Preflight', symbol: 'PRE', uri: 'https://example.com/x.json', creator: treasury, user, mayhemMode: false, quoteMint: AGENC(), quoteTokenProgram: resolved.quoteTokenProgram, pumpQuote: resolved.pumpQuote ? resolved.pumpQuote.accounts : undefined, ...(bps ? { creatorFeeBps: new BN(bps) } : {}) });
      const { blockhash } = await conn.getLatestBlockhash('confirmed');
      const tx = new VersionedTransaction(new TransactionMessage({ payerKey: user, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }), ix] }).compileToV0Message());
      const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
      out.fees['treasuryCreator_' + bps + 'bps'] = { err: sim.value.err, units: sim.value.unitsConsumed, logs: (sim.value.logs || []).filter((l) => /Error|failed|success|custom/i.test(l)).slice(-3) };
    }
  } catch (e) { out.feesError = e.message; }
  void p;
  return out;
}

// Bonding-curve state for many coins in one RPC call. Price is in the quote coin (AgenC) per coin.
async function curves(mints) {
  if (!mints.length) return {};
  const { p, offline } = await sdk();
  const { global, resolved } = await quote();
  const infos = await conn.getMultipleAccountsInfo(mints.map((m) => p.bondingCurvePda(pk(m))));
  const qDec = Number(resolved.quoteDecimals ?? resolved.decimals ?? 6), out = {};
  infos.forEach((info, i) => {
    if (!info) return;
    let c; try { c = offline.decodeBondingCurveNullable(info) || offline.decodeBondingCurve(info); } catch { return; }
    if (!c || c.virtualTokenReserves.isZero()) return;
    const price = (Number(c.virtualQuoteReserves.toString()) / 10 ** qDec) / (Number(c.virtualTokenReserves.toString()) / 10 ** COIN_DECIMALS);
    const supply = Number(c.tokenTotalSupply.toString()) / 10 ** COIN_DECIMALS;
    const init = Number(global.initialRealTokenReserves.toString()), left = Number(c.realTokenReserves.toString());
    out[mints[i]] = { price, supply, complete: !!c.complete, filled: init > 0 ? Math.max(0, Math.min(1, 1 - left / init)) : null };
  });
  return out;
}

module.exports = { conn, COIN_DECIMALS, buildLaunch, preflight, solBalance, agencBalance, quote, curves };
