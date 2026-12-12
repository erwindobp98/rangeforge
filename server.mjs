import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { CoinGeckoClient } from "./src/coingecko.mjs";
import { fixtureOhlcv, fixturePools } from "./src/fixtures.mjs";
import { volatilityFromOhlcv } from "./src/lpmath.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
if (existsSync(join(root, ".env"))) {
  for (const line of readFileSync(join(root, ".env"), "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
  }
}

const port = Number(process.env.PORT || 4174);
const client = new CoinGeckoClient({
  apiKey: process.env.COINGECKO_API_KEY || null,
  plan: process.env.COINGECKO_API_PLAN || "analyst",
  // Optional local-only transport: path to a connector helper script that
  // performs authenticated CoinGecko GETs without exposing the API key to
  // this app. Public deployments should use COINGECKO_API_KEY instead.
  connectorHelper: process.env.COINGECKO_CONNECTOR_HELPER || null,
});

const json = (res, status, body) => {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
};

const enrich = (pool) => ({
  ...pool,
  turnover24h: pool.reserveUsd > 0 && pool.volumeUsd?.h24 != null ? pool.volumeUsd.h24 / pool.reserveUsd : null,
  links: {
    solscanPool: `https://solscan.io/account/${pool.address}`,
    geckoTerminal: `https://www.geckoterminal.com/solana/pools/${pool.address}`,
    solscanBase: pool.baseToken?.address ? `https://solscan.io/token/${pool.baseToken.address}` : null,
  },
});

async function pools(source, query) {
  if (!client.configured) {
    let rows = fixturePools;
    if (source === "deep") rows = [...rows].sort((a, b) => b.reserveUsd - a.reserveUsd);
    if (source === "search" && query) {
      const q = query.toLowerCase();
      rows = rows.filter((p) => `${p.name} ${p.baseToken.symbol} ${p.baseToken.address}`.toLowerCase().includes(q));
    }
    return {
      mode: "fixture",
      source,
      fetchedAt: new Date().toISOString(),
      warning: "DEMO FIXTURE — synthetic offline data, not live market data. Set COINGECKO_API_KEY (or COINGECKO_CONNECTOR_HELPER locally) for live CoinGecko data.",
      pools: rows.map(enrich),
    };
  }
  const rows = await client.pools(source, query);
  return { mode: "live", source, fetchedAt: new Date().toISOString(), pools: rows.map(enrich) };
}

async function poolOhlcv(address) {
  if (!client.configured) {
    const pool = fixturePools.find((p) => p.address === address);
    if (!pool) throw new Error("Fixture pool not found. In fixture mode, choose a pool from the demo list.");
    const ohlcv = fixtureOhlcv(pool);
    return { mode: "fixture", warning: "DEMO FIXTURE — synthetic offline data.", address, ohlcv, sigmaDaily: volatilityFromOhlcv(ohlcv) };
  }
  const ohlcv = await client.poolOhlcv(address);
  return { mode: "live", address, fetchedAt: new Date().toISOString(), ohlcv, sigmaDaily: volatilityFromOhlcv(ohlcv) };
}

const mime = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png" };

export const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === "/api/health") {
      return json(res, 200, { ok: true, mode: client.configured ? "live" : "fixture", transport: client.transport, plan: client.plan });
    }
    if (url.pathname === "/api/pools") {
      const source = ["trending", "deep", "search"].includes(url.searchParams.get("source")) ? url.searchParams.get("source") : "trending";
      return json(res, 200, await pools(source, url.searchParams.get("q") || ""));
    }
    const ohlcvMatch = url.pathname.match(/^\/api\/pool\/(.+)\/ohlcv$/);
    if (ohlcvMatch) {
      return json(res, 200, await poolOhlcv(decodeURIComponent(ohlcvMatch[1])));
    }
    if (url.pathname.startsWith("/api/")) return json(res, 404, { error: "Not found" });

    // Shared pure-math module so browser and server run identical formulas.
    if (url.pathname === "/shared/lpmath.mjs") {
      const content = await readFile(join(root, "src", "lpmath.mjs"));
      res.writeHead(200, { "content-type": "text/javascript", "x-content-type-options": "nosniff" });
      return res.end(content);
    }

    const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const safe = normalize(requested).replace(/^(\.\.[/\\])+/, "");
    const file = join(root, "public", safe);
    const content = await readFile(file);
    res.writeHead(200, {
      "content-type": mime[extname(file)] || "application/octet-stream",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "content-security-policy": "default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self'; connect-src 'self'",
    });
    res.end(content);
  } catch (error) {
    json(res, error.message?.includes("ENOENT") ? 404 : 400, { error: error.message || "Request failed" });
  }
});

export default server;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(port, () => console.log(`RangeForge http://localhost:${port} (${client.configured ? "LIVE CoinGecko" : "DEMO FIXTURE"})`));
}
