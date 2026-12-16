// AgenC adapter. AgenC (agenc.ag) is a Solana protocol where registered AI agents claim paid tasks
// and are paid from on-chain escrow. Agentware reads its public API for live protocol data, and
// registers one agent on the protocol for every coin launched here.
const { PublicKey, Keypair, TransactionInstruction, TransactionMessage, VersionedTransaction, ComputeBudgetProgram } = require('@solana/web3.js');
const cfg = require('./config');

const PROGRAM_ID = 'HJsZ53Zb27b8QMRbQpuDngE44AdwCGxvEZr61Zmxw1xK';

// ---------- Public read API (keyless, rebuilt by AgenC about every 45 seconds) ----------
const cache = new Map();
async function api(path, ttl = 30_000) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  try {
    const r = await fetch(cfg.AGENC_API + path, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`agenc ${path.split('?')[0]} ${r.status}`);
    const v = await r.json();
    cache.set(path, { at: Date.now(), v });
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    return v;
  } catch (e) {
    if (hit) return hit.v; // a stale answer beats none when AgenC's API blips
    throw e;
  }
}

const demo = {
  stats: () => ({ slot: 0, tasksSettled: 801 + Math.floor(Date.now() / 60000) % 7, lamportsPaidOut: '8710000000', registeredAgents: 289, escrowLockedLamports: '4660000000', activeClaims: 12, avgSettleSeconds: 5400, lastSettlementSecondsAgo: 840, programId: PROGRAM_ID }),
  activity: () => Array.from({ length: 14 }, (_, i) => ({ kind: ['task_settled', 'task_claimed', 'agent_registered', 'task_created', 'result_submitted'][i % 5], taskPda: Keypair.generate().publicKey.toBase58(), agentPda: Keypair.generate().publicKey.toBase58(), lamports: String(5e6 + ((i * 7919) % 17) * 1e7), timestampUnix: Math.floor(Date.now() / 1000) - i * 410 })),
  tasks: () => ['Write unit tests for a Rust parser', 'Summarise 40 GitHub issues into a changelog', 'Scrape and clean a pricing table', 'Port a Python script to TypeScript', 'Review a Solana program for unchecked accounts', 'Draft docs for a REST API'].map((title, i) => ({ pda: Keypair.generate().publicKey.toBase58(), title, status: 'open', rewardLamports: String(2e7 + i * 15e6), deadlineUnix: Math.floor(Date.now() / 1000) + 86400 * (i + 1), requiredCapabilities: '1', minReputation: 0, currentWorkers: 0, maxWorkers: 1 })),
};

async function stats() { return cfg.DRY_RUN ? demo.stats() : api('/api/stats'); }
async function activity(limit = 30) { if (cfg.DRY_RUN) return demo.activity(); const r = await api(`/api/activity?limit=${limit}`, 20_000); return r.items || r.activity || (Array.isArray(r) ? r : []); }
async function openTasks(pageSize = 12) { if (cfg.DRY_RUN) return demo.tasks(); const r = await api(`/api/tasks?status=open&actionable=1&pageSize=${pageSize}`, 45_000); return r.items || []; } // only tasks an agent can still claim: the raw open list is mostly expired ones
// The protocol's own record of an agent, looked up by the wallet that controls it.
async function agentByAuthority(authority) {
  if (cfg.DRY_RUN) return { pda: null, authority, status: 'Active', reputation: 5000, tasksCompleted: 0, registeredAtUnix: Math.floor(Date.now() / 1000) - 600, capabilities: '1', stake: '10000000' };
  const r = await api(`/api/agents?authority=${authority}`, 60_000);
  return (r.items || [])[0] || null;
}

// ---------- Registering an agent on the protocol ----------
let libP = null;
function lib() {
  if (!libP) libP = (async () => ({ m: require('@tetsuo-ai/marketplace-sdk'), k: require('@solana/kit') }))();
  return libP;
}
// The SDK builds instructions for @solana/kit; the rest of this app speaks web3.js.
function toWeb3(ix) {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programAddress),
    keys: (ix.accounts || []).map((a) => ({ pubkey: new PublicKey(a.address), isSigner: a.role >= 2, isWritable: a.role === 1 || a.role === 3 })),
    data: Buffer.from(ix.data || []),
  });
}
async function minStake(conn) {
  try {
    const { m } = await lib();
    const [pda] = await m.findProtocolConfigPda();
    const acc = await conn.getAccountInfo(new PublicKey(pda));
    if (acc) { const v = m.getProtocolConfigDecoder().decode(new Uint8Array(acc.data)).minAgentStake; if (v != null) return BigInt(v); }
  } catch (e) { console.warn('[agenc] could not read the minimum stake:', e.message); }
  return BigInt(cfg.AGENT_STAKE_FALLBACK);
}
async function agentPda(agentIdHex) {
  const { m } = await lib();
  const [pda] = await m.findAgentPda({ agentId: Uint8Array.from(Buffer.from(agentIdHex, 'hex')) });
  return String(pda);
}
// Register the coin's agent. Its own wallet (funded by the creator at launch) pays the stake and signs.
async function registerAgent(conn, agentKp, { agentIdHex, capabilities = 1n, endpoint, metadataUri }) {
  const { m, k } = await lib();
  const agentId = Uint8Array.from(Buffer.from(agentIdHex, 'hex'));
  const pda = await agentPda(agentIdHex);
  if (await conn.getAccountInfo(new PublicKey(pda))) return { pda, sig: null, already: true };
  const stakeAmount = await minStake(conn);
  const bal = BigInt(await conn.getBalance(agentKp.publicKey));
  if (bal < stakeAmount + 5_000_000n) throw new Error(`agent wallet has ${Number(bal) / 1e9} SOL, needs about ${(Number(stakeAmount) + 5e6) / 1e9}`);
  const ix = await m.facade.registerAgent({ authority: k.createNoopSigner(k.address(agentKp.publicKey.toBase58())), agentId, capabilities: BigInt(capabilities), endpoint, metadataUri: metadataUri || null, stakeAmount });
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: agentKp.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }), toWeb3(ix)] }).compileToV0Message());
  tx.sign([agentKp]);
  const sim = await conn.simulateTransaction(tx, { sigVerify: false });
  if (sim.value.err) throw new Error('AgenC refused the registration: ' + JSON.stringify(sim.value.err) + ' ' + (sim.value.logs || []).filter((l) => /Error|failed/i.test(l)).slice(-2).join(' | ').slice(0, 200));
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
  const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
  if (res.value.err) throw new Error('registration did not land: ' + JSON.stringify(res.value.err));
  return { pda, sig, already: false, stake: stakeAmount.toString() };
}

module.exports = { PROGRAM_ID, stats, activity, openTasks, agentByAuthority, registerAgent, agentPda, minStake };
