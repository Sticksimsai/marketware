// How-it-works animations: scroll reveals, the funding-round canvas, the live rules simulation, the demo tape.
(function () {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); } }), { threshold: 0.15 });
  document.querySelectorAll('.rv').forEach((el) => io.observe(el));
  const C = { up: '#5fe3b0', down: '#ff5c7a', fg: '#eef6f4', dim: '#7f9796', line: '#1d3336', bg2: '#0a1417' };
  const visible = (cv) => { const r = cv.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };

  // ---- Funding round: the treasury fills, then splits equally into coin budgets ----
  (function fund() {
    const cv = document.getElementById('cv-fund'); if (!cv) return;
    const names = ['$CHIP', '$NIGHT', '$BAG', '$TEND'];
    let t = 0; const lv = names.map(() => 0.15 + Math.random() * 0.2);
    function draw() {
      if (visible(cv)) {
        const { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
        const cyc = 6, ph = (t % cyc) / cyc; // 0..0.7 fill, 0.7..1 split
        const fill = ph < 0.7 ? ph / 0.7 : 1 - (ph - 0.7) / 0.3;
        const cx = w / 2, ty = 26, tw = Math.min(220, w * 0.5), th = 74;
        // treasury tank
        ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; rr(ctx, cx - tw / 2, ty, tw, th, 16); ctx.stroke();
        ctx.save(); rr(ctx, cx - tw / 2, ty, tw, th, 16); ctx.clip();
        const fh = th * (0.12 + 0.8 * fill);
        const g = ctx.createLinearGradient(0, ty + th - fh, 0, ty + th); g.addColorStop(0, 'rgba(95,227,176,.75)'); g.addColorStop(1, 'rgba(95,227,176,.2)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx - tw / 2, ty + th);
        for (let x = 0; x <= tw; x += 6) ctx.lineTo(cx - tw / 2 + x, ty + th - fh + Math.sin(x / 18 + t * 3) * 2.5);
        ctx.lineTo(cx + tw / 2, ty + th); ctx.fill(); ctx.restore();
        ctx.fillStyle = C.fg; ctx.font = '600 13px Sora, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Treasury', cx, ty + 30);
        ctx.fillStyle = C.dim; ctx.font = '11px JetBrains Mono, monospace';
        const left = ph < 0.7 ? Math.ceil((0.7 - ph) / 0.7 * 15) : 0;
        ctx.fillText(ph < 0.7 ? `next round in ${left} min` : 'funding round', cx, ty + 48);
        // coin buckets
        const n = names.length, gap = 14, bw = Math.min(92, (w - 40 - gap * (n - 1)) / n), by = h - 118, bh = 84, x0 = cx - (n * bw + (n - 1) * gap) / 2;
        names.forEach((nm, i) => {
          const bx = x0 + i * (bw + gap), mid = bx + bw / 2;
          ctx.strokeStyle = C.line; ctx.setLineDash([3, 5]); ctx.beginPath(); ctx.moveTo(cx, ty + th); ctx.bezierCurveTo(cx, ty + th + 50, mid, by - 50, mid, by); ctx.stroke(); ctx.setLineDash([]);
          if (ph >= 0.7) { // drops travelling down
            const k = (ph - 0.7) / 0.3;
            for (let d = 0; d < 3; d++) { const kk = (k + d * 0.22) % 1; const p = bez(cx, ty + th, cx, ty + th + 50, mid, by - 50, mid, by, kk); ctx.fillStyle = C.up; ctx.beginPath(); ctx.arc(p[0], p[1], 3.5, 0, 7); ctx.fill(); }
            lv[i] = Math.min(0.92, lv[i] + 0.004);
          } else lv[i] = Math.max(0.12, lv[i] - 0.0009 * (1 + i * 0.3)); // budgets get spent between rounds
          ctx.strokeStyle = C.line; rr(ctx, bx, by, bw, bh, 12); ctx.stroke();
          ctx.save(); rr(ctx, bx, by, bw, bh, 12); ctx.clip(); ctx.fillStyle = 'rgba(95,227,176,.28)'; ctx.fillRect(bx, by + bh * (1 - lv[i]), bw, bh); ctx.restore();
          ctx.fillStyle = C.fg; ctx.font = '600 12px Sora, sans-serif'; ctx.fillText(nm, mid, by + bh + 18);
          ctx.fillStyle = C.dim; ctx.font = '10px JetBrains Mono, monospace'; ctx.fillText((lv[i] * 2).toFixed(2) + ' SOL', mid, by + bh / 2 + 4);
        });
      }
      t += 1 / 60; if (!still) requestAnimationFrame(draw);
    }
    draw();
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
      if (cooled && price < ema * 0.96 && budget > 0.02) { const a = budget * 0.15; budget -= a; held += a / price; price *= 1.012; lastTrade = tick; marks.push({ i: pts.length, k: 'support' }); say('▲ Support', ` bought ${a.toFixed(3)} SOL`, 'up'); }
      else if (cooled && held > 0.001 && price > ema * 1.08) { const tk = held * 0.2; held -= tk; budget += tk * price; price *= 0.99; lastTrade = tick; marks.push({ i: pts.length, k: 'trim' }); say('▼ Trim', ` sold ${(tk * price).toFixed(3)} SOL`, 'down'); }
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
      const all = pts.flatMap((p) => [p[0], p[1] * 0.96, p[1] * 1.08]); let hi = Math.max(...all), lo = Math.min(...all); const pad = (hi - lo) * 0.12; hi += pad; lo -= pad;
      const X = (i) => (i / (N - 1)) * (w - 70), Y = (v) => 14 + (1 - (v - lo) / (hi - lo)) * (h - 34);
      // trigger band between -4% and +8% of the average
      ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(p[1] * 1.08))); for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(X(i), Y(pts[i][1] * 0.96)); ctx.closePath(); ctx.fillStyle = 'rgba(127,151,150,.08)'; ctx.fill();
      const line = (f, col, lw, dash) => { ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(f(p)))); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]); };
      line((p) => p[1] * 1.08, 'rgba(255,92,122,.5)', 1, [4, 5]); line((p) => p[1] * 0.96, 'rgba(95,227,176,.5)', 1, [4, 5]);
      line((p) => p[1], C.dim, 1.2); line((p) => p[0], C.fg, 2);
      const last = pts.length - 1, lx = X(last);
      ctx.font = '10px JetBrains Mono, monospace'; ctx.textAlign = 'left';
      ctx.fillStyle = C.down; ctx.fillText('+8% trim', lx + 8, Y(pts[last][1] * 1.08) + 3);
      ctx.fillStyle = C.up; ctx.fillText('−4% support', lx + 8, Y(pts[last][1] * 0.96) + 3);
      ctx.fillStyle = C.dim; ctx.fillText('average', lx + 8, Y(pts[last][1]) + 3);
      ctx.fillStyle = C.fg; ctx.beginPath(); ctx.arc(lx, Y(pts[last][0]), 4, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(238,246,244,.35)'; ctx.beginPath(); ctx.arc(lx, Y(pts[last][0]), 4 + (tick % 10) * 0.9, 0, 7); ctx.stroke();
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
      return 1 + n * 0.7;
    });
    const fires = k === 'pulse' ? [12, 28, 44] : [path.findIndex((p) => (k === 'support' ? p < 0.96 : p > 1.08))];
    let head = 0;
    function draw() {
      if (visible(cv)) {
        const { ctx, w, h } = hidpi(cv); ctx.clearRect(0, 0, w, h);
        const lo = 0.9, hi = 1.16, X = (i) => 6 + (i / (N - 1)) * (w - 12), Y = (p) => 6 + (1 - (p - lo) / (hi - lo)) * (h - 12);
        ctx.strokeStyle = C.line; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(6, Y(1)); ctx.lineTo(w - 6, Y(1)); ctx.stroke();
        if (k !== 'pulse') { const lv = k === 'support' ? 0.96 : 1.08; ctx.strokeStyle = k === 'support' ? 'rgba(95,227,176,.55)' : 'rgba(255,92,122,.55)'; ctx.beginPath(); ctx.moveTo(6, Y(lv)); ctx.lineTo(w - 6, Y(lv)); ctx.stroke(); }
        ctx.setLineDash([]);
        const hd = Math.min(N - 1, Math.floor(head));
        ctx.strokeStyle = C.fg; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.beginPath();
        for (let i = 0; i <= hd; i++) ctx[i ? 'lineTo' : 'moveTo'](X(i), Y(path[i])); ctx.stroke();
        ctx.fillStyle = C.fg; ctx.beginPath(); ctx.arc(X(hd), Y(path[hd]), 3, 0, 7); ctx.fill();
        for (const f of fires) { if (f < 0 || hd < f) continue; const age = head - f, col = k === 'trim' ? C.down : C.up, x = X(f), y = Y(path[f]);
          if (age < 8) { ctx.strokeStyle = col; ctx.globalAlpha = 1 - age / 8; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 4 + age * 2.4, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
          ctx.fillStyle = col; ctx.font = '12px JetBrains Mono, monospace'; ctx.textAlign = 'center'; ctx.fillText(k === 'trim' ? '▼' : k === 'support' ? '▲' : '•', x, k === 'trim' ? y - 9 : y + 17); }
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
