const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { PublicKey, Keypair } = require('@solana/web3.js');
const cfg = require('./config');
const db = require('./db');
const vault = require('./vault');
const agenc = require('./agenc');
const worker = require('./worker');
const { shrinkImage } = require('./image');
// The Solana side is only loaded for real: the demo runs with no chain at all.
const pump = cfg.DRY_RUN ? null : require('./pump');
const chain = cfg.DRY_RUN ? null : require('./chain');
const SOL = 'So11111111111111111111111111111111111111112';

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


const isKey = (s) => { try { return new PublicKey(s).toBase58() === s; } catch { return false; } };
const hits = new Map();
function limited(ip, max = 12) {
  const now = Date.now();
  const h = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  h.push(now);
  hits.set(ip, h);
  return h.length > max;
}



const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
const url = (v) => { try { v = String(v || '').trim(); if (!v) return null; const u = new URL(/^https?:\/\//i.test(v) ? v : 'https://' + v); return u.protocol === 'https:' ? u.href.slice(0, 200) : null; } catch { return null; } };
const baseUrl = (req) => (cfg.PUBLIC_URL || `${cfg.DRY_RUN ? 'http' : 'https'}://${req.get('host')}`).replace(/\/$/, '');

// What an agent can be set up to do. The role is Agentware's own label; on AgenC every agent
// registers with the COMPUTE capability, the one the protocol documents.
const ROLES = {
  coder: 'Coder', researcher: 'Researcher', writer: 'Writer', analyst: 'Analyst', reviewer: 'Reviewer', operator: 'Operator',
};

// ---------- Launch: step 1, build the transaction the creator signs ----------
app.post('/api/launch/prepare', express.json({ limit: '6mb' }), async (req, res) => {
  try {
    if (limited(req.ip)) return res.status(429).json({ error: 'Too many launches from here. Try again in an hour.' });
    const b = req.body || {};
    if (!cfg.DRY_RUN && !isKey(b.user)) return res.status(400).json({ error: 'Connect a wallet first' });
    const name = clean(b.name, 32), symbol = clean(b.symbol, 10).replace(/^\$/, '').toUpperCase();
    if (!name || !symbol) return res.status(400).json({ error: 'Give the coin a name and a ticker' });
    if (!/^[A-Z0-9]{1,10}$/.test(symbol)) return res.status(400).json({ error: 'Ticker: letters and numbers only' });
    const m = /^data:(image\/(png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ''));
    if (!m) return res.status(400).json({ error: 'Add a picture' });
    const role = ROLES[b.role] ? b.role : 'coder', brief = clean(b.brief, 600);
    if (brief.length < 12) return res.status(400).json({ error: 'Write a short brief for the agent: what should it do?' });
    const firstBuy = Number(b.firstBuySol || 0);
    if (!Number.isFinite(firstBuy) || firstBuy < 0 || (firstBuy > 0 && firstBuy < 0.01) || firstBuy > cfg.MAX_FIRST_BUY_SOL) return res.status(400).json({ error: `First buy must be between 0.01 and ${cfg.MAX_FIRST_BUY_SOL} SOL, or none` });

    // The coin's address is chosen now, so the website in its metadata can be locked to the coin's own agent page here.
    const mintKp = Keypair.generate(), agentKp = Keypair.generate(), agentId = crypto.randomBytes(32).toString('hex');
    const base = baseUrl(req), mint = mintKp.publicKey.toBase58(), website = `${base}/coin/${mint}`;
    const id = crypto.randomBytes(9).toString('base64url');
    let mime = m[1], ext = m[2] === 'jpeg' ? 'jpg' : m[2], b64 = m[3];
    try { b64 = (await shrinkImage(Buffer.from(m[3], 'base64'))).toString('base64'); mime = 'image/webp'; ext = 'webp'; }
    catch (err) { console.warn('[prepare] could not shrink image:', err.message); }
    const imageUrl = `${base}/m/${id}.${ext}`, uri = `${base}/m/${id}.json`;
    const twitter = url(b.twitter), description = clean(b.description, 1000);
    const meta = { name, symbol, description, image: imageUrl, ...(twitter ? { twitter } : {}), website };
    await db.q('insert into media(id,mime,image,meta) values($1,$2,$3,$4)', [id, mime, b64, JSON.stringify(meta)]);
    mediaCache.set(id, Promise.resolve({ mime, meta: JSON.stringify(meta), buf: Buffer.from(b64, 'base64') }));

    let txs = [], pool = null, swapsFirst = false;
    if (cfg.DRY_RUN) { txs = ['demo']; pool = Keypair.generate().publicKey.toBase58(); }
    else {
      let swapTx = null, buyAgenc = 0n;
      if (firstBuy > 0) {
        // The first buy is paid in AgenC. If the wallet does not hold enough, a swap from SOL goes first.
        const sw = await chain.buildUserSwap(b.user, SOL, cfg.AGENC_MINT, Math.round(firstBuy * 1e9));
        const have = await pump.agencBalance(b.user);
        buyAgenc = BigInt(sw.minOut);
        if (have < buyAgenc) { swapTx = sw.tx; swapsFirst = true; }
      }
      const built = await pump.buildLaunch({ user: b.user, name, symbol, uri, mintSecret: mintKp.secretKey, agentPub: agentKp.publicKey.toBase58(), firstBuyAgenc: buyAgenc });
      pool = built.pool; txs = swapTx ? [swapTx, ...built.txs] : built.txs;
    }
    await db.q(
      `insert into projects(mint,quote_mint,quote_program,quote_decimals,quote_symbol,pool,name,symbol,image,creator,uri,status,venue,description,agent_pub,agent_key,agent_id,agent_status,agent_role,agent_brief)
       values($1,$2,$3,6,'AgenC',$4,$5,$6,$7,$8,$9,'prepared','pump',$10,$11,$12,$13,'pending',$14,$15)`,
      [mint, cfg.AGENC_MINT, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', pool, name, symbol, imageUrl, b.user || 'demo', uri, description, agentKp.publicKey.toBase58(), vault.seal(agentKp.secretKey), agentId, role, brief],
    );
    res.json({ mint, txs, swapsFirst, agent: agentKp.publicKey.toBase58() });
  } catch (e) {
    console.error('[prepare]', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ---------- Launch: step 2, send what the creator signed, then register the agent ----------
app.post('/api/launch/submit', express.json({ limit: '64kb' }), async (req, res) => {
  try {
    const { mint, txs } = req.body || {};
    const [p] = await db.q("select * from projects where mint=$1 and status='prepared'", [mint]);
    if (!p) return res.status(404).json({ error: 'Launch not found or already sent' });
    if (!Array.isArray(txs) || txs.length < 1 || txs.length > 3) return res.status(400).json({ error: 'Expected the signed launch' });
    let sigs = [], warning = null;
    if (cfg.DRY_RUN) sigs = ['demo' + crypto.randomBytes(20).toString('hex')];
    else {
      try { sigs = await chain.submitSigned(txs, { user: p.creator, mint }); }
      catch (e) {
        // A later step can fail after the coin itself was created. If the coin exists, the launch happened.
        const exists = await pump.conn.getAccountInfo(new PublicKey(mint)).catch(() => null);
        if (!exists) throw e;
        console.error('[submit] coin created, a later step failed:', e.message);
        warning = 'Your coin is live, but the first buy did not go through. You can buy it on Pump.fun.';
      }
    }
    await db.q("update projects set status='live', live_at=now(), launch_sig=$2 where id=$1", [p.id, sigs.at(-1) || null]);
    console.log('[launch]', p.symbol, mint);
    registerSoon(p.id, 1500);
    res.json({ ok: true, mint, sig: sigs.at(-1) || null, warning });
  } catch (e) {
    console.error('[submit]', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ---------- The agent that ships with every coin ----------
const registering = new Set();
function registerSoon(id, ms) { setTimeout(() => registerAgent(id).catch((e) => console.error('[agent]', e.message)), ms); }
async function registerAgent(id) {
  if (registering.has(id)) return;
  registering.add(id);
  try {
    const [p] = await db.q("select * from projects where id=$1 and status='live' and venue='pump'", [id]);
    if (!p || p.agent_status === 'registered' || !p.agent_key) return;
    const base = (cfg.PUBLIC_URL || 'https://tryagentware.app').replace(/\/$/, '');
    try {
      let r;
      if (cfg.DRY_RUN) { await new Promise((ok) => setTimeout(ok, 2500)); r = { pda: Keypair.generate().publicKey.toBase58(), sig: 'demo' + crypto.randomBytes(20).toString('hex') }; }
      else r = await agenc.registerAgent(pump.conn, vault.open(p.agent_key), { agentIdHex: p.agent_id, capabilities: BigInt(p.agent_caps || 1), endpoint: `${base}/coin/${p.mint}`, metadataUri: `${base}/api/agent/${p.mint}.json` });
      await db.q("update projects set agent_status='registered', agent_pda=$2, agent_sig=coalesce($3, agent_sig), agent_error=null where id=$1", [p.id, r.pda, r.sig]);
      console.log('[agent] registered', p.symbol, r.pda, r.sig || '(already on chain)');
      worker.kick();
    } catch (e) {
      const tries = (p.agent_tries || 0) + 1;
      await db.q("update projects set agent_tries=$2, agent_error=$3, agent_status=$4 where id=$1", [p.id, tries, String(e.message).slice(0, 300), tries >= 12 ? 'failed' : 'pending']);
      console.error('[agent] register', p.symbol, `try ${tries}:`, e.message);
    }
  } finally { registering.delete(id); }
}
// Anything still waiting (a restart mid-launch, a slow confirmation) is retried every minute.
async function sweepAgents() {
  try { for (const r of await db.q("select id from projects where status='live' and venue='pump' and agent_status='pending' order by id limit 5")) await registerAgent(r.id); }
  catch (e) { console.error('[agent sweep]', e.message); }
}
// What AgenC stores as the agent's metadata link.
app.get('/api/agent/:file', async (req, res) => {
  const mint = String(req.params.file).replace(/\.json$/, '');
  const [p] = await db.q("select mint, name, symbol, image, description, agent_role, agent_brief, agent_pub, agent_pda from projects where mint=$1 and venue='pump' and status='live'", [mint]);
  if (!p) return res.status(404).json({ error: 'unknown agent' });
  res.set('Access-Control-Allow-Origin', '*').json({ name: `${p.name} agent`, description: p.agent_brief, role: ROLES[p.agent_role] || p.agent_role, image: p.image, coin: { mint: p.mint, symbol: p.symbol, quote: cfg.AGENC_MINT, venue: 'pump.fun' }, authority: p.agent_pub, agent: p.agent_pda, deliveries: `${baseUrl(req)}/r/{sha256 of the delivery}`, home: `${baseUrl(req)}/coin/${p.mint}`, launchedWith: cfg.SITE_NAME });
});

// ---------- Coins ----------
const COLS = `id, mint, uri, pool, name, symbol, image, description, creator, status, created_at, live_at, launch_sig,
  agent_pub, agent_pda, agent_status, agent_role, agent_brief, agent_sig, agent_caps::text as agent_caps, agent_earned::text as agent_earned, agent_next_shift, case when agent_status='registered' then null else agent_error end as agent_error`;
const shape = (p) => ({ ...p, agent_role_label: ROLES[p.agent_role] || 'Agent', quote_symbol: 'AgenC', quote_mint: cfg.AGENC_MINT });
// Market data for a coin. Price and market cap come from the coin's own Pump.fun curve (AgenC per coin,
// turned into dollars with AgenC's live price), sampled every 20 s; the samples are the coin's chart.
// DexScreener adds 24h volume once it indexes the coin, and takes over after the curve completes.
const mk = new Map(), curveMk = new Map(), TICK = 60_000;
const demoMk = (mint) => { const s = mint.charCodeAt(0) + mint.charCodeAt(1); return { priceUsd: 0.000004 + (s % 40) / 1e7, mcap: 4000 + (s % 90) * 310, volume24h: (s % 50) * 120, change24h: (s % 60) - 22, liquidityUsd: 2000 + (s % 30) * 150, pairUrl: null, filled: (s % 70) / 100, quote: 'AgenC' }; };
async function dex(mint) {
  const hit = mk.get(mint);
  if (hit && Date.now() - hit.at < 20_000) return hit.v;
  let v = hit ? hit.v : null;
  try {
    const j = await (await fetch('https://api.dexscreener.com/latest/dex/tokens/' + mint, { signal: AbortSignal.timeout(7000) })).json();
    const pr = (j.pairs || []).filter((x) => x.chainId === 'solana' && x.baseToken?.address === mint).sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
    v = pr ? { priceUsd: Number(pr.priceUsd) || null, mcap: pr.marketCap || pr.fdv || null, volume24h: pr.volume?.h24 ?? null, change24h: pr.priceChange?.h24 ?? null, liquidityUsd: pr.liquidity?.usd ?? null, pairUrl: pr.url || null, quote: pr.quoteToken?.symbol || null } : null;
  } catch {}
  mk.set(mint, { at: Date.now(), v });
  if (mk.size > 400) mk.delete(mk.keys().next().value);
  return v;
}
async function market(mint) {
  if (cfg.DRY_RUN) return demoMk(mint);
  const d = await dex(mint).catch(() => null), c = curveMk.get(mint);
  if (!c || (c.complete && d && d.priceUsd)) return d;
  return { priceUsd: c.priceUsd, mcap: c.mcap, priceAgenc: c.price, volume24h: d ? d.volume24h : null, change24h: c.change24h, liquidityUsd: d ? d.liquidityUsd : null, pairUrl: d ? d.pairUrl : null, quote: 'AgenC', filled: c.filled };
}
// Sample every live coin's curve. One RPC call covers them all.
async function sampleCurves() {
  if (cfg.DRY_RUN) return;
  try {
    const rows = await db.q("select id, mint from projects where status='live' and venue='pump' and hidden=false order by live_at desc limit 90");
    if (!rows.length) return;
    const [cs, m] = await Promise.all([pump.curves(rows.map((r) => r.mint)), mainToken().catch(() => null)]);
    const agencUsd = m && m.price > 0 ? m.price : null, now = Date.now();
    for (const r of rows) {
      const c = cs[r.mint]; if (!c || c.complete || !agencUsd) continue;
      const priceUsd = c.price * agencUsd, prev = curveMk.get(r.mint) || {};
      let { dayAt = 0, dayPrice = null } = prev;
      if (now - dayAt > 5 * 60_000) { // the price 24 hours ago, or the first one recorded
        const [o] = await db.q('select price from ticks where project_id=$1 and at >= $2 order by at asc limit 1', [r.id, String(now - 86400_000)]).catch(() => []);
        dayAt = now; dayPrice = o ? Number(o.price) : priceUsd;
      }
      curveMk.set(r.mint, { ...c, priceUsd, mcap: priceUsd * c.supply, change24h: dayPrice > 0 ? (priceUsd / dayPrice - 1) * 100 : null, dayAt, dayPrice, at: now });
      db.q('insert into ticks(project_id, at, price) values($1,$2,$3)', [r.id, String(now), priceUsd]).catch(() => {});
    }
    for (const r of rows) { const c = cs[r.mint]; if (c && c.complete) curveMk.set(r.mint, { ...(curveMk.get(r.mint) || {}), complete: true }); }
  } catch (e) { console.error('[curves]', e.message); }
}
// One-minute candles for a coin, in dollars, built from the samples.
app.get('/api/coin/:mint/candles', async (req, res) => {
  try {
    const [p] = await db.q("select id, mint from projects where mint=$1 and status='live' and venue='pump'", [req.params.mint]);
    if (!p) return res.status(404).json({ error: 'Coin not found' });
    let ticks;
    if (cfg.DRY_RUN) { let v = demoMk(p.mint).priceUsd * 0.7; ticks = Array.from({ length: 900 }, (_, i) => { if (i % 7 === 0) v *= 1 + (Math.sin(i * 1.7 + p.mint.charCodeAt(2)) * 0.5 + 0.08) * 0.03; return [Date.now() - (900 - i) * 20_000, v]; }); }
    else ticks = (await db.q('select at::text, price from ticks where project_id=$1 and at >= $2 order by at asc limit 9000', [p.id, String(Date.now() - 86400_000)])).map((r) => [Number(r.at), Number(r.price)]);
    const out = [];
    for (const [t, price] of ticks) { const b = Math.floor(t / TICK) * TICK, l = out.at(-1);
      if (l && l[0] === b) { l[2] = Math.max(l[2], price); l[3] = Math.min(l[3], price); l[4] = price; } else out.push([b, l ? l[4] : price, Math.max(price, l ? l[4] : price), Math.min(price, l ? l[4] : price), price]); }
    res.json({ candles: out, market: await market(p.mint).catch(() => null) });
  } catch (e) { console.error('[candles]', e.message); res.status(500).json({ error: 'unavailable' }); }
});
app.get('/api/coins', async (_req, res) => {
  try {
    const rows = await db.q(`select ${COLS} from projects where status='live' and venue='pump' and hidden=false order by live_at desc limit 120`);
    const out = await Promise.all(rows.slice(0, 40).map(async (p) => ({ ...shape(p), market: await market(p.mint).catch(() => null) })));
    res.json(out.concat(rows.slice(40).map(shape)));
  } catch (e) { console.error('[coins]', e.message); res.status(500).json({ error: 'unavailable' }); }
});
app.get('/api/coin/:mint', async (req, res) => {
  try {
    const [p] = await db.q(`select ${COLS} from projects where mint=$1 and status='live' and venue='pump'`, [req.params.mint]);
    if (!p) return res.status(404).json({ error: 'Coin not found' });
    const [mkt, record] = await Promise.all([market(p.mint).catch(() => null), p.agent_status === 'registered' ? agenc.agentByAuthority(p.agent_pub).catch(() => null) : null]);
    let work = [];
    if (p.agent_pda) { try { work = (await agenc.activity(200)).filter((a) => a.agentPda === p.agent_pda).slice(0, 20); } catch {} }
    const shifts = (await db.q("select id, kind, status, title, body, steps, live_url, task, result_hash, earned::text as earned, error, started_at, ended_at from agent_shifts where mint=$1 order by id desc limit 20", [p.mint])).map(shiftOut);
    const [cnt] = await db.q("select count(*)::int as n from agent_shifts where mint=$1 and status in ('done','delivered','paid')", [p.mint]);
    res.json({ ...shape(p), market: mkt, record, work, shifts, shiftsDone: cnt.n, workers: { on: worker.status().on, reason: worker.status().reason, shiftMinutes: cfg.SHIFT_MINUTES, gapSeconds: cfg.SHIFT_GAP_SECONDS }, links: { pump: `https://pump.fun/coin/${p.mint}`, agenc: p.agent_pda ? `https://agenc.ag/agents/${p.agent_pda}` : null }, program: agenc.PROGRAM_ID });
  } catch (e) { console.error('[coin]', e.message); res.status(500).json({ error: 'unavailable' }); }
});

// ---------- Agents at work ----------
const shiftOut = (r) => { let steps = []; try { steps = JSON.parse(r.steps || '[]'); } catch {} return { ...r, steps }; };
// The newest work across every agent, for the home page.
app.get('/api/shifts', async (_req, res) => {
  try {
    const rows = await db.q(`select s.id, s.mint, s.kind, s.status, s.title, s.steps, s.started_at, s.ended_at, s.earned::text as earned, p.symbol, p.name, p.image, p.agent_role
      from agent_shifts s join projects p on p.mint = s.mint where p.status='live' and p.venue='pump' and p.hidden=false order by s.id desc limit 14`);
    res.json({ items: rows.map((r) => { const o = shiftOut(r); return { ...o, steps: o.steps.slice(-1), agent_role_label: ROLES[r.agent_role] || 'Agent' }; }), workers: { on: worker.status().on, reason: worker.status().reason, shiftMinutes: cfg.SHIFT_MINUTES } });
  } catch (e) { console.error('[shifts]', e.message); res.status(500).json({ error: 'unavailable' }); }
});
// What the worker is doing and why, with no secrets in it.
app.get('/api/worker', (_req, res) => res.json(worker.status()));
// A delivered AgenC job, addressed by the sha-256 that was put on-chain as its proof. Always plain text.
app.get('/r/:hash', async (req, res) => {
  if (!/^[0-9a-f]{64}$/.test(req.params.hash)) return res.status(404).type('text/plain').send('Not found');
  const [r] = await db.q('select body from agent_results where hash=$1', [req.params.hash]);
  if (!r) return res.status(404).type('text/plain').send('Not found');
  res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" }).send(r.body);
});

// ---------- AgenC live protocol data ----------
app.get('/api/agenc', async (_req, res) => {
  const [stats, activity, tasks] = await Promise.all([agenc.stats().catch(() => null), agenc.activity(40).catch(() => []), agenc.openTasks(12).catch(() => [])]);
  res.json({ stats, activity, tasks, program: agenc.PROGRAM_ID, api: cfg.AGENC_API, solUsd: await getSolUsd() });
});

const balCache = new Map();
app.get('/api/balance/:addr', async (req, res) => {
  if (cfg.DRY_RUN) return res.json({ sol: 4.2 });
  if (!isKey(req.params.addr)) return res.status(400).json({ error: 'bad address' });
  const hit = balCache.get(req.params.addr);
  if (hit && Date.now() - hit.at < 10_000) return res.json({ sol: hit.sol });
  try { const sol = (await pump.solBalance(req.params.addr)) / 1e9; balCache.set(req.params.addr, { at: Date.now(), sol }); res.json({ sol }); }
  catch { res.json({ sol: null }); }
});

// SOL price in USD, for market caps in dollars.
let solUsd = { at: 0, usd: null };
async function getSolUsd() {
  if (cfg.DRY_RUN) return 150;
  if (Date.now() - solUsd.at < 60_000 && solUsd.usd) return solUsd.usd;
  try {
    const r = await fetch('https://lite-api.jup.ag/price/v3?ids=' + SOL);
    const j = await r.json();
    const usd = Number(j[SOL]?.usdPrice);
    if (usd > 0) solUsd = { at: Date.now(), usd };
  } catch {}
  return solUsd.usd;
}
app.get('/api/solusd', async (_req, res) => res.json({ usd: await getSolUsd() }));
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
async function mainToken() {
  if (!cfg.MAIN_MINT) return null;
  const now = Date.now();
  if (cfg.DRY_RUN) {
    if (!main.candles.length) { let p = 0.00074; for (let i = 150; i > 0; i--) { const o = p; p *= 1 + (Math.random() - 0.47) * 0.03; main.candles.push([Math.floor(now / BUCKET) * BUCKET - i * BUCKET, o, Math.max(o, p) * 1.004, Math.min(o, p) * 0.996, p]); } }
    foldPrice(main.candles.at(-1)[4] * (1 + (Math.random() - 0.5) * 0.006));
    return { mint: cfg.MAIN_MINT, symbol: 'AgenC', name: 'AgenC', image: null, price: main.candles.at(-1)[4], change: { h1: 1.4, h24: 19.1 }, mcap: main.candles.at(-1)[4] * 1e9, pair: 'SOL', candles: main.candles };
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
  if (!main.info) return null;
  const { pool, ...pub } = main.info;
  return { mint: cfg.MAIN_MINT, ...pub, candles: main.candles };
}
app.get('/api/main', async (_req, res) => { try { res.json(await mainToken()); } catch { res.json(null); } });


// Read-only check of the launch path on the real chain: is AgenC accepted as a pair, and does a create dry-run pass?
app.get('/api/preflight', async (_req, res) => {
  try {
    if (cfg.DRY_RUN) return res.json({ dryRun: true });
    const out = { dryRun: false, rpc: /helius/i.test(cfg.RPC_URL) ? 'helius' : 'other', launch: await pump.preflight(isKey(_req.query.payer) ? _req.query.payer : undefined) };
    out.agentStake = (await agenc.minStake(pump.conn)).toString(); out.agentFund = cfg.AGENT_FUND_LAMPORTS;
    res.json(out);
  } catch (e) { console.error('[preflight]', e.message); res.status(500).json({ error: e.message }); }
});
app.get('/api/tx/:sig', async (req, res) => {
  try { if (cfg.DRY_RUN || !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(req.params.sig)) return res.status(400).json({ error: 'bad signature' }); res.json(await chain.txLogs(req.params.sig)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/stats', async (_req, res) => {
  const [c] = await db.q("select count(*)::int as n, count(*) filter (where agent_status='registered')::int as agents from projects where status='live' and venue='pump' and hidden=false");
  res.json({ coins: c.n, agents: c.agents, version: require('../package.json').version, uptime: Math.floor(process.uptime()), dryRun: cfg.DRY_RUN, site: cfg.SITE_NAME, x: cfg.X_URL || null, main: cfg.MAIN_MINT || null, agentFundSol: cfg.AGENT_FUND_LAMPORTS / 1e9, creatorFeePct: cfg.FEE_WALLET ? cfg.CREATOR_FEE_BPS / 100 : 0, feeWallet: cfg.FEE_WALLET || null, workers: { on: worker.status().on, reason: worker.status().reason, shiftMinutes: cfg.SHIFT_MINUTES }, maxFirstBuySol: cfg.MAX_FIRST_BUY_SOL, roles: ROLES });
});

// ---------- On-chain note ----------
// A tiny SOL transfer with a public memo, built here and signed in the sender's own wallet.
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
app.post('/api/memo/prepare', express.json({ limit: '8kb' }), async (req, res) => {
  try {
    const { SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction, ComputeBudgetProgram } = require('@solana/web3.js');
    const text = String((req.body || {}).text || '').trim();
    if (!text || Buffer.byteLength(text) > 400) return res.status(400).json({ error: 'Write a message of up to 400 characters.' });
    let from, to; try { from = new PublicKey(req.body.from); to = new PublicKey(req.body.to); } catch { return res.status(400).json({ error: 'That is not a valid Solana address.' }); }
    if (cfg.DRY_RUN) return res.json({ tx: 'demo', lamports: 1000 });
    const [bal, mine] = await Promise.all([pump.conn.getBalance(to), pump.conn.getBalance(from)]);
    const lamports = bal > 0 ? 1000 : 900_000; // an empty wallet needs enough to exist on-chain
    if (mine < lamports + 20_000) return res.status(400).json({ error: 'Not enough SOL in your wallet for this.' });
    const { blockhash } = await pump.conn.getLatestBlockhash('confirmed');
    const instructions = [ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 }),
      SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports }),
      new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM), keys: [{ pubkey: from, isSigner: true, isWritable: false }], data: Buffer.from(text, 'utf8') })];
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: from, recentBlockhash: blockhash, instructions }).compileToV0Message());
    const sim = await pump.conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true });
    if (sim.value.err) return res.status(400).json({ error: 'The network would not accept this. Nothing was sent.' });
    res.json({ tx: Buffer.from(tx.serialize()).toString('base64'), lamports });
  } catch (e) { console.error('[memo]', e.message); res.status(500).json({ error: 'Could not build that right now.' }); }
});
app.post('/api/memo/submit', express.json({ limit: '8kb' }), async (req, res) => {
  try {
    if (cfg.DRY_RUN) return res.json({ sig: 'demo' });
    const raw = Buffer.from(String((req.body || {}).tx || ''), 'base64');
    const sig = await pump.conn.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 5 });
    res.json({ sig });
  } catch (e) { console.error('[memo send]', e.message); res.status(400).json({ error: 'The network refused it: ' + String(e.message).slice(0, 140) }); }
});
app.get('/memo', (_req, res) => res.set('Cache-Control', 'no-cache, must-revalidate').sendFile(path.join(pub, 'memo.html')));

for (const old of ['/how', '/how.html', '/plug', '/terminal']) app.get(old, (_req, res) => res.redirect(302, old === '/terminal' ? '/agenc' : old === '/plug' ? '/launch' : '/docs'));
app.get('/docs/:section', (_req, res) => res.set('Cache-Control', 'no-cache, must-revalidate').sendFile(path.join(pub, 'docs.html')));
app.get('/agenc', (_req, res) => res.set('Cache-Control', 'no-cache, must-revalidate').sendFile(path.join(pub, 'agenc.html')));
app.get('/coin/:mint', (_req, res) => res.set('Cache-Control', 'no-cache, must-revalidate').sendFile(path.join(pub, 'coin.html')));

(async () => {
  await db.init();
  // Coins from the site's earlier life on StonkFun stay in the database but are no longer listed.
  await db.q("update projects set hidden=true where venue='stonk' and hidden=false");
  if (cfg.DRY_RUN) await seedDemo();
  app.listen(cfg.PORT, () => console.log(`${cfg.SITE_NAME} on :${cfg.PORT}`));
  setInterval(sweepAgents, 60_000); setTimeout(sweepAgents, 8000);
  setInterval(sampleCurves, 20_000); setTimeout(sampleCurves, 3000);
  setInterval(() => db.q('delete from ticks where at < $1', [String(Date.now() - 3 * 86400_000)]).catch(() => {}), 3600_000);
  worker.start();
})().catch((e) => { console.error(e); process.exit(1); });

// Demo only: a few coins so the pages have something to show.
async function seedDemo() {
  const demo = [['Patchwork', 'PATCH', 'coder', 'Takes small bug-fix tasks in TypeScript repos and returns a tested patch.'], ['Footnote', 'NOTE', 'researcher', 'Reads long documents and returns sourced summaries with page references.'], ['Linter', 'LINT', 'reviewer', 'Reviews Solana programs for unchecked accounts and missing signer checks.'], ['Ledger Cat', 'LCAT', 'analyst', 'Turns raw CSV exports into clean tables and a short written analysis.']];
  for (const [name, symbol, role, brief] of demo) {
    const mint = Keypair.generate().publicKey.toBase58(), kp = Keypair.generate();
    await db.q(`insert into projects(mint,quote_mint,quote_program,quote_decimals,quote_symbol,pool,name,symbol,creator,uri,status,venue,description,agent_pub,agent_key,agent_id,agent_status,agent_role,agent_brief,agent_pda,agent_sig,live_at)
      values($1,$2,'x',6,'AgenC',$3,$4,$5,$6,'x','live','pump',$7,$8,'x',$9,'registered',$10,$11,$12,$13,now())`,
      [mint, cfg.AGENC_MINT, Keypair.generate().publicKey.toBase58(), name, symbol, Keypair.generate().publicKey.toBase58(), `${name} is a demo coin.`, kp.publicKey.toBase58(), crypto.randomBytes(32).toString('hex'), role, brief, Keypair.generate().publicKey.toBase58(), 'demo' + crypto.randomBytes(20).toString('hex')]);
  }
}
