// All tunables come from env so they can be changed on Render without a deploy.
const num = (k, d) => (process.env[k] !== undefined ? Number(process.env[k]) : d);

module.exports = {
  PORT: num('PORT', 3000),
  DRY_RUN: process.env.DRY_RUN === '1', // simulated chain, no real transactions
  DATABASE_URL: process.env.DATABASE_URL || '',
  RPC_URL: process.env.RPC_URL || 'https://api.mainnet-beta.solana.com', // use a Helius URL in production
  JUP_BASE: process.env.JUP_BASE || 'https://lite-api.jup.ag/swap/v1',
  JUP_API_KEY: process.env.JUP_API_KEY || '',
  STONKFUN_API: (process.env.STONKFUN_API_URL || 'https://www.stonkfun.xyz').replace(/\/+$/, ''),
  MASTER_KEY: process.env.MASTER_KEY || '', // 64 hex chars, encrypts the treasury wallet key
  HIDDEN_MINTS: (process.env.HIDDEN_MINTS || '').split(',').map((s) => s.trim()).filter(Boolean), // coins not listed on the site
  PUBLIC_URL: process.env.PUBLIC_URL || '', // e.g. https://tryagentware.app (defaults to the request host)
  SITE_NAME: process.env.SITE_NAME || 'Agentware',
  X_URL: (/marketware/i.test(process.env.X_URL || '') ? '' : process.env.X_URL) || 'https://x.com/TryAgentWare',
  // Plug in: coins that already exist on StonkFun can be added to the market maker.
  ADOPT_ENABLED: process.env.ADOPT_ENABLED !== '0',
  ADOPT_PER_DAY: num('ADOPT_PER_DAY', 5), // coins added per UTC day, site-wide
  ADOPT_PER_IP_DAY: num('ADOPT_PER_IP_DAY', 1), // per visitor per UTC day
  ADOPT_MAX_LIVE: num('ADOPT_MAX_LIVE', 20), // plugged-in coins being traded at once
  ADOPT_MAX_TAX_BPS: num('ADOPT_MAX_TAX_BPS', 300), // highest transfer tax a plugged-in coin may have (300 = 3%); 0 refuses taxed coins
  ADOPT_MIN_RAISED_SOL: num('ADOPT_MIN_RAISED_SOL', 2), // a coin still on its curve must have raised this much
  // Agentware: every coin launches on Pump.fun quoted in AgenC, and ships with an agent registered on AgenC.
  AGENC_MINT: process.env.AGENC_MINT || '5yC9BM8KUsJTPbWPLfA2N8qH1s9V8DQ3Vcw1G6Jdpump', // the AgenC coin every launch is paired with
  AGENC_API: (process.env.AGENC_API || 'https://api.agenc.ag').replace(/\/+$/, ''), // AgenC's public read API
  AGENT_FUND_LAMPORTS: num('AGENT_FUND_LAMPORTS', 40_000_000), // sent from the creator to the coin's agent wallet at launch: stake, rent, fees and the float for its first AgenC claim
  // Agents at work. Keys are set in the host's environment, never in code: OPENROUTER_API_KEY (required), OPENROUTER_MODEL,
  // BROWSERBASE_API_KEY and BROWSERBASE_PROJECT_ID (a live browser per session; without them pages are fetched plainly).
  // Every coin's Pump.fun creator fee is set to this rate and paid to this wallet, which funds the agents.
  FEE_WALLET: process.env.FEE_WALLET || 'DK2SxM5KcjMZWVLXcedXJ8sXbnL3nwX4jAgtP7VSqbgu',
  CREATOR_FEE_BPS: num('CREATOR_FEE_BPS', 100),
  WORKERS: process.env.WORKERS !== '0',
  SHIFT_MINUTES: Math.max(1, num('SHIFT_MINUTES', 5)),
  SHIFT_GAP_SECONDS: Math.max(5, num('SHIFT_GAP_SECONDS', 20)), // pause between one session ending and the next starting
  SHIFT_CONCURRENCY: Math.max(1, num('SHIFT_CONCURRENCY', 2)),
  AGENC_MIN_REWARD: num('AGENC_MIN_REWARD', 2_000_000), // lamports: skip AgenC tasks paying less than this
  AGENC_MAX_REWARD: num('AGENC_MAX_REWARD', 50_000_000), // lamports: never claim above this, which also keeps the claim deposit at its 0.005 SOL minimum
  AGENT_STAKE_FALLBACK: num('AGENT_STAKE_FALLBACK', 10_000_000), // used only if AgenC's live minimum stake cannot be read
  MAX_FIRST_BUY_SOL: num('MAX_FIRST_BUY_SOL', 5),
  LAUNCH_PRIORITY_MICROLAMPORTS: num('LAUNCH_PRIORITY_MICROLAMPORTS', 2_000), // per compute unit: about 0.001 SOL on a 500k-unit launch
  MAIN_MINT: process.env.MAIN_MINT || '5yC9BM8KUsJTPbWPLfA2N8qH1s9V8DQ3Vcw1G6Jdpump', // $AGENC, charted on the home page

  // Treasury: one wallet, topped up from outside, pays for market making on every coin.
  TREASURY_RESERVE_LAMPORTS: num('TREASURY_RESERVE_LAMPORTS', 50_000_000), // 0.05 SOL kept back for tx fees and rent
  FUND_EVERY_MS: num('FUND_EVERY_MS', 15 * 60_000), // funding rounds on one shared clock
  MIN_FUND_LAMPORTS: num('MIN_FUND_LAMPORTS', 10_000_000), // a round needs at least this much free SOL per coin
  START_FUND_LAMPORTS: num('START_FUND_LAMPORTS', 250_000_000), // most a new coin gets at launch, before its first round
  MAX_BUCKET_LAMPORTS: num('MAX_BUCKET_LAMPORTS', 2_000_000_000), // a coin with this much unspent gets no more

  // Loops
  BEAT_TICK_MS: num('BEAT_TICK_MS', 4_000),

  // Strategy (adaptive market making, never buy-then-sell churn)
  EMA_ALPHA: num('EMA_ALPHA', 0.05), // smoothing of the reference price
  DIP_PCT: num('DIP_PCT', 0.02), // buy when price is 2% under the EMA
  RIP_PCT: num('RIP_PCT', 0.04), // trim when price is 4% over the EMA
  SUPPORT_FRACTION: num('SUPPORT_FRACTION', 0.15), // share of a coin's budget per support buy
  TRIM_FRACTION: num('TRIM_FRACTION', 0.2), // share of held tokens per trim sell
  PULSE_EVERY_MS: num('PULSE_EVERY_MS', 25_000), // quiet-market buy
  PULSE_FRACTION: num('PULSE_FRACTION', 0.03),
  // Step / Return: a small trade each time the price moves GRID_PCT away from where the market maker's
  // last trade left it. Driven only by price moves, so a coin nobody else trades stays quiet. 0 turns it off.
  GRID_PCT: num('GRID_PCT', 0.01),
  GRID_FRACTION: num('GRID_FRACTION', 0.05), // share of the budget per step buy, and of held tokens per return sell
  GRID_COOLDOWN_MS: num('GRID_COOLDOWN_MS', 8_000),
  MIN_TRADE_LAMPORTS: num('MIN_TRADE_LAMPORTS', 5_000_000), // 0.005 SOL
  COOLDOWN_MS: num('COOLDOWN_MS', 10_000), // min gap between support/trim trades
  SLIPPAGE_BPS: num('SLIPPAGE_BPS', 300),
  CURVE_MIN_OUT: num('CURVE_MIN_OUT', 0.9), // direct curve trades must return at least this share of the expected amount
};
