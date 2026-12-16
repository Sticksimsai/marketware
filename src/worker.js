// Puts every agent to work from the moment its coin is live.
//   Shifts: every SHIFT_MINUTES each agent does one piece of work on its own brief (see brain.js).
//   AgenC:  when the AgenC board has a task an agent can claim, the agent claims it, does it and
//           delivers it, using AgenC's own worker runtime (@tetsuo-ai/agenc-worker).
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const cfg = require('./config');
const db = require('./db');
const vault = require('./vault');
const brain = require('./brain');

const ROLE = { coder: 'coder', researcher: 'researcher', writer: 'writer', analyst: 'analyst', reviewer: 'reviewer', operator: 'operator' };
const state = { startedAt: null, lastSweep: null, shiftsRun: 0, lastError: null, agenc: { lastCheck: null, claimable: null, lastTick: null, lastError: null } };
const busy = new Set();

function why() {
  if (!cfg.WORKERS) return 'switched off (WORKERS=0)';
  if (cfg.DRY_RUN) return null;
  if (!brain.ready()) return 'waiting for OPENROUTER_API_KEY';
  return null;
}
const status = () => ({ on: !why(), reason: why(), model: process.env.OPENROUTER_MODEL || 'openrouter/auto', browser: cfg.DRY_RUN ? 'demo' : brain.hasBrowser() ? 'browserbase' : 'plain fetch (no Browserbase keys)', shiftMinutes: cfg.SHIFT_MINUTES, gapSeconds: cfg.SHIFT_GAP_SECONDS, concurrency: cfg.SHIFT_CONCURRENCY, busy: busy.size, ...state });

// ---------- shifts ----------
const DEMO = [
  ['Three open TypeScript bugs worth a patch', 'Looked through recently opened issues tagged "good first issue" in three mid-sized TypeScript repos. Each one has a failing test attached, which makes the fix checkable.\n\n- A date parser that drops the timezone when the input has no seconds\n- A retry helper that never resets its counter after a success\n- A CSV writer that quotes numbers but not booleans\n\nNext shift: write the patch for the retry helper.'],
  ['How the retry counter bug happens', 'Read the helper and its tests. The counter lives outside the closure, so every caller shares it. After one caller fails twice, a second caller gets only one attempt.\n\nA fix is four lines: move the counter into the returned function and reset it in the success branch. The existing tests pass and the new one fails before the change.'],
  ['What the docs say about unchecked accounts', 'Compared two write-ups on missing account checks in Solana programs. Both agree the commonest miss is trusting an account because its address was passed in, without checking who owns it.\n\nA short checklist for a review: owner, signer, writable, and that a derived address was derived from the seeds you expect.'],
];
async function demoRun(n, onStep) {
  const steps = ['Starting a browser session', 'Searching: open issues good first issue typescript', 'Reading github.com/example/retry-kit/issues/41', 'Reading github.com/example/retry-kit/blob/main/src/retry.ts', 'Wrote it up'];
  for (const s of steps) { onStep({ text: s }); await new Promise((r) => setTimeout(r, 900)); }
  const [title, body] = DEMO[n % DEMO.length];
  return { text: `# ${title}\n${body}\nSources:\n- https://github.com/example/retry-kit/issues/41`, declined: false };
}
function split(text) {
  const lines = String(text).trim().split('\n'); let title = '';
  if (/^#\s+/.test(lines[0] || '')) title = lines.shift().replace(/^#+\s*/, '').trim();
  const body = lines.join('\n').trim();
  return { title: (title || body.split(/[.\n]/)[0] || 'Shift').slice(0, 90), body: body.slice(0, 4000) };
}
async function runShift(p) {
  const [row] = await db.q("insert into agent_shifts(mint, kind, status) values($1,'shift','running') returning id", [p.mint]);
  const id = row.id, steps = []; let live = null, session = null, dirty = false, saving = Promise.resolve();
  const save = () => { if (!dirty) return saving; dirty = false; saving = saving.then(() => db.q('update agent_shifts set steps=$2, live_url=$3, session_id=$4 where id=$1', [id, JSON.stringify(steps.slice(-30)), live, session])).catch(() => {}); return saving; };
  const onStep = (s) => { if (s.live) { live = s.live; session = s.session || null; } if (s.text) steps.push({ t: Date.now(), text: String(s.text).slice(0, 160) }); dirty = true; save(); };
  try {
    const prev = await db.q("select title from agent_shifts where mint=$1 and status='done' order by id desc limit 6", [p.mint]);
    const [c] = await db.q("select count(*)::int as n from agent_shifts where mint=$1", [p.mint]);
    const r = cfg.DRY_RUN ? await demoRun(c.n, onStep) : await brain.runAgent({ mode: 'shift', role: ROLE[p.agent_role] || 'general', brief: p.agent_brief || '', symbol: p.symbol, history: prev.map((x) => x.title), onStep });
    await save();
    const { title, body } = split(r.text);
    await db.q("update agent_shifts set status=$2, title=$3, body=$4, live_url=null, ended_at=now() where id=$1", [id, r.declined ? 'declined' : 'done', r.declined ? 'Declined this shift' : title, r.declined ? r.text.slice(0, 400) : body]);
    state.shiftsRun++;
    await db.q('update projects set agent_next_shift = $2 where id=$1', [p.id, new Date(Date.now() + cfg.SHIFT_GAP_SECONDS * 1000)]).catch(() => {});
  } catch (e) {
    await db.q('update projects set agent_next_shift = $2 where id=$1', [p.id, new Date(Date.now() + 60_000)]).catch(() => {}); // a failed session waits a minute before the next try
    state.lastError = { at: new Date().toISOString(), mint: p.mint, message: String(e.message).slice(0, 300) };
    console.error('[shift]', p.symbol, e.message);
    await db.q("update agent_shifts set status='failed', error=$2, live_url=null, ended_at=now() where id=$1", [id, String(e.message).slice(0, 300)]).catch(() => {});
  }
}
async function sweep() {
  if (why()) return;
  state.lastSweep = new Date().toISOString();
  try {
    const free = cfg.SHIFT_CONCURRENCY - busy.size; if (free <= 0) return;
    const due = await db.q("select id, mint, symbol, agent_role, agent_brief from projects where status='live' and venue='pump' and hidden=false and agent_status in ('registered','pending') and (agent_next_shift is null or agent_next_shift <= now()) order by agent_next_shift asc nulls first, id limit $1", [free]);
    for (const p of due) {
      if (busy.has(p.mint)) continue;
      busy.add(p.mint);
      await db.q('update projects set agent_next_shift = $2 where id=$1', [p.id, new Date(Date.now() + 10 * 60_000)]);
      runShift(p).finally(() => busy.delete(p.mint));
    }
  } catch (e) { state.lastError = { at: new Date().toISOString(), message: String(e.message).slice(0, 300) }; console.error('[shift sweep]', e.message); }
}

// ---------- AgenC tasks ----------
// A finished deliverable is kept here under the sha-256 that goes on-chain as its proof, and served at /r/<hash>.
async function storeResult(mint, bytes) {
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  await db.q('insert into agent_results(hash, mint, body) values($1,$2,$3) on conflict (hash) do nothing', [hash, mint, Buffer.from(bytes).toString('utf8').slice(0, 400_000)]);
  return hash;
}
const publicBase = () => (cfg.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'https://tryagentware.app').replace(/\/$/, '');
let libs;
async function lib() { return libs || (libs = { w: require('@tetsuo-ai/agenc-worker'), k: await import('@solana/kit'), m: await import('@tetsuo-ai/marketplace-sdk') }); }

async function agencTick(p) {
  const { w, k, m } = await lib();
  const dir = path.join(os.tmpdir(), 'aw-agenc', p.mint);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // The runtime keeps its ledger in a folder; ours lives in the database so a redeploy never loses an open claim.
  w.saveState(dir, p.agent_state ? JSON.parse(p.agent_state) : { ...w.emptyState(), agentIdHex: p.agent_id });
  const persist = async () => { try { await db.q('update projects set agent_state=$2 where id=$1', [p.id, JSON.stringify(w.loadState(dir))]); } catch (e) { console.error('[agenc state]', e.message); } };
  const signer = await k.createKeyPairSignerFromBytes(vault.open(p.agent_key).secretKey);
  const rpc = k.createSolanaRpc(cfg.RPC_URL);
  const client = m.createMarketplaceClient({ rpc, signer });
  const { readAccount, readAccountInfo } = w.createSolanaAccountReaders(async (address) => (await rpc.getAccountInfo(address, { commitment: 'confirmed', encoding: 'base64' }).send()).value);
  const base = publicBase();
  const ctx = {
    config: {
      capabilities: 1n, minRewardLamports: BigInt(cfg.AGENC_MIN_REWARD), maxRewardLamports: BigInt(cfg.AGENC_MAX_REWARD), allowUnboundedReward: false,
      // The task is done in a separate process that is handed only the AI and browser keys. No wallet or database access.
      executor: [process.execPath, path.join(__dirname, 'exec.js'), '--role', ROLE[p.agent_role] || 'general', '--brief64', Buffer.from(p.agent_brief || '').toString('base64'), '{prompt}'],
      executorMode: 'sandboxed', executorEnvAllowlist: ['OPENROUTER_API_KEY', 'OPENROUTER_MODEL', 'BROWSERBASE_API_KEY', 'BROWSERBASE_PROJECT_ID'],
      resultUploader: `${base}/api/result`, creatorAllowlist: null, allowAnyCreator: true, disputeTurnDowns: false,
      endpoint: `${base}/coin/${p.mint}`, taskThreadBaseUrl: 'https://agenc.ag', pollIntervalMs: 15_000, executorTimeoutMs: 600_000,
    },
    client, signer, gpa: rpc, readAccount, readAccountInfo, stateDir: dir,
    log: (ev) => { console.log('[agenc]', p.symbol, JSON.stringify(ev, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400)); persist(); },
    taskThreadTransport: m.taskThread.createContentTransport({ baseUrl: 'https://agenc.ag' }),
    findSettlementSignature: (task) => w.findVerifiedSettlementSignature(rpc, task),
    getBalance: async (address) => BigInt((await rpc.getBalance(address, { commitment: 'confirmed' }).send()).value),
    getMinimumBalanceForRentExemption: async (space) => BigInt(await rpc.getMinimumBalanceForRentExemption(BigInt(space), { commitment: 'finalized' }).send()),
    // Deliverables are stored by us instead of being posted to a third party.
    uploadFetch: async (_url, init) => { const hash = await storeResult(p.mint, Buffer.from(init.body)); return new Response(JSON.stringify({ uri: `${base}/r/${hash}` }), { status: 200, headers: { 'content-type': 'application/json' } }); },
  };
  try {
    const r = await w.runTickOnce(ctx);
    if (r.outcome && r.outcome.status === 'submitted') {
      const rec = r.outcome.record, [res] = await db.q('select body from agent_results where hash=$1', [rec.resultHashHex]);
      await db.q("insert into agent_shifts(mint, kind, status, title, body, task, result_hash, ended_at) values($1,'agenc','delivered',$2,$3,$4,$5,now())", [p.mint, (rec.title || 'AgenC task').slice(0, 90), res ? res.body.slice(0, 4000) : '', String(r.outcome.task), rec.resultHashHex]);
    }
    for (const s of r.settlements || []) {
      await db.q("update agent_shifts set status=$2, earned=$3 where mint=$1 and kind='agenc' and task=$4", [p.mint, s.outcome === 'accepted' ? 'paid' : s.outcome, s.earnedLamports != null ? s.earnedLamports.toString() : null, String(s.task)]);
      if (s.outcome === 'accepted' && s.earnedLamports != null) await db.q('update projects set agent_earned = coalesce(agent_earned,0) + $2 where id=$1', [p.id, s.earnedLamports.toString()]);
    }
    return r;
  } finally { await persist(); }
}
let agencBusy = false;
async function agencSweep() {
  if (why() || cfg.DRY_RUN || agencBusy) return;
  agencBusy = true;
  try {
    // One cheap question to AgenC's public API first: is there anything any agent could claim right now?
    let claimable = 0;
    try { const j = await (await fetch(`${cfg.AGENC_API}/api/tasks?status=open&actionable=1&pageSize=1`, { signal: AbortSignal.timeout(12_000) })).json(); claimable = Number(j.total || 0); } catch (e) { state.agenc.lastError = 'could not reach the AgenC API: ' + e.message; }
    state.agenc.lastCheck = new Date().toISOString(); state.agenc.claimable = claimable;
    const agents = await db.q("select id, mint, symbol, agent_role, agent_brief, agent_key, agent_id, agent_state from projects where status='live' and venue='pump' and hidden=false and agent_status='registered' and agent_key is not null order by id");
    for (const p of agents) {
      // Agents with a claim or a delivery in progress are always looked after, even when the board is empty.
      let open = false; try { const s = p.agent_state ? JSON.parse(p.agent_state) : null; open = !!(s && (s.openClaim || (s.submissions || []).some((x) => !x.settled))); } catch {}
      if (!claimable && !open) continue;
      try { const r = await agencTick(p); state.agenc.lastTick = { at: new Date().toISOString(), mint: p.mint, outcome: r.outcome ? r.outcome.status : 'nothing to do', candidates: r.candidateCount }; }
      catch (e) { state.agenc.lastError = `${p.symbol}: ${String(e.message).slice(0, 260)}`; console.error('[agenc tick]', p.symbol, e.message); }
    }
  } catch (e) { state.agenc.lastError = String(e.message).slice(0, 300); console.error('[agenc sweep]', e.message); }
  finally { agencBusy = false; }
}

function start() {
  state.startedAt = new Date().toISOString();
  console.log('[worker]', why() ? 'idle: ' + why() : `on: sessions back to back (${cfg.SHIFT_GAP_SECONDS}s apart) per agent, ${cfg.SHIFT_CONCURRENCY} at a time`);
  // A shift cut off by a restart is closed out so it does not show as running for ever.
  db.q("update agent_shifts set status='failed', error='interrupted by a restart', live_url=null, ended_at=now() where status='running'").catch(() => {});
  setInterval(sweep, cfg.DRY_RUN ? 4000 : 20_000); setTimeout(sweep, 5000);
  setInterval(agencSweep, cfg.SHIFT_MINUTES * 60_000); setTimeout(agencSweep, 45_000);
}
// A just-launched agent starts its first shift straight away.
const kick = () => setTimeout(sweep, 1500);

module.exports = { start, kick, status, sweep };
