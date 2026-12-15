# RangeForge — Solana LP Range & Fee-vs-IL Planner

RangeForge helps a Solana liquidity provider decide **how wide to set a
concentrated-liquidity range** before committing capital. It pulls live pool
data from the CoinGecko onchain API (trending and deepest Solana pools, search,
and 72 hours of hourly OHLCV per pool), then computes — with exact
concentrated-liquidity mathematics, not the full-range approximation:

- estimated fee income per day and fee APR for your capital,
- impermanent loss (IL) versus simply holding the entry assets, across price
  scenarios from −50% to +100%,
- the probability the price stays inside your range over your horizon, using
  volatility measured from the pool's own OHLCV candles,
- break-even days: how long fees need to run to cover the IL of each scenario,
- a narrow / medium / wide preset comparison with a recommendation based on
  expected net value over the horizon.

Every number is traceable: the UI shows the pool's reserve, 24h volume,
turnover, fetch timestamp, volatility source, and the full formula list.
RangeForge is **read-only** — it never asks for a wallet, keys or signatures,
and places no trades.

## Screenshots

![RangeForge planner, live CoinGecko data](docs/screenshots/01-planner-live.png)

*Planner on live CoinGecko data: fee estimate, impermanent-loss curve, range
presets, and price scenarios for a selected Solana pool.*

![RangeForge trending Solana pools](docs/screenshots/02-trending-pools.png)

*Trending Solana pools ranked with price, reserve, 24h volume, and turnover,
next to the planner for a high-volatility pool.*

![RangeForge wide-range recommendation](docs/screenshots/03-wide-range.png)

*Deepest pools view with a wide ±35% range recommendation, in-range
probability, expected net value, and break-even comparison.*

## Quick start

Requires Node.js ≥ 20. No dependencies.

```bash
cp .env.example .env   # then set COINGECKO_API_KEY in .env
npm start              # http://localhost:4174
```

Without a key the app still runs in a clearly labelled **DEMO FIXTURE** mode
with synthetic offline pools — the badge and API both say so, and fixture data
is never presented as live.

```bash
npm test    # unit tests for the LP mathematics
npm run smoke
```

## Configuration

| Variable | Meaning |
|---|---|
| `PORT` | HTTP port (default `4174`) |
| `COINGECKO_API_KEY` | Server-side CoinGecko API key. Never commit it; set it in your host's env settings. |
| `COINGECKO_API_PLAN` | `analyst` (default), `pro`, … or `demo` for the public demo endpoint |
| `COINGECKO_CONNECTOR_HELPER` | Optional **local-only** alternative: path to a helper script that performs authenticated CoinGecko GETs and prints `{"status": <http>, "data": <payload>}` JSON, so the app never sees the key. Leave empty in production. |

## How the math works

Entry price is normalised to 1 and the range is symmetric, `[1−w, 1+w]`.
With `sa = √(1−w)`, `sb = √(1+w)`, liquidity `L` is normalised so the
position is worth exactly the capital at entry. Position value at price
ratio `r = P/P0`:

- `r ≤ 1−w`: `V = L·(1/sa − 1/sb)·r` (all base token, out of range)
- `r ≥ 1+w`: `V = L·(sb − sa)` (all quote token, out of range)
- otherwise: `V = L·(2√r − r/sb − sa)`

Impermanent loss is `V / HODL − 1`, where HODL holds the entry asset split.
The unit tests check these formulas against independently computed reference
values (for example IL at +100% in a ±15% range is −29.39%, and the classic
full-range −5.72% at a doubling).

Fee estimate, with assumptions stated in the UI:

- **Base fee/day** = capital × (24h volume ÷ reserve) × assumed fee tier.
  Volume and reserve are live CoinGecko figures; the tier is a user
  assumption because CoinGecko does not publish each pool's fee tier.
- **Concentrated fee/day** multiplies the base fee by a *damped*
  capital-efficiency factor, `√efficiency` capped at 6×. Pool reserve already
  contains other concentrated LPs, so the full theoretical multiplier would
  double-count.
- **In-range probability** is a lognormal approximation using daily
  volatility σ from log returns of the pool's last 72 hourly OHLCV closes.
- **Expected IL (1σ)** averages IL at a one-standard-deviation move over the
  horizon, capped at −50% / +100%.
- **Break-even days** = |IL in USD| ÷ fee/day.

## CoinGecko API usage

CoinGecko data is the core of the product; without it there is no planner.

- `GET /onchain/networks/solana/trending_pools` — trending Solana pools
- `GET /onchain/networks/solana/pools` — deepest pools (filtered/sorted by reserve)
- `GET /onchain/search/pools?network=solana` — pool/token search
- `GET /onchain/networks/solana/pools/{address}/ohlcv/hour` — 72 hourly
  candles for the volatility estimate

Responses are cached server-side for 30 seconds. Data attribution is shown in
the footer and next to the fetch timestamp. The API key stays server-side;
the browser only talks to this app's own `/api/*` routes.

## Solana integration

- All pools, reserves, volumes and candles are Solana onchain data
  (Raydium, Orca, Meteora, PumpSwap and other Solana DEXes as returned by
  CoinGecko).
- Each pool links out to its Solscan pool account, Solscan base token and
  GeckoTerminal page so a trader can verify the pool on-chain before acting.
- The planner models the concentrated-liquidity mechanics used by Solana
  CLMM/DLMM venues (range bounds, entry asset split, out-of-range states).
- Read-only by design: no wallet connection, no signing, no trade execution —
  the tool's job ends at a defensible range decision.

## Limitations, honestly

- Fee income is an estimate from the last 24h of volume. Volume is volatile,
  especially in trending memecoin pools, and past volume does not guarantee
  future fees. Fees stop while price is outside the range.
- The fee tier is an assumption you select; the real tier depends on the
  venue and pool.
- In-range probability values the horizon end point, not every price path,
  and assumes lognormal returns with zero drift.
- IL here is versus holding the entry split. It does not include gas,
  slippage, rebalancing costs, or token-specific risks (mint/freeze
  authority, rug risk) — check the pool on Solscan first.

## Project layout

```
server.mjs          HTTP server, /api/health, /api/pools, /api/pool/:address/ohlcv
src/coingecko.mjs   CoinGecko client (API key or local connector helper)
src/lpmath.mjs      Pure LP mathematics, shared by server, browser and tests
src/fixtures.mjs    Labelled synthetic pools for offline demo mode
public/             Trading-terminal UI (no framework, hand-drawn SVG chart)
test/               Unit tests with independently computed reference values
docs/               Screenshots, demo video, submission copy
```

Built during the Superteam Long Tail hackathon (CoinGecko API × Solana),
Trading & Financial Markets track. MIT licensed.
