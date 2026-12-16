const cfg = require('./config');

let pool;
async function init() {
  if (cfg.DATABASE_URL) {
    const { Pool } = require('pg');
    // Render's internal URL (host like dpg-xxx-a) has no SSL; its external URL needs it.
    const external = /\.render\.com|amazonaws|supabase|neon\.tech/.test(cfg.DATABASE_URL);
    pool = new Pool({ connectionString: cfg.DATABASE_URL, ssl: external ? { rejectUnauthorized: false } : false });
  } else {
    // The treasury wallet key lives in the database, so mainnet must never run on a throwaway one.
    if (!cfg.DRY_RUN) throw new Error('DATABASE_URL is required unless DRY_RUN=1');
    // In-memory Postgres for local runs and DRY_RUN.
    const { newDb } = require('pg-mem');
    const { Pool } = newDb().adapters.createPg();
    pool = new Pool();
  }
  await pool.query(`
    create table if not exists projects (
      id serial primary key,
      mint text not null,
      quote_mint text not null,
      quote_program text,
      quote_decimals int not null default 9,
      quote_symbol text, quote_icon text,
      pool text,
      name text, symbol text, image text, creator text, uri text,
      status text not null default 'prepared',  -- prepared | live
      graduated boolean not null default false,
      hidden boolean not null default false,
      created_at timestamptz not null default now(),
      live_at timestamptz,
      funded bigint not null default 0,          -- lamports the treasury has set aside for this coin, all time
      bucket bigint not null default 0,          -- lamports ready to trade
      held numeric not null default 0,           -- coin tokens the market maker holds (raw units)
      ema double precision,
      last_trade_at timestamptz,
      last_pulse_at timestamptz
    );
    create index if not exists projects_mint on projects(mint);
    create table if not exists events (
      id serial primary key,
      project_id int not null,
      kind text not null,      -- launch | fund | support | trim | pulse | graduated | buy | sell
      lamports bigint,
      tokens numeric,
      price double precision,
      sig text,
      note text,
      at timestamptz not null default now()
    );
    create index if not exists events_project on events(project_id, id);
  `);
  // Added after the first deploy: the price the market maker's last trade left behind.
  await pool.query('alter table projects add column if not exists anchor double precision');
  // Coins that already existed on StonkFun and were plugged in, not launched here.
  await pool.query('alter table projects add column if not exists adopted boolean not null default false');
  await pool.query('alter table projects add column if not exists tax_bps int not null default 0'); // the coin's own transfer tax, if it has one
  // Coin images + metadata, hosted here so they are served the instant a coin is created.
  // Agentware: which launchpad a coin is on, and the AgenC agent that ships with it.
  for (const col of ["venue text not null default 'stonk'", 'description text', 'agent_pub text', 'agent_key text', 'agent_id text', 'agent_pda text', "agent_status text not null default 'none'",
    'agent_role text', 'agent_brief text', 'agent_caps bigint not null default 1', 'agent_sig text', 'agent_error text', 'agent_tries int not null default 0', 'launch_sig text'])
    await pool.query(`alter table projects add column if not exists ${col}`);
  // Agents at work: each shift or AgenC job an agent has run, and the deliverables it has produced.
  for (const col of ['agent_state text', 'agent_next_shift timestamptz', 'agent_earned bigint not null default 0'])
    await pool.query(`alter table projects add column if not exists ${col}`);
  await pool.query(`create table if not exists agent_shifts (
      id serial primary key, mint text not null, kind text not null default 'shift', status text not null default 'running',
      title text, body text, steps text not null default '[]', live_url text, session_id text, task text, result_hash text, earned bigint, error text,
      started_at timestamptz not null default now(), ended_at timestamptz)`);
  await pool.query(`create index if not exists agent_shifts_mint on agent_shifts(mint, id)`);
  await pool.query(`create table if not exists agent_results (hash text primary key, mint text, body text not null, created_at timestamptz not null default now())`);
  await pool.query(`create table if not exists media (
      id text primary key, mime text not null, image text not null, meta text not null,
      created_at timestamptz not null default now())`);
  await pool.query(`create table if not exists ticks (project_id int not null, at bigint not null, price double precision not null)`);
  await pool.query(`create index if not exists ticks_project_at on ticks(project_id, at)`);
  await pool.query(`create table if not exists settings (k text primary key, v text not null)`);
  // Coins taken off the site (they keep running; only the listings skip them).
  for (const m of cfg.HIDDEN_MINTS) await pool.query('update projects set hidden=true where mint=$1', [m]);
}

const q = (text, params) => pool.query(text, params).then((r) => r.rows);

// Only one engine may run at a time (a redeploy briefly runs two copies).
// A Postgres advisory lock held on its own connection decides the leader.
async function becomeLeader(onLeader) {
  if (!cfg.DATABASE_URL) return onLeader(); // in-memory DB: single process
  const { Client } = require('pg');
  const external = /\.render\.com|amazonaws|supabase|neon\.tech/.test(cfg.DATABASE_URL);
  const tryOnce = async () => {
    const c = new Client({ connectionString: cfg.DATABASE_URL, ssl: external ? { rejectUnauthorized: false } : false });
    try {
      await c.connect();
      const { rows } = await c.query('select pg_try_advisory_lock(7310977) as ok');
      if (rows[0].ok) {
        c.on('error', () => process.exit(1)); // lost the lock connection: restart rather than run blind
        console.log('engine: leader');
        return onLeader();
      }
      await c.end();
    } catch (e) { try { await c.end(); } catch {} console.error('engine: lock check failed', e.message); }
    setTimeout(tryOnce, 10_000);
  };
  tryOnce();
}
module.exports = { init, q, becomeLeader };
