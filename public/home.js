// Home: every coin together. Same layout as a coin page, totals instead of one coin.
const HTF = [['15s', 15e3], ['1m', 6e4], ['5m', 3e5], ['15m', 9e5], ['1h', 36e5], ['All', 0]];
const HROW = {
  support: ['▲ Support', 'up', 1], pulse: ['• Pulse', 'up', 1], trim: ['▼ Trim', 'down', -1],
  fund: ['◆ Funded', 'amber', 1], launch: ['Launched', 'fg', 0], graduated: ['Graduated', 'fg', 0],
};

function startHome(mount) {
  mount.innerHTML = `
  <div class="tickerbar" id="h-ticker" aria-hidden="true"></div>
  <section class="hero">
    <div class="hero-l rise">
      <div class="livepill"><i></i><span id="h-live">Market maker running</span></div>
      <h1>Every StonkFun coin<br>gets a <em>market maker</em>.</h1>
      <p>Launch a coin paired with a stock, a currency or a meme. Marketware buys its dips and trims its spikes, paid for from Marketware's own treasury.</p>
      <div class="cta"><a class="pbtn solid" href="/launch">Launch a coin</a><a class="pbtn" href="#coins">Browse coins</a><a class="pbtn ghost" href="/how">How it works</a></div>
    </div>
    <div class="tcard rise" style="--d:.08s">
      <div class="tcard-top"><span class="lbl">Treasury</span><span class="sub" id="h-tre-sub"></span></div>
      <div class="big" id="h-tre">0</div>
      <svg class="tspark" viewBox="0 0 300 70" preserveAspectRatio="none"><path id="h-spark" d=""/><path id="h-sparkfill" d=""/></svg>
      <div class="tcard-next"><span>Next funding round</span><b id="h-next">—</b></div>
      <div class="pbar"><i id="h-bar"></i></div>
    </div>
  </section>
  <section class="cards3">
    <div class="scard rise" style="--d:.14s"><div class="lbl">Funded to coins</div><div class="big" id="h-fund">0</div><div class="sub" id="h-fund-sub"></div></div>
    <div class="scard rise" style="--d:.2s"><div class="lbl">Volume by Marketware</div><div class="big" id="h-vol">0</div><div class="sub" id="h-vol-sub"></div></div>
    <div class="scard rise" style="--d:.26s"><div class="lbl">Ready to trade</div><div class="big" id="h-ready">0</div><div class="sub" id="h-ready-sub"></div></div>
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
        <div class="cc-b"><div class="cc-t"><b>$${esc(c.symbol || '')}</b><span class="mc" data-mc="${c.mint}"></span></div>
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
    const sol = (dp) => (v) => bigNum(v, dp) + '<small>SOL</small>';
    if (t.balance == null) document.getElementById('h-tre').textContent = '—'; else roll(document.getElementById('h-tre'), lam(t.balance), sol(3));
    document.getElementById('h-tre-sub').innerHTML = t.address ? `<a href="https://solscan.io/account/${t.address}" target="_blank" rel="noopener">${short(t.address)} ↗</a>` : 'starting up';
    roll(document.getElementById('h-fund'), lam(d.funded), sol(3));
    document.getElementById('h-fund-sub').textContent = `${d.coins} coin${d.coins === 1 ? '' : 's'} live · split equally each round`;
    roll(document.getElementById('h-vol'), lam(d.mm_volume), sol(3));
    document.getElementById('h-vol-sub').textContent = `${d.mm_trades} trades · supports, trims and pulses`;
    roll(document.getElementById('h-ready'), lam(d.ready), sol(3));
    document.getElementById('h-ready-sub').textContent = `in coin budgets · ${fmt(lam(t.free), 3)} SOL more next round`;
    document.getElementById('h-live').textContent = d.coins ? `Making markets on ${d.coins} coin${d.coins === 1 ? '' : 's'}` : 'Ready for the first coin';
    api('/api/coins').then((l) => { coins = l; coinRow(); }).catch(() => {});
    spark(); ticker();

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
  setInterval(countdown, 250);
  window.addEventListener('resize', () => { paint(); coinRow(); });
}
