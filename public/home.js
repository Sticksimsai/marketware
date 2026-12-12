// Home: every coin together. Same layout as a coin page, totals instead of one coin.
const HTF = [['15s', 15e3], ['1m', 6e4], ['5m', 3e5], ['15m', 9e5], ['1h', 36e5], ['All', 0]];
const HROW = {
  support: ['▲ Support', 'up', 1], pulse: ['• Pulse', 'up', 1], trim: ['▼ Trim', 'down', -1],
  fund: ['◆ Funded', 'amber', 1], launch: ['Launched', 'fg', 0], graduated: ['Graduated', 'fg', 0],
};

function startHome(mount) {
  mount.innerHTML = `
  <section class="stats">
    <div class="stat"><div class="lbl amber">Treasury</div><div class="big" id="h-tre">0</div><div class="sub" id="h-tre-sub"></div></div>
    <div class="stat"><div class="lbl">Funded to coins</div><div class="big" id="h-fund">0</div><div class="sub" id="h-fund-sub"></div></div>
    <div class="stat"><div class="lbl">Volume by Marketware</div><div class="big" id="h-vol">0</div><div class="sub" id="h-vol-sub"></div></div>
    <div class="stat"><div class="lbl">Ready to trade</div><div class="big" id="h-ready">0</div><div class="sub" id="h-ready-sub"></div></div>
    <div class="stat right"><div class="lbl">Next funding round</div><div class="big" id="h-next">—</div><div class="segs" id="h-segs"><span></span><span></span><span></span><span></span><span></span></div></div>
  </section>
  <section class="board">
    <div class="chartwrap">
      <div class="tf" id="h-tf">${HTF.map(([l], i) => `<button data-i="${i}" class="${i === 1 ? 'on' : ''}">${l}</button>`).join('')}</div>
      <canvas class="chart" id="h-chart"></canvas>
    </div>
    <div class="tape"><h4>All coins</h4><div id="h-tape"></div></div>
  </section>`;
  let tf = 1, data = null, seen = null;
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
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000), t = Math.floor((left % 1000) / 100);
    document.getElementById('h-next').innerHTML = m ? `${m}<i>:</i>${String(s).padStart(2, '0')}<small>min</small>` : `${s}<i>.${t}</i><small>s</small>`;
    const done = 1 - left / data.fund_every;
    document.querySelectorAll('#h-segs span').forEach((sg, i, all) => sg.classList.toggle('on', done >= (i + 1) / all.length || i === 0));
  }

  async function load() {
    try { data = await api('/api/overview'); } catch { return; }
    const d = data, t = d.treasury || {};
    if (d.sol_usd) SOL_USD = d.sol_usd;
    document.getElementById('h-tre').innerHTML = t.balance == null ? '—' : `<span class="amber">${bigNum(lam(t.balance), 3)}</span><small>SOL</small>`;
    document.getElementById('h-tre-sub').innerHTML = t.address ? `<a href="https://solscan.io/account/${t.address}" target="_blank" rel="noopener">${short(t.address)} ↗</a> · ${fmt(lam(t.free), 3)} SOL for the next round` : 'starting up';
    document.getElementById('h-fund').innerHTML = bigNum(lam(d.funded), 3) + '<small>SOL</small>';
    document.getElementById('h-fund-sub').textContent = `${d.coins} coin${d.coins === 1 ? '' : 's'} live · split equally each round`;
    document.getElementById('h-vol').innerHTML = bigNum(lam(d.mm_volume), 3) + '<small>SOL</small>';
    document.getElementById('h-vol-sub').textContent = `${d.mm_trades} trades · supports, trims and pulses`;
    document.getElementById('h-ready').innerHTML = bigNum(lam(d.ready), 3) + '<small>SOL</small>';
    document.getElementById('h-ready-sub').textContent = 'in coin budgets, waiting for a dip';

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
  setInterval(countdown, 100);
  window.addEventListener('resize', paint);
}
