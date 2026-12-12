# RangeForge demo narration (English, TTS)

Liquidity providers on Solana face one hard question before they deposit:
how wide should my range be? A narrow range earns more fees per dollar, but
price escapes it quickly and impermanent loss bites. A wide range is safer,
but capital sits idle.

RangeForge answers that question with live data. It loads trending and
deepest Solana pools from the CoinGecko onchain API — reserve, twenty-four
hour volume, turnover and price — and lets you pick any pool, or search for
one.

Then you set your capital, range width, assumed fee tier and horizon. The
planner estimates fee income from volume over reserve, with a damped
concentration factor that is stated openly, never hidden.

Impermanent loss uses exact concentrated-liquidity mathematics, checked
against independently computed values — not the full-range approximation.
The chart plots loss against price moves from minus fifty to plus one
hundred percent, against the fees you would earn over the horizon.

Volatility comes from the pool's own seventy-two hourly CoinGecko candles,
so the in-range probability and expected loss reflect this pool, not a
generic guess. Narrow, medium and wide presets are compared side by side,
with break-even days for every scenario.

Every number is traceable, assumptions are listed in the open, and pool
links open Solscan and GeckoTerminal for on-chain verification. RangeForge
is read-only: no wallet, no keys, no trades. Just a defensible range
decision, powered by CoinGecko data on Solana.
