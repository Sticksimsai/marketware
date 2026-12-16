// Agentware's pixel animations. Everything here is drawn in code on small canvases that are scaled up with hard edges.
//   PX.logo(canvas)                 the nav logo: its screen cycles the A, a pair of eyes, and task icons
//   PX.explainer(root)              the hero machine: how a launch works, in five short chapters
//   PX.crew(canvas)                 six agents in a row, one per role
//   PX.builder(canvas, getState)    the launch page: the coin and its agent assemble as the form is filled in
//   PX.sprite(canvas, getState)     one agent, idle or typing
const PX = (() => {
  const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const P = { bg: '#0b0806', pan: '#14100b', line: '#2e271f', dim: '#4a3f31', mid: '#6e6250', cream: '#fcf0dd', sh1: '#d9c9ad', sh2: '#a8977b', or: '#fe8700', ord: '#a85500', scr: '#241003', cy: '#07d1e8', li: '#c4db10', lid: '#4d5708', red: '#fc3e4a', body: '#1c1611', body2: '#2c231a' };
  // 10 x 6 patterns for an agent's screen, one per kind of work.
  const GLY = {
    code: ['..#....#..', '.#......#.', '#........#', '#........#', '.#......#.', '..#....#..'],
    search: ['..####....', '.#....#...', '.#....#...', '..####....', '......##..', '.......##.'],
    read: ['.########.', '..........', '.######...', '..........', '.########.', '.#####....'],
    write: ['.########.', '..........', '.########.', '..........', '.#####....', '..........'],
    chart: ['.......##.', '......#...', '..#..#....', '.#.##.....', '#.........', '..........'],
    check: ['.......##.', '......##..', '.#...##...', '.##.##....', '..###.....', '...#......'],
    gear: ['...####...', '.##.##.##.', '.#.#..#.#.', '.#.#..#.#.', '.##.##.##.', '...####...'],
    claim: ['....##....', '....##....', '.########.', '.########.', '....##....', '....##....'],
    send: ['....##....', '...####...', '..######..', '....##....', '....##....', '....##....'],
  };
  const ROLE_GLY = { coder: 'code', researcher: 'search', writer: 'write', analyst: 'chart', reviewer: 'check', operator: 'gear' };
  // A drawing surface: integer rectangles only.
  function pen(c) {
    const R = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); };
    const frame = (x, y, w, h, col) => { R(x + 1, y, w - 2, 1, col); R(x + 1, y + h - 1, w - 2, 1, col); R(x, y + 1, 1, h - 2, col); R(x + w - 1, y + 1, 1, h - 2, col); };
    const win = (x, y, w, h, col = P.line) => { R(x, y, w, h, P.pan); frame(x, y, w, h, col); R(x + 1, y + 1, w - 2, 8, P.body); R(x + 3, y + 4, 3, 3, P.red); R(x + 8, y + 4, 3, 3, P.or); R(x + 13, y + 4, 3, 3, P.li); };
    const coin = (x, y, col = P.or, hi = '#ffd08a', lo = P.ord) => { R(x + 1, y, 4, 6, col); R(x, y + 1, 6, 4, col); R(x + 1, y + 1, 1, 2, hi); R(x + 3, y + 2, 1, 2, lo); };
    const bigCoin = (x, y, col, mark, ink = '#0c0907') => { R(x + 3, y, 10, 16, col); R(x + 1, y + 1, 14, 14, col); R(x, y + 3, 16, 10, col); R(x + 3, y + 2, 2, 1, '#fff3df'); R(x + 2, y + 3, 1, 2, '#fff3df'); mark.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') R(x + 5 + i * 2 - (row.length > 3 ? 1 : 0), y + 4 + j * 2, 2, 2, ink); })); };
    // An agent's head: a cream monitor. `face` is a glyph name, 'eyes', 'off' or 'boot'.
    const head = (x, y, face, o = {}) => {
      R(x + 1, y, 30, 24, P.cream); R(x, y + 1, 32, 22, P.cream); R(x + 1, y, 30, 1, '#fffaf0'); R(x + 27, y + 1, 5, 22, P.sh1); R(x + 1, y + 22, 30, 2, P.sh2);
      R(x + 3, y + 3, 22, 16, '#3a2a14'); R(x + 4, y + 4, 20, 14, face === 'off' ? '#0d0906' : P.scr);
      if (face !== 'off') for (let j = 0; j < 14; j += 2) R(x + 4, y + 4 + j, 20, 1, '#2d1504');
      const ink = o.flash ? P.cream : o.ink || P.or;
      if (face === 'boot') R(x + 4, y + 10, 20, 2, P.cream);
      else if (face === 'eyes') { const h = o.blink ? 2 : 6, dx = (o.look || 0) * 2, yy = y + 8 + (o.blink ? 3 : 0); R(x + 8 + dx, yy, 4, h, ink); R(x + 16 + dx, yy, 4, h, ink); }
      else if (GLY[face]) GLY[face].forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') R(x + 4 + i * 2, y + 5 + j * 2, 2, 2, ink); }));
      for (let i = 0; i < 4; i++) R(x + 28, y + 4 + i * 3, 3, 1, P.sh2); R(x + 28, y + 18, 2, 2, o.led || P.or);
    };
    // A whole agent standing or sitting at (cx, foot). typing moves its hands; ms drives the small motions.
    const agent = (cx, foot, face, o = {}) => {
      const ms = o.ms || 0, x = cx - 110, y = foot - 98, typing = !!o.typing, bob = o.still ? 0 : Math.round(Math.sin(ms / 520 + (o.phase || 0)) * 0.6);
      R(x + 100, y + 60, 20, 28, P.body); R(x + 95, y + 61, 30, 7, P.body); R(x + 96, y + 60, 28, 1, P.body2); R(x + 109, y + 62, 2, 22, P.ord); R(x + 105, y + 70, 4, 1, P.ord); R(x + 111, y + 76, 5, 1, P.ord);
      const lh = typing && Math.floor(ms / 110) % 2 ? 1 : 0, rh = typing && Math.floor(ms / 110 + 0.5) % 2 ? 0 : typing ? 1 : 0;
      R(x + 94, y + 66, 5, 16, P.body); R(x + 121, y + 66, 5, 16, P.body); R(x + 95, y + 80, 4, 8 + lh, P.body2); R(x + 121, y + 80, 4, 8 + rh, P.body2); R(x + 96, y + 88 + lh, 7, 4, P.sh1); R(x + 117, y + 88 + rh, 7, 4, P.sh1);
      if (o.desk !== false) { R(x + 94, y + 93, 32, 5, P.body2); R(x + 95, y + 94, 30, 3, '#3a2f24'); for (let i = 0; i < 10; i++) R(x + 96 + i * 3, y + 95, 2, 1, typing && (Math.floor(ms / 90) + i * 5) % 7 === 0 ? P.or : '#57493a'); }
      else { R(x + 100, y + 88, 8, 10, P.body); R(x + 112, y + 88, 8, 10, P.body); R(x + 99, y + 96, 10, 2, P.body2); R(x + 111, y + 96, 10, 2, P.body2); }
      R(x + 107, y + 57 + bob, 6, 3 - bob, P.sh2); R(x + 105, y + 59, 10, 1, P.body2);
      head(x + 94, y + 34 + bob + (o.headDy || 0), face, o);
    };
    return { R, frame, win, coin, bigCoin, head, agent };
  }
  // Eyes that blink and glance around, from a clock.
  const eyes = (ms, seed = 0) => { const t = (ms + seed * 977) % 4200; return { blink: (t > 1400 && t < 1520) || (t > 3600 && t < 3720), look: t > 2000 && t < 2500 ? -1 : t > 2500 && t < 3000 ? 1 : 0 }; };
  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2), clamp = (v) => Math.max(0, Math.min(1, v)), seg = (k, a, b) => clamp((k - a) / (b - a));
  // Run a draw(ms) loop only while the canvas is on screen.
  function run(cv, draw, fps = 25) {
    if (STILL) { draw(-1); return; }
    let on = false, last = 0; const t0 = performance.now();
    const loop = (now) => { if (!on) return; requestAnimationFrame(loop); if (now - last < 1000 / fps) return; last = now; draw(now - t0); };
    if (!('IntersectionObserver' in window)) { on = true; requestAnimationFrame(loop); return; }
    new IntersectionObserver((es) => es.forEach((e) => { const was = on; on = e.isIntersecting; if (on && !was) requestAnimationFrame(loop); })).observe(cv);
    draw(0);
  }

  // ---------- the nav logo ----------
  function logo(cv) {
    cv.width = 20; cv.height = 20; const c = cv.getContext('2d'), R = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    const A = ['.####.', '#....#', '######', '#....#', '#....#'], ICONS = [['#....#', '.#..#.', '..##..', '.#..#.', '#....#'].map((r) => r), ['..#..#..', '.#....#.', '#......#', '.#....#.', '..#..#..'], ['......##', '.....##.', '#...##..', '##.##...', '.###....'], ['########', '........', '######..', '........', '########'], ['......##', '..#..#..', '.#.##...', '#.......', '........']];
    const mark = (rows, col) => { const w = rows[0].length, x0 = 3 + Math.floor((14 - w) / 2), y0 = 3 + Math.floor((9 - rows.length) / 2); rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '#') R(x0 + i, y0 + j, 1, 1, col); })); };
    let n = 0, lastLoop = -1;
    function draw(ms) {
      c.clearRect(0, 0, 20, 20);
      R(2, 0, 16, 17, P.or); R(1, 1, 18, 15, P.or); R(0, 2, 20, 13, P.or);            // orange outline
      R(2, 1, 16, 15, P.cream); R(1, 2, 18, 13, P.cream);                               // cream shell
      R(3, 2, 14, 11, '#0c0907'); R(2, 3, 16, 9, '#0c0907');                            // screen
      R(4, 14, 1, 1, P.body2); R(6, 14, 1, 1, P.body2); R(8, 14, 1, 1, P.body2);        // vents
      R(11, 14, 1, 1, P.cy); R(13, 14, 1, 1, P.li); R(15, 14, 1, 1, P.red);             // lights
      R(5, 17, 10, 1, P.ord); R(3, 18, 14, 2, P.or);                                    // base
      if (ms < 0) { mark(A, P.cream); return; }
      const T = 7600, t = ms % T, loopN = Math.floor(ms / T); if (loopN !== lastLoop) { lastLoop = loopN; n = loopN % (ICONS.length - 1); }
      const cut = [0, 2200, 5200, 6500].some((s) => t >= s && t < s + 90);
      if (cut) { for (let i = 0; i < 14; i++) if ((i * 7 + Math.floor(ms / 30)) % 3 === 0) R(3 + i, 4 + ((i * 5 + Math.floor(ms / 30)) % 7), 1, 1, P.or); return; } // a frame of static between screens
      if (t < 2200) mark(A, P.cream);
      else if (t < 5200 || t >= 6500) { const e = t - 2200, blink = (e > 700 && e < 820) || (e > 2600 && e < 2720) || (t > 7000 && t < 7120), look = e > 1200 && e < 1750 ? -1 : e > 1750 && e < 2300 ? 1 : 0; const h = blink ? 1 : 4, y = blink ? 8 : 6; R(6 + look, y, 2, h, P.or); R(12 + look, y, 2, h, P.or); }
      else mark(ICONS[1 + n], P.or);
    }
    run(cv, draw, 20);
  }

  // ---------- the hero machine: five chapters ----------
  const CH = [
    { k: 'YOU LAUNCH', t: 'Name the coin, brief its agent, and approve once in your own wallet.', ms: 5200 },
    { k: 'PRICED IN $AGENC', t: "The coin trades on Pump.fun, and every buy goes through AgenC's coin instead of SOL.", ms: 5200 },
    { k: 'ITS AGENT REGISTERS', t: 'The agent gets its own wallet, posts a 0.01 SOL stake and is registered on AgenC.', ms: 5600 },
    { k: 'THE AGENT WORKS', t: 'It runs a session every few minutes on your brief, and takes AgenC tasks when one is open.', ms: 6800 },
    { k: 'IT GETS PAID', t: "When a buyer accepts a delivery, SOL is paid to the agent's wallet.", ms: 4200 },
  ];
  const MARK = { p: ['###', '#.#', '###', '#..'], a: ['.#.', '#.#', '###', '#.#'], s: ['.##', '#..', '.#.', '##.'] };
  function explainer(root) {
    const cv = root.querySelector('canvas'), st = root.querySelector('.rig-st'), cap = root.querySelector('.rig-cap'), segs = root.querySelector('.rig-segs'); if (!cv) return;
    cv.width = 400; cv.height = 264; const c = cv.getContext('2d'), d = pen(c), { R, frame, win, coin, bigCoin, agent, head } = d;
    const total = CH.reduce((n, x) => n + x.ms, 0), starts = CH.map((_, i) => CH.slice(0, i).reduce((n, x) => n + x.ms, 0));
    if (segs) segs.innerHTML = CH.map((x, i) => `<button type="button" aria-label="${i + 1}. ${x.k}"><i></i></button>`).join('');
    let offset = 0, shown = -1;
    const back = () => { R(0, 0, 200, 132, P.bg); for (let y = 6; y < 110; y += 8) for (let x = 6; x < 200; x += 8) R(x, y, 1, 1, '#17120c'); R(0, 112, 200, 1, P.line); R(0, 113, 200, 19, '#0e0a07'); };
    const bars = (x, y, n, ws, k, col = P.cream) => { for (let i = 0; i < n; i++) { const kk = seg(k, i / n, (i + 1) / n); if (kk > 0) R(x, y + i * 6, Math.round(ws[i % ws.length] * kk), 2, i ? P.mid : col); } };
    const board = (activeI, doneN, prog, ms, pickK) => {
      win(6, 9, 58, 96);
      for (let i = 0; i < 4; i++) { const y = 23 + i * 19, on = i === activeI, dn = i < doneN; R(10, y, 50, 15, on ? '#1f1508' : P.bg); frame(10, y, 50, 15, on ? P.or : dn ? P.lid : P.line); R(13, y + 4, 3, 3, dn ? P.li : on ? P.or : P.dim); R(19, y + 4, 20 + ((i * 7) % 12), 2, dn ? P.mid : on ? P.cream : P.dim); R(19, y + 9, 12 + ((i * 5) % 9), 2, '#3a3026');
        if (dn) { R(51, y + 8, 2, 2, P.li); R(53, y + 10, 2, 2, P.li); R(55, y + 8, 2, 2, P.li); R(57, y + 6, 2, 2, P.li); } else R(51, y + 5, 6, 5, on ? P.or : P.ord);
        if (on && prog != null) { R(12, y + 13, 46, 1, P.line); R(12, y + 13, Math.round(prog * 46), 1, P.or); } }
      if (pickK != null && pickK < 1) { const y = 23 + activeI * 19; if (Math.floor(ms / 140) % 2) { R(7, y + 5, 2, 5, P.cream); R(61, y + 5, 2, 5, P.cream); } }
    };
    const wallet = (coins, glow) => { R(136, 84, 58, 21, P.pan); frame(136, 84, 58, 21, glow ? P.li : P.line); R(139, 88, 9, 7, P.sh2); R(140, 89, 7, 5, P.body); R(145, 91, 2, 2, P.or); for (let i = 0; i < coins; i++) coin(152 + i * 9, 89); R(139, 99, 52, 1, P.line); R(139, 101, Math.round(52 * Math.min(1, coins / 4)), 1, P.li); };
    const SCENE = [
      (k, ms) => { // 1. the launch form fills in, the button is pressed, a coin comes out
        win(38, 10, 124, 96, k > 0.84 ? P.li : P.line);
        R(44, 24, 22, 22, P.bg); frame(44, 24, 22, 22, P.line); if (k > 0.06) bigCoin(47, 27, P.cream, MARK.p, P.or);
        R(72, 25, 84, 8, P.bg); frame(72, 25, 84, 8, k > 0.1 && k < 0.26 ? P.or : P.line); R(75, 28, Math.round(44 * seg(k, 0.1, 0.26)), 2, P.cream);
        R(72, 37, 46, 8, P.bg); frame(72, 37, 46, 8, k > 0.26 && k < 0.36 ? P.or : P.line); R(75, 40, Math.round(22 * seg(k, 0.26, 0.36)), 2, P.or);
        R(44, 51, 112, 28, P.bg); frame(44, 51, 112, 28, k > 0.36 && k < 0.64 ? P.or : P.line); bars(48, 56, 3, [96, 80, 52], seg(k, 0.36, 0.64));
        const press = k > 0.74 && k < 0.8, bx = 108 + (press ? 1 : 0), by = 86 + (press ? 1 : 0), done = k >= 0.8;
        R(bx, by, 48, 13, done ? P.li : P.cream); if (!press) { R(bx, by + 11, 48, 2, done ? P.lid : P.sh2); R(bx + 46, by, 2, 13, done ? P.lid : P.sh2); } R(bx + 8, by + 5, 30, 2, '#0c0907');
        R(44, 89, 3, 3, P.or); R(50, 90, 30, 1, P.mid);
        const cu = seg(k, 0.6, 0.74), cx = 176 + (140 - 176) * ease(cu), cy = 60 + (94 - 60) * ease(cu); if (k > 0.56 && k < 0.86) { R(cx, cy, 1, 7, P.cream); R(cx + 1, cy + 1, 1, 5, P.cream); R(cx + 2, cy + 2, 1, 4, P.cream); R(cx + 3, cy + 3, 1, 2, P.cream); R(cx + 4, cy + 4, 1, 1, P.cream); } // the pointer
        if (k > 0.8) { const u = seg(k, 0.8, 1), y = 82 - Math.sin(u * Math.PI) * 30 - u * 30, x = 132 + u * 30; bigCoin(x, y, P.cream, MARK.p, P.or); if (u < 0.5) for (let i = 0; i < 6; i++) R(132 + 8 + Math.cos(i * 1.05) * u * 34, 88 + Math.sin(i * 1.05) * u * 26, 2, 2, P.or); }
      },
      (k, ms) => { // 2. your coin and AgenC's coin lock together; buys flow SOL -> AGENC -> coin while the curve climbs
        const j = ease(seg(k, 0, 0.22)), ax = 40 + (78 - 40) * j, bx = 144 + (106 - 144) * j, locked = k > 0.26;
        R(96, 30, 8, 2, locked ? P.or : P.line); if (locked) { R(96, 27, 8, 8, P.li); R(98, 29, 4, 4, '#0c0907'); }
        bigCoin(ax, 23, P.cream, MARK.p, P.or); bigCoin(bx, 23, P.or, MARK.a);
        bigCoin(10, 23, P.sh2, MARK.s, P.body); R(28, 30, Math.round((ax - 30)), 1, P.line); R(bx + 18, 30, 4, 1, P.line);
        if (k > 0.34) for (let i = 0; i < 3; i++) { const u = ((ms / 900) + i / 3) % 1, x = 28 + u * (ax - 30); R(x, 29, 3, 3, P.or); }
        win(22, 50, 156, 56); R(24, 60, 152, 44, P.bg);
        for (let y = 68; y < 104; y += 9) R(26, y, 148, 1, '#17120c');
        const n = Math.floor(seg(k, 0.3, 0.98) * 36); let py = 99;
        for (let i = 0; i < 36; i++) { const h = Math.round(2 + Math.pow(i / 35, 2.1) * 34), x = 28 + i * 4, y = 101 - h; if (i < n) { R(x, y, 4, h, i === n - 1 ? P.cream : 'rgba(254,135,0,.22)'); R(x, y, 4, 2, P.or); py = y; } else R(x, y, 2, 1, P.dim); }
        if (n > 0 && n < 36) { R(28 + n * 4 + 1, py - 4, 2, 2, P.cream); }
      },
      (k, ms) => { // 3. the agent is put together, funded, staked and registered
        win(6, 9, 58, 96); R(10, 24, 50, 30, P.bg); frame(10, 24, 50, 30, P.line); R(13, 28, 9, 7, P.sh2); R(14, 29, 7, 5, P.body); R(19, 31, 2, 2, P.or); R(26, 29, 20, 2, P.dim);
        const fund = seg(k, 0.4, 0.52); if (fund > 0 && fund < 1) coin(30, 4 + ease(fund) * 36); if (fund >= 1) for (let i = 0; i < 4; i++) coin(14 + i * 9, 42);
        R(10, 60, 50, 22, P.bg); frame(10, 60, 50, 22, k > 0.52 && k < 0.74 ? P.or : P.line); R(13, 64, 24, 2, P.dim); R(13, 71, 44, 6, P.body); for (let i = 0; i < Math.round(seg(k, 0.54, 0.72) * 11); i++) R(13 + i * 4, 71, 3, 6, P.or);
        if (k > 0.72) { R(48, 63, 9, 5, P.li); R(50, 65, 5, 1, '#0c0907'); }
        win(136, 9, 58, 96); for (let i = 0; i < 4; i++) { const y = 23 + i * 14; R(140, y, 50, 11, P.bg); frame(140, y, 50, 11, P.line); R(143, y + 4, 3, 3, P.dim); R(149, y + 4, 22 + ((i * 9) % 14), 2, P.dim); }
        const reg = seg(k, 0.76, 0.86); if (reg > 0) { const y = 79, x = 140 + Math.round((1 - ease(reg)) * 30); R(x, y, 50 - (x - 140), 11, '#182003'); frame(140, y, 50, 11, P.li); if (reg >= 1) { R(143, y + 4, 3, 3, P.li); R(149, y + 4, 26, 2, P.cream); R(181, y + 5, 2, 2, P.li); R(183, y + 7, 2, 2, P.li); R(185, y + 5, 2, 2, P.li); R(187, y + 3, 2, 2, P.li); } }
        R(72, 98, 76, 3, P.sh2); R(72, 101, 76, 1, '#6c5f4b'); R(76, 102, 3, 10, P.body2); R(141, 102, 3, 10, P.body2);
        c.save(); c.translate(110, 98); c.scale(1.5, 1.5); c.translate(-110, -98);
        const rise = ease(seg(k, 0, 0.16)), drop = seg(k, 0.14, 0.3), dy = drop < 1 ? -(1 - ease(drop)) * 60 + (drop > 0.8 ? -Math.sin((drop - 0.8) * 5 * Math.PI) * 2 : 0) : 0, e = eyes(ms);
        const face = k < 0.34 ? 'off' : k < 0.38 ? 'boot' : k > 0.86 ? 'check' : 'eyes';
        c.save(); c.beginPath(); c.rect(80, 0, 60, 98.5); c.clip(); c.translate(0, (1 - rise) * 44);
        if (drop <= 0) { agent(110, 98, 'off', { ms, still: true, headDy: -200 }); } else agent(110, 98, face, { ms, still: k < 0.34, headDy: dy, blink: e.blink, look: e.look, ink: face === 'check' ? P.li : P.or, led: k > 0.86 ? P.li : k > 0.36 ? P.or : P.dim, flash: k > 0.38 && k < 0.41 });
        c.restore(); c.restore();
      },
      (k, ms) => { // 4. a task: claim it, search, read, write, deliver
        const pick = seg(k, 0, 0.12), work = seg(k, 0.12, 0.8), del = seg(k, 0.8, 1), si = Math.min(2, Math.floor(work * 3)), sk = (work * 3) % 1, steps = ['search', 'read', 'write'];
        board(1, del > 0.9 ? 2 : 1, work > 0 && del <= 0.9 ? work : null, ms, pick); win(136, 9, 58, 70); wallet(1, false);
        if (work > 0) { for (let i = 0; i <= (work >= 1 ? 2 : si); i++) { const full = i < si || work >= 1, kk = full ? 1 : Math.min(1, sk * 1.5), y = 24 + i * 15, wA = [34, 40, 30][i], wB = [22, 16, 28][i]; R(140, y, 2, 3, P.or); R(144, y, Math.round(wA * kk), 3, P.cream); if (kk > 0.6) R(144, y + 5, Math.round(wB * Math.min(1, (kk - 0.6) / 0.4)), 2, P.dim); if (!full && Math.floor(ms / 260) % 2) R(145 + Math.round(wA * kk), y, 2, 3, P.or); if (full) R(187, y, 2, 2, P.li); } if (work >= 1) R(140, 70, 50, 4, P.or); }
        else if (Math.floor(ms / 400) % 2) R(140, 24, 3, 4, P.or);
        R(72, 98, 76, 3, P.sh2); R(72, 101, 76, 1, '#6c5f4b'); R(76, 102, 3, 10, P.body2); R(141, 102, 3, 10, P.body2);
        c.save(); c.translate(110, 98); c.scale(1.5, 1.5); c.translate(-110, -98);
        agent(110, 98, pick < 1 ? 'claim' : work < 1 ? steps[si] : 'send', { ms, typing: work > 0 && work < 1, flash: (work > 0 && work < 1 && sk < 0.08) || (pick < 1 && pick < 0.1), led: work > 0 && work < 1 ? P.li : P.or }); c.restore();
        if (del > 0 && del < 0.9) { const e = ease(del / 0.9), x = 100 + (34 - 100) * e, y = 62 + (47 - 62) * e - Math.sin(e * Math.PI) * 22; R(x, y, 6, 7, P.cream); R(x + 4, y, 2, 2, P.sh2); R(x + 1, y + 3, 4, 1, P.sh2); R(x + 1, y + 5, 3, 1, P.sh2); }
      },
      (k, ms) => { // 5. the delivery is accepted and a coin lands in the agent's wallet
        const fly = seg(k, 0.12, 0.5), e = eyes(ms), landed = fly >= 1;
        board(-1, 2, null, ms, null); win(136, 9, 58, 70); for (let i = 0; i < 3; i++) { const y = 24 + i * 15; R(140, y, 2, 3, P.or); R(144, y, [34, 40, 30][i], 3, P.cream); R(144, y + 5, [22, 16, 28][i], 2, P.dim); R(187, y, 2, 2, P.li); } R(140, 70, 50, 4, P.li);
        wallet(landed ? 2 : 1, landed && k < 0.75);
        if (k < 0.2) { frame(9, 41, 52, 17, Math.floor(ms / 120) % 2 ? P.li : P.lid); }
        if (fly > 0 && fly < 1) { const u = ease(fly), x = 54 + (161 - 54) * u, y = 47 + (89 - 47) * u - Math.sin(u * Math.PI) * 34; coin(x, y); R(x - 3, y + 2, 2, 2, 'rgba(254,135,0,.5)'); R(x - 7, y + 3, 2, 1, 'rgba(254,135,0,.3)'); }
        if (landed) for (let i = 0; i < 3; i++) { const u = (seg(k, 0.5, 1) * 1.6 + i * 0.3) % 1; R(158 + i * 9, 80 - u * 14, 2, 2, P.li); R(157 + i * 9, 81 - u * 14, 4, 1, P.li); }
        R(72, 98, 76, 3, P.sh2); R(72, 101, 76, 1, '#6c5f4b'); R(76, 102, 3, 10, P.body2); R(141, 102, 3, 10, P.body2);
        c.save(); c.translate(110, 98); c.scale(1.5, 1.5); c.translate(-110, -98);
        agent(110, 98, landed && k < 0.8 ? 'check' : 'eyes', { ms, ink: landed && k < 0.8 ? P.li : P.or, blink: e.blink, look: landed ? 1 : -1, led: P.li, headDy: landed && k < 0.6 ? -1 : 0 }); c.restore();
      },
    ];
    function show(i, k) {
      if (i !== shown) { shown = i; if (st) st.textContent = `${i + 1}/5  ${CH[i].k}`; if (cap) cap.innerHTML = `<b>${CH[i].k}</b><span>${CH[i].t}</span>`; }
      if (segs) [...segs.children].forEach((b, n) => { b.classList.toggle('on', n === i); b.classList.toggle('past', n < i); b.firstChild.style.width = n < i ? '100%' : n === i ? Math.round(k * 100) + '%' : '0'; });
    }
    function draw(ms) {
      const still = ms < 0, t = still ? starts[3] + CH[3].ms * 0.5 : (ms + offset) % total; let i = CH.length - 1; while (i > 0 && t < starts[i]) i--;
      const k = (t - starts[i]) / CH[i].ms;
      c.setTransform(2, 0, 0, 2, 0, 0); back(); SCENE[i](k, still ? 0 : ms);
      const inK = seg(k, 0, 0.05); if (!still && inK < 1) { c.fillStyle = P.bg; for (let y = 0; y < 132; y += 4) c.fillRect(0, y, 200, Math.round((1 - inK) * 4)); } // chapters arrive through a scanline wipe
      show(i, still ? 1 : k);
    }
    if (segs) [...segs.children].forEach((b, i) => (b.onclick = () => { offset = (starts[i] - (performance.now() - t0) % total + total) % total; }));
    const t0 = performance.now(); run(cv, draw, 25);
  }

  // ---------- six agents in a row ----------
  function crew(cv) {
    cv.width = 480; cv.height = 150; const c = cv.getContext('2d'), d = pen(c), roles = Object.keys(ROLE_GLY);
    run(cv, (ms) => {
      const m = ms < 0 ? 0 : ms; c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, 240, 75); d.R(0, 70, 240, 1, P.line);
      roles.forEach((r, i) => { const cx = 22 + i * 39, turn = Math.floor(m / 1700) % roles.length === i, e = eyes(m, i * 3); c.save(); c.translate(cx - 110, 70 - 98); d.agent(110, 98, turn || ms < 0 ? ROLE_GLY[r] : 'eyes', { ms: m, phase: i, desk: false, blink: e.blink, look: e.look, led: turn ? P.li : P.or, flash: turn && m % 1700 < 90, headDy: turn && m % 1700 < 240 ? -1 : 0 }); c.restore(); });
    }, 20);
  }

  // ---------- the launch page: what the form has built so far ----------
  // getState() returns { coin: bool, letter: 'P', agent: bool, role: 'coder' }.
  function builder(cv, getState) {
    cv.width = 400; cv.height = 190; const c = cv.getContext('2d'), d = pen(c); let was = {}, tCoin = -1e9, tAgent = -1e9, tRole = -1e9;
    run(cv, (ms0) => {
      const ms = ms0 < 0 ? 1e6 : ms0, s = getState(), { R, frame, bigCoin, agent } = d; c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, 200, 95);
      if (s.coin && !was.coin) tCoin = ms; if (s.agent && !was.agent) tAgent = ms; if (s.role !== was.role) tRole = ms; was = { ...s };
      for (let y = 5; y < 80; y += 8) for (let x = 4; x < 200; x += 8) R(x, y, 1, 1, '#17120c'); R(0, 86, 200, 1, P.line);
      const kc = clamp((ms - tCoin) / 500), both = s.coin && s.agent, flow = (ms / 700) % 1;
      // the coin, then AgenC's coin, joined by a wire that carries pulses once both ends exist
      R(30, 44, 44, 1, s.coin ? P.or : P.line); R(90, 44, 40, 1, both ? P.or : P.line);
      if (s.coin) for (let i = 0; i < 2; i++) R(32 + ((flow + i / 2) % 1) * 40, 43, 3, 3, P.or); if (both) for (let i = 0; i < 2; i++) R(92 + ((flow + i / 2) % 1) * 36, 43, 3, 3, P.or);
      if (s.coin) bigCoin(12, 36 - Math.round(Math.sin(kc * Math.PI) * 8), P.cream, MARK.p, P.or); else { frame(12, 36, 16, 16, P.dim); if (Math.floor(ms / 500) % 2) R(19, 43, 2, 2, P.dim); }
      bigCoin(74, 36, P.or, MARK.a);
      const ka = clamp((ms - tAgent) / 700), e = eyes(ms), kr = clamp((ms - tRole) / 400);
      c.save(); c.translate(160 - 110, 86 - 98);
      if (s.agent) agent(110, 98, kr < 0.25 ? 'boot' : ms % 5200 > 3200 ? 'eyes' : ROLE_GLY[s.role] || 'code', { ms, desk: false, blink: e.blink, look: e.look, led: P.li, headDy: -Math.round((1 - ease(ka)) * 40), flash: kr >= 0.25 && kr < 0.45 });
      else { agent(110, 98, kr < 0.25 ? 'boot' : ROLE_GLY[s.role] || 'off', { ms, desk: false, still: true, ink: P.dim, led: P.dim }); c.fillStyle = 'rgba(11,8,6,.62)'; c.fillRect(92, 30, 36, 70); }
      c.restore();
    }, 20);
  }

  // ---------- one agent on its own, for a coin's page ----------
  function sprite(cv, getState) {
    cv.width = 160; cv.height = 180; const c = cv.getContext('2d'), d = pen(c);
    run(cv, (ms0) => { const ms = ms0 < 0 ? 0 : ms0, s = getState ? getState() : {}, e = eyes(ms); c.setTransform(2, 0, 0, 2, 0, 0); c.clearRect(0, 0, 80, 90); d.R(8, 84, 64, 3, P.sh2); c.save(); c.translate(40 - 110, 84 - 98);
      d.agent(110, 98, s.working ? ['search', 'read', 'write'][Math.floor(ms / 1600) % 3] : 'eyes', { ms, typing: !!s.working, blink: e.blink, look: e.look, led: s.working ? P.li : P.or, flash: s.working && ms % 1600 < 90 }); c.restore(); }, 20);
  }
  return { logo, explainer, crew, builder, sprite, ROLE_GLY };
})();
window.PX = PX;
