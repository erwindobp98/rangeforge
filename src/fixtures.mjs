// Synthetic offline pools — ONLY used when no CoinGecko key/helper is
// configured, and always labelled DEMO FIXTURE in the UI and API.
const now = Date.now();
const hoursAgo = (h) => new Date(now - h * 3_600_000).toISOString();
const SOL = { address: "So11111111111111111111111111111111111111112", name: "Wrapped SOL", symbol: "SOL" };
const USDC = { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", name: "USD Coin", symbol: "USDC" };

const pool = (id, base, quote, dex, reserveUsd, volume24h, change24h, ageH, priceUsd) => ({
  id: `demo-${id}`,
  address: `DemoPool${id}1111111111111111111111111111111`,
  name: `${base.symbol} / ${quote.symbol}`,
  dex,
  baseToken: base,
  quoteToken: quote,
  priceUsd,
  quotePriceUsd: quote.symbol === "SOL" ? 212.4 : 1,
  reserveUsd,
  fdvUsd: reserveUsd * 8,
  marketCapUsd: reserveUsd * 5.6,
  poolCreatedAt: hoursAgo(ageH),
  volumeUsd: { m5: volume24h / 180, h1: volume24h / 18, h6: volume24h / 3.4, h24: volume24h },
  priceChange: { m5: change24h / 20, h1: change24h / 4, h6: change24h / 2, h24: change24h },
  transactions: { h24: { buys: 1200, sells: 980, buyers: 860, sellers: 700 } },
});

export const fixturePools = [
  pool("solusdc", SOL, USDC, "Orca", 28400000, 41200000, 2.4, 4320, 212.4),
  pool("aurora", { address: "DemoAuroraMint111111111111111111111111111", name: "Aurora Reef", symbol: "AUR" }, SOL, "Raydium", 842000, 391000, 18.2, 720, 0.184),
  pool("basalt", { address: "DemoBasaltMint1111111111111111111111111111", name: "Basalt Yield", symbol: "BAS" }, SOL, "Meteora", 1260000, 284000, 3.4, 2160, 1.284),
  pool("orbit", { address: "DemoOrbitMint1111111111111111111111111111", name: "Orbit Relay", symbol: "ORB" }, SOL, "Orca", 574000, 866000, 26.5, 336, 0.318),
  pool("kelp", { address: "DemoKelpMint11111111111111111111111111111", name: "Kelp Protocol", symbol: "KELP" }, SOL, "Orca", 318000, 522000, 42.7, 96, 0.042),
  pool("fern", { address: "DemoFernMint11111111111111111111111111111", name: "Fern Finance", symbol: "FERN" }, USDC, "Meteora", 96500, 41000, -4.2, 504, 0.061),
];

export function fixtureOhlcv(poolItem) {
  const end = Math.floor(Date.now() / 1000);
  const drift = (poolItem.priceChange.h24 || 0) / 100 / 72;
  return Array.from({ length: 72 }, (_, i) => {
    const wave = Math.sin(i / 5.1) * 0.02 + Math.sin(i / 11) * 0.012;
    const close = poolItem.priceUsd * Math.exp(drift * (i - 71) + wave);
    const open = close * (1 - drift - Math.cos(i / 6) * 0.004);
    return [end - (71 - i) * 3600, open, Math.max(open, close) * 1.008, Math.min(open, close) * 0.992, close, poolItem.volumeUsd.h24 / 24];
  });
}
