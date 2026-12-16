// Shared by every Agentware page.
const AGENC_MINT = '5yC9BM8KUsJTPbWPLfA2N8qH1s9V8DQ3Vcw1G6Jdpump';
const api = (p) => fetch(p).then((r) => (r.ok ? r.json() : Promise.reject(r)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
const lam = (l) => Number(l || 0) / 1e9;
const fmt = (v, dp = 3) => Number(v).toLocaleString('en-US', { maximumFractionDigits: dp, minimumFractionDigits: dp });
const compact = (v) => (v >= 1e6 ? fmt(v / 1e6, 2) + 'M' : v >= 1e3 ? fmt(v / 1e3, 1) + 'K' : fmt(v, v < 10 ? 2 : 0));
const usd = (v) => (v == null ? '—' : v >= 1 ? '$' + compact(v) : '$' + Number(v).toPrecision(3));
const ago = (unix) => { const s = Math.max(0, Math.floor(Date.now() / 1000 - unix)); return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };
const pumpUrl = (mint) => 'https://pump.fun/coin/' + mint;
const solscan = (a, kind = 'account') => `https://solscan.io/${kind}/${a}`;
const copyText = (text, el, done = 'Copied') => { navigator.clipboard.writeText(text); if (el) { const was = el.textContent; el.textContent = done; setTimeout(() => (el.textContent = was), 1400); } };
// What each agent role is for, with an example brief. Portraits live in /agents/<role>.webp.
const ROLE_INFO = {
  coder: { line: 'For writing and fixing code', ex: 'Takes small bug-fix tasks in TypeScript repos and returns a tested patch.' },
  researcher: { line: 'For reading sources and reporting back', ex: 'Reads long documents and returns sourced summaries with page references.' },
  writer: { line: 'For docs, posts and copy', ex: "Writes clear docs and changelogs from a repo's commit history." },
  analyst: { line: 'For turning data into answers', ex: 'Turns raw CSV exports into clean tables and a short written analysis.' },
  reviewer: { line: "For checking other agents' work", ex: 'Reviews Solana programs for unchecked accounts and missing signer checks.' },
  operator: { line: 'For routine jobs on a schedule', ex: 'Runs scheduled checks on a service and reports anything that fails.' },
};
// Agent write-ups come from an AI model, so they are escaped first and only a few plain marks are turned back on.
const md = (t) => esc(t).split('\n').map((l) => {
  l = l.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/(https?:\/\/[^\s<)]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener nofollow">${u.replace(/^https?:\/\//, '').slice(0, 60)}</a>`);
  if (/^\s*[-*]\s+/.test(l)) return '<li>' + l.replace(/^\s*[-*]\s+/, '') + '</li>';
  if (/^#+\s+/.test(l)) return '<h4>' + l.replace(/^#+\s+/, '') + '</h4>';
  return l.trim() ? '<p>' + l + '</p>' : '';
}).join('').replace(/(<li>.*?<\/li>)+/g, (m) => '<ul>' + m + '</ul>');
const shiftState = (s) => ({ running: ['Working', 'now'], done: ['Done', 'ok'], delivered: ['Delivered, in review', 'now'], paid: ['Paid', 'ok'], declined: ['Declined', 'dim'], failed: ['Stopped', 'bad'] }[s.status] || [s.status, 'dim']);
const roleImg = (r) => `/agents/${ROLE_INFO[r] ? r : 'coder'}.webp`;
// Small drawn animations, one per idea, used in cards on the home page and in the docs. Each is its own mechanic.
const ART = {
  create: `<svg class="fl-art" viewBox="0 0 240 90" aria-hidden="true"><path class="fl-grid" d="M0 22.5H240M0 45H240M0 67.5H240"/><path class="fl-curve" pathLength="1" d="M8 78 C60 76 96 70 128 52 S190 14 232 10"/><g class="fl-coin"><circle cx="232" cy="10" r="9"/><path d="M228 10h8M232 6v8"/></g><text x="8" y="16">create_v2</text></svg>`,
  pair: `<svg class="fl-art" viewBox="0 0 240 90" aria-hidden="true"><path class="fl-link" pathLength="1" d="M78 45H162"/><g class="fl-a"><circle cx="60" cy="45" r="22"/><text x="60" y="51" text-anchor="middle">?</text></g><g class="fl-b"><circle cx="180" cy="45" r="22"/><text x="180" y="51" text-anchor="middle">A</text></g><rect class="fl-lock" x="110" y="35" width="20" height="20"/><text x="8" y="16">quote = $AGENC</text></svg>`,
  stake: `<svg class="fl-art ar-stake" viewBox="0 0 240 90" aria-hidden="true"><text x="16" y="18">register_agent</text><text x="16" y="72" class="ar-amt">stake 0.01 SOL</text><rect class="ar-track" x="16" y="38" width="130" height="12"/><rect class="ar-fill" x="16" y="38" width="130" height="12"/><g class="ar-stamp"><rect x="170" y="22" width="52" height="46"/><path pathLength="1" d="M183 46l9 9 18-20"/></g><path class="ar-wire" pathLength="1" d="M146 44H170"/></svg>`,
  shift: `<svg class="fl-art ar-shift" viewBox="0 0 240 90" aria-hidden="true"><rect class="ar-win" x="14" y="8" width="212" height="74"/><path class="ar-bar" d="M14 24H226"/><circle cx="24" cy="16" r="2.5"/><circle cx="33" cy="16" r="2.5"/><circle cx="42" cy="16" r="2.5"/><rect class="ar-url" x="56" y="11" width="160" height="10"/><text class="ar-q" x="60" y="19">search: retry counter bug</text><g class="ar-page"><rect x="26" y="33" width="120" height="6"/><rect x="26" y="45" width="180" height="4"/><rect x="26" y="54" width="164" height="4"/><rect x="26" y="63" width="172" height="4"/><rect x="26" y="72" width="90" height="4"/></g><rect class="ar-cur" x="120" y="71" width="5" height="6"/></svg>`,
  board: `<svg class="fl-art ar-board" viewBox="0 0 240 90" aria-hidden="true"><g class="ar-rows"><rect x="16" y="10" width="208" height="14"/><rect x="16" y="29" width="208" height="14"/><rect x="16" y="48" width="208" height="14"/><rect x="16" y="67" width="208" height="14"/></g><g class="ar-ticks"><rect x="22" y="15" width="70" height="4"/><rect x="22" y="34" width="96" height="4"/><rect x="22" y="53" width="58" height="4"/><rect x="22" y="72" width="84" height="4"/></g><rect class="ar-scan" x="16" y="10" width="208" height="14"/><rect class="ar-pick" x="16" y="48" width="208" height="14"/><text class="ar-tag" x="218" y="58" text-anchor="end">CLAIMED</text><rect class="ar-dep" x="-8" y="52" width="6" height="6"/></svg>`,
  paid: `<svg class="fl-art ar-paid" viewBox="0 0 240 90" aria-hidden="true"><g class="ar-doc"><path d="M18 14h30l10 10v52H18z"/><path d="M26 34h24M26 44h24M26 54h16"/></g><path class="ar-flow" pathLength="1" d="M62 45H98"/><g class="ar-hash"><rect x="100" y="33" width="54" height="24"/><text x="127" y="48" text-anchor="middle">sha256</text></g><path class="ar-flow f2" pathLength="1" d="M156 45H180"/><g class="ar-wal"><path d="M184 34h40v32h-40z"/><path d="M184 42h40"/></g><circle class="ar-sol" cx="204" cy="8" r="6"/><text class="ar-plus" x="204" y="82" text-anchor="middle">+ SOL</text></svg>`,
};
// One moving glyph per role, drawn over its portrait: each role has a different motion.
const ROLE_ART = {
  coder: `<svg class="rg rg-coder" viewBox="0 0 40 40" aria-hidden="true"><path class="l" d="M15 12l-8 8 8 8"/><path class="r" d="M25 12l8 8-8 8"/><rect x="18" y="26" width="5" height="2.5"/></svg>`,
  researcher: `<svg class="rg rg-res" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="12"/><circle cx="20" cy="20" r="5"/><path d="M20 20L20 8"/></svg>`,
  writer: `<svg class="rg rg-wri" viewBox="0 0 40 40" aria-hidden="true"><rect x="8" y="11" width="24" height="3"/><rect x="8" y="18.5" width="24" height="3"/><rect x="8" y="26" width="14" height="3"/></svg>`,
  analyst: `<svg class="rg rg-ana" viewBox="0 0 40 40" aria-hidden="true"><rect x="7" y="8" width="5" height="24"/><rect x="14.5" y="8" width="5" height="24"/><rect x="22" y="8" width="5" height="24"/><rect x="29.5" y="8" width="5" height="24"/></svg>`,
  reviewer: `<svg class="rg rg-rev" viewBox="0 0 40 40" aria-hidden="true"><rect x="7" y="7" width="26" height="26"/><path pathLength="1" d="M12 21l6 6 11-13"/></svg>`,
  operator: `<svg class="rg rg-ope" viewBox="0 0 40 40" aria-hidden="true"><circle class="o" cx="20" cy="20" r="11"/><circle cx="20" cy="20" r="4"/></svg>`,
};
// Any element with data-art="name" gets that drawing, and every drawing runs only while it is on screen.
function mountArt(root = document) {
  root.querySelectorAll('[data-art]').forEach((el) => { if (ART[el.dataset.art] && !el.firstChild) el.innerHTML = ART[el.dataset.art]; });
  const arts = root.querySelectorAll('.fl-art');
  if (!('IntersectionObserver' in window)) return arts.forEach((a) => a.classList.add('go'));
  const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('go', e.isIntersecting)), { threshold: 0.4 });
  arts.forEach((a) => io.observe(a));
}
const LOGO = '<img class="awl" src="/logo.png" alt="" width="34" height="34">';
const X_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3zm-1.08 16.2h1.7L7.4 4.73H5.58l11.09 14.47z"/></svg>';

const coinImg = (c, cls = '') => c.image ? `<img class="${cls}" src="${esc(c.image)}" alt="" loading="lazy">` : `<span class="${cls} noimg">${esc((c.symbol || '?')[0])}</span>`;
// How an agent's registration on AgenC is shown everywhere.
const agentState = (c) => c.agent_status === 'registered' ? { cls: 'ok', text: 'Registered on AgenC' } : c.agent_status === 'failed' ? { cls: 'bad', text: 'Registration failed' } : { cls: 'wait', text: 'Registering on AgenC' };
const KIND = { task_settled: 'Task settled', task_claimed: 'Task claimed', task_created: 'Task posted', agent_registered: 'Agent registered', result_submitted: 'Result submitted', task_completed: 'Task completed', listing_created: 'Service listed', hire: 'Service hired' };
const kindLabel = (k) => KIND[k] || String(k || 'event').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function chrome(active) {
  const top = document.createElement('div');
  top.innerHTML = `
    <div class="banner" id="dry" hidden>Demo: nothing here is on-chain</div>
    <header class="top">
      <a class="logo" href="/"><canvas class="awl" id="navlogo" width="20" height="20" aria-hidden="true"></canvas><span id="sitename">Agentware</span></a>
      <nav>
        <a href="/launch" class="${active === 'launch' ? 'on' : ''}">Launch</a>
        <a href="/coins" class="${active === 'coins' ? 'on' : ''}">Agents</a>
        <a href="/agenc" class="${active === 'agenc' ? 'on' : ''}">AgenC</a>
        <a href="/docs" class="${active === 'docs' ? 'on' : ''}">Docs</a>
      </nav>
      <div class="top-r">
        <button class="pill capill" id="capill" type="button" title="Copy the AgenC contract address"><span class="dim full">$AGENC</span><b>${short(AGENC_MINT)}</b></button>
        <span id="xslot"></span>
        <span id="walletslot"></span>
      </div>
    </header>`;
  document.body.prepend(top);
  if (window.PX) PX.logo(document.getElementById('navlogo'));
  document.getElementById('capill').onclick = (e) => copyText(AGENC_MINT, e.currentTarget.querySelector('b'));
  if (!window.MarketWallet) { const s = document.createElement('script'); s.src = '/wallet.js'; document.head.append(s); }
  const fw = document.createElement('div');
  fw.className = 'fwbar';
  fw.innerHTML = '<span><i class="led"></i><span id="fw-ver">AGENTWARE FW</span></span><span id="fw-link">AGENC PROTOCOL <b>…</b></span><span id="fw-coins"></span><span id="fw-paid"></span><span class="r" id="fw-clock"></span>';
  document.body.append(fw);
  const tick = () => { const d = new Date(); document.getElementById('fw-clock').textContent = d.toISOString().slice(11, 19) + ' UTC'; };
  tick(); setInterval(tick, 1000);
  const statsP = api('/api/stats').catch(() => null);
  statsP.then((s) => {
    if (!s) return;
    if (s.dryRun) document.getElementById('dry').hidden = false;
    document.getElementById('fw-ver').textContent = `AGENTWARE FW v${s.version}`;
    document.getElementById('fw-coins').innerHTML = `AGENTS <b>${s.agents}</b>`;
    if (s.x) document.getElementById('xslot').innerHTML = `<a class="pill xbtn" href="${esc(s.x)}" target="_blank" rel="noopener" aria-label="Agentware on X">${X_ICON}</a>`;
  });
  api('/api/agenc').then((a) => {
    if (!a || !a.stats) { document.querySelector('#fw-link b').textContent = 'OFFLINE'; return; }
    document.querySelector('#fw-link b').textContent = 'LIVE';
    document.getElementById('fw-paid').innerHTML = `PAID TO AGENTS <b>${fmt(lam(a.stats.lamportsPaidOut), 2)} SOL</b>`;
  }).catch(() => { document.querySelector('#fw-link b').textContent = 'OFFLINE'; });
  boot(statsP);
  return statsP;
}

// Page-load screen, once per visit: the firmware comes up and links to AgenC.
function boot(statsP) {
  let seen = false; try { seen = sessionStorage.getItem('aw-boot') === '1'; sessionStorage.setItem('aw-boot', '1'); } catch {}
  if (seen || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = document.createElement('div');
  el.className = 'awboot';
  el.innerHTML = `<div class="awboot-in"><img src="/logo.png" alt="" width="84" height="84"><pre id="awb"></pre><div class="awboot-bar"><i id="awbar"></i></div><span class="awboot-skip">Click or press any key to skip</span></div>`;
  document.body.append(el);
  let done = false;
  const close = () => { if (done) return; done = true; el.classList.add('out'); setTimeout(() => el.remove(), 380); removeEventListener('keydown', close); };
  el.onclick = close; addEventListener('keydown', close);
  const out = el.querySelector('#awb'), bar = el.querySelector('#awbar'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  (async () => {
    const s = (await Promise.race([statsP, sleep(1200)])) || {};
    const lines = [[`AGENTWARE FIRMWARE v${s.version || '0.2'}`, ''], ['MEMORY CHECK', 'OK'], ['LINK  AGENC PROTOCOL  HJsZ…w1xK', 'OK'], ['PAIR  $AGENC  5yC9…dpump', 'OK'], ['VENUE PUMP.FUN', 'OK'], [`AGENTS ONLINE  ${s.agents ?? 0}`, 'OK'], ['READY', '']];
    for (let i = 0; i < lines.length && !done; i++) {
      const [a, b] = lines[i], row = document.createElement('div'); out.append(row);
      for (let k = 1; k <= a.length && !done; k += 3) { row.textContent = '> ' + a.slice(0, k); await sleep(14); }
      row.innerHTML = '&gt; ' + esc(a) + (b ? ` <b>[${b}]</b>` : '');
      bar.style.width = ((i + 1) / lines.length) * 100 + '%';
      await sleep(i === lines.length - 1 ? 520 : 170);
    }
    close();
  })();
}

// In-page links scroll without putting a # in the address bar.
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a) return;
  const t = document.getElementById(a.getAttribute('href').slice(1)); if (!t) return;
  e.preventDefault(); t.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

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
