import { execFile } from "node:child_process";

const numberOrNull = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const stripNetwork = (id = "") => String(id).replace(/^solana_/, "");

export function parsePools(payload) {
  const included = new Map((payload?.included ?? []).map((item) => [item.id, item]));
  return (payload?.data ?? []).map((item) => {
    const a = item.attributes ?? {};
    const rel = item.relationships ?? {};
    const tokenFrom = (relation) => {
      const id = rel?.[relation]?.data?.id;
      const found = included.get(id);
      return {
        address: found?.attributes?.address ?? stripNetwork(id),
        name: found?.attributes?.name ?? null,
        symbol: found?.attributes?.symbol ?? null,
      };
    };
    const dexId = rel?.dex?.data?.id;
    return {
      id: item.id,
      address: a.address,
      name: a.name,
      dex: included.get(dexId)?.attributes?.name ?? dexId ?? null,
      baseToken: tokenFrom("base_token"),
      quoteToken: tokenFrom("quote_token"),
      priceUsd: numberOrNull(a.base_token_price_usd),
      quotePriceUsd: numberOrNull(a.quote_token_price_usd),
      reserveUsd: numberOrNull(a.reserve_in_usd),
      fdvUsd: numberOrNull(a.fdv_usd),
      marketCapUsd: numberOrNull(a.market_cap_usd),
      poolCreatedAt: a.pool_created_at ?? null,
      volumeUsd: Object.fromEntries(Object.entries(a.volume_usd ?? {}).map(([k, v]) => [k, numberOrNull(v)])),
      priceChange: Object.fromEntries(Object.entries(a.price_change_percentage ?? {}).map(([k, v]) => [k, numberOrNull(v)])),
      transactions: a.transactions ?? {},
    };
  });
}

export function parseOhlcv(payload) {
  return payload?.data?.attributes?.ohlcv_list ?? [];
}

function defaultExec(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`CoinGecko connector helper failed: ${String(stderr || error.message).trim().slice(0, 300)}`));
      else resolve(stdout);
    });
  });
}

export class CoinGeckoClient {
  // Two live transports (same proven pattern as Gecko Sentinel):
  //  - apiKey: direct HTTPS with a server-side key (public deployment path).
  //  - connectorHelper: optional LOCAL-ONLY helper script that performs the
  //    authenticated GET and prints {"status": <http>, "data": <payload>}.
  //    The app never sees or stores the API key in this mode.
  constructor({ apiKey, plan = "analyst", fetchImpl = fetch, connectorHelper = null, execImpl = defaultExec } = {}) {
    this.apiKey = apiKey;
    this.plan = String(plan).toLowerCase();
    this.fetchImpl = fetchImpl;
    this.connectorHelper = connectorHelper || null;
    this.execImpl = execImpl;
    this.cache = new Map();
    this.baseUrl = this.plan === "demo" ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3";
    this.header = this.plan === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key";
  }

  get configured() {
    return Boolean(this.apiKey || this.connectorHelper);
  }

  get transport() {
    if (this.apiKey) return "api-key";
    if (this.connectorHelper) return "connector-helper";
    return null;
  }

  async getViaHelper(apiPath) {
    const helper = this.connectorHelper;
    const isPython = helper.endsWith(".py");
    const command = isPython ? "python3" : helper;
    const args = isPython ? [helper, "get", apiPath, "--full"] : ["get", apiPath, "--full"];
    const stdout = await this.execImpl(command, args);
    let parsed;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      throw new Error("CoinGecko connector helper returned non-JSON output");
    }
    const status = Number(parsed?.status);
    const body = parsed?.data;
    if (!Number.isFinite(status) || status >= 400) {
      const message =
        (typeof body === "object" && (body?.status?.error_message || body?.error)) ||
        (typeof body === "string" && body.slice(0, 200)) ||
        `CoinGecko HTTP ${status || "unknown"}`;
      throw new Error(message);
    }
    return body;
  }

  async get(path, params = {}, ttlMs = 30_000) {
    if (!this.configured) throw new Error("COINGECKO_API_KEY is not configured");
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, value);
    }
    const cacheKey = url.toString();
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.at < ttlMs) return cached.value;
    let body;
    if (this.apiKey) {
      const response = await this.fetchImpl(url, {
        headers: { accept: "application/json", [this.header]: this.apiKey },
        signal: AbortSignal.timeout(15_000),
      });
      body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = body?.status?.error_message || body?.error || `CoinGecko HTTP ${response.status}`;
        throw new Error(message);
      }
    } else {
      body = await this.getViaHelper(`${url.pathname}${url.search}`);
    }
    this.cache.set(cacheKey, { at: Date.now(), value: body });
    return body;
  }

  async pools(source = "trending", query = "") {
    const include = "base_token,quote_token,dex";
    if (source === "deep") {
      const rows = parsePools(await this.get("/onchain/networks/solana/pools", { include, page: 1 }));
      return rows.filter((p) => (p.reserveUsd ?? 0) >= 5000).sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0));
    }
    if (source === "search") {
      return parsePools(await this.get("/onchain/search/pools", { query, network: "solana", include, page: 1 }));
    }
    return parsePools(await this.get("/onchain/networks/solana/trending_pools", { include, duration: "24h", page: 1 }));
  }

  async poolOhlcv(address) {
    return parseOhlcv(
      await this.get(`/onchain/networks/solana/pools/${encodeURIComponent(address)}/ohlcv/hour`, {
        aggregate: 1,
        limit: 72,
        currency: "usd",
        token: "base",
      }),
    );
  }
}
