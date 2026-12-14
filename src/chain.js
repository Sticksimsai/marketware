// Real Solana adapter: StonkFun launches (Raydium LaunchLab), curve and Jupiter trades, market trades.
const {
  Connection, PublicKey, Keypair, VersionedTransaction, TransactionMessage, ComputeBudgetProgram, SystemProgram,
} = require('@solana/web3.js');
const spl = require('@solana/spl-token');
const BN = require('bn.js');
const ray = require('@raydium-io/raydium-sdk-v2');
const cfg = require('./config');

const SOL = 'So11111111111111111111111111111111111111112';
const WSOL = new PublicKey(SOL);
const T22 = spl.TOKEN_2022_PROGRAM_ID;
const LAUNCHLAB = ray.LAUNCHPAD_PROGRAM;
const COIN_DECIMALS = 6;
const conn = new Connection(cfg.RPC_URL, 'confirmed');
const pk = (s) => new PublicKey(s);
const isSolQuote = (m) => String(m) === SOL;

async function send(kp, ixs, units = 400_000) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  const msg = new TransactionMessage({
    payerKey: kp.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
      ...ixs,
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([kp]);
  const sig = await conn.sendTransaction(tx, { maxRetries: 3 });
  const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
  if (res.value.err) throw new Error(`tx failed ${sig}: ${JSON.stringify(res.value.err)}`);
  return sig;
}

const solBalance = (pubkey) => conn.getBalance(pk(pubkey));

const progCache = new Map();
async function mintProgram(mint) {
  if (isSolQuote(mint)) return spl.TOKEN_PROGRAM_ID;
  if (progCache.has(mint)) return progCache.get(mint);
  const info = await conn.getAccountInfo(pk(mint));
  if (!info) throw new Error(`mint not found: ${mint}`);
  progCache.set(mint, info.owner);
  return info.owner;
}
async function mintDecimals(mint) {
  if (isSolQuote(mint)) return 9;
  return (await spl.getMint(conn, pk(mint), 'confirmed', await mintProgram(mint))).decimals;
}

async function tokenBalance(owner, mint, programId) {
  const ata = spl.getAssociatedTokenAddressSync(pk(mint), pk(owner), true, programId);
  try { return BigInt((await conn.getTokenAccountBalance(ata)).value.amount); } catch { return 0n; }
}

// What a wallet really holds of a StonkFun coin. Unlike tokenBalance, a failed lookup throws, so a
// network blip is never mistaken for an empty wallet.
async function heldBalance(owner, mint) {
  const ata = spl.getAssociatedTokenAddressSync(pk(mint), pk(owner), true, T22);
  const acc = await conn.getAccountInfo(ata);
  return acc ? spl.unpackAccount(ata, acc, T22).amount : 0n;
}

// ---------- Jupiter ----------
// Jupiter's keyless endpoint allows only about one request a second. Calls are spaced out, and a
// "too many requests" answer is retried a few times before giving up.
let jupGate = Promise.resolve();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function jupSlot() {
  const gap = cfg.JUP_API_KEY ? 120 : 1100;
  const turn = jupGate.then(() => sleep(gap));
  const mine = jupGate; jupGate = turn.catch(() => {});
  return mine;
}
async function jup(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.JUP_API_KEY) headers['x-api-key'] = cfg.JUP_API_KEY;
  for (let i = 0; ; i++) {
    await jupSlot();
    const r = await fetch(cfg.JUP_BASE + path, { ...opts, headers, signal: AbortSignal.timeout(15_000) });
    if (r.ok) return r.json();
    if (r.status === 429 && i < 4) { await sleep(1200 * (i + 1)); continue; }
    if (r.status === 429) throw new Error('The swap service is busy right now. Nothing was spent. Wait a few seconds and press Launch again.');
    throw new Error(`jupiter ${path.split('?')[0]} ${r.status}: ${(await r.text()).slice(0, 160)}`);
  }
}
const quote = (inputMint, outputMint, amount) =>
  jup(`/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=${cfg.SLIPPAGE_BPS}`);

async function swap(kp, inputMint, outputMint, amount) {
  const quoteResponse = await quote(inputMint, outputMint, String(amount));
  const { swapTransaction } = await jup('/swap', {
    method: 'POST',
    body: JSON.stringify({
      quoteResponse,
      userPublicKey: kp.publicKey.toBase58(),
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 200_000, priorityLevel: 'medium' } },
    }),
  });
  const tx = VersionedTransaction.deserialize(Buffer.from(swapTransaction, 'base64'));
  tx.sign([kp]);
  const sig = await conn.sendTransaction(tx, { maxRetries: 3 });
  const bh = await conn.getLatestBlockhash();
  const res = await conn.confirmTransaction({ signature: sig, ...bh }, 'confirmed');
  if (res.value.err) throw new Error(`swap failed ${sig}`);
  return { sig, inAmount: BigInt(quoteResponse.inAmount), outAmount: BigInt(quoteResponse.outAmount) };
}

// Lamports per base unit of a token (for showing everything in SOL). Cached 5 minutes.
const rateCache = new Map();
async function lamportsPerUnit(mint, decimals) {
  if (isSolQuote(mint)) return 1;
  const hit = rateCache.get(mint);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.r;
  const probe = 10n ** BigInt(Math.max(0, decimals - 1)); // 0.1 of a token
  const qt = await quote(mint, SOL, String(probe));
  const r = Number(qt.outAmount) / Number(probe);
  rateCache.set(mint, { at: Date.now(), r });
  return r;
}

// A Jupiter swap for the creator's own wallet to sign (gets the pair token for a first buy).
async function buildUserSwap(user, inputMint, outputMint, amount) {
  // Some pools on a route refuse trades at times (stock tokens especially, outside market hours).
  // Each route is dry-run first; one that fails is rebuilt without the pools it used.
  const skip = new Set();
  for (let i = 0; i < 4; i++) {
    const quoteResponse = await jup(`/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=${cfg.SLIPPAGE_BPS}${skip.size ? `&excludeDexes=${encodeURIComponent([...skip].join(','))}` : ''}`);
    const { swapTransaction } = await jup('/swap', {
      method: 'POST',
      body: JSON.stringify({
        quoteResponse, userPublicKey: user, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 300_000, priorityLevel: 'medium' } },
      }),
    });
    let err = null, logs = [];
    try {
      const sim = await conn.simulateTransaction(VersionedTransaction.deserialize(Buffer.from(swapTransaction, 'base64')), { sigVerify: false, replaceRecentBlockhash: true });
      err = sim.value.err; logs = sim.value.logs || [];
    } catch (e) { console.warn('[swap sim] could not dry-run:', e.message); }
    if (!err) return { tx: swapTransaction, minOut: BigInt(quoteResponse.otherAmountThreshold) };
    const labels = (quoteResponse.routePlan || []).map((r) => r.swapInfo && r.swapInfo.label).filter(Boolean);
    console.error('[swap sim] route failed', JSON.stringify(err), labels.join(' > '), logs.slice(-3).join(' | '));
    if (/insufficient lamports|insufficient funds/i.test(logs.join(' '))) throw new Error('Not enough SOL in your wallet for the first buy and the launch');
    if (!labels.length) break;
    labels.forEach((l) => skip.add(l));
  }
  throw new Error('No working swap into this pair token right now, so the first buy cannot be paid. Nothing was spent. Choose None for the first buy, or try again later.');
}

// ---------- StonkFun public API ----------
// Response shapes are only partly documented, so every reader is defensive about field names.
const sfCache = new Map();
async function sf(path, ttlMs = 0) {
  const hit = sfCache.get(path);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v;
  const r = await fetch(cfg.STONKFUN_API + path, { headers: { accept: 'application/json', 'user-agent': 'marketware/1' }, signal: AbortSignal.timeout(12_000) });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch {}
  if (!r.ok) throw new Error(`stonkfun ${path.split('?')[0]} ${r.status}: ${text.slice(0, 160)}`);
  if (ttlMs) sfCache.set(path, { at: Date.now(), v: j });
  return j;
}
function pick(o, paths) {
  for (const p of paths) {
    let cur = o;
    for (const k of p.split('.')) cur = cur && typeof cur === 'object' ? cur[k] : undefined;
    if (cur !== undefined && cur !== null && cur !== '') return cur;
  }
  return undefined;
}
const str = (v) => (v === undefined || v === null ? null : typeof v === 'object' ? pick(v, ['address', 'id', 'pubkey']) ?? null : String(v));
const unwrap = (j) => (j && typeof j === 'object' && !Array.isArray(j) && 'data' in j ? j.data : j);
const listOf = (j) => { const u = unwrap(j); if (Array.isArray(u)) return u; const inner = pick(u, ['items', 'pairs', 'results', 'data']); return Array.isArray(inner) ? inner : []; };
const pkOrNull = (v) => (typeof v === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v) ? v : null);
const truthy = (v) => v === true || v === 'true' || v === 1;

// Tokens a new StonkFun coin can be paired with.
async function launchPairs() {
  const out = [];
  let cursor = null;
  for (let page = 0; page < 10; page++) {
    const j = await sf(`/api/public/v1/pairs?launchable=true&launchLabReady=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, 5 * 60_000);
    for (const p of listOf(j)) {
      const mint = str(pick(p, ['mint', 'quoteMint', 'address', 'token.mint', 'token.address', 'id']));
      if (!pkOrNull(mint)) continue;
      out.push({
        mint,
        symbol: String(pick(p, ['symbol', 'ticker', 'token.symbol']) ?? '?'),
        name: String(pick(p, ['name', 'token.name', 'symbol']) ?? ''),
        icon: str(pick(p, ['image', 'logo', 'logoURI', 'logoUri', 'icon', 'token.image', 'token.logo'])),
        decimals: Number(pick(p, ['decimals', 'token.decimals', 'quoteDecimals'])) || null,
        category: str(pick(p, ['category', 'type', 'kind'])),
      });
    }
    cursor = pick(j, ['page.nextCursor', 'nextCursor', 'meta.nextCursor']) ?? null;
    if (!cursor) break;
  }
  await addIcons(out);
  return out;
}
// Logos for pair tokens StonkFun lists without one, from Jupiter's token list. Looked up once per token.
const iconCache = new Map();
async function addIcons(list) {
  const need = list.filter((t) => !t.icon && !iconCache.has(t.mint)).map((t) => t.mint);
  for (let i = 0; i < need.length; i += 40) {
    const chunk = need.slice(i, i + 40);
    try {
      const base = cfg.JUP_API_KEY ? 'https://api.jup.ag' : 'https://lite-api.jup.ag';
      const r = await fetch(`${base}/tokens/v2/search?query=${chunk.join(',')}`, { headers: cfg.JUP_API_KEY ? { 'x-api-key': cfg.JUP_API_KEY } : {}, signal: AbortSignal.timeout(8000) });
      const found = r.ok ? await r.json() : [];
      for (const m of chunk) iconCache.set(m, (found.find((x) => x.id === m) || {}).icon || null);
    } catch { /* try again on the next refresh */ }
  }
  for (const t of list) if (!t.icon) t.icon = iconCache.get(t.mint) || null;
}

// LaunchLab parameters for a pair token: curve, raise, StonkFun's platform and its allow/curve-rule accounts.
async function launchPricing(quoteMint) {
  const raw = unwrap(await sf(`/api/public/v1/launchlab/pricing?quoteMint=${encodeURIComponent(quoteMint)}`));
  const platformId = str(pick(raw, ['platform.standard', 'pricing.platform.standard', 'platforms.standard']));
  if (!platformId) throw new Error('StonkFun has no launch settings for this pair token');
  const supply = pick(raw, ['curve.supply', 'pricing.curve.supply', 'supply']);
  const totalSellA = pick(raw, ['curve.totalSellA', 'pricing.curve.totalSellA', 'totalSellA']);
  const raise = pick(raw, ['raise.raw', 'pricing.raise.raw', 'totalFundRaisingB', 'curve.totalFundRaisingB']);
  if (supply == null || totalSellA == null || raise == null) throw new Error('StonkFun launch settings are incomplete for this pair token');
  const allowAvail = pick(raw, ['allowConfig.available.standard']);
  if (allowAvail === false || allowAvail === 'false') throw new Error("StonkFun isn't accepting launches with this pair token right now");
  const mt = String(pick(raw, ['curve.migrateType', 'migrateType']) ?? 'cpmm').toLowerCase();
  const feeOn = pick(raw, ['curve.cpmmCreatorFeeOn', 'cpmmCreatorFeeOn']);
  return {
    programId: str(pick(raw, ['curve.programId', 'pricing.curve.programId', 'programId'])),
    configId: str(pick(raw, ['curve.configId', 'pricing.curve.configId', 'configId', 'globalConfig'])),
    platformId,
    baseDecimals: Number(pick(raw, ['curve.baseDecimals', 'baseDecimals']) ?? COIN_DECIMALS),
    supply: String(supply), totalSellA: String(totalSellA), totalFundRaisingB: String(raise),
    migrateType: mt === 'amm' || mt === '0' ? 'amm' : 'cpmm',
    cpmmCreatorFeeOn: feeOn == null ? 0 : Number(feeOn === 'BothToken' ? 1 : feeOn === 'OnlyTokenB' ? 0 : feeOn),
    allowConfig: pkOrNull(pick(raw, ['allowConfig.standard', 'allowConfig.address'])),
    curveRule: pkOrNull(pick(raw, ['curveRule.standard', 'curveRule.address', 'curveRule'])),
  };
}

// ---------- LaunchLab ----------
function poolAccounts(programId, mintA, mintB, platformId, creator, configId) {
  const pool = ray.getPdaLaunchpadPoolId(programId, mintA, mintB).publicKey;
  return {
    programId, mintA, mintB, platformId, creator, pool,
    auth: ray.getPdaLaunchpadAuth(programId).publicKey,
    configId: configId ?? ray.getPdaLaunchpadConfigId(programId, mintB, 0, 0).publicKey,
    vaultA: ray.getPdaLaunchpadVaultId(programId, pool, mintA).publicKey,
    vaultB: ray.getPdaLaunchpadVaultId(programId, pool, mintB).publicKey,
    platformFeeVault: ray.getPdaPlatformVault(programId, platformId, mintB).publicKey,
    creatorFeeVault: ray.getPdaCreatorVault(programId, creator, mintB).publicKey,
  };
}

// Buy mintA on the curve with `amountB` of the pair token. For wSOL the lamports are wrapped, and the wrapper closed.
function curveBuyIxs(a, owner, programB, amountB, minA) {
  const ataA = spl.getAssociatedTokenAddressSync(a.mintA, owner, false, T22);
  const ataB = spl.getAssociatedTokenAddressSync(a.mintB, owner, false, programB);
  const ixs = [spl.createAssociatedTokenAccountIdempotentInstruction(owner, ataA, owner, a.mintA, T22)];
  const wsol = a.mintB.equals(WSOL);
  if (wsol) {
    ixs.push(
      spl.createAssociatedTokenAccountIdempotentInstruction(owner, ataB, owner, WSOL, spl.TOKEN_PROGRAM_ID),
      SystemProgram.transfer({ fromPubkey: owner, toPubkey: ataB, lamports: amountB }),
      spl.createSyncNativeInstruction(ataB, spl.TOKEN_PROGRAM_ID),
    );
  }
  ixs.push(ray.buyExactInInstruction(
    a.programId, owner, a.auth, a.configId, a.platformId, a.pool, ataA, ataB, a.vaultA, a.vaultB, a.mintA, a.mintB,
    T22, programB, a.platformFeeVault, a.creatorFeeVault, new BN(amountB.toString()), new BN(minA.toString()),
  ));
  if (wsol) ixs.push(spl.createCloseAccountInstruction(ataB, owner, owner, [], spl.TOKEN_PROGRAM_ID));
  return ixs;
}
function curveSellIxs(a, owner, programB, amountA, minB) {
  const ataA = spl.getAssociatedTokenAddressSync(a.mintA, owner, false, T22);
  const ataB = spl.getAssociatedTokenAddressSync(a.mintB, owner, false, programB);
  return [
    spl.createAssociatedTokenAccountIdempotentInstruction(owner, ataB, owner, a.mintB, programB),
    ray.sellExactInInstruction(
      a.programId, owner, a.auth, a.configId, a.platformId, a.pool, ataA, ataB, a.vaultA, a.vaultB, a.mintA, a.mintB,
      T22, programB, a.platformFeeVault, a.creatorFeeVault, new BN(amountA.toString()), new BN(minB.toString()),
    ),
  ];
}

// On-chain pool state, or null if there is no pool. Status 0 = on the curve, 1 = migrating, 2 = graduated.
async function poolState(mint, quoteMint) {
  const pool = ray.getPdaLaunchpadPoolId(LAUNCHLAB, pk(mint), pk(quoteMint)).publicKey;
  const info = await conn.getAccountInfo(pool);
  if (!info) return null;
  const d = ray.LaunchpadPool.decode(info.data);
  const n = (b) => BigInt(b.toString());
  return {
    pool, status: d.status, graduated: d.status >= 2, platformId: d.platformId, configId: d.configId, creator: d.creator,
    virtualA: n(d.virtualA), virtualB: n(d.virtualB), realA: n(d.realA), realB: n(d.realB),
  };
}
const accountsOf = (p, st) => poolAccounts(LAUNCHLAB, pk(p.mint), pk(p.quote_mint), st.platformId, st.creator, st.configId);
// Constant-product curve: what a trade should return before fees.
const expectBuy = (st, amountB) => (amountB * (st.virtualA - st.realA)) / (st.virtualB + st.realB + amountB);
const expectSell = (st, amountA) => (amountA * (st.virtualB + st.realB)) / (st.virtualA - st.realA + amountA);
const floorOf = (x) => (x * BigInt(Math.round(cfg.CURVE_MIN_OUT * 1000))) / 1000n;

// SOL per whole coin, and whether the coin has graduated to a Raydium pool.
async function coinPrice(p) {
  const st = p.graduated ? null : await poolState(p.mint, p.quote_mint);
  if (st && st.status === 0 && st.virtualA > st.realA) {
    const unitsPerRaw = Number(st.virtualB + st.realB) / Number(st.virtualA - st.realA);
    const lpu = await lamportsPerUnit(p.quote_mint, p.quote_decimals);
    return { price: (unitsPerRaw * 10 ** COIN_DECIMALS * lpu) / 1e9, graduated: false };
  }
  const probe = 10_000_000; // 0.01 SOL
  const qt = await quote(SOL, p.mint, probe);
  return { price: probe / 1e9 / (Number(qt.outAmount) / 10 ** COIN_DECIMALS), graduated: st ? st.graduated : true };
}

// Buy the coin with `lamports` of SOL. Jupiter first; while the coin is on the curve, fall back to
// trading the curve directly (through the pair token when it isn't SOL).
async function buy(kp, p, lamports) {
  try {
    return await swap(kp, SOL, p.mint, lamports);
  } catch (jupErr) {
    const st = await poolState(p.mint, p.quote_mint);
    if (!st || st.status !== 0) throw jupErr;
    const owner = kp.publicKey.toBase58();
    const programB = await mintProgram(p.quote_mint);
    let amountB = BigInt(lamports);
    if (!isSolQuote(p.quote_mint)) {
      const pre = await tokenBalance(owner, p.quote_mint, programB);
      await swap(kp, SOL, p.quote_mint, lamports);
      amountB = (await tokenBalance(owner, p.quote_mint, programB)) - pre;
      if (amountB <= 0n) throw new Error('SOL to pair-token swap returned nothing');
    }
    const before = await tokenBalance(owner, p.mint, T22);
    const sig = await send(kp, curveBuyIxs(accountsOf(p, st), kp.publicKey, programB, amountB, floorOf(expectBuy(st, amountB))));
    return { sig, inAmount: BigInt(lamports), outAmount: (await tokenBalance(owner, p.mint, T22)) - before };
  }
}

// Sell `tokens` of the coin back to SOL. Same routing as buy().
async function sell(kp, p, tokens) {
  try {
    return await swap(kp, p.mint, SOL, tokens);
  } catch (jupErr) {
    const st = await poolState(p.mint, p.quote_mint);
    if (!st || st.status !== 0) throw jupErr;
    const owner = kp.publicKey.toBase58();
    const programB = await mintProgram(p.quote_mint);
    const amountA = BigInt(tokens);
    const pre = await tokenBalance(owner, p.quote_mint, programB);
    const sig = await send(kp, curveSellIxs(accountsOf(p, st), kp.publicKey, programB, amountA, floorOf(expectSell(st, amountA))));
    const got = (await tokenBalance(owner, p.quote_mint, programB)) - pre;
    if (got <= 0n) throw new Error('curve sell returned nothing');
    if (isSolQuote(p.quote_mint)) {
      // Unwrap: closing the wSOL account pays its lamports back to the wallet.
      const ata = spl.getAssociatedTokenAddressSync(WSOL, kp.publicKey, false, spl.TOKEN_PROGRAM_ID);
      await send(kp, [spl.createCloseAccountInstruction(ata, kp.publicKey, kp.publicKey, [], spl.TOKEN_PROGRAM_ID)], 60_000);
      return { sig, inAmount: amountA, outAmount: got };
    }
    const back = await swap(kp, p.quote_mint, SOL, got);
    return { sig, inAmount: amountA, outAmount: back.outAmount };
  }
}

// ---------- Launch ----------
// One transaction for the creator's wallet to sign: create the coin on StonkFun (the creator is
// both payer and fee owner) plus an optional first buy. The new mint key signs here.
async function buildLaunch({ user, name, symbol, uri, quoteMint, devBuyB, buyAfterSwap, mintSecret }) {
  const userPk = pk(user);
  const mint = Keypair.fromSecretKey(mintSecret);
  const pricing = await launchPricing(quoteMint);
  const programId = pricing.programId ? pk(pricing.programId) : LAUNCHLAB;
  const mintB = pk(quoteMint);
  const programB = await mintProgram(quoteMint);
  const a = poolAccounts(programId, mint.publicKey, mintB, pk(pricing.platformId), userPk, pricing.configId ? pk(pricing.configId) : undefined);
  const head = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
    ray.initializeWithToken2022(
      programId, userPk, userPk, a.configId, a.platformId, a.auth, a.pool, mint.publicKey, mintB, a.vaultA, a.vaultB, programB,
      pricing.baseDecimals, name, symbol, uri,
      { type: 'ConstantCurve', totalSellA: new BN(pricing.totalSellA), migrateType: pricing.migrateType, supply: new BN(pricing.supply), totalFundRaisingB: new BN(pricing.totalFundRaisingB) },
      new BN(0), new BN(0), new BN(0),
      pricing.cpmmCreatorFeeOn,
      undefined,
      pricing.allowConfig ? pk(pricing.allowConfig) : undefined,
      pricing.curveRule ? pk(pricing.curveRule) : undefined,
    ),
  ];
  const buyIxs = devBuyB && BigInt(devBuyB) > 0n ? curveBuyIxs(a, userPk, programB, BigInt(devBuyB), 1n) : [];
  const { blockhash } = await conn.getLatestBlockhash();
  const build = (ixs) => {
    const t = new VersionedTransaction(new TransactionMessage({ payerKey: userPk, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
    t.sign([mint]);
    return t;
  };
  const tx = build([...head, ...buyIxs]);
  let size;
  try { size = tx.serialize().length; } catch { size = 9999; }
  if (size > 1232) throw new Error('Name, ticker or links are too long to fit in one transaction');
  // Dry-run on mainnet before the wallet opens. If the first buy is paid with tokens the same
  // approval swaps for first, they are not there yet: dry-run the create alone.
  const sim = await conn.simulateTransaction(buyAfterSwap ? build(head) : tx, { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) {
    const logs = (sim.value.logs || []).slice(-8).join(' | ');
    console.error('[launch sim]', JSON.stringify(sim.value.err), logs);
    if (/Account is frozen/i.test(logs)) throw new Error('Your pair-token account is frozen by its issuer, so it cannot pay the first buy. Pick None for the first buy.');
    if (/insufficient|InsufficientFunds|InvalidAccountForFee|AccountNotFound|0x1\b/i.test(JSON.stringify(sim.value.err) + logs)) {
      throw new Error(buyIxs.length && !isSolQuote(quoteMint) ? 'Not enough SOL, or not enough of the pair token for your first buy' : 'Not enough SOL in your wallet for this launch');
    }
    throw new Error('Launch check failed on-chain: ' + JSON.stringify(sim.value.err));
  }
  console.log('[launch sim] ok,', sim.value.unitsConsumed, 'CU,', size, 'bytes,', buyAfterSwap ? 'create only' : 'full');
  return { mint: mint.publicKey.toBase58(), pool: a.pool.toBase58(), txs: [Buffer.from(tx.serialize()).toString('base64')] };
}

// What StonkFun's platform charges on a launch with this pair token, read from the chain (rates in parts per million).
async function launchFees(quoteMint) {
  const pr = await launchPricing(quoteMint);
  const [pi, ci] = await Promise.all([conn.getAccountInfo(pk(pr.platformId)), pr.configId ? conn.getAccountInfo(pk(pr.configId)) : null]);
  const out = { platformId: pr.platformId, configId: pr.configId, migrateType: pr.migrateType, cpmmCreatorFeeOn: pr.cpmmCreatorFeeOn, supply: pr.supply, totalSellA: pr.totalSellA, raise: pr.totalFundRaisingB, transferFee: null, vesting: 0 };
  const num = (v) => (v == null ? null : Number(v.toString()));
  if (pi) { const d = ray.PlatformConfig.decode(pi.data); Object.assign(out, { platformName: String(d.name || '').replace(/\0/g, '').trim(), platformFeePpm: num(d.feeRate), creatorFeePpm: num(d.creatorFeeRate), lpPlatformPpm: num(d.platformScale), lpCreatorPpm: num(d.creatorScale), lpBurnPpm: num(d.burnScale), platformFeeWallet: d.platformClaimFeeWallet.toBase58() }); }
  if (ci) { const d = ray.LaunchpadConfig.decode(ci.data); Object.assign(out, { protocolFeePpm: num(d.tradeFeeRate), migrateFee: num(d.migrateFee) }); }
  return out;
}

// ---------- Plug in: look up a coin that already exists on StonkFun ----------
const dns = require('dns').promises, net = require('net');
const privateIp = (ip) => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) || /^(::1|fc|fd|fe80|::ffff:)/i.test(ip);
// A coin's metadata link is written by whoever made the coin, so it is only fetched over https from a public host.
async function safeJson(u) {
  try {
    let url = new URL(u);
    for (let hop = 0; hop < 4; hop++) { // redirects are followed by hand so every hop gets the same checks
      if (url.protocol !== 'https:' || net.isIP(url.hostname) || /(^localhost$|\.internal$|\.local$)/i.test(url.hostname)) return null;
      const addrs = await dns.lookup(url.hostname, { all: true });
      if (!addrs.length || addrs.some((a) => privateIp(a.address))) return null;
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' } });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location'), url); continue; }
      if (!r.ok) return null;
      const text = await r.text();
      return text.length > 20_000 ? null : JSON.parse(text);
    }
    return null;
  } catch { return null; }
}
const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href.slice(0, 400) : null; } catch { return null; } };
async function stonkPlatforms(quoteMint) {
  const raw = unwrap(await sf(`/api/public/v1/launchlab/pricing?quoteMint=${encodeURIComponent(quoteMint)}`, 5 * 60_000));
  const ids = new Set();
  (function walk(o, under) {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      const here = under || /platform/i.test(k);
      if (typeof v === 'string') { if (here && pkOrNull(v)) ids.add(v); } else walk(v, here);
    }
  })({ platform: raw.platform, feeRewards: raw.feeRewards, modes: raw.modes }, false);
  return ids;
}
async function findStonkCoin(mint) {
  let mintPk = null;
  try { if (pkOrNull(mint)) mintPk = pk(mint); } catch {}
  if (!mintPk) throw new Error('That is not a valid contract address');
  const acc = await conn.getAccountInfo(mintPk);
  if (!acc) throw new Error('No coin found at that address');
  if (!acc.owner.equals(T22)) throw new Error('That coin was not launched on StonkFun (it uses a different token program)');
  const info = spl.unpackMint(mintPk, acc, T22);
  if (info.decimals !== COIN_DECIMALS) throw new Error('That coin was not launched on StonkFun (its decimals do not match)');
  // Some StonkFun coins tax every transfer. The market maker pays that tax on each trade, so there is a ceiling.
  const fee = spl.getTransferFeeConfig(info);
  let taxBps = 0;
  if (fee) { const ep = (await conn.getEpochInfo()).epoch; taxBps = Number(BigInt(ep) >= BigInt(fee.newerTransferFee.epoch) ? fee.newerTransferFee.transferFeeBasisPoints : fee.olderTransferFee.transferFeeBasisPoints); }
  if (taxBps > cfg.ADOPT_MAX_TAX_BPS) throw new Error(cfg.ADOPT_MAX_TAX_BPS > 0 ? `This coin taxes transfers at ${taxBps / 100}%. The most the market maker takes on is ${cfg.ADOPT_MAX_TAX_BPS / 100}%.` : 'Coins with a transfer tax are not supported');
  // Which pair is it launched against? Its pool address is derived from the coin and the pair.
  const pairs = await launchPairs();
  const ids = pairs.map((q) => ray.getPdaLaunchpadPoolId(LAUNCHLAB, mintPk, pk(q.mint)).publicKey);
  let found = null;
  for (let i = 0; i < ids.length && !found; i += 100) {
    const got = await conn.getMultipleAccountsInfo(ids.slice(i, i + 100));
    got.forEach((a, j) => { if (a && !found) found = { pair: pairs[i + j], pool: ids[i + j], data: a.data }; });
  }
  if (!found) throw new Error('Could not find this coin on StonkFun. Only coins launched on StonkFun can be plugged in.');
  const d = ray.LaunchpadPool.decode(found.data);
  const platforms = await stonkPlatforms(found.pair.mint);
  if (!platforms.has(d.platformId.toBase58())) throw new Error('That coin was launched on a different launchpad, not StonkFun');
  const decimals = found.pair.decimals || (await mintDecimals(found.pair.mint));
  let raisedSol = null;
  try { raisedSol = (Number(d.realB.toString()) * (await lamportsPerUnit(found.pair.mint, decimals))) / 1e9; } catch {}
  let md = null;
  try { md = await spl.getTokenMetadata(conn, mintPk, 'confirmed', T22); } catch {}
  const off = md && md.uri ? await safeJson(md.uri) : null;
  const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
  return {
    mint, pool: found.pool.toBase58(), creator: d.creator.toBase58(), graduated: d.status >= 2, status: d.status, raisedSol, taxBps,
    quote: { mint: found.pair.mint, symbol: found.pair.symbol, icon: found.pair.icon, decimals, program: String(await mintProgram(found.pair.mint)) },
    name: clean(md && md.name, 32) || 'Unnamed', symbol: clean(md && md.symbol, 10).replace(/^\$/, '').toUpperCase() || '?',
    uri: md && httpsUrl(md.uri), image: off && httpsUrl(off.image),
  };
}

// Who is set to receive fees on a graduated coin's Raydium pool, read from the chain.
async function poolFees(mint, quoteMint) {
  const out = { mint, quoteMint };
  const pr = await launchPricing(quoteMint);
  const pi = await conn.getAccountInfo(pk(pr.platformId));
  const plat = pi ? ray.PlatformConfig.decode(pi.data) : null;
  if (plat) Object.assign(out, { platformId: pr.platformId, platformCpCreator: plat.platformCpCreator.toBase58(), cpConfigId: plat.cpConfigId.toBase58(), platformLpWallet: plat.platformLockNftWallet.toBase58(), platformFeeWallet: plat.platformClaimFeeWallet.toBase58() });
  const lp = await poolState(mint, quoteMint).catch(() => null);
  if (lp) Object.assign(out, { launchCreator: lp.creator.toBase58(), launchStatus: lp.status });
  if (!plat) return out;
  const prog = ray.CREATE_CPMM_POOL_PROGRAM;
  for (const [a, b] of [[mint, quoteMint], [quoteMint, mint]]) {
    const id = ray.getCpmmPdaPoolId(prog, plat.cpConfigId, pk(a), pk(b)).publicKey;
    const info = await conn.getAccountInfo(id);
    if (!info) continue;
    const d = ray.CpmmPoolInfoLayout.decode(info.data), n = (v) => (v == null ? null : v.toString());
    Object.assign(out, { cpmmPool: id.toBase58(), poolCreator: d.poolCreator.toBase58(), enableCreatorFee: !!d.enableCreatorFee, feeOn: d.feeOn, mintA: d.mintA.toBase58(), creatorFeesA: n(d.creatorFeesMintA), creatorFeesB: n(d.creatorFeesMintB), protocolFeesA: n(d.protocolFeesMintA), protocolFeesB: n(d.protocolFeesMintB), fundFeesA: n(d.fundFeesMintA), fundFeesB: n(d.fundFeesMintB) });
    const ci = await conn.getAccountInfo(d.configId);
    if (ci) { const c = ray.CpmmConfigInfoLayout.decode(ci.data); Object.assign(out, { tradeFeeRate: n(c.tradeFeeRate), protocolFeeRate: n(c.protocolFeeRate), fundFeeRate: n(c.fundFeeRate), creatorFeeRate: n(c.creatorFeeRate), creatorFeeShareRate: n(c.creatorFeeShareRate), fundOwner: c.fundOwner.toBase58(), protocolOwner: c.protocolOwner.toBase58() }); }
    break;
  }
  return out;
}

// Public chain data for one transaction: its error and program log, for diagnosing a failed launch.
async function txLogs(sig) {
  const r = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
  if (!r) return null;
  const keys = r.transaction.message.getAccountKeys({ accountKeysFromLookups: r.meta.loadedAddresses }).keySegments().flat().map((k) => k.toBase58());
  const bal = (a) => (a || []).map((b) => ({ mint: b.mint, owner: b.owner, amount: b.uiTokenAmount.uiAmountString }));
  return { err: r.meta.err, fee: r.meta.fee, logs: r.meta.logMessages, programs: r.transaction.message.compiledInstructions.map((i) => keys[i.programIdIndex]), pre: bal(r.meta.preTokenBalances), post: bal(r.meta.postTokenBalances) };
}

// Send the creator-signed launch transactions in order.
async function submitSigned(txsB64, expect) {
  const sigs = [];
  const all = txsB64.map((b) => VersionedTransaction.deserialize(Buffer.from(b, 'base64')));
  if (!all.some((x) => x.message.staticAccountKeys.some((k) => k.toBase58() === expect.mint))) throw new Error(`That is not the launch ${cfg.SITE_NAME} prepared`);
  for (const tx of all) {
    if (tx.message.staticAccountKeys[0].toBase58() !== expect.user) throw new Error('Signed by a different wallet');
    // Sent without a dry run: the RPC node's dry run can lag a few seconds behind and wrongly
    // reject a fresh transaction, or miss the step before it.
    const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
    const bh = await conn.getLatestBlockhash();
    let err = null;
    try { const res = await conn.confirmTransaction({ signature: sig, ...bh }, 'confirmed'); err = res.value.err; } catch (e) { err = e.message; }
    if (err) {
      let logs = '';
      try { const r = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }); logs = ((r && r.meta && r.meta.logMessages) || []).filter((l) => /Error|failed|frozen|insufficient/i.test(l)).slice(-3).join(' | '); } catch {}
      console.error('[submit] step', sigs.length + 1, 'failed', sig, JSON.stringify(err), logs);
      const done = sigs.length ? ' The first step went through, so press Launch again to finish.' : ' Nothing was spent beyond network fees. Press Launch again.';
      throw new Error(`Launch step ${sigs.length + 1} of ${all.length} did not go through.${done} ${logs.slice(0, 160)}`);
    }
    sigs.push(sig);
  }
  return sigs;
}

// Everyone's buys and sells of a coin since `until` (a signature), oldest first. Read from each
// transaction's balance changes, so it covers the curve and the pool after graduation.
async function marketTrades(mint, until, quoteMint) {
  const list = await conn.getSignaturesForAddress(pk(mint), { until: until || undefined, limit: until ? 60 : 25 });
  const sigs = list.filter((s) => !s.err).map((s) => s.signature).reverse();
  const out = { last: list.length ? list[0].signature : until, trades: [] };
  if (!sigs.length) return out;
  const resp = await fetch(cfg.RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(sigs.map((s, i) => ({ jsonrpc: '2.0', id: i, method: 'getTransaction', params: [s, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }] }))) });
  const body = await resp.json();
  if (!Array.isArray(body)) throw new Error('trade lookup failed: ' + JSON.stringify(body).slice(0, 150));
  const txs = sigs.map((_, i) => { const r = body.find((b) => b.id === i); return r && r.result; });
  if (txs.some((x) => !x)) { const bad = body.find((b) => b.error); if (bad) throw new Error('trade lookup failed: ' + JSON.stringify(bad.error).slice(0, 150)); }
  txs.forEach((tx, n) => {
    try {
      if (!tx || !tx.meta || tx.meta.err) return;
      const delta = (m) => {
        const d = new Map();
        for (const b of tx.meta.postTokenBalances || []) if (b.mint === m && b.owner) d.set(b.owner, (d.get(b.owner) || 0n) + BigInt(b.uiTokenAmount.amount));
        for (const b of tx.meta.preTokenBalances || []) if (b.mint === m && b.owner) d.set(b.owner, (d.get(b.owner) || 0n) - BigInt(b.uiTokenAmount.amount));
        return d;
      };
      const abs = (x) => (x < 0n ? -x : x);
      const d = delta(mint);
      // The curve or pool is a program-owned address; traders are ordinary wallets.
      let venue = null;
      for (const [o, v] of d) if (v !== 0n && !PublicKey.isOnCurve(pk(o).toBytes()) && (!venue || abs(v) > abs(d.get(venue)))) venue = o;
      if (!venue) return;
      const others = [...d].filter(([o, v]) => o !== venue && v !== 0n);
      if (!others.length) return;
      const vd = d.get(venue);
      let side, tokens, trader;
      const gained = others.filter(([, v]) => v > 0n), lost = others.filter(([, v]) => v < 0n);
      if (vd < 0n || (!lost.length && gained.length)) {
        side = 'buy'; tokens = gained.reduce((a, [, v]) => a + v, 0n); trader = gained.sort((a, b) => (b[1] > a[1] ? 1 : -1))[0];
      } else { side = 'sell'; tokens = abs(vd); trader = lost.sort((a, b) => (a[1] > b[1] ? 1 : -1))[0]; }
      if (!trader || tokens <= 0n) return;
      const qd = delta(quoteMint).get(venue);
      const q = qd ? abs(qd) : 0n;
      if (q <= 0n) return;
      out.trades.push({ sig: sigs[n], at: tx.blockTime || Math.floor(Date.now() / 1000), side, trader: trader[0], tokens, quote: q });
    } catch {}
  });
  return out;
}

module.exports = {
  SOL, solBalance, mintProgram, mintDecimals, tokenBalance, lamportsPerUnit, buildUserSwap,
  launchPairs, launchPricing, coinPrice, buy, sell, buildLaunch, submitSigned, marketTrades, launchFees, txLogs, poolFees, findStonkCoin, heldBalance,
};
