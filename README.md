# Marketware

A StonkFun launchpad where every coin gets a market maker. Coins launch on StonkFun (Raydium LaunchLab) against a stock or token the creator picks. Marketware then trades each coin from one treasury wallet, which is topped up from outside (Marketware's own bot sends SOL to it). Creators keep their creator fees.

## How the money moves

- **Treasury.** One wallet, made on first start and stored encrypted with `MASTER_KEY`. Its address is shown in the site header and in `/api/stats`. Send SOL to it to fund market making.
- **Funding rounds.** On one shared clock (`FUND_EVERY_MS`, 15 minutes), whatever the treasury holds beyond its reserve (`TREASURY_RESERVE_LAMPORTS`) and the budgets already handed out is split equally between live coins. A coin holding `MAX_BUCKET_LAMPORTS` unspent gets no more. A coin launched between rounds gets up to `START_FUND_LAMPORTS` straight away.
- **Market maker.** Per coin, against its moving average: **Support** buys when the price is 2% under it, **Trim** sells 20% of held tokens when it is 4% over (which refills the budget). **Step** and **Return** make a small buy or sell each time the price moves 1% from where the market maker's last trade left it. **Pulse** makes a small buy every 25 seconds on a quiet chart. Apart from the pulse, nothing fires unless the price has moved, and the market maker's own impact never counts as a move.

Every trade, funding and launch is stored and shown on the coin's page with its transaction.

## Pages

- `/`: treasury balance, SOL funded to coins, volume by Marketware, budgets waiting, countdown to the next round, an activity chart and an all-coin tape.
- `/coins`: grid of live coins. `/coin/<mint>`: one coin's chart, stats and trades.
- `/launch`: launch a coin. `/how`: explainer.

## Launch flow

1. The creator connects a wallet and fills in image, name, ticker, links, the pair token (from StonkFun's list) and an optional first buy.
2. The server hosts the image and metadata, then builds one transaction: LaunchLab `initialize` under StonkFun's platform with the creator as payer and fee owner, plus the first buy. If the first buy needs a pair token the wallet doesn't hold, a Jupiter swap goes first in the same approval.
3. The creator approves in their wallet; the server sends it. The coin is live and funded as soon as it lands.

## Trading routes

Buys and sells go through Jupiter. If Jupiter has no route while a coin is still on its curve, the engine trades the LaunchLab curve directly (through the pair token when it isn't SOL), with a minimum-out of `CURVE_MIN_OUT` of the expected amount.

## Run

```
npm install
npm run demo              # simulated chain + in-memory DB, http://localhost:3000
```

For production, set `DATABASE_URL`, `MASTER_KEY` (`openssl rand -hex 32`) and `RPC_URL`, then `npm start`. `render.yaml` sets up a web service and Postgres. Every tunable is an env var; see `src/config.js`.

## Files

- `src/engine.js`: treasury, funding rounds, market maker, trade tape
- `src/chain.js`: Solana, StonkFun API, LaunchLab launch and curve trades, Jupiter swaps
- `src/sim.js`: drop-in fake chain for `DRY_RUN=1`
- `src/server.js`: API and static pages in `public/`

## Before real money

- The live launch and curve-trade paths have only been run against the simulator. Do one small real launch and watch the logs before sending the treasury more than a little SOL.
- Back up `MASTER_KEY`. Without it the treasury wallet can't be recovered.
- A coin that dies keeps its unspent budget and its held tokens. Hide it with `HIDDEN_MINTS`; sweeping its budget back is not built yet.
