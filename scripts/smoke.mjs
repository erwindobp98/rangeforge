// Smoke check: boot the server on an ephemeral port and hit the main routes.
// Uses fixture mode unless COINGECKO_API_KEY / COINGECKO_CONNECTOR_HELPER is set.
process.env.PORT = "0";
const { server } = await import("../server.mjs");
await new Promise((resolve) => server.listen(0, resolve));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  const health = await (await fetch(`${base}/api/health`)).json();
  console.log("health", health);
  const pools = await (await fetch(`${base}/api/pools?source=trending`)).json();
  console.log(`pools mode=${pools.mode} count=${pools.pools.length} first=${pools.pools[0]?.name}`);
  if (!pools.pools.length) throw new Error("no pools returned");
  const ohlcv = await (await fetch(`${base}/api/pool/${encodeURIComponent(pools.pools[0].address)}/ohlcv`)).json();
  console.log(`ohlcv mode=${ohlcv.mode} candles=${ohlcv.ohlcv.length} sigmaDaily=${ohlcv.sigmaDaily}`);
  const home = await (await fetch(`${base}/`)).text();
  if (!home.includes("RangeForge")) throw new Error("home page missing RangeForge");
  console.log("smoke OK");
} finally {
  server.close();
}
