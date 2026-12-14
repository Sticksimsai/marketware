const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SUPPLY = 1e9; // StonkFun coins: market cap in SOL = price × 1B
// Market caps are shown in dollars, from the live SOL price.
let SOL_USD = null;
fetch('/api/solusd').then((r) => r.json()).then((j) => { SOL_USD = j.usd; }).catch(() => {});
const mcap = (solPerCoin) => {
  const sol = solPerCoin * SUPPLY;
  return SOL_USD ? '$' + compact(sol * SOL_USD) : compact(sol) + ' SOL';
};

const api = (p) => fetch(p).then((r) => (r.ok ? r.json() : Promise.reject(r)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
const lam = (l) => Number(l || 0) / 1e9;
const pairName = (c) => c.quote_symbol || short(c.quote_mint);
const stonkUrl = (mint) => 'https://www.stonkfun.xyz/token/' + mint;

// "1043.51271" -> bright integer + first decimals, dim tail 
function bigNum(v, dp = 5, bright = 2) {
  const [i, d = ''] = Number(v).toFixed(dp).split('.');
  const int = Number(i).toLocaleString('en-US');
  return dp ? `${int}<i>.</i>${d.slice(0, bright)}<i>${d.slice(bright)}</i>` : int;
}
const fmt = (v, dp = 3) => Number(v).toLocaleString('en-US', { maximumFractionDigits: dp, minimumFractionDigits: dp });
const compact = (v) => (v >= 1e6 ? fmt(v / 1e6, 2) + 'M' : v >= 1e3 ? fmt(v / 1e3, 1) + 'K' : fmt(v, v < 10 ? 2 : 1));
const clock = (t) => {
  const d = new Date(t);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}<i>.${p(d.getMilliseconds(), 3)}</i>`;
};

// The mark: the pixel computer. Its screen shows the M, then a candle chart, and back.
const LOGO = `<span class="mwl" aria-hidden="true"><img src="/logo.png" alt=""><img class="ch" src="/logo-chart.png" alt=""></span>`;
const X_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3zm-1.08 16.2h1.7L7.4 4.73H5.58l11.09 14.47z"/></svg>';

function chrome(active, { legend = false } = {}) {
  const top = document.createElement('div');
  top.innerHTML = `
    <div class="banner" id="dry" hidden>Demo: simulated chain, not real money</div>
    <header class="top">
      <a class="logo" href="/">${LOGO}<span id="sitename">Marketware</span></a>
      <nav>
        <a href="/launch" class="${active === 'launch' ? 'on' : ''}">Launch</a>
        <a href="/plug" class="${active === 'plug' ? 'on' : ''}">Plug in</a>
        <a href="/coins" class="${active === 'coins' ? 'on' : ''}">Coins</a>
        <a href="/docs" class="${active === 'docs' ? 'on' : ''}">Docs</a>
        <a href="/terminal">Terminal</a>
      </nav>
      <a class="pill" id="trepill" style="margin-left:auto;visibility:hidden" target="_blank" rel="noopener"><span class="dim full">Treasury</span><b id="trepilla"></b></a>
      <span id="xslot"></span>
      <span id="walletslot"></span>
    </header>`;
  document.body.prepend(top);
  if (!window.MarketWallet) { const s = document.createElement('script'); s.src = '/wallet.js'; document.head.append(s); }
  if (legend) {
    const f = document.createElement('footer');
    f.className = 'legend';
    f.innerHTML = (active === 'home' ? `
      <span><span class="sw" style="background:var(--fg);height:2px;vertical-align:3px"></span>Funded from the treasury</span>
      <span class="amber"><span class="sw" style="background:var(--amber)"></span>Bought</span>
      <span><span class="sw" style="background:var(--fg)"></span>Trimmed</span>
      <span class="amber">◆ Funding round</span>` : `
      <span class="amber"><span class="sw" style="background:var(--amber)"></span>Marketware volume</span>
      <span>▲ Support</span><span>▴ Step</span><span>• Pulse</span><span>▼ Trim / Return</span>
      <span class="amber">◆ Funding</span>`) + `
      <span class="r"><span class="dim">Every trade here is on-chain and listed. It only trades when the price moves.</span></span>`;
    document.body.append(f);
  }
  const bar = document.createElement('div');
  bar.className = 'fwbar'; bar.innerHTML = '<span><i class="led"></i>MARKETWARE FW</span><span id="fw-eng">ENGINE …</span><span id="fw-net"></span><span id="fw-coins"></span><span id="fw-ca" title="Copy contract address"></span><span id="fw-up"></span><span class="r" id="fw-clock"></span>';
  document.body.append(bar);
  let upAt = null;
  const hms = (sec) => [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');
  setInterval(() => {
    const d = new Date(); document.getElementById('fw-clock').textContent = d.toISOString().slice(11, 19) + ' UTC';
    if (upAt) document.getElementById('fw-up').textContent = 'UPTIME ' + hms(Math.floor((Date.now() - upAt) / 1000));
  }, 1000);
  const statsP = api('/api/stats');
  boot(statsP);
  statsP.then((s) => {
    document.querySelector('.fwbar span').lastChild.textContent = 'MARKETWARE FW v' + (s.version || '0');
    document.getElementById('fw-eng').textContent = 'ENGINE RUNNING';
    document.getElementById('fw-net').textContent = s.dryRun ? 'SIMULATED CHAIN' : '';
    document.getElementById('fw-coins').textContent = `COINS ${s.coins}`;
    if (s.main) { const c = document.getElementById('fw-ca'); c.textContent = '$MARKET CA ' + short(s.main); c.onclick = () => { navigator.clipboard.writeText(s.main); c.textContent = 'CA COPIED'; setTimeout(() => (c.textContent = '$MARKET CA ' + short(s.main)), 1400); }; }
    upAt = Date.now() - (s.uptime || 0) * 1000;
    document.getElementById('dry').hidden = !s.dryRun;
    if (s.treasury) { const t = document.getElementById('trepill'); t.style.visibility = 'visible'; t.href = 'https://solscan.io/account/' + s.treasury; document.getElementById('trepilla').textContent = short(s.treasury); }
    if (s.x) document.getElementById('xslot').innerHTML = `<a class="xlink" href="${esc(s.x)}" target="_blank" rel="noopener" aria-label="Marketware on X">${X_ICON}</a>`;
    document.getElementById('sitename').textContent = s.site;
  }).catch(() => {});
}

// Numbers glide to their new value instead of jumping.
function roll(el, value, render) {
  if (!el) return;
  const to = Number(value) || 0, from = el._v ?? 0;
  el._v = to;
  if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.innerHTML = render(to); return; }
  cancelAnimationFrame(el._raf);
  const t0 = performance.now(), dur = 700;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.innerHTML = render(from + (to - from) * e);
    if (k < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}
// Odometer: each digit is a strip of 0-9 that slides to its place. `dim` = how many trailing chars to grey out.
function odo(el, text, dim = 0, unit = '') {
  if (!el) return;
  const key = text.replace(/\d/g, '0') + '|' + dim + unit;
  if (el._k !== key) {
    el._k = key;
    el.innerHTML = '<span class="odo">' + [...text].map((ch, i) => {
      const d = i >= text.length - dim ? ' dm' : '';
      return /\d/.test(ch) ? `<span class="od${d}"><span class="ods">${'0123456789'.split('').map((n) => `<b>${n}</b>`).join('')}</span></span>` : `<span class="oc${d}">${ch}</span>`;
    }).join('') + '</span>' + (unit ? `<small>${unit}</small>` : '');
    el._s = [...el.querySelectorAll('.ods')];
    el._s.forEach((n) => { n.style.transform = 'translateY(0)'; });
    void el.offsetHeight;
  }
  const digits = text.replace(/\D/g, '');
  el._s.forEach((n, i) => { n.style.transform = `translateY(-${digits[i] * 10}%)`; n.style.transitionDelay = (el._s.length - 1 - i) * 30 + 'ms'; });
}
const solOdo = (el, lamports, dp = 3) => odo(el, lam(lamports).toFixed(dp).replace(/\B(?=(\d{3})+(?!\d)\.)/g, ','), dp - 1, 'SOL');

// "Paired with NVDAX" chip, with the pair token's logo when StonkFun gives one.
const pairChip = (c) => `<span class="pchip">${c.quote_icon ? `<img src="${esc(c.quote_icon)}" alt="" loading="lazy">` : ''}<b>${esc(pairName(c))}</b></span>`;
const coinImg = (c, cls = '') => c.image ? `<img class="${cls}" src="${esc(c.image)}" alt="" loading="lazy">` : `<span class="${cls} ph">${esc((c.symbol || '?')[0])}</span>`;

// Page-load screen, once per visit: a desk terminal coming up. The command types itself, an order-book
// test pattern fills in around the spread, and the checks on the right are real (they wait on the stats call).
function boot(statsP) {
  let seen = false; try { seen = sessionStorage.getItem('mw_boot'); sessionStorage.setItem('mw_boot', '1'); } catch {}
  if (seen || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = document.createElement('div'); el.className = 'bootscr';
  const ROWS = 7, lad = (side) => Array.from({ length: ROWS }, (_, i) => `<div class="bl-r ${side}" style="--d:${side === 'ask' ? ROWS - 1 - i : i}"><span class="bl-n"></span><span class="bl-p"></span><i></i></div>`).join('');
  el.innerHTML = `
    <div class="bt-keys"><span><b>F1</b>HOME</span><span><b>F2</b>COINS</span><span><b>F3</b>LAUNCH</span><span><b>F4</b>DOCS</span><span class="on"><b>F5</b>DESK</span><em id="bt-clock"></em></div>
    <div class="bt-cmd"><label>MKTW</label><span id="bt-typed"></span><i class="bt-cur"></i><span class="bt-go" id="bt-go">&lt;GO&gt;</span></div>
    <div class="bt-main">
      <div class="bt-book"><div class="bt-h">DEPTH <span>SELF TEST</span></div>${lad('ask')}<div class="bl-mid"><span>SPREAD</span><b id="bt-spread">—</b></div>${lad('bid')}</div>
      <div class="bt-side"><div class="bt-logo">${LOGO}</div><div class="bt-h">DESK <span id="bt-state">STARTING</span></div><div id="bt-log"></div>
        <div class="bt-h" style="margin-top:14px">PAIRS <span id="bt-pn"></span></div><div class="bt-tape"><div id="bt-pairs"></div></div></div>
    </div>
    <div class="bt-foot"><div class="boot-bar"><i id="boot-fill"></i></div><span>CLICK OR PRESS ANY KEY TO SKIP</span></div>`;
  document.body.append(el);
  const $ = (id) => el.querySelector('#' + id), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let done = false, flick = 0;
  const close = () => { if (done) return; done = true; clearInterval(flick); el.classList.add('off'); setTimeout(() => el.remove(), 520); };
  el.onclick = close; addEventListener('keydown', close, { once: true });
  // order-book test pattern: sizes and prices flicker, bars grow out from the spread
  const rows = [...el.querySelectorAll('.bl-r')], mid = 1 + Math.random() * 0.2;
  const paint = () => rows.forEach((r) => { const ask = r.classList.contains('ask'), d = Number(r.style.getPropertyValue('--d')), sz = (d + 1) * (0.6 + Math.random() * 0.9);
    r.children[0].textContent = sz.toFixed(2); r.children[1].textContent = (mid * (1 + (ask ? 1 : -1) * (0.004 + d * 0.0035))).toFixed(4); r.children[2].style.width = Math.min(100, sz * 11) + '%'; });
  flick = setInterval(() => { if (!done) { paint(); $('bt-spread').textContent = (0.6 + Math.random() * 0.3).toFixed(2) + '%'; $('bt-clock').textContent = new Date().toISOString().slice(11, 19) + ' UTC'; } }, 140);
  const prog = (p) => { $('boot-fill').style.width = p + '%'; };
  const line = (k, v, cls = '') => { const d = document.createElement('div'); d.className = 'bt-kv'; d.innerHTML = `<span>${k}</span><b class="${cls}">${v}</b>`; $('bt-log').append(d); };
  (async () => {
    await sleep(120); el.classList.add('on');
    for (const ch of 'DESK') { if (done) return; $('bt-typed').textContent += ch; await sleep(120); }
    await sleep(180); $('bt-go').classList.add('hit'); prog(15); await sleep(380);
    el.classList.add('book'); paint(); prog(30);
    api('/api/tokens').then((l) => { if (done) return; $('bt-pn').textContent = l.length + ' LOADED'; const t = l.slice(0, 24).map((x) => `<span>${esc(x.symbol)}</span>`).join(''); $('bt-pairs').innerHTML = t + t; }).catch(() => {});
    let s = null; try { s = await statsP; } catch {}
    await sleep(650);
    if (done) return;
    line('ENGINE', s ? 'RUNNING' : 'NO REPLY', s ? 'c' : 'd'); prog(48); await sleep(400);
    line('TREASURY', s && s.treasury ? short(s.treasury) : 'NOT FOUND'); prog(62); await sleep(400);
    line('COINS LIVE', s ? s.coins : '?'); prog(76); await sleep(400);
    line('RULES', 'SUPPORT · STEP · PULSE · TRIM · RETURN'); prog(90); await sleep(450);
    $('bt-state').textContent = s && s.dryRun ? 'READY · SIMULATED' : 'READY'; $('bt-state').classList.add('ok'); prog(100);
    await sleep(950); close();
  })();
}

function hidpi(canvas) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

// Bucket [t, price] samples into OHLC candles. Empty buckets carry the last close.
function toCandles(ticks, ms) {
  if (!ticks.length) return [];
  const start = Math.floor(ticks[0][0] / ms) * ms;
  const end = Math.floor(ticks[ticks.length - 1][0] / ms) * ms;
  const out = [];
  let i = 0, last = ticks[0][1];
  for (let t = start; t <= end; t += ms) {
    let o = null, h = -Infinity, l = Infinity, c = null;
    while (i < ticks.length && ticks[i][0] < t + ms) {
      const p = ticks[i][1];
      if (o === null) o = last; // open at the previous close so candles join up
      h = Math.max(h, p, o); l = Math.min(l, p, o); c = p; i++;
    }
    if (c === null) out.push({ t, o: last, h: last, l: last, c: last, flat: true });
    else { out.push({ t, o, h, l, c }); last = c; }
  }
  return out;
}

const COL = { up: '#5b8cff', down: '#ff5c7a', flat: '#3a466b', fg: '#e8f1ff', dim: '#7d8bb0', grid: '#0c1428', amber: '#5b8cff' };

// The big chart: candles, beat/drip markers, beat volume bars, time axis, last price tag.
function drawChart(canvas, ticks, events, ms) {
  const { ctx, w, h } = hidpi(canvas);
  ctx.clearRect(0, 0, w, h);
  const all = toCandles(ticks, ms);
  const rightPad = 72;
  // Short history: widen candles (up to 16px) so the chart still fills out.
  const slot = Math.min(16, Math.max(9, (w - rightPad) / Math.max(1, all.length)));
  const n = Math.max(10, Math.floor((w - rightPad) / slot));
  const cs = all.slice(-n);
  const bw = Math.max(5, Math.round(slot * 0.62));
  if (!cs.length) {
    ctx.fillStyle = COL.dim; ctx.font = '12px JetBrains Mono, monospace';
    ctx.fillText('Waiting for the first price…', 16, h / 2);
    return;
  }
  const volH = h * 0.16, axisH = 18, topPad = 26;
  const priceH = h - volH - axisH - topPad - 30;
  let hi = Math.max(...cs.map((c) => c.h)), lo = Math.min(...cs.map((c) => c.l));
  if (hi === lo) { hi *= 1.01; lo *= 0.99; }
  const pad = (hi - lo) * 0.12; hi += pad; lo -= pad;
  const y = (p) => topPad + (1 - (p - lo) / (hi - lo)) * priceH;
  const x0 = 0;
  const xOf = (i) => x0 + i * slot + slot / 2;
  const first = cs[0].t, idx = (t) => Math.floor((t - first) / ms);

  // volume per bucket from our beat trades
  const vol = new Array(cs.length).fill(0);
  const marks = [];
  for (const e of events) {
    const t = new Date(e.at).getTime();
    const i = idx(t);
    if (i < 0 || i >= cs.length) continue;
    if (['support', 'trim', 'pulse'].includes(e.kind)) vol[i] += lam(e.lamports);
    if (['support', 'trim', 'pulse', 'step', 'return', 'fund'].includes(e.kind)) marks.push({ i, k: e.kind });
  }

  // candles
  cs.forEach((c, i) => {
    const x = xOf(i);
    if (c.flat || c.o === c.c && c.h === c.l) {
      ctx.fillStyle = COL.flat; ctx.fillRect(x - bw / 2, y(c.c), bw, 1.2); return;
    }
    const col = c.c >= c.o ? COL.up : COL.down;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + 0.5, y(c.h)); ctx.lineTo(x + 0.5, y(c.l)); ctx.stroke();
    const top = y(Math.max(c.o, c.c)), bot = y(Math.min(c.o, c.c));
    ctx.fillRect(x - bw / 2, top, bw, Math.max(1.2, bot - top));
  });

  // markers: stacked under/over the candle
  const stack = {};
  ctx.font = '9px JetBrains Mono, monospace'; ctx.textAlign = 'center';
  for (const m of marks) {
    const c = cs[m.i], x = xOf(m.i) + 0.5;
    const sellK = m.k === 'trim' || m.k === 'return'; const key = m.i + (sellK ? 'u' : 'd');
    const k = (stack[key] = (stack[key] || 0) + 1);
    if (k > 3) continue; // keep busy candles readable
    if (sellK) {
      ctx.fillStyle = COL.fg; ctx.fillText('▼', x, y(c.h) - 5 - (k - 1) * 9);
    } else if (m.k === 'fund') {
      ctx.fillStyle = COL.amber; ctx.fillText('◆', x, y(c.l) + 12 + (k - 1) * 9);
    } else {
      ctx.fillStyle = COL.fg; ctx.fillText(m.k === 'pulse' ? '•' : m.k === 'step' ? '▴' : '▲', x, y(c.l) + 12 + (k - 1) * 9);
    }
  }

  // volume bars
  const vMax = Math.max(...vol, 1e-9);
  const vBase = h - axisH;
  vol.forEach((v, i) => {
    if (!v) return;
    const bh = Math.max(2, (v / vMax) * (volH - 6));
    ctx.fillStyle = COL.amber; ctx.fillRect(xOf(i) - bw / 2, vBase - bh, bw, bh);
  });

  // time axis
  ctx.fillStyle = COL.dim; ctx.textAlign = 'center'; ctx.font = '10px JetBrains Mono, monospace';
  const every = Math.max(1, Math.round(110 / slot));
  cs.forEach((c, i) => {
    if (i % every || xOf(i) < 30) return;
    const d = new Date(c.t);
    const lbl = ms >= 3600_000 ? `${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:00`
      : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}${ms < 60_000 ? ':' + String(d.getSeconds()).padStart(2, '0') : ''}`;
    ctx.fillText(lbl, xOf(i), h - 4);
  });

  // last price tag (market cap in SOL)
  const lastC = cs[cs.length - 1];
  const ly = y(lastC.c);
  ctx.textAlign = 'left'; ctx.fillStyle = COL.fg; ctx.font = '11px JetBrains Mono, monospace';
  ctx.fillText(mcap(lastC.c), xOf(cs.length - 1) + 10, ly + 4);
  ctx.fillStyle = COL.dim; ctx.font = '10px JetBrains Mono, monospace'; ctx.fillText('mcap', xOf(cs.length - 1) + 10, ly + 17);
}

// Mini chart for the coins grid.
function drawMini(canvas, ticks) {
  const { ctx, w, h } = hidpi(canvas);
  ctx.clearRect(0, 0, w, h);
  if (ticks.length < 2) { ctx.fillStyle = COL.flat; ctx.fillRect(0, h / 2, w, 1); return; }
  const span = ticks[ticks.length - 1][0] - ticks[0][0];
  const n = Math.floor(w / 4);
  const cs = toCandles(ticks, Math.max(1000, Math.ceil(span / n))).slice(-n);
  let hi = Math.max(...cs.map((c) => c.h)), lo = Math.min(...cs.map((c) => c.l));
  if (hi === lo) { hi *= 1.01; lo *= 0.99; }
  const y = (p) => 4 + (1 - (p - lo) / (hi - lo)) * (h - 8);
  const s = w / cs.length;
  cs.forEach((c, i) => {
    const x = i * s + s / 2;
    if (c.flat) { ctx.fillStyle = COL.flat; ctx.fillRect(x - 1, y(c.c), 2, 1); return; }
    const col = c.c >= c.o ? COL.up : COL.down;
    ctx.fillStyle = col;
    ctx.fillRect(x, y(c.h), 1, Math.max(1, y(c.l) - y(c.h)));
    const top = y(Math.max(c.o, c.c)), bot = y(Math.min(c.o, c.c));
    ctx.fillRect(x - 1, top, 2.2, Math.max(1, bot - top));
  });
}

// Home chart: all coins together. Line = SOL the treasury has set aside for coins (running total),
// amber bars = bought by the market maker, white bars = trimmed, ◆ = a funding round.
function drawActivity(canvas, events, ms, totalFees) {
  const { ctx, w, h } = hidpi(canvas);
  ctx.clearRect(0, 0, w, h);
  const ev = events.map((e) => ({ ...e, t: new Date(e.at).getTime() })).sort((a, b) => a.t - b.t);
  if (!ev.length) {
    ctx.fillStyle = COL.dim; ctx.font = '12px JetBrains Mono, monospace';
    ctx.fillText('Waiting for the first launch…', 16, h / 2);
    return;
  }
  const rightPad = 84, axisH = 18, topPad = 24;
  const end = Math.floor(Date.now() / ms) * ms;
  const startAll = Math.floor(ev[0].t / ms) * ms;
  const slotMin = 9, maxN = Math.floor((w - rightPad) / slotMin);
  const n = Math.max(12, Math.min(maxN, Math.floor((end - startAll) / ms) + 1));
  const slot = (w - rightPad) / n;
  const start = end - (n - 1) * ms;
  const vol = new Array(n).fill(0), drop = new Array(n).fill(0), fees = new Array(n).fill(0), marks = new Array(n).fill(0);
  let before = 0;
  for (const e of ev) {
    const i = Math.floor((e.t - start) / ms);
    const l = lam(e.lamports);
    if (i < 0) { if (e.kind === 'fund') before += l; continue; }
    if (i >= n) continue;
    if (e.kind === 'support' || e.kind === 'pulse' || e.kind === 'step') vol[i] += l;
    if (e.kind === 'trim' || e.kind === 'return') drop[i] += l;
    if (e.kind === 'fund') { marks[i]++; fees[i] += l; }
  }
  // Running total, anchored so the line ends at the true all-time total.
  const inWindow = fees.reduce((a, b) => a + b, 0);
  let run = Math.max(0, (totalFees ?? before + inWindow) - inWindow);
  const cum = fees.map((f) => (run += f));
  const lineH = (h - axisH - topPad) * 0.62, barTop = topPad + lineH + 28, barH = h - axisH - barTop - 4;
  let hi = Math.max(...cum), lo = Math.min(...cum);
  if (hi === lo) { hi = hi * 1.02 + 1e-6; lo = lo * 0.98; }
  const pad = (hi - lo) * 0.1; hi += pad; lo = Math.max(0, lo - pad);
  const y = (v) => topPad + (1 - (v - lo) / (hi - lo)) * lineH;
  const x = (i) => i * slot + slot / 2;

  // grid
  ctx.strokeStyle = COL.grid; ctx.lineWidth = 1;
  for (let k = 0; k <= 3; k++) { const gy = topPad + (lineH * k) / 3; ctx.beginPath(); ctx.moveTo(0, gy + 0.5); ctx.lineTo(w - rightPad, gy + 0.5); ctx.stroke(); }

  // fees line (stepped)
  ctx.strokeStyle = COL.fg; ctx.lineWidth = 1.6; ctx.beginPath();
  cum.forEach((v, i) => { const px = i * slot, py = y(v); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); ctx.lineTo(px + slot, py); });
  ctx.stroke();
  // up-ticks where fees landed
  ctx.fillStyle = COL.amber;
  fees.forEach((f, i) => { if (f > 0) ctx.fillRect(x(i) - 1, y(cum[i]) - 5, 2, 4); });

  // bars
  const vMax = Math.max(...vol, ...drop, 1e-9);
  const bw = Math.max(2, Math.floor(slot * 0.36));
  vol.forEach((v, i) => { if (!v) return; const bh = Math.max(2, (v / vMax) * barH); ctx.fillStyle = COL.amber; ctx.fillRect(x(i) - bw - 0.5, barTop + barH - bh, bw, bh); });
  drop.forEach((v, i) => { if (!v) return; const bh = Math.max(2, (v / vMax) * barH); ctx.fillStyle = COL.fg; ctx.fillRect(x(i) + 0.5, barTop + barH - bh, bw, bh); });
  ctx.fillStyle = COL.amber; ctx.font = '10px JetBrains Mono, monospace'; ctx.textAlign = 'center';
  marks.forEach((m, i) => { if (m) ctx.fillText('◆', x(i), barTop - 6); });

  // axis
  ctx.fillStyle = COL.dim; ctx.font = '10px JetBrains Mono, monospace';
  const every = Math.max(1, Math.round(110 / slot));
  for (let i = 0; i < n; i++) {
    if (i % every || x(i) < 30) continue;
    const d = new Date(start + i * ms), p2 = (v) => String(v).padStart(2, '0');
    ctx.fillText(ms >= 3600_000 ? `${d.getDate()}/${d.getMonth() + 1} ${p2(d.getHours())}:00` : `${p2(d.getHours())}:${p2(d.getMinutes())}${ms < 60_000 ? ':' + p2(d.getSeconds()) : ''}`, x(i), h - 4);
  }
  // labels
  ctx.textAlign = 'left'; ctx.fillStyle = COL.fg; ctx.font = '11px JetBrains Mono, monospace';
  ctx.fillText(fmt(cum[n - 1], 3) + ' SOL', w - rightPad + 8, y(cum[n - 1]) + 4);
  ctx.fillStyle = COL.dim; ctx.fillText('funded', w - rightPad + 8, y(cum[n - 1]) + 17);
}

// The five rule cards (home and how-it-works share them), and the small replaying chart in each:
// a fixed price path plays, and the rule stamps its mark where it fires.
const RULE_CARDS = `
  <div class="rule"><span class="ri up">▲</span><h3>Support</h3><p>Price falls 2% under its average: buy with 15% of the budget.</p><canvas class="rmini" data-k="support"></canvas></div>
  <div class="rule"><span class="ri down">▼</span><h3>Trim</h3><p>Price runs 4% over its average: sell a fifth of what is held. The SOL goes back into the budget for the next dip.</p><canvas class="rmini" data-k="trim"></canvas></div>
  <div class="rule"><span class="ri up">▴</span><h3>Step</h3><p>Price moves down 1% from the last trade: a small buy, 5% of the budget.</p><canvas class="rmini" data-k="step"></canvas></div>
  <div class="rule"><span class="ri down">▾</span><h3>Return</h3><p>Price moves up 1% from the last trade: a small sell, 5% of what is held.</p><canvas class="rmini" data-k="return"></canvas></div>
  <div class="rule"><span class="ri">•</span><h3>Pulse</h3><p>Chart is quiet: a small buy every 25 seconds, 3% of the budget.</p><canvas class="rmini" data-k="pulse"></canvas></div>`;
function startRuleMinis() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const C = { up: '#5b8cff', down: '#ff4d6d', fg: '#e8f1ff', dim: '#7d8bb0', line: '#1a2644' };
  const visible = (cv) => { const r = cv.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
  document.querySelectorAll('.rmini').forEach((cv) => {
    const k = cv.dataset.k, N = 60;
    const path = Array.from({ length: N }, (_, i) => {
      const x = i / (N - 1), n = Math.sin(i * 1.7) * 0.006 + Math.sin(i * 0.6) * 0.008;
      if (k === 'support') return 1 - 0.075 * Math.exp(-Math.pow((x - 0.5) / 0.13, 2)) + n;
      if (k === 'trim') return 1 + 0.13 * Math.exp(-Math.pow((x - 0.55) / 0.14, 2)) + n;
      if (k === 'step') return 1.03 - 0.055 * x + n * 0.35;
      if (k === 'return') return 0.975 + 0.055 * x + n * 0.35;
      return 1 + n * 0.7;
    });
    const grid = () => { const out = []; let a0 = path[0]; path.forEach((p, i) => { if (Math.abs(p / a0 - 1) >= 0.01) { out.push(i); a0 = p; } }); return out; };
    const fires = k === 'pulse' ? [12, 28, 44] : k === 'step' || k === 'return' ? grid() : [path.findIndex((p) => (k === 'support' ? p < 0.98 : p > 1.04))];
    let head = 0;
    function draw() {
      if (visible(cv)) {
        const { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
        const lo = 0.9, hi = 1.16, X = (i) => 6 + (i / (N - 1)) * (w - 12), Y = (p) => 6 + (1 - (p - lo) / (hi - lo)) * (h - 12);
        ctx.strokeStyle = C.line; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(6, Y(1)); ctx.lineTo(w - 6, Y(1)); ctx.stroke();
        if (k === 'support' || k === 'trim') { const lv = k === 'support' ? 0.98 : 1.04; ctx.strokeStyle = k === 'support' ? 'rgba(91,140,255,.55)' : 'rgba(255,92,122,.55)'; ctx.beginPath(); ctx.moveTo(6, Y(lv)); ctx.lineTo(w - 6, Y(lv)); ctx.stroke(); }
        ctx.setLineDash([]);
        const hd = Math.min(N - 1, Math.floor(head));
        ctx.strokeStyle = C.fg; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.beginPath();
        for (let i = 0; i <= hd; i++) ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(path[i])); ctx.stroke();
        ctx.fillStyle = C.fg; ctx.beginPath(); ctx.arc(X(hd), Y(path[hd]), 3, 0, 7); ctx.fill();
        for (const f of fires) { if (f < 0 || hd < f) continue; const sellK = k === 'trim' || k === 'return'; const age = head - f, col = sellK ? C.down : C.up, x = X(f), y = Y(path[f]);
          if (age < 8) { ctx.strokeStyle = col; ctx.globalAlpha = 1 - age / 8; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 4 + age * 2.4, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
          ctx.fillStyle = col; ctx.font = '12px JetBrains Mono, monospace'; ctx.textAlign = 'center'; ctx.fillText(k === 'trim' ? '▼' : k === 'return' ? '▾' : k === 'support' ? '▲' : k === 'step' ? '▴' : '•', x, sellK ? y - 9 : y + 17); }
      }
      head += 0.22; if (head > N + 22) head = 0;
      if (!still) requestAnimationFrame(draw);
    }
    if (still) head = N - 1;
    draw();
  });
}

// In-page links scroll without putting a # in the address bar.
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a) return;
  const el = document.getElementById(a.getAttribute('href').slice(1)); if (!el) return;
  e.preventDefault(); el.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
