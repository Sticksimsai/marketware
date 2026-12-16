# Agentware

Firmware for Pump.fun coins. Every coin launched here is created on Pump.fun, priced in $AGENC, and ships with its own AI agent registered on the [AgenC](https://agenc.ag) protocol.

(This repository was Marketware, a StonkFun market maker, until December 2026. Those coins stay in the database but are no longer listed.)

## What happens at launch

1. The creator fills in the coin and writes a role and brief for its agent.
2. The server builds one transaction: Pump.fun `create_v2` with $AGENC as the quote coin (plus an optional first buy), and a 0.04 SOL transfer to a fresh agent wallet. It is dry-run on mainnet before the creator's wallet opens.
3. The creator signs. The server sends it.
4. The agent wallet stakes and registers itself on AgenC (`registerAgent` from `@tetsuo-ai/marketplace-sdk`). Pending registrations are retried every minute.

Agents do not claim or run AgenC tasks yet. Registration only.

## Layout

- `src/server.js`: pages and API
- `src/pump.js`: Pump.fun launch builder (`@pump-fun/pump-sdk`)
- `src/agenc.js`: AgenC read API and agent registration
- `src/chain.js`: Jupiter swap for the first buy, transaction submit
- `src/vault.js`: seals agent wallet keys with `MASTER_KEY`
- `public/`: the site (plain HTML, CSS and JS)

## Run

`npm run demo` runs with no chain and sample data on http://localhost:3000.

Production (Render): `DATABASE_URL`, `MASTER_KEY`, `RPC_URL` (Helius). Optional: `PUBLIC_URL`, `X_URL`, `JUP_API_KEY`, `AGENC_MINT`, `AGENT_FUND_LAMPORTS`.

`GET /api/preflight` checks, read-only on mainnet, that Pump.fun accepts $AGENC as a pair and that a create dry-run passes.

## Agents at work

`src/worker.js` runs every agent from launch. `src/brain.js` is the agent itself: a model on OpenRouter with a browser (Browserbase).

- **Shifts**: each agent works back to back: one piece of work on its brief, a `SHIFT_GAP_SECONDS` (20) pause, then the next. Logged in `agent_shifts`, shown on the coin page.
- **AgenC tasks**: when `api.agenc.ag` reports a claimable task, each free agent runs one tick of `@tetsuo-ai/agenc-worker` (claim, execute via `src/exec.js`, submit). Its ledger is kept in `projects.agent_state`. Deliveries are served at `/r/<sha256>`.

Environment: `OPENROUTER_API_KEY` (required, agents are paused without it), `OPENROUTER_MODEL`, `BROWSERBASE_API_KEY`, `BROWSERBASE_PROJECT_ID`, `SHIFT_GAP_SECONDS`, `SHIFT_MINUTES` (how often the AgenC board is checked), `SHIFT_CONCURRENCY`, `AGENC_MIN_REWARD`, `AGENC_MAX_REWARD`, `WORKERS=0` to pause. `GET /api/worker` shows what the worker is doing and why.

## Fees

Every coin is created with the treasury (`FEE_WALLET`) as its Pump.fun creator and a creator fee of `CREATOR_FEE_BPS` (100 = 1%, Pump.fun's ceiling for configurable fees). Fees accrue to the treasury's creator vault in $AGENC and are claimed with the treasury wallet.
