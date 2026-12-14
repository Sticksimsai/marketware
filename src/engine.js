// The loops: funding rounds (treasury -> each coin's budget), the market maker, and the trade tape.
const cfg = require('./config');
const db = require('./db');
const vault = require('./vault');
const chain = cfg.DRY_RUN ? require('./sim') : require('./chain');

const busy = new Set();
const log = (...a) => console.log(new Date().toISOString(), ...a);
const B = (v) => BigInt(v ?? 0);
const s = (l) => (Number(l) / 1e9).toFixed(4);
const frac = (v, f) => (v * B(Math.round(f * 1000))) / 1000n;

// Price samples per coin for the candle charts, kept in Postgres so charts survive restarts.
const MAX_TICKS = 1500;
function pushTick(id, price) {
  db.q('insert into ticks(project_id, at, price) values($1,$2,$3)', [id, String(Date.now()), price]).catch(() => {});
}
async function getTicks(id, limit = MAX_TICKS) {
  const rows = await db.q('select at::text, price from ticks where project_id=$1 order by at desc limit $2', [id, limit]);
  return rows.reverse().map((r) => [Number(r.at), r.price]);
}
const pruneTicks = () => db.q('delete from ticks where at < $1', [String(Date.now() - 3 * 86400_000)]);

const event = (p, kind, f = {}) =>
  db.q('insert into events(project_id,kind,lamports,tokens,price,sig,note) values($1,$2,$3,$4,$5,$6,$7)', [
    p.id, kind, f.lamports != null ? String(f.lamports) : null, f.tokens != null ? String(f.tokens) : null,
    f.price ?? null, f.sig ?? null, f.note ?? null,
  ]);

async function withProject(p, fn) {
  if (busy.has(p.id)) return;
  busy.add(p.id);
  try { await fn(); } catch (e) { log(`[${p.symbol || p.mint.slice(0, 6)}]`, e.message); } finally { busy.delete(p.id); }
}

// The treasury: one wallet, made on first start and stored encrypted. Anyone can top it up;
// only this engine spends from it.
let treasuryKp = null;
async function treasury() {
  if (treasuryKp) return treasuryKp;
  let [r] = await db.q("select v from settings where k='treasury'");
  if (!r) {
    await db.q("insert into settings(k,v) values('treasury',$1) on conflict (k) do nothing", [vault.newWallet().sealed]);
    [r] = await db.q("select v from settings where k='treasury'");
  }
  treasuryKp = vault.open(r.v);
  return treasuryKp;
}
async function treasuryAddress() { try { return (await treasury()).publicKey.toBase58(); } catch { return null; } }

// 1. Funding rounds, on one shared clock for every coin. Whatever the treasury holds beyond its
//    reserve and the budgets already handed out is split equally between the live coins.
const slotStart = (now = Date.now()) => Math.floor(now / cfg.FUND_EVERY_MS) * cfg.FUND_EVERY_MS;
const nextFundAt = (now = Date.now()) => slotStart(now) + cfg.FUND_EVERY_MS;
let fundedSlot = null;
async function freeLamports() {
  const kp = await treasury();
  const [t] = await db.q("select coalesce(sum(bucket),0)::text as v from projects where status='live'");
  const free = B(await chain.solBalance(kp.publicKey.toBase58())) - B(cfg.TREASURY_RESERVE_LAMPORTS) - B(t.v);
  return free > 0n ? free : 0n;
}
async function fundTick() {
  const slot = slotStart();
  if (fundedSlot === null) { // after a restart, don't repeat a round that already ran
    const [r] = await db.q("select v from settings where k='fund_slot'");
    fundedSlot = r ? Number(r.v) : 0;
  }
  if (fundedSlot >= slot) return;
  const coins = (await db.q("select id, mint, symbol, bucket::text from projects where status='live'"))
    .filter((p) => B(p.bucket) < B(cfg.MAX_BUCKET_LAMPORTS));
  const free = await freeLamports();
  const done = async () => { fundedSlot = slot; await db.q("insert into settings(k,v) values('fund_slot',$1) on conflict (k) do update set v=excluded.v", [String(slot)]); };
  if (!coins.length || free < B(cfg.MIN_FUND_LAMPORTS) * B(coins.length)) return done(); // rolls over to the next round
  const each = free / B(coins.length);
  for (const p of coins) {
    const room = B(cfg.MAX_BUCKET_LAMPORTS) - B(p.bucket);
    const amt = each < room ? each : room;
    await db.q('update projects set bucket=bucket+$2, funded=funded+$2 where id=$1', [p.id, String(amt)]);
    await event(p, 'fund', { lamports: amt, note: 'from the treasury' });
  }
  log('funding round', `${s(free)} SOL across ${coins.length} coins`);
  await done();
}

// A coin that launches between rounds gets a starting budget straight away.
async function fundNew(p) {
  const [n] = await db.q("select count(*)::int as n from projects where status='live'");
  const free = await freeLamports();
  let amt = free / B(Math.max(1, n.n));
  if (amt > B(cfg.START_FUND_LAMPORTS)) amt = B(cfg.START_FUND_LAMPORTS);
  if (amt < B(cfg.MIN_FUND_LAMPORTS)) return;
  await db.q('update projects set bucket=bucket+$2, funded=funded+$2 where id=$1', [p.id, String(amt)]);
  await event(p, 'fund', { lamports: amt, note: 'from the treasury' });
}

// 2. The market maker. Never buy-then-sell churn: support = buy when price sits under its
//    average (dip), trim = sell some held tokens when price runs over it (refills the budget),
//    step / return = a small buy or sell each time the price moves a notch from the last trade,
//    pulse = a small buy on a timer while a chart is quiet. Every trade is logged and public.
async function beatTick() {
  const kp = await treasury();
  for (const p of await db.q("select * from projects where status='live'")) {
    await withProject(p, async () => {
      const { price, graduated } = await chain.coinPrice(p);
      if (!(price > 0)) return;
      if (graduated && !p.graduated) {
        await db.q('update projects set graduated=true where id=$1', [p.id]);
        await event(p, 'graduated', { note: 'moved to a Raydium pool' });
      }
      pushTick(p.id, price);
      const ema = p.ema == null ? price : p.ema + cfg.EMA_ALPHA * (price - p.ema);
      await db.q('update projects set ema=$2 where id=$1', [p.id, ema]);

      const now = Date.now(), since = p.last_trade_at ? now - new Date(p.last_trade_at).getTime() : Infinity;
      const cooled = since > cfg.COOLDOWN_MS, gridCooled = since > cfg.GRID_COOLDOWN_MS;
      // Pulse is for quiet charts only: it waits a full interval after any of the market maker's trades.
      const pulseDue = since > cfg.PULSE_EVERY_MS && (!p.last_pulse_at || now - new Date(p.last_pulse_at).getTime() > cfg.PULSE_EVERY_MS);
      const bucket = B(p.bucket), held = B(p.held);
      // The anchor is the price seen on the first tick after the market maker's own last trade, so its
      // own price impact never counts as a move. Any trade clears it; the next tick sets it again.
      const anchor = p.anchor;
      if (anchor == null) await db.q('update projects set anchor=$2 where id=$1', [p.id, price]);

      // A coin that taxes transfers delivers a little less than the trade quoted, so after each trade
      // the record of what is held is reset to what the treasury wallet really holds.
      const settle = async () => {
        if (!p.tax_bps || cfg.DRY_RUN || !chain.heldBalance) return;
        try { await db.q('update projects set held=$2 where id=$1', [p.id, String(await chain.heldBalance(kp.publicKey.toBase58(), p.mint))]); }
        catch (e) { log('settle', p.symbol, e.message); }
      };
      const buy = async (kind, want) => {
        // Never more than the coin's budget, and never into the treasury's reserve.
        const bal = B(await chain.solBalance(kp.publicKey.toBase58())) - B(cfg.TREASURY_RESERVE_LAMPORTS);
        if (want < B(cfg.MIN_TRADE_LAMPORTS)) want = B(cfg.MIN_TRADE_LAMPORTS); // small budgets still trade, at the minimum size
        let amt = want < bucket ? want : bucket;
        if (amt > bal) amt = bal;
        if (amt < B(cfg.MIN_TRADE_LAMPORTS)) return false;
        const t = await chain.buy(kp, p, amt);
        await db.q(
          `update projects set bucket=bucket+$2, held=held+$3, anchor=null, last_trade_at=now()${kind === 'pulse' ? ', last_pulse_at=now()' : ''} where id=$1`,
          [p.id, String(-t.inAmount), String(t.outAmount)],
        );
        await event(p, kind, { lamports: t.inAmount, tokens: t.outAmount, price, sig: t.sig });
        await settle();
        return true;
      };
      const sell = async (kind, amt) => {
        if (amt <= 0n || (Number(amt) / 1e6) * price * 1e9 < cfg.MIN_TRADE_LAMPORTS / 2) return false; // dust
        const t = await chain.sell(kp, p, amt);
        await db.q('update projects set bucket=bucket+$2, held=held+$3, anchor=null, last_trade_at=now() where id=$1', [p.id, String(t.outAmount), String(-t.inAmount)]);
        await event(p, kind, { lamports: t.outAmount, tokens: t.inAmount, price, sig: t.sig });
        await settle();
        return true;
      };

      if (cooled && price < ema * (1 - cfg.DIP_PCT)) { if (await buy('support', frac(bucket, cfg.SUPPORT_FRACTION))) return; }
      else if (cooled && held > 0n && price > ema * (1 + cfg.RIP_PCT)) { if (await sell('trim', frac(held, cfg.TRIM_FRACTION))) return; }
      if (cfg.GRID_PCT > 0 && anchor != null && gridCooled) {
        const down = price <= anchor * (1 - cfg.GRID_PCT), up = price >= anchor * (1 + cfg.GRID_PCT);
        if (down || up) {
          const done = down ? await buy('step', frac(bucket, cfg.GRID_FRACTION)) : await sell('return', frac(held, cfg.GRID_FRACTION));
          if (!done) await db.q('update projects set anchor=$2 where id=$1', [p.id, price]); // nothing to trade with: follow the price
          return;
        }
      }
      if (pulseDue) {
        await db.q('update projects set last_pulse_at=now() where id=$1', [p.id]);
        await buy('pulse', frac(bucket, cfg.PULSE_FRACTION));
      }
    });
  }
}

// 3. Everyone's trades on each coin, for the coin page's trade list (the market maker's own are already listed).
const lastSeen = new Map();
async function tradesTick() {
  const own = await treasuryAddress();
  for (const p of await db.q("select * from projects where status='live'")) {
    try {
      const key = 'trades:' + p.id;
      if (!lastSeen.has(p.id)) { const [r] = await db.q('select v from settings where k=$1', [key]); lastSeen.set(p.id, r ? r.v : null); }
      const { last, trades } = await chain.marketTrades(p.mint, lastSeen.get(p.id), p.quote_mint);
      const r = trades.length ? await chain.lamportsPerUnit(p.quote_mint, p.quote_decimals) : 1;
      for (const t of trades) {
        if (t.trader === own) continue;
        const lamports = B(Math.floor(Number(t.quote) * r));
        const price = Number(lamports) / 1e9 / (Number(t.tokens) / 1e6);
        await db.q('insert into events(project_id,kind,lamports,tokens,price,sig,note,at) values($1,$2,$3,$4,$5,$6,$7,$8)',
          [p.id, t.side, String(lamports), String(t.tokens), price, t.sig, t.trader, new Date(t.at * 1000).toISOString()]);
        if (price > 0 && Date.now() / 1000 - t.at < 90) pushTick(p.id, price); // not for back-filled trades
      }
      if (last && last !== lastSeen.get(p.id)) {
        lastSeen.set(p.id, last);
        await db.q('insert into settings(k,v) values($1,$2) on conflict (k) do update set v=excluded.v', [key, last]);
      }
    } catch (e) { log('trades', p.symbol, e.message); }
  }
}

function every(ms, fn) {
  const run = async () => {
    try { await fn(); } catch (e) { log('loop error', e.message); }
    setTimeout(run, ms);
  };
  setTimeout(run, 1000);
}

function start() { db.becomeLeader(run); }
function run() {
  every(60 * 60_000, pruneTicks);
  every(Math.min(Math.floor(cfg.FUND_EVERY_MS / 4), 20_000), fundTick);
  every(cfg.BEAT_TICK_MS, beatTick);
  every(8000, tradesTick);
  log(`engine started${cfg.DRY_RUN ? ' (DRY_RUN, simulated chain)' : ''}`);
}

module.exports = { start, chain, getTicks, event, nextFundAt, treasuryAddress, freeLamports, fundTick, fundNew, beatTick };
