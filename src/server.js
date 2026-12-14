const path = require('path');
const express = require('express');
const { PublicKey, Keypair } = require('@solana/web3.js');
const cfg = require('./config');
const db = require('./db');
const engine = require('./engine');
const { chain } = engine;
const { shrinkImage } = require('./image');

const app = express();

const pub = path.join(__dirname, '..', 'public');
// Pages, scripts and styles change with every deploy: make browsers always check for the latest.
app.set('trust proxy', true); // behind Render's proxy: limits apply per visitor, not per proxy
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }); // live numbers must never be cached by a proxy
app.use(express.static(pub, { extensions: ['html'], setHeaders: (res, file) => {
  if (/\.(html|js|css)$/.test(file)) res.set('Cache-Control', 'no-cache, must-revalidate');
} }));
// Browser build of web3.js, so the launch page can hand transactions to the wallet.
app.get('/vendor/web3.js', (_req, res) => res.sendFile(require.resolve('@solana/web3.js/lib/index.iife.min.js')));
app.get('/m/:file', async (req, res) => {
  const [, id, ext] = /^([\w-]+)\.(json|png|jpg|gif|webp)$/.exec(req.params.file) || [];
  if (!id) return res.status(404).end();
  // A new coin's picture is fetched by hundreds of bots at once: read it from the database once,
  // then answer everyone from memory.
  if (!mediaCache.has(id)) {
    if (mediaCache.size >= 300) mediaCache.delete(mediaCache.keys().next().value);
    mediaCache.set(id, db.q('select mime, image, meta from media where id=$1', [id])
      .then(([r]) => (r ? { mime: r.mime, meta: r.meta, buf: Buffer.from(r.image, 'base64') } : null))
      .catch(() => { mediaCache.delete(id); return null; }));
  }
  const r = await mediaCache.get(id);
  if (!r) { mediaCache.delete(id); return res.status(404).end(); }
  res.set('Cache-Control', 'public, max-age=31536000, immutable').set('Access-Control-Allow-Origin', '*');
  if (ext === 'json') return res.type('application/json').send(r.meta);
  res.type(r.mime).send(r.buf);
});
const mediaCache = new Map();

// Pair-token picker: the tokens StonkFun lets a new coin trade against.
app.get('/api/tokens', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 64);
    const all = await chain.launchPairs();
    res.json(all.filter((t) => !q || [t.symbol, t.name, t.mint].some((v) => String(v || '').toLowerCase().includes(q))).slice(0, 60));
  } catch (e) {
    console.error('[tokens]', e.message);
    res.status(502).json({ error: 'Could not load pair tokens from StonkFun' });
  }
});

const isKey = (s) => { try { return new PublicKey(s).toBase58() === s; } catch { return false; } };
const PUBLIC_COLS = `id, mint, uri, adopted, tax_bps, quote_mint, quote_decimals, quote_symbol, quote_icon, pool, name, symbol, image, creator, status, graduated, created_at, live_at,
  funded::text, bucket::text, held::text`;

const hits = new Map();
function limited(ip, max = 12) {
  const now = Date.now();
  const h = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  h.push(now);
  hits.set(ip, h);
  return h.length > max;
}

const MAX_DEV_BUY = 5; // SOL
const clean = (s, n) => String(s || '').trim().slice(0, n);
const url = (s) => { s = clean(s, 200); if (!s) return ''; return /^https?:\/\//i.test(s) ? s : 'https://' + s; };

// Step 1: host the image and details, then build the launch for the creator to sign.
app.post('/api/launch/prepare', express.json({ limit: '6mb' }), async (req, res) => {
  try {
    if (limited(req.ip)) return res.status(429).json({ error: 'Too many launches from here. Try again in an hour.' });
    const b = req.body || {};
    if (!isKey(b.user) && !(cfg.DRY_RUN && String(b.user).startsWith('DemoWa11et'))) return res.status(400).json({ error: 'Connect a wallet first' });
    const name = clean(b.name, 32), symbol = clean(b.symbol, 10).replace(/^\$/, '').toUpperCase();
    if (!name) return res.status(400).json({ error: 'Add a name' });
    if (!/^[A-Z0-9]{1,10}$/.test(symbol)) return res.status(400).json({ error: 'Ticker must be 1 to 10 letters or numbers' });
    const pair = (await chain.launchPairs()).find((t) => t.mint === b.pairMint);
    if (!pair) return res.status(400).json({ error: 'Pick a pair token' });
    const devBuy = Number(b.devBuySol || 0);
    if (!Number.isFinite(devBuy) || devBuy < 0 || (devBuy > 0 && devBuy < 0.01) || devBuy > MAX_DEV_BUY) return res.status(400).json({ error: `First buy must be between 0.01 and ${MAX_DEV_BUY} SOL, or none` });
    const m = /^data:(image\/(png|jpeg|gif|webp));base64,(.+)$/.exec(b.image || '');
    if (!m) return res.status(400).json({ error: 'Add an image (PNG, JPG, GIF or WebP)' });
    if (Buffer.from(m[3], 'base64').length > 4 * 1024 * 1024) return res.status(400).json({ error: 'Image must be 4 MB or smaller' });

    const isSol = pair.mint === chain.SOL;
    const decimals = pair.decimals || (await chain.mintDecimals(pair.mint));
    const program = String(await chain.mintProgram(pair.mint));
    // The first buy is paid in the pair token. If the wallet doesn't hold enough, the same
    // approval first swaps the SOL amount into it through Jupiter.
    let devBuyB = null, needSwap = false;
    if (devBuy > 0) {
      if (isSol) devBuyB = String(Math.round(devBuy * 1e9));
      else {
        const lpu = await chain.lamportsPerUnit(pair.mint, decimals);
        if (!(lpu > 0)) return res.status(400).json({ error: 'Could not price the pair token for the first buy' });
        const need = BigInt(Math.floor((devBuy * 1e9) / lpu));
        const have = await chain.tokenBalance(b.user, pair.mint, program).catch(() => 0n);
        if (BigInt(have) >= need) devBuyB = String(need); else needSwap = true;
      }
    }
    // The coin's address is chosen now so its website can be locked to its own page here.
    const mintKp = Keypair.generate();
    const base = (cfg.PUBLIC_URL || `${cfg.DRY_RUN ? 'http' : 'https'}://${req.get('host')}`).replace(/\/$/, '');
    const website = `${base}/coin/${mintKp.publicKey.toBase58()}`;
    const id = require('crypto').randomBytes(9).toString('base64url');
    let mime = m[1], ext = m[2] === 'jpeg' ? 'jpg' : m[2], b64 = m[3];
    try { b64 = (await shrinkImage(Buffer.from(m[3], 'base64'))).toString('base64'); mime = 'image/webp'; ext = 'webp'; }
    catch (err) { console.warn('[prepare] could not shrink image:', err.message); }
    const imageUrl = `${base}/m/${id}.${ext}`, uri = `${base}/m/${id}.json`;
    const twitter = url(b.twitter), telegram = url(b.telegram);
    const meta = { name, symbol, description: clean(b.description, 1000), image: imageUrl, ...(twitter ? { twitter } : {}), ...(telegram ? { telegram } : {}), website };
    await db.q('insert into media(id,mime,image,meta) values($1,$2,$3,$4)', [id, mime, b64, JSON.stringify(meta)]);
    // Ready in memory before the coin exists, so the first rush of requests never waits on the database.
    mediaCache.set(id, Promise.resolve({ mime, meta: JSON.stringify(meta), buf: Buffer.from(b64, 'base64') }));

    let swapTx = null;
    if (needSwap) { // built last, so its blockhash is fresh when the wallet signs
      const sw = await chain.buildUserSwap(b.user, chain.SOL, pair.mint, Math.round(devBuy * 1e9));
      swapTx = sw.tx; devBuyB = String(sw.minOut);
    }
    const built = await chain.buildLaunch({ user: b.user, name, symbol, uri, quoteMint: pair.mint, devBuyB, buyAfterSwap: !!swapTx, mintSecret: mintKp.secretKey });
    await db.q(
      `insert into projects(mint,quote_mint,quote_program,quote_decimals,quote_symbol,quote_icon,pool,name,symbol,image,creator,uri,status)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'prepared')`,
      [built.mint, pair.mint, program, decimals, pair.symbol, pair.icon, built.pool, name, symbol, imageUrl, b.user, uri],
    );
    res.json({ mint: built.mint, txs: swapTx ? [swapTx, ...built.txs] : built.txs, swapsFirst: !!swapTx });
  } catch (e) {
    console.error('[prepare]', e.message);
    res.status(400).json({ error: e.message });
  }
});

// Step 2: the creator signed; send it. The coin is live, and funded, as soon as it lands.
app.post('/api/launch/submit', express.json({ limit: '64kb' }), async (req, res) => {
  try {
    const { mint, txs } = req.body || {};
    const [p] = await db.q("select * from projects where mint=$1 and status='prepared'", [mint]);
    if (!p) return res.status(404).json({ error: 'Launch not found or already sent' });
    if (!Array.isArray(txs) || txs.length < 1 || txs.length > 2) return res.status(400).json({ error: 'Expected the signed launch' });
    const sigs = await chain.submitSigned(txs, { user: p.creator, mint });
    await db.q("update projects set status='live', live_at=now() where id=$1", [p.id]);
    await engine.event(p, 'launch', { sig: sigs.at(-1), note: 'Launched on StonkFun' });
    await engine.fundNew(p).catch((e) => console.error('[fund new]', e.message));
    res.json({ ok: true, mint, sig: sigs.at(-1) });
  } catch (e) {
    console.error('[submit]', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ---------- Plug in: add a coin that already exists on StonkFun to the market maker ----------
const dayStart = () => new Date(Math.floor(Date.now() / 86400_000) * 86400_000);
const adoptIp = new Map(); // ip -> { day, n }
let adoptLock = Promise.resolve();
async function adoptStatus() {
  const [d] = await db.q('select count(*)::int as n from projects where adopted=true and live_at >= $1', [dayStart().toISOString()]);
  const [t] = await db.q("select count(*)::int as n from projects where adopted=true and status='live' and hidden=false");
  const left = Math.max(0, Math.min(cfg.ADOPT_PER_DAY - d.n, cfg.ADOPT_MAX_LIVE - t.n));
  return { enabled: cfg.ADOPT_ENABLED, perDay: cfg.ADOPT_PER_DAY, usedToday: d.n, left: cfg.ADOPT_ENABLED ? left : 0, live: t.n, maxLive: cfg.ADOPT_MAX_LIVE, minRaisedSol: cfg.ADOPT_MIN_RAISED_SOL, maxTaxBps: cfg.ADOPT_MAX_TAX_BPS, resetsAt: dayStart().getTime() + 86400_000 };
}
function adoptProblem(c) {
  if (!c.graduated && c.status !== 0) return 'This coin is moving from its curve to a Raydium pool. Try again in a few minutes.';
  if (!c.graduated && c.raisedSol != null && c.raisedSol < cfg.ADOPT_MIN_RAISED_SOL) return `This coin has raised ${c.raisedSol.toFixed(2)} SOL so far. It needs at least ${cfg.ADOPT_MIN_RAISED_SOL} SOL on its curve before it can be plugged in.`;
  return null;
}
app.get('/api/adopt/status', async (_req, res) => { try { res.json(await adoptStatus()); } catch (e) { res.status(500).json({ error: 'unavailable' }); } });
app.get('/api/adopt/check', async (req, res) => {
  try {
    if (limited('chk:' + req.ip, 40)) return res.status(429).json({ error: 'Too many checks from here. Try again later.' });
    const mint = String(req.query.mint || '').trim();
    const [have] = await db.q("select mint, symbol, adopted from projects where mint=$1 and status='live'", [mint]);
    if (have) return res.json({ already: true, mint, symbol: have.symbol });
    const c = await chain.findStonkCoin(mint);
    res.json({ ...c, problem: adoptProblem(c), status: undefined });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/adopt', express.json({ limit: '4kb' }), (req, res) => {
  const run = async () => {
    try {
      if (!cfg.ADOPT_ENABLED) return res.status(403).json({ error: 'Plugging in is switched off right now' });
      const mint = String((req.body || {}).mint || '').trim();
      const [have] = await db.q("select mint from projects where mint=$1 and status='live'", [mint]);
      if (have) return res.json({ ok: true, already: true, mint });
      const today = dayStart().getTime(), mine = adoptIp.get(req.ip);
      if (mine && mine.day === today && mine.n >= cfg.ADOPT_PER_IP_DAY) return res.status(429).json({ error: `You can plug in ${cfg.ADOPT_PER_IP_DAY} coin${cfg.ADOPT_PER_IP_DAY === 1 ? '' : 's'} a day. Try again tomorrow.` });
      const st = await adoptStatus();
      if (st.usedToday >= st.perDay) return res.status(429).json({ error: `Today's ${st.perDay} slots are taken. New slots open at midnight UTC.` });
      if (st.live >= st.maxLive) return res.status(429).json({ error: 'The market maker is at its limit for plugged-in coins. Try again later.' });
      const c = await chain.findStonkCoin(mint);
      const problem = adoptProblem(c);
      if (problem) return res.status(400).json({ error: problem });
      await db.q("delete from projects where mint=$1 and status='prepared'", [mint]);
      await db.q(
        `insert into projects(mint,quote_mint,quote_program,quote_decimals,quote_symbol,quote_icon,pool,name,symbol,image,creator,uri,status,graduated,adopted,live_at,tax_bps)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'live',$13,true,now(),$14)`,
        [mint, c.quote.mint, c.quote.program, c.quote.decimals, c.quote.symbol, c.quote.icon, c.pool, c.name, c.symbol, c.image, c.creator, c.uri, c.graduated, c.taxBps || 0],
      );
      const [p] = await db.q('select * from projects where mint=$1', [mint]);
      adoptIp.set(req.ip, { day: today, n: mine && mine.day === today ? mine.n + 1 : 1 });
      await engine.event(p, 'launch', { note: 'Plugged in from StonkFun' });
      await engine.fundNew(p).catch((e) => console.error('[fund adopted]', e.message));
      console.log('[adopt]', c.symbol, mint, 'pair', c.quote.symbol, c.graduated ? 'graduated' : 'on curve');
      res.json({ ok: true, mint });
    } catch (e) { console.error('[adopt]', e.message); res.status(400).json({ error: e.message }); }
  };
  adoptLock = adoptLock.then(run, run); // one at a time, so the daily limit can't be raced past
});

const balCache = new Map();
app.get('/api/balance/:addr', async (req, res) => {
  if (!isKey(req.params.addr) && !cfg.DRY_RUN) return res.status(400).json({ error: 'bad address' });
  const hit = balCache.get(req.params.addr);
  if (hit && Date.now() - hit.at < 10_000) return res.json({ sol: hit.sol });
  try {
    const sol = (await chain.solBalance(req.params.addr)) / 1e9;
    balCache.set(req.params.addr, { at: Date.now(), sol });
    res.json({ sol });
  } catch { res.json({ sol: null }); }
});

// SOL price in USD, for market caps in dollars.
let solUsd = { at: 0, usd: null };
async function getSolUsd() {
  if (cfg.DRY_RUN) return 150;
  if (Date.now() - solUsd.at < 60_000 && solUsd.usd) return solUsd.usd;
  try {
    const r = await fetch('https://lite-api.jup.ag/price/v3?ids=' + chain.SOL);
    const j = await r.json();
    const usd = Number(j[chain.SOL]?.usdPrice);
    if (usd > 0) solUsd = { at: Date.now(), usd };
  } catch {}
  return solUsd.usd;
}
app.get('/api/solusd', async (_req, res) => res.json({ usd: await getSolUsd() }));

// Links from a coin's metadata JSON, cached.
const metaCache = new Map();
async function coinMeta(p) {
  if (!p.uri) return {};
  const hit = metaCache.get(p.uri);
  if (hit) return hit;
  let m = {};
  try {
    const self = /\/m\/([\w-]+)\.json$/.exec(p.uri);
    if (self) { const [r] = await db.q('select meta from media where id=$1', [self[1]]); if (r) m = JSON.parse(r.meta); }
  } catch {}
  const pick = { description: m.description || '', twitter: m.twitter || '', website: m.website || '', telegram: m.telegram || '' };
  metaCache.set(p.uri, pick);
  return pick;
}

const MM = "('support','trim','pulse','step','return')";
const volumes = async () => new Map((await db.q(`select project_id, coalesce(sum(lamports),0)::text as v, count(*)::int as n from events where kind in ${MM} group by project_id`)).map((v) => [v.project_id, v]));

// The treasury: its address, balance, and what is not yet handed out to a coin.
let treCache = { at: 0, v: null };
async function treasuryView() {
  if (treCache.v && Date.now() - treCache.at < 8000) return treCache.v;
  const address = await engine.treasuryAddress();
  let balance = null, free = null;
  if (address) { try { balance = String(await chain.solBalance(address)); free = String(await engine.freeLamports()); } catch {} }
  treCache = { at: Date.now(), v: { address, balance, free } };
  return treCache.v;
}

app.get('/api/coins', async (_req, res) => {
  const rows = await db.q(`select ${PUBLIC_COLS} from projects where status='live' and hidden=false order by live_at desc limit 200`);
  const vm = await volumes();
  res.json(await Promise.all(rows.map(async (c) => ({ ...c, mm_volume: vm.get(c.id)?.v || '0', ticks: await engine.getTicks(c.id, 240) }))));
});

app.get('/api/coin/:mint', async (req, res) => {
  const [p] = await db.q(`select ${PUBLIC_COLS} from projects where mint=$1 and hidden=false order by (status='live') desc, id desc limit 1`, [req.params.mint]);
  if (!p) return res.status(404).json({ error: 'not found' });
  // The market maker's own activity, plus the latest market trades, newest first.
  const own = await db.q("select kind, lamports::text, tokens::text, price, sig, note, at from events where project_id=$1 and kind not in ('buy','sell') order by id desc limit 300", [p.id]);
  const mkt = await db.q("select kind, lamports::text, tokens::text, price, sig, note, at from events where project_id=$1 and kind in ('buy','sell') order by id desc limit 60", [p.id]);
  const events = [...own, ...mkt].sort((a, b) => new Date(b.at) - new Date(a.at));
  const v = (await volumes()).get(p.id);
  res.json({
    ...p, events, ticks: await engine.getTicks(p.id), meta: await coinMeta(p), sol_usd: await getSolUsd(),
    mm_volume: v?.v || '0', mm_trades: v?.n || 0, treasury: (await treasuryView()).address,
    next_fund_at: engine.nextFundAt(), fund_every: cfg.FUND_EVERY_MS,
  });
});

// Platform totals across every coin, for the home dashboard.
app.get('/api/overview', async (_req, res) => {
  const [t] = await db.q("select count(*)::int as coins, coalesce(sum(funded),0)::text as funded, coalesce(sum(bucket),0)::text as ready from projects where status='live' and hidden=false");
  const [v] = await db.q(`select coalesce(sum(e.lamports),0)::text as v, count(*)::int as n from events e where e.kind in ${MM}`);
  const events = await db.q(
    `select e.kind, e.lamports::text, e.tokens::text, e.price, e.sig, e.note, e.at, p.mint, p.symbol
     from events e join projects p on p.id=e.project_id where e.kind not in ('buy','sell') and p.hidden=false order by e.id desc limit 400`,
  );
  res.json({ ...t, mm_volume: v.v, mm_trades: v.n, treasury: await treasuryView(), next_fund_at: engine.nextFundAt(), fund_every: cfg.FUND_EVERY_MS, sol_usd: await getSolUsd(), events });
});

// The main token for the home chart: price, 24h change and market cap from DexScreener,
// 5-minute candles from GeckoTerminal, with the newest price folded into the last candle.
const main = { at: 0, info: null, cAt: 0, candles: [] };
const BUCKET = 300_000;
function foldPrice(price) {
  if (!(price > 0)) return;
  const t = Math.floor(Date.now() / BUCKET) * BUCKET, last = main.candles.at(-1);
  if (last && last[0] === t) { last[2] = Math.max(last[2], price); last[3] = Math.min(last[3], price); last[4] = price; }
  else main.candles.push([t, last ? last[4] : price, Math.max(price, last ? last[4] : price), Math.min(price, last ? last[4] : price), price]);
  if (main.candles.length > 400) main.candles.shift();
}
// When the main token is a coin launched here, its own price samples can draw the chart and fill
// in its details, so the home page never waits on an outside chart service.
let own = { at: 0, v: null };
async function ownMain() {
  if (Date.now() - own.at < 20_000) return own.v;
  own.at = Date.now();
  try {
    const [p] = await db.q("select id, name, symbol, image, quote_symbol from projects where mint=$1 and status='live'", [cfg.MAIN_MINT]);
    if (!p) return (own.v = null);
    const usd = await getSolUsd(), ticks = await engine.getTicks(p.id, 12000), out = [];
    for (const [at, price] of ticks) {
      const t = Math.floor(at / BUCKET) * BUCKET, v = price * usd, l = out.at(-1);
      if (l && l[0] === t) { l[2] = Math.max(l[2], v); l[3] = Math.min(l[3], v); l[4] = v; } else out.push([t, l ? l[4] : v, v, v, v]);
    }
    const last = out.at(-1), dayAgo = out.find((c) => c[0] >= Date.now() - 86400_000);
    own.v = { candles: out, info: last ? { symbol: p.symbol, name: p.name, image: p.image, price: last[4], change: dayAgo ? { h24: (last[4] / dayAgo[1] - 1) * 100 } : {}, mcap: last[4] * 1e9, pair: p.quote_symbol } : null };
  } catch (e) { console.error('[main] own', e.message); }
  return own.v;
}
async function mainToken() {
  if (!cfg.MAIN_MINT) return null;
  const now = Date.now();
  if (cfg.DRY_RUN) {
    if (!main.candles.length) { let p = 0.00004; for (let i = 150; i > 0; i--) { const o = p; p *= 1 + (Math.random() - 0.47) * 0.03; main.candles.push([Math.floor(now / BUCKET) * BUCKET - i * BUCKET, o, Math.max(o, p) * 1.004, Math.min(o, p) * 0.996, p]); } }
    foldPrice(main.candles.at(-1)[4] * (1 + (Math.random() - 0.5) * 0.006));
    return { mint: cfg.MAIN_MINT, symbol: 'MARKET', name: 'Marketware', image: '/logo.png', price: main.candles.at(-1)[4], change: { h1: 1.4, h24: 19.1 }, mcap: main.candles.at(-1)[4] * 1e9, pair: 'STONK', candles: main.candles };
  }
  if (now - main.at > 15_000) {
    main.at = now;
    try {
      const j = await (await fetch('https://api.dexscreener.com/latest/dex/tokens/' + cfg.MAIN_MINT, { signal: AbortSignal.timeout(8000) })).json();
      const pr = (j.pairs || []).filter((x) => x.chainId === 'solana' && x.baseToken?.address === cfg.MAIN_MINT).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
      if (pr) {
        main.info = { symbol: pr.baseToken.symbol, name: pr.baseToken.name, image: pr.info?.imageUrl || null, price: Number(pr.priceUsd), change: pr.priceChange || {}, mcap: pr.marketCap || pr.fdv || null, pair: pr.quoteToken?.symbol || null, pool: pr.pairAddress };
        if (main.candles.length) foldPrice(main.info.price);
      }
    } catch (e) { console.error('[main] price', e.message); }
  }
  if (main.info && main.info.pool && now - main.cAt > 5 * 60_000) {
    main.cAt = now;
    try {
      const j = await (await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${main.info.pool}/ohlcv/minute?aggregate=5&limit=200`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) })).json();
      const list = j?.data?.attributes?.ohlcv_list;
      if (Array.isArray(list) && list.length) {
        main.candles = list.map((c) => [c[0] * 1000, +c[1], +c[2], +c[3], +c[4]]).filter((c) => c[4] > 0).sort((a, b) => a[0] - b[0]);
        foldPrice(main.info.price);
      }
    } catch (e) { console.error('[main] candles', e.message); }
    if (!main.candles.length) foldPrice(main.info.price); // no history: build the chart from live prices
  }
  const mine = await ownMain();
  if (mine && mine.info) { // launched here: our own samples are the chart; outside data only adds the 24h figures
    const o = main.info || {};
    return { mint: cfg.MAIN_MINT, ...mine.info, image: mine.info.image || o.image || null, change: o.change && o.change.h24 != null ? o.change : mine.info.change, mcap: o.mcap || mine.info.mcap, candles: main.candles.length > mine.candles.length ? main.candles : mine.candles, own: true };
  }
  if (!main.info) return null;
  const { pool, ...pub } = main.info;
  return { mint: cfg.MAIN_MINT, ...pub, candles: main.candles };
}
app.get('/api/main', async (_req, res) => { try { res.json(await mainToken()); } catch { res.json(null); } });

// Everything the terminal page shows: desk totals, hourly volume, funding rounds, a row per coin and the tape.
app.get('/api/terminal', async (_req, res) => {
  try {
    const coins = await db.q(`select ${PUBLIC_COLS} from projects where status='live' and hidden=false order by live_at`);
    const agg = await db.q("select project_id, kind, coalesce(sum(lamports),0)::text as v, count(*)::int as n, max(at) as last from events where kind in ('support','trim','pulse','step','return','fund') group by project_id, kind");
    const day = await db.q(`select kind, lamports::text, at from events where kind in ${MM} and at > now() - interval '24 hours' order by id desc limit 8000`);
    const funds = await db.q("select e.lamports::text, e.at from events e where e.kind='fund' order by e.id desc limit 400");
    const tape = await db.q(`select e.kind, e.lamports::text, e.tokens::text, e.price, e.sig, e.at, p.mint, p.symbol from events e join projects p on p.id=e.project_id
      where e.kind in ('support','trim','pulse','step','return','fund') and p.hidden=false order by e.id desc limit 80`);
    const now = Date.now(), H = 3600_000, hours = Array.from({ length: 24 }, (_, i) => ({ t: Math.floor(now / H) * H - (23 - i) * H, buy: 0, sell: 0, n: 0 }));
    let v1 = 0, n1 = 0, v24 = 0;
    for (const e of day) {
      const t = new Date(e.at).getTime(), l = Number(e.lamports || 0), h = hours.find((x) => t >= x.t && t < x.t + H);
      if (h) { h[e.kind === 'trim' || e.kind === 'return' ? 'sell' : 'buy'] += l; h.n++; }
      v24 += l; if (now - t < H) { v1 += l; n1++; }
    }
    const rounds = [];
    for (const f of funds) { const t = new Date(f.at).getTime(), r = rounds.at(-1); if (r && Math.abs(r.at - t) < 20_000) { r.total += Number(f.lamports); r.coins++; } else rounds.push({ at: t, total: Number(f.lamports), coins: 1 }); }
    const by = (id, kind) => agg.find((a) => a.project_id === id && a.kind === kind) || { v: '0', n: 0, last: null };
    let heldValue = 0;
    const rows = await Promise.all(coins.map(async (c) => {
      const [tick] = (await engine.getTicks(c.id, 1)).slice(-1); const price = tick ? tick[1] : 0;
      const sup = by(c.id, 'support'), trim = by(c.id, 'trim'), pul = by(c.id, 'pulse'), stp = by(c.id, 'step'), ret = by(c.id, 'return');
      const held = (Number(c.held) / 1e6) * price * 1e9; heldValue += held;
      const last = [sup.last, trim.last, pul.last, stp.last, ret.last].filter(Boolean).map((d) => new Date(d).getTime()).sort((a, b) => b - a)[0] || null;
      return { mint: c.mint, symbol: c.symbol, pair: c.quote_symbol, graduated: c.graduated, price, funded: c.funded, bucket: c.bucket, held: Math.round(held),
        bought: String(Number(sup.v) + Number(pul.v) + Number(stp.v)), sold: String(Number(trim.v) + Number(ret.v)), supports: sup.n, trims: trim.n, pulses: pul.n, steps: stp.n, returns: ret.n, last, pnl: Math.round(Number(c.bucket) + held - Number(c.funded)) };
    }));
    const tot = (k) => agg.filter((a) => a.kind === k).reduce((a, x) => [a[0] + Number(x.v), a[1] + x.n], [0, 0]);
    const [sv, sn] = tot('support'), [tv, tn] = tot('trim'), [pv, pn] = tot('pulse'), [gv, gn] = tot('step'), [rv, rn] = tot('return'), [fv] = tot('fund');
    res.json({
      at: now, treasury: await treasuryView(), sol_usd: await getSolUsd(), coins: rows, hours, rounds: rounds.slice(0, 14), tape,
      totals: { coins: coins.length, funded: fv, ready: rows.reduce((a, r) => a + Number(r.bucket), 0), held: Math.round(heldValue), bought: sv + pv + gv, sold: tv + rv, volume: sv + pv + tv + gv + rv,
        supports: sn, trims: tn, pulses: pn, steps: gn, returns: rn, trades: sn + tn + pn + gn + rn, vol1h: v1, trades1h: n1, vol24h: v24, trades24h: day.length, pnl: rows.reduce((a, r) => a + r.pnl, 0) },
      next_fund_at: engine.nextFundAt(), fund_every: cfg.FUND_EVERY_MS, uptime: Math.floor(process.uptime()), dryRun: cfg.DRY_RUN,
      rules: { dip: cfg.DIP_PCT, rip: cfg.RIP_PCT, support: cfg.SUPPORT_FRACTION, trim: cfg.TRIM_FRACTION, pulse: cfg.PULSE_FRACTION, pulseEvery: cfg.PULSE_EVERY_MS, grid: cfg.GRID_PCT, gridSize: cfg.GRID_FRACTION, cooldown: cfg.COOLDOWN_MS, tick: cfg.BEAT_TICK_MS },
    });
  } catch (e) { console.error('[terminal]', e.message); res.status(500).json({ error: 'terminal data unavailable' }); }
});

// Read-only pre-launch check: StonkFun's on-chain fee settings for a pair, and what the treasury can fund.
app.get('/api/preflight', async (req, res) => {
  try {
    const quote = String(req.query.quote || 'So11111111111111111111111111111111111111112');
    const out = { dryRun: cfg.DRY_RUN, rpc: /helius/i.test(cfg.RPC_URL) ? 'helius' : /mainnet-beta\.solana\.com/.test(cfg.RPC_URL) ? 'public' : 'custom', quote };
    out.fees = chain.launchFees ? await chain.launchFees(quote) : null;
    out.treasury = await engine.treasuryAddress();
    res.json(out);
  } catch (e) { console.error('[preflight]', e.message); res.status(500).json({ error: e.message }); }
});

app.get('/api/poolfees/:mint', async (req, res) => {
  try { const [p] = await db.q('select mint, quote_mint, creator from projects where mint=$1', [req.params.mint]); if (!p || !chain.poolFees) return res.status(404).json({ error: 'unknown coin' }); res.json({ siteCreator: p.creator, ...(await chain.poolFees(p.mint, p.quote_mint)) }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/tx/:sig', async (req, res) => {
  try { if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(req.params.sig) || !chain.txLogs) return res.status(400).json({ error: 'bad signature' }); res.json(await chain.txLogs(req.params.sig)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/stats', async (_req, res) => {
  const [s] = await db.q("select count(*)::int as coins from projects where status='live' and hidden=false");
  res.json({ ...s, version: require('../package.json').version, uptime: Math.floor(process.uptime()), dryRun: cfg.DRY_RUN, site: cfg.SITE_NAME, x: cfg.X_URL || null, main: cfg.MAIN_MINT || null, treasury: await engine.treasuryAddress() });
});

app.get(['/how', '/how.html'], (_req, res) => res.redirect(301, '/docs'));
app.get('/docs/:section', (_req, res) => res.set('Cache-Control', 'no-cache, must-revalidate').sendFile(path.join(pub, 'docs.html')));
app.get('/coin/:mint', (_req, res) => res.set('Cache-Control', 'no-cache, must-revalidate').sendFile(path.join(pub, 'coin.html')));

(async () => {
  await db.init();
  app.listen(cfg.PORT, () => console.log(`${cfg.SITE_NAME} on :${cfg.PORT}`));
  if (process.env.NO_ENGINE !== '1') engine.start();
})();
