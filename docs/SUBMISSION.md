# RangeForge — Superteam Long Tail submission copy (Trading & Financial Markets)

Status: build complete locally, NOT yet published or submitted.
Deadline: 16 Dec 2026, 06:59 WIB (15 Dec 2026, 23:59 UTC).

## Title

RangeForge — Solana LP Range & Fee-vs-Impermanent-Loss Planner

## One-liner

A read-only trading planner that turns live CoinGecko Solana pool data into an
exact fee-versus-impermanent-loss decision: pick a pool, set capital and range
width, and see fee income, IL scenarios, in-range probability and break-even
days before committing a single dollar of liquidity.

## How CoinGecko API is used

CoinGecko onchain data is the core input to every calculation. RangeForge
loads trending and deepest Solana pools, pool search, and 72 hours of hourly
OHLCV per pool from the CoinGecko API. Reserve and 24h volume drive the fee
estimate (capital × volume/reserve × assumed fee tier, with a damped
concentration factor); OHLCV log returns give the pool's daily volatility for
the in-range probability and expected-IL model; price, price change and
turnover rank and contextualise pools. The key stays server-side, responses
are cached for 30 seconds, the UI shows a LIVE badge with fetch timestamp,
and CoinGecko attribution is in the footer. Without a key the app falls back
to a clearly labelled DEMO FIXTURE mode that never presents synthetic data
as live.

## How Solana is used

Everything is Solana onchain market structure: pools from Raydium, Orca,
Meteora, PumpSwap and other Solana DEXes, with reserve, volume and candles
per pool. The planner models Solana concentrated-liquidity mechanics — range
bounds, entry base/quote split, out-of-range states — using exact CLMM
mathematics verified against independently computed reference values. Each
pool links to its Solscan pool account, Solscan base token and GeckoTerminal
page for on-chain verification. The tool is deliberately read-only: no
wallet, no keys, no signatures, no trade execution.

## Links (fill at publish time)

- Live demo: TBD (new Vercel project; ween pastes COINGECKO_API_KEY into its env)
- GitHub repo: TBD (new public repo)
- Demo video: TBD (YouTube upload of docs/demo-narrated.mp4, ≤90s, narrated)
- Screenshots: docs/screenshots/01-planner-live.png, 02-trending-pools.png, 03-wide-range.png

## Form fields

- Track: Trading & Financial Markets
- Team members' X handles: Nana672819312
- AI disclosure for the demo video: Yes, AI used (TTS narration)
