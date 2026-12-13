// How-it-works animations: scroll reveals, the funding-round canvas, the live rules simulation, the demo tape.
(function () {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); } }), { threshold: 0.15 });
  document.querySelectorAll('.rv').forEach((el) => io.observe(el));
  const C = { up: '#5b8cff', down: '#ff5c7a', fg: '#e8f1ff', dim: '#7d8bb0', line: '#1a2644', bg2: '#070c1a' };
  const visible = (cv) => { const r = cv.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };

  const coinDot = (ctx, x, y, r) => { const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); g.addColorStop(0, '#d6e2ff'); g.addColorStop(1, '#3a63d8'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  const loop = (cv, fn) => { let last = performance.now(); const f = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; if (visible(cv)) fn(dt, now / 1000); if (!still) requestAnimationFrame(f); }; f(last); };

  // ---- Hero: the whole system running. SOL arrives from the bot, the treasury's balance counts up,
  // each round it pays the coins, and every coin spends its budget as marked buys on its own chart. ----
  (function flow() {
    const cv = document.getElementById('cv-flow'); if (!cv) return;
    const coins = [['$CHIP', 'NVDAX'], ['$NIGHT', 'SPYX'], ['$BAG', 'STONK']].map(([n, p]) => ({ n, p, budget: 0.12, shown: 0.12, px: Array.from({ length: 34 }, (_, i) => 1 + Math.sin(i / 3 + n.length) * 0.03), marks: [], flash: 0, wait: Math.random() * 2 }));
    let bal = 0.4, shown = 0.4, pulse = 0, emit = 0, round = 3.5; const pk = [];
    loop(cv, (dt, t) => {
      const { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
      const bx = 8, bw = 84, bh = 62, cy = h / 2, tx = w * 0.44, tr = Math.min(52, w * 0.11), cw = Math.min(150, w * 0.3), ch = 78, cx = w - cw - 4;
      const cys = [h * 0.17, h * 0.5, h * 0.83];
      const inP = (k) => [bx + bw + (tx - tr - bx - bw) * k, cy + Math.sin(k * Math.PI * 2) * 5];
      const outP = (i, k) => bez(tx + tr, cy, tx + tr + 60, cy, cx - 60, cys[i], cx, cys[i], k);
      // step
      emit -= dt; if (emit <= 0) { emit = 0.75; pk.push({ k: 0, i: -1, v: 0.05 }); }
      round -= dt;
      if (round <= 0) { round = 5.2; const each = Math.max(0, bal - 0.1) / 3; if (each > 0.01) { bal -= each * 3; coins.forEach((_, i) => { for (let j = 0; j < 4; j++) pk.push({ k: -j * 0.09, i, v: each / 4 }); }); pulse = 1; } }
      for (let i = pk.length - 1; i >= 0; i--) { const p = pk[i]; p.k += dt * (p.i < 0 ? 0.55 : 0.8);
        if (p.k >= 1) { if (p.i < 0) { bal += p.v; pulse = Math.max(pulse, 0.6); } else { coins[p.i].budget += p.v; coins[p.i].flash = 1; } pk.splice(i, 1); } }
      shown += (bal - shown) * Math.min(1, dt * 6); pulse = Math.max(0, pulse - dt * 1.4);
      coins.forEach((c) => {
        c.wait -= dt; c.flash = Math.max(0, c.flash - dt * 1.5); c.shown += (c.budget - c.shown) * Math.min(1, dt * 6);
        if (c.wait <= 0) { c.wait = 0.5 + Math.random() * 0.5; let v = c.px.at(-1) * (1 + (Math.random() - 0.52) * 0.035);
          const avg = c.px.slice(-12).reduce((a, b) => a + b, 0) / 12;
          if (v < avg * 0.985 && c.budget > 0.03) { c.budget -= c.budget * 0.3; v *= 1.02; c.marks.push(c.px.length); }
          c.px.push(Math.max(0.8, Math.min(1.25, v))); if (c.px.length > 34) { c.px.shift(); c.marks = c.marks.map((m) => m - 1).filter((m) => m > 0); } }
      });
      // wires
      ctx.lineWidth = 1.5; ctx.strokeStyle = C.line; ctx.setLineDash([4, 6]); ctx.lineDashOffset = -t * 18;
      ctx.beginPath(); for (let k = 0; k <= 1.001; k += 0.05) { const p = inP(k); ctx[k ? 'lineTo' : 'moveTo'](p[0], p[1]); } ctx.stroke();
      coins.forEach((_, i) => { ctx.beginPath(); for (let k = 0; k <= 1.001; k += 0.05) { const p = outP(i, k); ctx[k ? 'lineTo' : 'moveTo'](p[0], p[1]); } ctx.stroke(); });
      ctx.setLineDash([]);
      // packets with a short trail
      for (const p of pk) { if (p.k < 0) continue; for (let s2 = 3; s2 >= 0; s2--) { const k = Math.max(0, p.k - s2 * 0.03), q = p.i < 0 ? inP(k) : outP(p.i, k); ctx.globalAlpha = 1 - s2 * 0.26; coinDot(ctx, q[0], q[1], (p.i < 0 ? 5 : 4) - s2 * 0.8); } ctx.globalAlpha = 1; }
      // bot
      ctx.fillStyle = C.bg2; ctx.strokeStyle = C.line; rr(ctx, bx, cy - bh / 2, bw, bh, 16); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'center'; ctx.fillStyle = C.fg; ctx.font = '600 13px Sora, sans-serif'; ctx.fillText('Bot', bx + bw / 2, cy - 4);
      ctx.fillStyle = C.dim; ctx.font = '10px JetBrains Mono, monospace'; ctx.fillText('sends SOL', bx + bw / 2, cy + 13);
      for (let i = 0; i < 3; i++) { ctx.fillStyle = (Math.floor(t * 3) % 3) === i ? C.up : C.line; ctx.fillRect(bx + bw / 2 - 10 + i * 8, cy + 20, 5, 3); }
      // treasury
      if (pulse > 0) { ctx.strokeStyle = `rgba(91,140,255,${pulse * 0.6})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(tx, cy, tr + 8 + (1 - pulse) * 16, 0, 7); ctx.stroke(); }
      ctx.fillStyle = C.bg2; ctx.beginPath(); ctx.arc(tx, cy, tr, 0, 7); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(tx, cy, tr - 2, 0, 7); ctx.clip(); const lvl = Math.min(0.9, shown / 1.1), top = cy + tr - 2 * tr * lvl;
      ctx.fillStyle = 'rgba(91,140,255,.22)'; ctx.beginPath(); ctx.moveTo(tx - tr, cy + tr); for (let x = -tr; x <= tr; x += 4) ctx.lineTo(tx + x, top + Math.sin(x / 9 + t * 2.4) * 2.2); ctx.lineTo(tx + tr, cy + tr); ctx.fill(); ctx.restore();
      ctx.strokeStyle = C.up; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(tx, cy, tr, 0, 7); ctx.stroke();
      ctx.strokeStyle = C.line; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(tx, cy, tr + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2); ctx.stroke(); // round timer
      ctx.strokeStyle = C.up; ctx.beginPath(); ctx.arc(tx, cy, tr + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - round / 5.2)); ctx.stroke();
      ctx.fillStyle = C.dim; ctx.font = '10px JetBrains Mono, monospace'; ctx.fillText('Treasury', tx, cy - 12);
      ctx.fillStyle = C.fg; ctx.font = '500 16px JetBrains Mono, monospace'; ctx.fillText(shown.toFixed(2), tx, cy + 7);
      ctx.fillStyle = C.dim; ctx.font = '10px JetBrains Mono, monospace'; ctx.fillText('SOL', tx, cy + 21);
      // coin cards with their own little charts
      coins.forEach((c, i) => {
        const y = cys[i] - ch / 2;
        ctx.fillStyle = C.bg2; ctx.strokeStyle = c.flash > 0 ? `rgba(91,140,255,${0.3 + c.flash * 0.7})` : C.line; ctx.lineWidth = 1.5; rr(ctx, cx, y, cw, ch, 14); ctx.fill(); ctx.stroke();
        ctx.textAlign = 'left'; ctx.fillStyle = C.fg; ctx.font = '600 12px Sora, sans-serif'; ctx.fillText(c.n, cx + 12, y + 20);
        ctx.textAlign = 'right'; ctx.fillStyle = C.dim; ctx.font = '9.5px JetBrains Mono, monospace'; ctx.fillText(c.p, cx + cw - 12, y + 20);
        const lo = Math.min(...c.px), hi = Math.max(...c.px), sx = (j) => cx + 12 + (j / 33) * (cw - 24), sy = (v) => y + 30 + (1 - (v - lo) / (hi - lo || 1)) * 24;
        ctx.strokeStyle = C.fg; ctx.lineWidth = 1.4; ctx.lineJoin = 'round'; ctx.beginPath(); c.px.forEach((v, j) => ctx[j ? 'lineTo' : 'moveTo'](sx(j), sy(v))); ctx.stroke();
        ctx.fillStyle = C.up; for (const m of c.marks) if (c.px[m] != null) { ctx.beginPath(); ctx.moveTo(sx(m), sy(c.px[m]) + 4); ctx.lineTo(sx(m) - 3.5, sy(c.px[m]) + 10); ctx.lineTo(sx(m) + 3.5, sy(c.px[m]) + 10); ctx.fill(); }
        ctx.fillStyle = C.line; rr(ctx, cx + 12, y + ch - 10, cw - 24, 3, 2); ctx.fill();
        ctx.fillStyle = C.up; rr(ctx, cx + 12, y + ch - 10, (cw - 24) * Math.min(1, c.shown / 0.45), 3, 2); ctx.fill();
        ctx.textAlign = 'center';
      });
    });
  })();

  // ---- Launch: a pointer fills in the form, picks the pair, signs, and the coin goes live with its first candles ----
  (function launchSim() {
    const root = document.getElementById('lsim'); if (!root) return;
    const $ = (id) => document.getElementById(id), cur = $('ls-cur'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const to = async (el, dx = 0.5, dy = 0.6) => { const a = root.getBoundingClientRect(), b = el.getBoundingClientRect(); cur.style.transform = `translate(${b.left - a.left + b.width * dx}px, ${b.top - a.top + b.height * dy}px)`; await sleep(620); };
    const click = async (el) => { cur.classList.add('down'); el.classList.add('press'); await sleep(170); cur.classList.remove('down'); el.classList.remove('press'); await sleep(140); };
    const type = async (el, txt) => { el.parentElement.classList.add('focus'); for (const ch of txt) { el.textContent += ch; await sleep(55 + Math.random() * 60); } await sleep(160); el.parentElement.classList.remove('focus'); };
    let candles = [], cvRun = false;
    function chart() {
      const cv = $('ls-cv'), { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
      if (!candles.length) return;
      const hi = Math.max(...candles.map((c) => c.h)), lo = Math.min(...candles.map((c) => c.l)), slot = w / 22, Y = (p) => 6 + (1 - (p - lo) / (hi - lo || 1)) * (h - 20);
      candles.forEach((c, i) => { const x = i * slot + slot / 2, col = c.c >= c.o ? C.up : C.down, g = c.g; ctx.strokeStyle = col; ctx.fillStyle = col;
        const m = Y((c.o + c.c) / 2), yy = (p) => m + (Y(p) - m) * g;
        ctx.beginPath(); ctx.moveTo(x, yy(c.h)); ctx.lineTo(x, yy(c.l)); ctx.stroke(); const t = Math.min(yy(c.o), yy(c.c)); rr(ctx, x - slot * 0.3, t, slot * 0.6, Math.max(1.5, Math.abs(yy(c.o) - yy(c.c))), 1.5); ctx.fill();
        if (c.mm) { ctx.fillStyle = C.up; ctx.beginPath(); ctx.moveTo(x, yy(c.l) + 4); ctx.lineTo(x - 4, yy(c.l) + 11); ctx.lineTo(x + 4, yy(c.l) + 11); ctx.fill(); } });
    }
    async function live() {
      candles = []; let p = 1;
      for (let i = 0; i < 22 && cvRun; i++) {
        const o = p, dip = i === 9 || i === 15; p *= 1 + (dip ? -0.032 : (Math.random() - 0.4) * 0.045); const mm = i === 10 || i === 16; if (mm) p *= 1.03;
        const c = { o, c: p, h: Math.max(o, p) * 1.008, l: Math.min(o, p) * 0.992, g: 0, mm }; candles.push(c);
        if (mm) { $('ls-mm').innerHTML = `<b>▲ Support</b> Marketware bought ${(0.01 + Math.random() * 0.02).toFixed(3)} SOL`; $('ls-mm').classList.remove('show'); void $('ls-mm').offsetWidth; $('ls-mm').classList.add('show'); }
        for (let f = 0; f < 8; f++) { c.g = 1 - Math.pow(1 - (f + 1) / 8, 3); chart(); await sleep(22); }
      }
    }
    async function run() {
      for (;;) {
        root.className = 'lsim'; $('ls-name').textContent = ''; $('ls-tick').textContent = ''; $('ls-pick').classList.remove('on'); $('ls-pic').classList.remove('on'); $('ls-mm').classList.remove('show'); cvRun = false;
        cur.style.transform = 'translate(250px, 250px)'; await sleep(500);
        while (!visible(root)) await sleep(500);
        await to($('ls-pic')); await click($('ls-pic')); $('ls-pic').classList.add('on'); await sleep(350);
        await to($('ls-fn'), 0.3); await click($('ls-fn')); await type($('ls-name'), 'Chip Desk');
        await to($('ls-ft'), 0.3); await click($('ls-ft')); await type($('ls-tick'), 'CHIP');
        await to($('ls-pick')); await click($('ls-pick')); $('ls-pick').classList.add('on'); await sleep(450);
        await to($('ls-btn')); await click($('ls-btn')); root.classList.add('sign'); await sleep(650);
        await to($('ls-ok')); await click($('ls-ok')); root.classList.remove('sign'); root.classList.add('live'); cur.style.transform = 'translate(330px, 300px)';
        await sleep(450); cvRun = true; await live(); await sleep(2600);
      }
    }
    if (still) { root.classList.add('live'); cvRun = true; candles = Array.from({ length: 22 }, (_, i) => { const o = 1 + i * 0.01, c = o * 1.012; return { o, c, h: c * 1.01, l: o * 0.99, g: 1, mm: i === 10 }; }); chart(); } else run();
  })();

  // ---- Funding round: SOL drips into the treasury; when the clock runs out a valve opens and the
  // balance beyond the reserve pours equally into each coin's budget, which then drains as it trades ----
  (function fund() {
    const cv = document.getElementById('cv-fund'); if (!cv) return;
    const names = ['$CHIP', '$NIGHT', '$BAG', '$TEND'], lv = [0.3, 0.18, 0.42, 0.25], sh = [...lv], pop = names.map(() => 0);
    const CYC = 7; let clock = 0, tank = 0.25, tsh = 0.25, drops = [], dropT = 0, share = 0, ticks = [];
    loop(cv, (dt, t) => {
      const { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
      clock += dt; const ph = clock / CYC, pouring = ph >= 0.72;
      if (ph >= 1) { clock = 0; }
      const cx = w / 2, tw = Math.min(210, w * 0.46), th = 78, ty = 44, n = names.length, gap = 14, bw = Math.min(88, (w - 32 - gap * (n - 1)) / n), bh = 78, by = h - bh - 30, x0 = cx - (n * bw + (n - 1) * gap) / 2;
      // inflow
      dropT -= dt; if (!pouring && dropT <= 0) { dropT = 0.38; drops.push({ x: cx + (Math.random() - 0.5) * tw * 0.5, y: 6, v: 40 }); }
      const surf = () => ty + th - th * (0.1 + 0.82 * Math.min(1, tsh));
      drops = drops.filter((d) => { d.v += 520 * dt; d.y += d.v * dt; if (d.y >= surf()) { tank = Math.min(1, tank + 0.035); return false; } return true; });
      if (pouring) { if (share === 0) { share = Math.max(0, tank - 0.12) / n; pop.fill(1); } const rate = dt / (CYC * 0.28); tank = Math.max(0.12, tank - share * n * rate); lv.forEach((_, i) => { lv[i] = Math.min(0.95, lv[i] + share * rate * 1.6); }); }
      else { share = 0; lv.forEach((_, i) => { const sp = dt * 0.035 * (1 + i * 0.35); if (lv[i] > 0.1) { lv[i] -= sp; if (Math.random() < dt * (1.2 + i * 0.4)) ticks.push({ i, y: 0, a: 1 }); } }); }
      tsh += (tank - tsh) * Math.min(1, dt * 8); sh.forEach((_, i) => { sh[i] += (lv[i] - sh[i]) * Math.min(1, dt * 8); pop[i] = Math.max(0, pop[i] - dt * 0.5); });
      // labels above the tank, never under the water
      ctx.textAlign = 'left'; ctx.fillStyle = C.fg; ctx.font = '600 13px Sora, sans-serif'; ctx.fillText('Treasury', cx - tw / 2, ty - 14);
      ctx.textAlign = 'right'; ctx.fillStyle = pouring ? C.up : C.dim; ctx.font = '11px JetBrains Mono, monospace';
      ctx.fillText(pouring ? 'funding round' : `next round ${Math.max(1, Math.ceil((0.72 - ph) / 0.72 * 15))} min`, cx + tw / 2, ty - 14);
      // tank
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; rr(ctx, cx - tw / 2, ty, tw, th, 14); ctx.fill(); ctx.stroke();
      ctx.save(); rr(ctx, cx - tw / 2, ty, tw, th, 14); ctx.clip(); const s0 = surf();
      const g = ctx.createLinearGradient(0, s0, 0, ty + th); g.addColorStop(0, 'rgba(91,140,255,.7)'); g.addColorStop(1, 'rgba(91,140,255,.18)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx - tw / 2, ty + th); for (let x = 0; x <= tw; x += 5) ctx.lineTo(cx - tw / 2 + x, s0 + Math.sin(x / 16 + t * 3) * 2 + Math.sin(x / 7 - t * 2) * 0.8); ctx.lineTo(cx + tw / 2, ty + th); ctx.fill();
      const ry = ty + th - th * 0.2; ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(232,241,255,.4)'; ctx.beginPath(); ctx.moveTo(cx - tw / 2, ry); ctx.lineTo(cx + tw / 2, ry); ctx.stroke(); ctx.setLineDash([]); ctx.restore();
      ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(232,241,255,.6)'; ctx.font = '9px JetBrains Mono, monospace'; ctx.fillText('reserve', cx + tw / 2 + 6, ry + 3);
      ctx.textAlign = 'center'; ctx.fillStyle = C.fg; ctx.font = '500 15px JetBrains Mono, monospace'; ctx.fillText((tsh * 3).toFixed(2) + ' SOL', cx, ty + 24);
      for (const d of drops) coinDot(ctx, d.x, d.y, 3.5);
      // pipes
      names.forEach((nm, i) => {
        const bx = x0 + i * (bw + gap), mid = bx + bw / 2, a = [cx, ty + th], b2 = [mid, by];
        ctx.strokeStyle = C.line; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.bezierCurveTo(a[0], a[1] + 46, b2[0], b2[1] - 46, b2[0], b2[1]); ctx.stroke();
        if (pouring) { ctx.strokeStyle = C.up; ctx.lineWidth = 3; ctx.setLineDash([10, 9]); ctx.lineDashOffset = -t * 90; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.bezierCurveTo(a[0], a[1] + 46, b2[0], b2[1] - 46, b2[0], b2[1]); ctx.stroke(); ctx.setLineDash([]); }
        ctx.lineCap = 'butt'; ctx.lineWidth = 1.5;
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.strokeStyle = pop[i] > 0.5 ? C.up : C.line; rr(ctx, bx, by, bw, bh, 12); ctx.fill(); ctx.stroke();
        ctx.save(); rr(ctx, bx, by, bw, bh, 12); ctx.clip(); ctx.fillStyle = 'rgba(91,140,255,.3)'; const fy = by + bh * (1 - sh[i]); ctx.beginPath(); ctx.moveTo(bx, by + bh); for (let x = 0; x <= bw; x += 5) ctx.lineTo(bx + x, fy + Math.sin(x / 10 + t * 2.5 + i) * 1.4); ctx.lineTo(bx + bw, by + bh); ctx.fill(); ctx.restore();
        ctx.fillStyle = C.fg; ctx.font = '500 11px JetBrains Mono, monospace'; ctx.fillText((sh[i] * 2).toFixed(2), mid, by + 18);
        ctx.fillStyle = C.fg; ctx.font = '600 12px Sora, sans-serif'; ctx.fillText(nm, mid, by + bh + 18);
        if (pop[i] > 0 && share > 0) { ctx.globalAlpha = Math.min(1, pop[i] * 2); ctx.fillStyle = C.up; ctx.font = '500 11px JetBrains Mono, monospace'; ctx.fillText('+' + (share * 3.2).toFixed(2), mid, by + 34 - (1 - pop[i]) * 8); ctx.globalAlpha = 1; }
      });
      // each spend leaves the bucket as a small buy mark
      ticks = ticks.filter((k) => { k.y += dt * 26; k.a -= dt * 1.3; if (k.a <= 0) return false; const mid = x0 + k.i * (bw + gap) + bw - 12; ctx.globalAlpha = k.a; ctx.fillStyle = C.up; ctx.font = '10px JetBrains Mono, monospace'; ctx.fillText('▲', mid, by + bh - 8 - k.y); ctx.globalAlpha = 1; return true; });
    });
  })();
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
  function bez(x0, y0, x1, y1, x2, y2, x3, y3, t) { const u = 1 - t; return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]; }

  // ---- The rules, live: a random-walk price, its average, and the three rules firing ----
  (function mm() {
    const cv = document.getElementById('cv-mm'); if (!cv) return;
    const N = 150; let price = 1, ema = 1, budget = 1, held = 0, tick = 0, lastTrade = -99, lastPulse = 0, drift = 0;
    const pts = [], marks = [], log = [];
    const say = (k, txt, cls) => { log.unshift(`<div class="${cls}"><b>${k}</b>${txt}</div>`); log.length = Math.min(log.length, 7); document.getElementById('sim-log').innerHTML = log.join(''); };
    function step() {
      tick++;
      if (tick % 40 === 0) drift = (Math.random() - 0.5) * 0.012;
      price *= 1 + drift + (Math.random() - 0.5) * 0.022; price = Math.max(0.55, Math.min(1.7, price));
      ema += 0.05 * (price - ema);
      const cooled = tick - lastTrade > 6;
      if (cooled && price < ema * 0.98 && budget > 0.02) { const a = budget * 0.15; budget -= a; held += a / price; price *= 1.012; lastTrade = tick; marks.push({ i: pts.length, k: 'support' }); say('▲ Support', ` bought ${a.toFixed(3)} SOL`, 'up'); }
      else if (cooled && held > 0.001 && price > ema * 1.04) { const tk = held * 0.2; held -= tk; budget += tk * price; price *= 0.99; lastTrade = tick; marks.push({ i: pts.length, k: 'trim' }); say('▼ Trim', ` sold ${(tk * price).toFixed(3)} SOL`, 'down'); }
      else if (tick - lastPulse > 22 && budget > 0.02) { const a = budget * 0.03; budget -= a; held += a / price; lastPulse = tick; marks.push({ i: pts.length, k: 'pulse' }); say('• Pulse', ` bought ${a.toFixed(3)} SOL`, ''); }
      if (budget < 0.06 && held < 0.01) { budget += 0.6; say('◆ Funded', ' +0.600 SOL from the treasury', 'amber'); }
      pts.push([price, ema]);
      if (pts.length > N) { pts.shift(); marks.forEach((m) => m.i--); while (marks.length && marks[0].i < 0) marks.shift(); }
      document.getElementById('sim-b').textContent = budget.toFixed(3) + ' SOL';
      document.getElementById('sim-h').textContent = (held * price).toFixed(3) + ' SOL';
    }
    function draw() {
      const { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
      if (pts.length < 2) return;
      const all = pts.flatMap((p) => [p[0], p[1] * 0.98, p[1] * 1.04]); let hi = Math.max(...all), lo = Math.min(...all); const pad = (hi - lo) * 0.12; hi += pad; lo -= pad;
      const X = (i) => (i / (N - 1)) * (w - 70), Y = (v) => 14 + (1 - (v - lo) / (hi - lo)) * (h - 34);
      // trigger band between -4% and +8% of the average
      ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(p[1] * 1.04))); for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(X(i), Y(pts[i][1] * 0.98)); ctx.closePath(); ctx.fillStyle = 'rgba(125,139,176,.08)'; ctx.fill();
      const line = (f, col, lw, dash) => { ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(f(p)))); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]); };
      line((p) => p[1] * 1.04, 'rgba(255,92,122,.5)', 1, [4, 5]); line((p) => p[1] * 0.98, 'rgba(91,140,255,.5)', 1, [4, 5]);
      line((p) => p[1], C.dim, 1.2); line((p) => p[0], C.fg, 2);
      const last = pts.length - 1, lx = X(last);
      ctx.font = '10px JetBrains Mono, monospace'; ctx.textAlign = 'left';
      ctx.fillStyle = C.down; ctx.fillText('+4% trim', lx + 8, Y(pts[last][1] * 1.04) + 3);
      ctx.fillStyle = C.up; ctx.fillText('−2% support', lx + 8, Y(pts[last][1] * 0.98) + 3);
      ctx.fillStyle = C.dim; ctx.fillText('average', lx + 8, Y(pts[last][1]) + 3);
      ctx.fillStyle = C.fg; ctx.beginPath(); ctx.arc(lx, Y(pts[last][0]), 4, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(232,241,255,.35)'; ctx.beginPath(); ctx.arc(lx, Y(pts[last][0]), 4 + (tick % 10) * 0.9, 0, 7); ctx.stroke();
      ctx.textAlign = 'center'; ctx.font = '12px JetBrains Mono, monospace';
      for (const m of marks) { if (m.i < 0 || m.i > last) continue; const x = X(m.i), y = Y(pts[m.i][0]);
        if (m.k === 'trim') { ctx.fillStyle = C.down; ctx.fillText('▼', x, y - 10); } else { ctx.fillStyle = m.k === 'pulse' ? C.dim : C.up; ctx.fillText(m.k === 'pulse' ? '•' : '▲', x, y + 18); } }
    }
    for (let i = 0; i < N; i++) step();
    draw();
    if (!still) setInterval(() => { if (visible(cv)) { step(); draw(); } }, 110);
    addEventListener('resize', draw);
  })();

  // ---- One small chart per rule: a fixed price path replays, and the rule stamps its mark where it fires ----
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

  // ---- Demo tape ----
  (function tape() {
    const el = document.getElementById('tapedemo'); if (!el) return;
    const kinds = [['▲ Support', 'up', '+'], ['• Pulse', 'up', '+'], ['• Pulse', 'up', '+'], ['▼ Trim', 'down', '−'], ['Buy 7xKp…9mQa', 'up', '+'], ['Sell Fh2c…Lw8T', 'down', '−'], ['◆ Funded', 'amber', '+']];
    const rows = [];
    const add = () => { const k = kinds[Math.floor(Math.random() * kinds.length)], d = new Date(), p = (n) => String(n).padStart(2, '0');
      rows.unshift(`<div class="row ${k[0][0] === 'B' || k[0][0] === 'S' ? '' : 'ours'} fresh"><span class="t">${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}</span><span class="who ${k[1] === 'amber' ? 'amber' : ''}">${k[0]}</span><span class="amt ${k[1]}">${k[2]}${(0.005 + Math.random() * 0.2).toFixed(3)} SOL</span><span class="x">↗</span></div>`);
      rows.length = Math.min(rows.length, 9); el.innerHTML = rows.join(''); };
    for (let i = 0; i < 9; i++) add();
    if (!still) setInterval(() => { if (visible(el)) add(); }, 1400);
  })();
})();
