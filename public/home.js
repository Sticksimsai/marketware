// Home: every coin together. Same layout as a coin page, totals instead of one coin.
const HTF = [['15s', 15e3], ['1m', 6e4], ['5m', 3e5], ['15m', 9e5], ['1h', 36e5], ['All', 0]];
const HROW = {
  support: ['▲ Support', 'up', 1], pulse: ['• Pulse', 'up', 1], trim: ['▼ Trim', 'down', -1], step: ['▴ Step', 'up', 1], return: ['▾ Return', 'down', -1],
  fund: ['◆ Funded', 'amber', 1], launch: ['Launched', 'fg', 0], graduated: ['Graduated', 'fg', 0],
};

function startHome(mount) {
  mount.innerHTML = `
  <div class="tickerbar" id="h-ticker" aria-hidden="true"></div>
  <section class="hero">
    <div class="hero-l rise">
      <div class="livepill"><i></i><span id="h-live">Market maker running</span></div>
      <h1 aria-label="Every StonkFun coin gets a market maker."><span aria-hidden="true"><span class="hw" style="--i:0">Every</span> <span class="hw" style="--i:1">StonkFun</span> <span class="hw" style="--i:2">coin</span><br><span class="hw" style="--i:3">gets</span> <span class="hw" style="--i:4">a</span> <em class="hw" style="--i:5"><span id="h-word">market maker</span><i class="hcur"></i><svg viewBox="0 0 300 14" preserveAspectRatio="none"><path id="h-ul" pathLength="1" d="M2 9 C40 2 70 13 110 7 S190 2 230 8 S285 5 298 6"/></svg></em><span class="hw" style="--i:6">.</span></span></h1>
      <p>Launch a coin paired with a stock, a currency or a meme. Marketware buys its dips and trims its spikes, paid for from Marketware's own treasury.</p>
      <div class="cta"><a class="pbtn solid" href="/launch">Launch a coin</a><a class="pbtn" href="/plug">Plug in a coin</a><a class="pbtn ghost" href="/docs">Read the docs</a></div>
    </div>
    <div class="mcard vid" id="h-vid">
      <div class="vid-top"><span class="vid-t">How it works</span><span class="vid-s" id="v-step"></span></div>
      <div class="mc-cv"><canvas id="v-cv" aria-label="Animated example: a coin launches, the treasury funds it, and the market maker buys a dip, pulses on a quiet chart and trims a spike"></canvas></div>
      <div class="vid-cap" id="v-cap"></div>
      <div class="vid-bar"><button id="v-pp" aria-label="Pause">❚❚</button><div class="vid-prog" id="v-prog"><i id="v-fill"></i></div><span id="v-time">0:00</span></div>
    </div>
  </section>
  <section class="maintok" id="h-main">
    <div class="mt-l">
      <div class="mt-k">Main token</div>
      <a class="mc-id" id="m-link"><span class="mc-logo" id="m-logo"></span><span><b id="m-sym">—</b><i id="m-pair"></i></span></a>
      <div class="mt-px"><div class="big" id="m-price">—</div><span class="chg" id="m-chg"></span></div>
      <div class="mt-mc mono dim" id="m-mcap"></div>
      <button class="mt-ca" id="m-ca" type="button" title="Copy contract address"><span>CA</span><b id="m-ca-t"></b><i id="m-ca-s">Copy</i></button>
      <div class="cta"><a class="pbtn solid" id="m-buy" target="_blank" rel="noopener">Trade on StonkFun</a><a class="pbtn" id="m-page">Coin page</a></div>
    </div>
    <div class="mcard">
      <div class="mc-cv"><canvas id="m-cv" aria-label="Live price chart of the main token"></canvas><div class="mc-tip" id="m-tip" hidden></div></div>
      <div class="mc-bot"><span class="mono dim">Live price in USD</span><div class="tf" id="m-tf"><button data-m="1" class="on">5m</button><button data-m="3">15m</button><button data-m="12">1h</button></div></div>
    </div>
  </section>
  <section class="tagsec">
    <div class="tag-h">Pair your coin with</div>
    <div class="tagfield" id="h-tags"></div>
  </section>
  <section class="cards4">
    <div class="scard tre"><div class="lbl">Treasury <span class="sub" id="h-tre-sub"></span></div><div class="big" id="h-tre">—</div>
      <div class="tcard-next"><span>Next funding round</span><b id="h-next">—</b></div><div class="pbar"><i id="h-bar"></i></div></div>
    <div class="scard"><div class="lbl">Funded to coins</div><div class="big" id="h-fund">0</div><div class="sub" id="h-fund-sub"></div></div>
    <div class="scard"><div class="lbl">Volume by Marketware</div><div class="big" id="h-vol">0</div><div class="sub" id="h-vol-sub"></div></div>
    <div class="scard"><div class="lbl">Ready to trade</div><div class="big" id="h-ready">0</div><div class="sub" id="h-ready-sub"></div></div>
  </section>
  <section class="sec">
    <div class="sec-h"><h2>Five rules trade every coin</h2><a href="/docs">Read the docs</a></div>
    <div class="rules">${RULE_CARDS}</div>
  </section>
  <section class="sec" id="coins">
    <div class="sec-h"><h2>Live coins</h2><a href="/coins">See all</a></div>
    <div class="crow" id="h-coins"></div>
  </section>
  <section class="board2">
    <div class="panel chartwrap">
      <div class="sec-h"><h2>Treasury at work</h2><div class="tf" id="h-tf">${HTF.map(([l], i) => `<button data-i="${i}" class="${i === 1 ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <canvas class="chart" id="h-chart"></canvas>
    </div>
    <div class="panel tape"><div class="sec-h"><h2>Tape</h2></div><div id="h-tape"></div></div>
  </section>`;
  let tf = 1, data = null, seen = null, coins = [], tickAt = 0;
  document.querySelectorAll('#h-tf button').forEach((b) => (b.onclick = () => {
    tf = Number(b.dataset.i);
    document.querySelectorAll('#h-tf button').forEach((x) => x.classList.toggle('on', x === b));
    paint();
  }));

  function paint() {
    if (!data) return;
    let ms = HTF[tf][1];
    if (!ms) {
      const first = data.events.length ? new Date(data.events.at(-1).at).getTime() : Date.now();
      ms = Math.max(15e3, Math.ceil((Date.now() - first) / 100));
    }
    drawActivity(document.getElementById('h-chart'), data.events, ms, lam(data.funded));
  }

  function countdown() {
    if (!data) return;
    const left = Math.max(0, data.next_fund_at - Date.now());
    if (left === 0) data.next_fund_at += data.fund_every; // the clock rolls on by itself
    const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000);
    document.getElementById('h-next').textContent = `${m}:${String(sec).padStart(2, '0')}`;
    document.getElementById('h-bar').style.width = `${Math.min(100, (1 - left / data.fund_every) * 100)}%`;
  }

  // Sparkline of SOL funded over time, drawn from the funding events.
  function spark() {
    const ev = data.events.filter((e) => e.kind === 'fund').map((e) => [new Date(e.at).getTime(), lam(e.lamports)]).reverse();
    let run = 0; const pts = [[0, 0], ...ev.map(([t, l]) => [t, (run += l)])];
    if (pts.length < 3) { document.getElementById('h-spark').setAttribute('d', 'M0 60 L300 60'); return; }
    const t0 = pts[1][0], t1 = Math.max(Date.now(), pts.at(-1)[0]), max = run || 1;
    const xy = pts.slice(1).map(([t, v]) => [((t - t0) / (t1 - t0 || 1)) * 300, 62 - (v / max) * 54]);
    let d = `M0 ${xy[0][1]}`; xy.forEach(([x, y], i) => { d += ` L${x.toFixed(1)} ${i ? xy[i - 1][1].toFixed(1) : y.toFixed(1)} L${x.toFixed(1)} ${y.toFixed(1)}`; }); d += ` L300 ${xy.at(-1)[1].toFixed(1)}`;
    document.getElementById('h-spark').setAttribute('d', d);
    document.getElementById('h-sparkfill').setAttribute('d', d + ' L300 70 L0 70 Z');
  }

  function ticker() {
    if (Date.now() - tickAt < 30000) return;
    const rows = data.events.filter((e) => HROW[e.kind] && e.lamports).slice(0, 14);
    if (!rows.length) return;
    tickAt = Date.now();
    const one = rows.map((e) => { const [label, cls, sign] = HROW[e.kind]; return `<span><b>$${esc(e.symbol || '')}</b> ${label} <i class="${cls}">${sign < 0 ? '−' : '+'}${fmt(lam(e.lamports), 3)} SOL</i></span>`; }).join('');
    document.getElementById('h-ticker').innerHTML = `<div class="tk-run" style="animation-duration:${rows.length * 4}s">${one}${one}</div>`;
  }

  function coinRow() {
    const el = document.getElementById('h-coins');
    if (!coins.length) { el.innerHTML = '<a class="ccard empty" href="/launch"><b>No coins yet</b><span>Launch the first one and its market maker starts within minutes.</span></a>'; return; }
    const key = coins.map((c) => c.mint).join();
    if (el.dataset.k !== key) {
      el.dataset.k = key;
      el.innerHTML = coins.slice(0, 12).map((c, i) => `<a class="ccard rise" style="--d:${0.04 * i}s" href="/coin/${c.mint}">
        ${coinImg(c, 'cc-img')}
        <div class="cc-b"><div class="cc-t"><b>$${esc(c.symbol || '')}${c.adopted ? '<i class="cc-plug">Plugged in</i>' : ''}</b><span class="mc" data-mc="${c.mint}"></span></div>
        <div class="cc-p"><span class="dim">Paired with</span>${pairChip(c)}</div>
        <canvas data-m="${c.mint}"></canvas>
        <div class="cc-f"><span class="amber">◆ ${fmt(lam(c.funded), 2)} SOL funded</span><span>${fmt(lam(c.mm_volume), 2)} SOL traded</span></div></div></a>`).join('');
    }
    for (const c of coins.slice(0, 12)) {
      const cv = el.querySelector(`canvas[data-m="${c.mint}"]`), mc = el.querySelector(`[data-mc="${c.mint}"]`), last = c.ticks.at(-1);
      if (cv) drawMini(cv, c.ticks);
      if (mc) mc.textContent = last ? mcap(last[1]) : '';
    }
  }

  async function load() {
    try { data = await api('/api/overview'); } catch { return; }
    const d = data, t = d.treasury || {};
    if (d.sol_usd) SOL_USD = d.sol_usd;
    if (t.balance == null) document.getElementById('h-tre').textContent = '—'; else solOdo(document.getElementById('h-tre'), t.balance);
    document.getElementById('h-tre-sub').innerHTML = t.address ? `<a href="https://solscan.io/account/${t.address}" target="_blank" rel="noopener">${short(t.address)} ↗</a>` : '';
    solOdo(document.getElementById('h-fund'), d.funded);
    document.getElementById('h-fund-sub').textContent = `${d.coins} coin${d.coins === 1 ? '' : 's'} live · split equally each round`;
    solOdo(document.getElementById('h-vol'), d.mm_volume);
    document.getElementById('h-vol-sub').textContent = `${d.mm_trades} trades · supports, steps, pulses, trims and returns`;
    solOdo(document.getElementById('h-ready'), d.ready);
    document.getElementById('h-ready-sub').textContent = `in coin budgets · ${fmt(lam(t.free), 3)} SOL more next round`;
    document.getElementById('h-live').textContent = d.coins ? `Making markets on ${d.coins} coin${d.coins === 1 ? '' : 's'}` : 'Ready for the first coin';
    api('/api/coins').then((l) => { coins = l; coinRow(); }).catch(() => {});
    ticker();

    document.getElementById('h-tape').innerHTML = d.events.slice(0, 28).map((e) => {
      const [label, cls, sign] = HROW[e.kind] || [e.kind, 'dim', 0];
      const amt = e.lamports ? `<span class="${cls === 'fg' ? '' : cls}">${sign < 0 ? '−' : '+'}${fmt(lam(e.lamports), 3)} SOL</span>` : '';
      const id = e.at + e.kind + e.mint;
      return `<a class="row hrow ${['launch', 'graduated'].includes(e.kind) ? '' : 'ours'} ${seen && !seen.has(id) ? 'fresh' : ''}" href="/coin/${e.mint}">
        <span class="t">${clock(e.at)}</span><span class="tk">$${esc(e.symbol || '')}</span><span class="who ${cls === 'amber' ? 'amber' : ''}">${label}</span><span class="amt">${amt}</span></a>`;
    }).join('') || '<div class="dim" style="font-size:12px">Nothing yet. <a href="/launch" style="text-decoration:underline">Launch the first coin.</a></div>';
    seen = new Set(d.events.map((e) => e.at + e.kind + e.mint));
    paint(); countdown();
  }
  load();
  setInterval(load, 3000);
  startExplainer(); startMainChart(); startTags(); startHeadline(); startRuleMinis();
  setInterval(countdown, 250);
  window.addEventListener('resize', () => { paint(); coinRow(); });
}

// ---- Hero chart: the main token, live. Candles build left to right on load, the newest one
// eases toward each new price, and hovering shows that candle's numbers. ----
function startMainChart() {
  const cv = document.getElementById('m-cv'), tip = document.getElementById('m-tip');
  let raw = [], cs = [], agg = 1, born = performance.now(), liveC = null, hover = -1, info = null;
  const usd = (p) => (p >= 1 ? p.toFixed(2) : p >= 0.01 ? p.toFixed(4) : p.toPrecision(3));
  function build() {
    const out = [];
    for (const c of raw) { const t = Math.floor(c[0] / (300000 * agg)) * 300000 * agg, l = out.at(-1);
      if (l && l.t === t) { l.h = Math.max(l.h, c[2]); l.l = Math.min(l.l, c[3]); l.c = c[4]; } else out.push({ t, o: c[1], h: c[2], l: c[3], c: c[4] }); }
    cs = out;
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
    if (!cs.length) { ctx.fillStyle = COL.dim; ctx.font = '12px JetBrains Mono, monospace'; ctx.fillText('Loading chart…', 12, h / 2); return; }
    const padR = 92, padT = 10, padB = 20, slot = Math.max(5, Math.min(13, (w - padR) / 60)), n = Math.min(cs.length, Math.floor((w - padR) / slot));
    const v = cs.slice(-n), last = v.at(-1);
    if (liveC == null) liveC = last.c; liveC += (last.c - liveC) * 0.12; // ease to the newest price
    let hi = Math.max(...v.map((c) => c.h), liveC), lo = Math.min(...v.map((c) => c.l), liveC); const pad = (hi - lo) * 0.14 || hi * 0.01; hi += pad; lo -= pad;
    const Y = (p) => padT + (1 - (p - lo) / (hi - lo)) * (h - padT - padB), X = (i) => i * slot + slot / 2, bw = Math.max(3, slot * 0.62);
    ctx.font = '10px JetBrains Mono, monospace'; ctx.textAlign = 'left';
    for (let k = 0; k <= 3; k++) { const p = lo + ((hi - lo) * k) / 3, y = Math.round(Y(p)) + 0.5; ctx.strokeStyle = COL.grid; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w - padR + 6, y); ctx.stroke(); ctx.fillStyle = COL.flat; ctx.fillText('$' + usd(p), w - padR + 10, y + 3); }
    const intro = Math.min(1, (now - born) / 1100);
    v.forEach((c, i) => {
      const k = Math.max(0, Math.min(1, intro * (n + 8) / 8 - i / 8)); if (k <= 0) return; // sweep in from the left
      const e = 1 - Math.pow(1 - k, 3), isLast = i === v.length - 1, close = isLast ? liveC : c.c, up = close >= c.o, col = up ? COL.up : COL.down, x = X(i);
      const mid = Y((c.o + close) / 2), yo = mid + (Y(c.o) - mid) * e, yc = mid + (Y(close) - mid) * e, yh = mid + (Y(Math.max(c.h, close)) - mid) * e, yl = mid + (Y(Math.min(c.l, close)) - mid) * e;
      ctx.globalAlpha = hover >= 0 && hover !== i ? 0.45 : 1;
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, yh); ctx.lineTo(Math.round(x) + 0.5, yl); ctx.stroke();
      ctx.fillStyle = col; const top = Math.min(yo, yc), bh = Math.max(1.5, Math.abs(yo - yc));
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - bw / 2, top, bw, bh, Math.min(2, bh / 2)) : ctx.rect(x - bw / 2, top, bw, bh); ctx.fill();
      if (isLast) { ctx.globalAlpha = 0.18 + 0.14 * Math.sin(now / 300); ctx.fillRect(x - bw / 2 - 3, top - 3, bw + 6, bh + 6); }
      ctx.globalAlpha = 1;
    });
    if (intro >= 1) { // live price line and tag
      const y = Y(liveC), up = liveC >= last.o, col = up ? COL.up : COL.down;
      ctx.setLineDash([2, 4]); ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(w - padR + 4, y + 0.5); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(w - padR + 6, y - 9, padR - 8, 18, 5) : ctx.rect(w - padR + 6, y - 9, padR - 8, 18); ctx.fill();
      ctx.fillStyle = '#03060f'; ctx.font = '500 10px JetBrains Mono, monospace'; ctx.fillText('$' + usd(liveC), w - padR + 11, y + 3.5);
    }
    if (hover >= 0 && v[hover]) { const x = Math.round(X(hover)) + 0.5; ctx.strokeStyle = 'rgba(232,241,255,.25)'; ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, h - padB); ctx.stroke(); }
    ctx.fillStyle = COL.flat; ctx.font = '10px JetBrains Mono, monospace'; ctx.textAlign = 'center';
    const ev = Math.max(1, Math.round(90 / slot));
    v.forEach((c, i) => { if ((v.length - 1 - i) % ev || X(i) < 24) return; const d = new Date(c.t); ctx.fillText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, X(i), h - 5); });
    cv._v = v; cv._slot = slot;
  }
  cv.onmousemove = (e) => {
    const r = cv.getBoundingClientRect(), v = cv._v || [], i = Math.floor((e.clientX - r.left) / (cv._slot || 8));
    if (!v[i]) { hover = -1; tip.hidden = true; return; }
    hover = i; const c = v[i], d = new Date(c.t), pc = ((c.c - c.o) / c.o) * 100;
    tip.hidden = false; tip.style.left = Math.min(r.width - 150, Math.max(0, e.clientX - r.left + 12)) + 'px';
    tip.innerHTML = `<b>${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</b><span>O $${usd(c.o)}</span><span>H $${usd(c.h)}</span><span>L $${usd(c.l)}</span><span>C $${usd(c.c)}</span><span class="${pc >= 0 ? 'up' : 'down'}">${pc >= 0 ? '+' : ''}${pc.toFixed(2)}%</span>`;
  };
  cv.onmouseleave = () => { hover = -1; tip.hidden = true; };
  document.querySelectorAll('#m-tf button').forEach((b) => (b.onclick = () => { agg = Number(b.dataset.m); document.querySelectorAll('#m-tf button').forEach((x) => x.classList.toggle('on', x === b)); build(); born = performance.now(); liveC = null; }));
  async function load() {
    let m; try { m = await api('/api/main'); } catch { return; }
    if (!m) { document.getElementById('h-main').classList.add('off'); return; }
    info = m; raw = m.candles || []; build();
    document.getElementById('m-sym').textContent = '$' + m.symbol;
    document.getElementById('m-pair').textContent = m.pair ? `${m.name || ''} · paired with ${m.pair}` : m.name || '';
    document.getElementById('m-logo').innerHTML = m.image ? `<img src="${esc(m.image)}" alt="">` : esc((m.symbol || '?')[0]);
    document.getElementById('m-link').href = document.getElementById('m-page').href = '/coin/' + m.mint;
    document.getElementById('m-buy').href = stonkUrl(m.mint);
    document.getElementById('m-page').style.display = m.own ? '' : 'none';
    document.getElementById('m-ca-t').textContent = m.mint;
    document.getElementById('m-ca').onclick = () => { navigator.clipboard.writeText(m.mint); const el = document.getElementById('m-ca-s'); el.textContent = 'Copied'; setTimeout(() => (el.textContent = 'Copy'), 1400); };
    odo(document.getElementById('m-price'), '$' + usd(m.price), 2);
    const ch = m.change?.h24; const el = document.getElementById('m-chg');
    if (ch != null) { el.textContent = `${ch >= 0 ? '+' : ''}${Number(ch).toFixed(1)}% 24h`; el.className = 'chg ' + (ch >= 0 ? 'up' : 'down'); }
    document.getElementById('m-mcap').textContent = m.mcap ? `Market cap $${compact(m.mcap)}` : '';
  }
  load(); setInterval(load, 8000); requestAnimationFrame(frame);
}

// ---- Stock tags: StonkFun's pair tokens pop up in a field, hold, and make way for the next.
// Each one springs in (a small physics step, not a CSS preset) and links to a launch with it picked. ----
function startTags() {
  const field = document.getElementById('h-tags'); if (!field) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SLOTS = innerWidth < 700 ? [[2, 5], [48, 8], [18, 38], [2, 70], [50, 68]] : [[1.5, 10], [10, 56], [20, 12], [29, 58], [39, 9], [48, 55], [58, 13], [67, 57], [77, 10], [84, 56]];
  let pool = [], next = 0; const live = [];
  function spawn(slot) {
    if (!pool.length) return;
    let tk = pool[next++ % pool.length];
    for (let g = 0; g < pool.length && live.some((t) => t.mint === tk.mint); g++) tk = pool[next++ % pool.length];
    if (live.some((t) => t.mint === tk.mint)) return;
    const el = document.createElement('a');
    el.className = 'stag'; el.href = '/launch?pair=' + tk.mint; el.title = `Launch a coin paired with ${tk.symbol}`;
    el.innerHTML = `${tk.icon ? `<img src="${esc(tk.icon)}" alt="" loading="lazy">` : `<span class="ph">${esc(tk.symbol[0])}</span>`}<b>${esc(tk.symbol)}</b>${tk.category ? `<i>${esc(tk.category)}</i>` : ''}`;
    el.style.left = SLOTS[slot][0] + '%'; el.style.top = SLOTS[slot][1] + '%';
    field.append(el);
    live.push({ el, slot, mint: tk.mint, s: still ? 1 : 0, v: 0, target: 1, rot: (Math.random() - 0.5) * 7, ph: Math.random() * 6, die: performance.now() + 4200 + Math.random() * 5200, hot: false });
    el.onmouseenter = () => { live.find((t) => t.el === el).hot = true; }; el.onmouseleave = () => { live.find((t) => t.el === el).hot = false; };
  }
  function tick(now) {
    for (let i = live.length - 1; i >= 0; i--) {
      const t = live[i];
      if (!t.hot && now > t.die && t.target === 1) t.target = 0;
      const k = t.target ? 190 : 260, damp = t.target ? 13 : 24, dt = 1 / 60; // underdamped in, firm out
      t.v += (k * (t.target - t.s) - damp * t.v) * dt; t.s += t.v * dt;
      const bob = Math.sin(now / 900 + t.ph) * 3;
      t.el.style.transform = `translateY(${bob.toFixed(1)}px) rotate(${(t.rot * (2 - t.s)).toFixed(2)}deg) scale(${Math.max(0, t.hot ? t.s * 1.08 : t.s).toFixed(3)})`;
      t.el.style.opacity = Math.min(1, Math.max(0, t.s * 1.4));
      if (!t.target && t.s < 0.02) { t.el.remove(); live.splice(i, 1); setTimeout(() => spawn(t.slot), 300 + Math.random() * 900); }
    }
    if (!still) requestAnimationFrame(tick);
  }
  api('/api/tokens').then((l) => {
    const ok = l.filter((t) => t.symbol && t.symbol !== '?');
    const best = ok.filter((t) => t.icon && t.category !== 'custom'); // listed stocks, currencies and majors, with a logo
    pool = (best.length >= 5 ? best : ok).sort(() => Math.random() - 0.5);
    const n = Math.min(SLOTS.length, pool.length);
    for (let i = 0; i < n; i++) setTimeout(() => spawn(i), still ? 0 : 150 + i * 170);
    if (still) live.forEach((t) => { t.el.style.transform = `rotate(${t.rot}deg)`; }); else requestAnimationFrame(tick);
  }).catch(() => { document.querySelector('.tagsec').hidden = true; });
}

// ---- Hero explainer: an 18-second loop that plays like a video. The example coin $MARKET launches,
// the treasury drops SOL into its budget, then the three rules trade an example chart. Not live data. ----
function startExplainer() {
  const cv = document.getElementById('v-cv'); if (!cv) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, DUR = 18, T0 = 5, TL = 9;
  const K = { fg: '#e8f1ff', dim: '#7d8bb0', line: '#1a2644', up: '#5b8cff', cy: '#39d5ff', dn: '#ff4d6d', bg: '#070c1a' };
  const logo = new Image(); logo.src = '/logo.png';
  // the example price path, its moving average, candles, and where each rule fires
  const N = 120, px = [], ema = []; let e = 1;
  for (let i = 0; i < N; i++) { const x = i / (N - 1); const p = 1 - 0.085 * Math.exp(-Math.pow((x - 0.27) / 0.07, 2)) + 0.14 * Math.exp(-Math.pow((x - 0.78) / 0.075, 2)) + Math.sin(i * 1.3) * 0.007 + Math.sin(i * 0.45) * 0.008 + Math.sin(i * 2.9) * 0.004; px.push(p); e += 0.05 * (p - e); ema.push(e); }
  const G = 3, NC = N / G; // points per candle
  const iSup = px.findIndex((p, i) => p < ema[i] * 0.98), iTrim = px.findIndex((p, i) => p > ema[i] * 1.04), iP1 = Math.round(N * 0.5), iP2 = Math.round(N * 0.56), iP3 = Math.round(N * 0.62);
  const tOf = (i) => T0 + (i / (N - 1)) * TL;
  const FIRES = [[iSup, 'support', 'SUPPORT BUY'], [iP1, 'pulse', 'PULSE'], [iP2, 'pulse', ''], [iP3, 'pulse', ''], [iTrim, 'trim', 'TRIM SELL']];
  const SC = [[0, 2.2, 'LAUNCH', '$MARKET launches on StonkFun, paired with a stock like NVDAX.'], [2.2, 5, 'FUNDING DROP', 'The treasury drops SOL into its budget. Creators and holders pay nothing.'],
    [5, 8.2, 'SUPPORT', 'Price dips 2% under its average: the market maker buys.'], [8.2, 10.9, 'PULSE', 'Chart goes quiet: a small buy every 25 seconds.'],
    [10.9, 14, 'TRIM', 'Price spikes 4% over its average: it sells a fifth of what it holds.'], [14, 18, 'NEXT ROUND', 'Every 15 minutes the treasury drops again, split equally across coins.']];
  let t = 0, paused = still, last = performance.now(), lastScene = -1, capFull = '', capAt = 0;
  const ease = (k) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3), cl = (k) => Math.max(0, Math.min(1, k));
  const back = (k) => { k = cl(k); const c = 2.2; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); }; // overshoot
  const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); };
  const pix = (ctx, x, y, s, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function draw(now) {
    const { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
    const head = cl((t - T0) / TL) * (N - 1), hi = Math.floor(head), trading = t >= T0;
    const drop1 = cl((t - 2.4) / 2.2), drop2 = cl((t - 14.4) / 2.4);
    // budget and holdings as of now, with each trade's size remembered for its label
    let budget = 0.25 * ease(drop1), held = 0; const amt = {};
    for (const [i, kind] of FIRES) { if (!trading || hi < i) continue;
      if (kind === 'trim') { const q = held * 0.2; held -= q; budget += q * px[i]; amt[i] = q * px[i]; }
      else { const a2 = budget * (kind === 'support' ? 0.15 : 0.03); budget -= a2; held += a2 / px[i]; amt[i] = a2; } }
    budget += 0.21 * ease(drop2);
    const cur = px[Math.min(N - 1, hi)], heldSol = held * cur;
    // layout
    const pad = 10, topH = 48, bw = (w - pad * 2 - 16) / 3, bxs = [pad, pad + bw + 8, pad + (bw + 8) * 2];
    const cx0 = pad, cy0 = pad + topH + 16, cw = w - pad * 2 - 56, volH = 26, chh = h - cy0 - 8 - volH, lo = 0.88, hiP = 1.17;
    const X = (i) => cx0 + (i / (N - 1)) * cw, Y = (p) => cy0 + (1 - (p - lo) / (hiP - lo)) * chh;
    const budC = [bxs[1] + bw / 2, pad + topH / 2];
    // recent trade, for shakes and flashes
    let hot = null; for (const [i, kind] of FIRES) { const dt = t - tOf(i); if (trading && dt >= 0 && dt < 0.9) hot = { i, kind, dt }; }
    const dropping = (drop1 > 0 && drop1 < 1) || (drop2 > 0 && drop2 < 1), dk = drop1 > 0 && drop1 < 1 ? drop1 : drop2;
    // top strip
    const box = (n, label, val, col, pop, fill, flash, shake) => { const x = bxs[n] + (shake || 0); ctx.globalAlpha = cl(pop); const sc = 0.9 + 0.1 * back(pop);
      ctx.save(); ctx.translate(x + bw / 2, pad + topH / 2); ctx.scale(sc, sc); ctx.translate(-bw / 2, -topH / 2);
      ctx.fillStyle = K.bg; ctx.strokeStyle = flash || K.line; ctx.lineWidth = flash ? 1.5 : 1; rr(ctx, 0, 0, bw, topH, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = K.dim; ctx.font = '9px Silkscreen, JetBrains Mono, monospace'; ctx.textAlign = 'left'; ctx.fillText(label, 9, 16);
      ctx.fillStyle = col; ctx.font = '500 14px JetBrains Mono, monospace'; ctx.fillText(val, 9, 34);
      ctx.fillStyle = K.line; ctx.fillRect(9, topH - 8, bw - 18, 3); ctx.fillStyle = col; ctx.fillRect(9, topH - 8, (bw - 18) * cl(fill), 3);
      ctx.restore(); ctx.globalAlpha = 1; };
    const tre = 1.25 - 0.25 * ease(drop1) - 0.21 * ease(drop2) + 0.02 * Math.floor(t);
    box(0, 'TREASURY', tre.toFixed(2) + ' SOL', K.fg, 1, tre / 1.6, dropping ? K.cy : null, dropping ? Math.sin(now / 28) * 1.2 : 0);
    box(1, '$MARKET BUDGET', budget.toFixed(3) + ' SOL', K.cy, t / 0.5, budget / 0.5, dropping || (hot && hot.dt < 0.5) ? (hot && hot.kind === 'trim' ? K.dn : K.cy) : null, hot && hot.dt < 0.25 ? Math.sin(now / 20) * 1.5 : 0);
    box(2, 'HOLDS', heldSol.toFixed(3) + ' SOL', K.fg, (t - 0.15) / 0.5, heldSol / 0.08, hot && hot.kind !== 'trim' && hot.dt > 0.35 && hot.dt < 0.8 ? K.up : null);
    // the drop: a stream of SOL pixels arcing from the treasury into the budget, then a rising total
    if (dropping) {
      for (let d = 0; d < 11; d++) { const q = dk * 1.7 - d * 0.07; if (q <= 0 || q >= 1) continue; const x0 = bxs[0] + bw - 22, x1 = bxs[1] + 26, x = x0 + (x1 - x0) * q, y = pad + topH / 2 + 4 - Math.sin(q * Math.PI) * (16 + (d % 3) * 4);
        pix(ctx, x - 8, y + (q < 0.5 ? 2 : -2), 4, 'rgba(57,213,255,.3)'); pix(ctx, x, y, 6, K.cy); }
      const lab = drop1 > 0 && drop1 < 1 ? '+0.250 SOL' : '+0.210 SOL'; ctx.globalAlpha = cl(dk * 3) * cl((1 - dk) * 3); ctx.fillStyle = K.cy; ctx.font = '10px Silkscreen, JetBrains Mono, monospace'; ctx.textAlign = 'center'; ctx.fillText(lab, budC[0], pad + topH + 13 - dk * 6); ctx.globalAlpha = 1;
    }
    // chart grid, drifting slowly so the screen never sits still
    ctx.strokeStyle = K.line; ctx.lineWidth = 1; for (let g = 0; g <= 3; g++) { const y = Math.round(cy0 + (chh * g) / 3) + 0.5; ctx.beginPath(); ctx.moveTo(cx0, y); ctx.lineTo(cx0 + cw, y); ctx.stroke(); }
    const drift = (now / 60) % 48; ctx.strokeStyle = 'rgba(26,38,68,.55)'; for (let x = cx0 + 48 - drift; x < cx0 + cw; x += 48) { ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, cy0); ctx.lineTo(Math.round(x) + 0.5, cy0 + chh + volH); ctx.stroke(); }
    if (!trading) { // the launch card: springs in, signs, goes live, then flies up into the budget box
      const out = cl((t - 4.3) / 0.7), k = back(t / 0.55), bx = w / 2 - 118, by0 = cy0 + chh / 2 - 30;
      const sx = 1 - 0.75 * ease(out), ox = (budC[0] - w / 2) * ease(out), oy = (budC[1] - (by0 + 37)) * ease(out);
      ctx.save(); ctx.globalAlpha = cl(t / 0.25) * (1 - out * out); ctx.translate(w / 2 + ox, by0 + 37 + oy + (1 - k) * 26); ctx.scale(sx * (0.6 + 0.4 * k), sx * (0.6 + 0.4 * k)); ctx.translate(-118, -37);
      const live = t > 1.25; ctx.fillStyle = K.bg; ctx.strokeStyle = live ? K.cy : K.up; ctx.lineWidth = 1.5; rr(ctx, 0, 0, 236, 74, 6); ctx.fill(); ctx.stroke();
      if (logo.complete && logo.naturalWidth) ctx.drawImage(logo, 6, 5, 64, 64); else { ctx.fillStyle = K.up; ctx.fillRect(14, 14, 46, 46); }
      const name = '$MARKET'.slice(0, Math.max(0, Math.floor((t - 0.35) / 0.07)));
      ctx.textAlign = 'left'; ctx.fillStyle = K.fg; ctx.font = '600 16px Sora, sans-serif'; ctx.fillText(name + (name.length < 7 && Math.floor(now / 120) % 2 ? '_' : ''), 76, 28);
      ctx.fillStyle = K.dim; ctx.font = '11px Sora, sans-serif'; if (t > 0.9) ctx.fillText('Paired with NVDAX', 76, 46);
      ctx.font = '9px Silkscreen, JetBrains Mono, monospace';
      if (live) { ctx.fillStyle = K.cy; ctx.fillText((Math.floor(now / 350) % 2 ? '●' : '○') + ' LIVE ON STONKFUN', 76, 63); }
      else if (t > 0.9) { ctx.fillStyle = K.dim; ctx.fillText('SIGNING', 76, 63); for (let b = 0; b < 8; b++) { ctx.fillStyle = b < (t - 0.9) / 0.045 ? K.up : K.line; ctx.fillRect(128 + b * 8, 56, 6, 7); } }
      ctx.restore();
      if (live && t < 1.9) { const q = (t - 1.25) / 0.65; ctx.strokeStyle = K.cy; ctx.globalAlpha = 1 - q; ctx.lineWidth = 2; ctx.strokeRect(bx - q * 26, by0 - q * 18, 236 + q * 52, 74 + q * 36); ctx.globalAlpha = 1; }
    } else {
      const dash = (f, col) => { ctx.setLineDash([3, 4]); ctx.lineDashOffset = -now / 60; ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); for (let i = 0; i <= hi; i++) ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(f(i))); ctx.stroke(); ctx.setLineDash([]); };
      dash((i) => ema[i] * 1.04, 'rgba(255,77,109,.6)'); dash((i) => ema[i] * 0.98, 'rgba(91,140,255,.65)');
      ctx.strokeStyle = K.dim; ctx.lineWidth = 1; ctx.beginPath(); for (let i = 0; i <= hi; i++) ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(ema[i])); ctx.stroke();
      // candles, the newest one still forming
      const slot = cw / NC, cwd = Math.max(3, slot * 0.6), fireAt = new Map(FIRES.map((f) => [Math.floor(f[0] / G), f[1]]));
      for (let c = 0; c * G <= hi; c++) {
        const a0 = c * G, a1 = Math.min(hi, a0 + G - 1), seg = px.slice(a0, a1 + 1), o = c ? px[a0 - 1] : px[0], cls = a1 === hi && hi < N - 1 ? px[hi] + (px[hi + 1] - px[hi]) * (head - hi) : px[a1];
        const hiV = Math.max(o, cls, ...seg) * 1.004, loV = Math.min(o, cls, ...seg) * 0.996, up = cls >= o, col = up ? K.up : K.dn, x = cx0 + c * slot + slot / 2, grow = cl((head - a0) / 1.5 + 0.35);
        const m = Y((o + cls) / 2), yy = (p) => m + (Y(p) - m) * grow;
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, yy(hiV)); ctx.lineTo(Math.round(x) + 0.5, yy(loV)); ctx.stroke();
        ctx.fillStyle = col; ctx.fillRect(x - cwd / 2, Math.min(yy(o), yy(cls)), cwd, Math.max(1.5, Math.abs(yy(o) - yy(cls))));
        if (a1 === hi && hi < N - 1) { ctx.globalAlpha = 0.25 + 0.2 * Math.sin(now / 110); ctx.fillRect(x - cwd / 2 - 2, Math.min(yy(o), yy(cls)) - 2, cwd + 4, Math.abs(yy(o) - yy(cls)) + 4); ctx.globalAlpha = 1; }
        // volume: quiet grey bars from the market, tall coloured ones when the market maker trades
        const mm = fireAt.get(c), vh = mm ? volH * (mm === 'pulse' ? 0.5 : 0.95) : 4 + Math.abs(cls - o) * 260 + (Math.sin(c * 2.3) + 1) * 2.5, vg = back((head - a0) / 3);
        ctx.fillStyle = mm ? (mm === 'trim' ? K.dn : mm === 'pulse' ? K.cy : K.up) : 'rgba(125,139,176,.35)'; ctx.fillRect(x - cwd / 2, cy0 + chh + volH - Math.min(volH, vh) * cl(vg), cwd, Math.min(volH, vh) * cl(vg));
      }
      // playhead
      const hx = X(head); ctx.strokeStyle = 'rgba(57,213,255,.35)'; ctx.beginPath(); ctx.moveTo(Math.round(hx) + 0.5, cy0); ctx.lineTo(Math.round(hx) + 0.5, cy0 + chh + volH); ctx.stroke();
      ctx.font = '9px Silkscreen, JetBrains Mono, monospace'; ctx.textAlign = 'left';
      ctx.fillStyle = K.dn; ctx.fillText('+4% TRIM', cx0 + cw + 6, Y(ema[hi] * 1.04) + 3); ctx.fillStyle = K.up; ctx.fillText('-2% BUY', cx0 + cw + 6, Y(ema[hi] * 0.98) + 3); ctx.fillStyle = K.dim; ctx.fillText('AVG', cx0 + cw + 6, Y(ema[hi]) + 3);
      const py = Y(cur); ctx.fillStyle = cur >= ema[hi] ? K.up : K.dn; ctx.fillRect(cx0 + cw + 4, py - 16, 48, 11); ctx.fillStyle = '#030814'; ctx.font = '500 9px JetBrains Mono, monospace'; ctx.fillText(cur.toFixed(3), cx0 + cw + 8, py - 7.5);
      // trades: SOL flies between the budget box and the chart, the mark stamps, the amount floats off
      for (const [i, kind, label] of FIRES) { const dt = t - tOf(i); if (dt < 0) continue;
        const x = X(i), y = Y(px[i]), col = kind === 'trim' ? K.dn : kind === 'pulse' ? K.cy : K.up, upw = kind === 'trim', my = upw ? y - 12 : y + 12;
        if (dt < 0.55) for (let d = 0; d < (kind === 'pulse' ? 2 : 5); d++) { let q = cl(dt / 0.45 - d * 0.09); if (q <= 0 || q >= 1) continue; if (upw) q = 1 - q; const fx = budC[0] + (x - budC[0]) * q, fy = budC[1] + 18 + (my - budC[1] - 18) * q * q; pix(ctx, fx, fy, 5, col); }
        const st = cl((dt - (upw ? 0 : 0.35)) / 0.3); if (st <= 0) continue; const sc = 2.2 - 1.2 * ease(st);
        if (dt < 1.1) { const q = dt / 1.1; ctx.strokeStyle = col; ctx.globalAlpha = (1 - q) * 0.9; ctx.lineWidth = 1.5; ctx.strokeRect(x - 6 - q * 16, my - 6 - q * 16, 12 + q * 32, 12 + q * 32); ctx.globalAlpha = 1; }
        ctx.save(); ctx.translate(x, my); ctx.scale(sc, sc); ctx.globalAlpha = cl(st * 2); ctx.fillStyle = col; ctx.beginPath();
        if (kind === 'pulse') ctx.rect(-3, -3, 6, 6); else if (upw) { ctx.moveTo(0, 5); ctx.lineTo(-6, -5); ctx.lineTo(6, -5); } else { ctx.moveTo(0, -5); ctx.lineTo(-6, 5); ctx.lineTo(6, 5); } ctx.fill(); ctx.restore(); ctx.globalAlpha = 1;
        const lx = Math.max(cx0 + 44, Math.min(cx0 + cw - 44, x)); ctx.font = '9px Silkscreen, JetBrains Mono, monospace'; ctx.textAlign = 'center'; ctx.fillStyle = col;
        if (label) ctx.fillText(label, lx, upw ? my - 12 : my + 20);
        if (dt < 1.6 && amt[i] != null) { const q = dt / 1.6; ctx.globalAlpha = cl(q * 5) * (1 - q * q); ctx.font = '500 11px JetBrains Mono, monospace'; ctx.fillStyle = K.fg; ctx.fillText((upw ? '+' : '-') + amt[i].toFixed(3) + ' SOL', lx, (upw ? my - 26 : my + 36) + (upw ? -1 : 1) * q * 12); ctx.globalAlpha = 1; }
      }
    }
    // caption (typed out), step label, scrubber
    const si = SC.findIndex((sc) => t >= sc[0] && t < sc[1]), sc = SC[Math.max(0, si)];
    if (si !== lastScene) { lastScene = si; capFull = sc[3]; capAt = now; document.getElementById('v-step').textContent = `${Math.max(0, si) + 1}/${SC.length} · ${sc[2]}`; }
    const shown = still ? capFull.length : Math.floor((now - capAt) / 14), cap = document.getElementById('v-cap');
    const txt = capFull.slice(0, shown) + (shown < capFull.length ? '▌' : ''); if (cap.textContent !== txt) cap.textContent = txt;
    document.getElementById('v-fill').style.width = (t / DUR) * 100 + '%';
    document.getElementById('v-time').textContent = `0:${String(Math.floor(t)).padStart(2, '0')} / 0:${DUR}`;
  }
  function frame(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; if (!paused) { t += dt; if (t >= DUR) t = 0; } const r = cv.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) draw(now); requestAnimationFrame(frame); }
  const pp = document.getElementById('v-pp'), setP = (v) => { paused = v; pp.textContent = v ? '▶' : '❚❚'; pp.setAttribute('aria-label', v ? 'Play' : 'Pause'); };
  pp.onclick = () => setP(!paused); cv.onclick = () => setP(!paused);
  document.getElementById('v-prog').onclick = (ev) => { const r = ev.currentTarget.getBoundingClientRect(); t = cl((ev.clientX - r.left) / r.width) * (DUR - 0.01); lastScene = -1; };
  if (still) { t = 13.6; setP(true); }
  requestAnimationFrame(frame);
}

// ---- Headline: the last words rotate. Each new phrase decodes left to right from scrambled
// letters, then the underline redraws under it. Every phrase is something each coin really gets. ----
function startHeadline() {
  const el = document.getElementById('h-word'); if (!el) return; const ul = document.getElementById('h-ul').parentNode;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const WORDS = ['market maker', 'dip buyer', 'spike trimmer', 'funded budget', 'steady pulse', 'two-sided book'], ABC = 'abcdefghijklmnopqrstuvwxyz';
  let n = 0, raf = 0;
  const redraw = () => { ul.classList.remove('draw'); void ul.getBoundingClientRect(); ul.classList.add('draw'); };
  function swap() {
    const from = WORDS[n % WORDS.length], to = WORDS[++n % WORDS.length], t0 = performance.now(), DUR = 750;
    ul.classList.remove('draw'); ul.classList.add('gone');
    const step = (now) => {
      const k = Math.min(1, (now - t0) / DUR), len = Math.round(from.length + (to.length - from.length) * Math.min(1, k * 1.6)), lock = Math.floor(k * to.length);
      let out = ''; for (let i = 0; i < len; i++) out += i < lock ? to[i] : (to[i] === ' ' || (!to[i] && from[i] === ' ') ? ' ' : ABC[(Math.random() * 26) | 0]);
      el.textContent = k >= 1 ? to : out;
      if (k < 1) raf = requestAnimationFrame(step); else { ul.classList.remove('gone'); redraw(); }
    };
    cancelAnimationFrame(raf); raf = requestAnimationFrame(step);
  }
  setTimeout(redraw, 900);
  setInterval(() => { if (!document.hidden) swap(); }, 3400);
}
