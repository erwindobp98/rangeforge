import {
  entryHoldings, evaluateRange, impermanentLoss, positionValue, hodlValue,
  rangeBounds, recommendRanges, scenarioTable,
} from "/shared/lpmath.mjs";

const $ = (id) => document.getElementById(id);
const state = { pools: [], selected: null, sigmaDaily: null, mode: "loading", fetchedAt: null };

const fmtUsd = (v, digits = 0) =>
  v == null || !Number.isFinite(v) ? "—" : "$" + v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const fmtPrice = (v) => {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 100) return "$" + v.toFixed(2);
  if (v >= 1) return "$" + v.toFixed(4);
  return "$" + v.toPrecision(3);
};
const fmtPct = (v, digits = 1) => (v == null || !Number.isFinite(v) ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function inputs() {
  return {
    capital: Number($("capital").value),
    width: Number($("width").value) / 100,
    feeTier: Number($("feeTier").value),
    horizonDays: Number($("horizon").value),
  };
}

async function loadPools(source = "trending", query = "") {
  $("poolRows").innerHTML = `<tr><td colspan="6" class="muted">Loading pools…</td></tr>`;
  const params = new URLSearchParams({ source });
  if (query) params.set("q", query);
  const res = await fetch(`/api/pools?${params}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Pool request failed");
  state.pools = data.pools;
  state.mode = data.mode;
  state.fetchedAt = data.fetchedAt;
  const badge = $("modeBadge");
  badge.textContent = data.mode === "live" ? "LIVE · CoinGecko API" : "DEMO FIXTURE · not live";
  badge.className = `badge ${data.mode === "live" ? "badge-live" : "badge-fixture"}`;
  $("fetchedAt").textContent = `Data fetched ${new Date(data.fetchedAt).toLocaleTimeString()}`;
  const warning = $("fixtureWarning");
  warning.hidden = !data.warning;
  warning.textContent = data.warning || "";
  renderPools();
  const wanted = new URLSearchParams(location.search).get("pool");
  const sane = state.pools.find((p) => (p.reserveUsd ?? 0) > 100000 && (p.turnover24h ?? 99) < 20 && Math.abs(p.priceChange?.h24 ?? 99) < 50);
  const first = state.pools.find((p) => p.address === wanted) || sane || state.pools.find((p) => (p.reserveUsd ?? 0) > 20000) || state.pools[0];
  if (first) await selectPool(first.address);
}

function renderPools() {
  $("poolRows").innerHTML = state.pools.map((p) => `
    <tr data-address="${esc(p.address)}" class="${state.selected?.address === p.address ? "selected" : ""}">
      <td><span class="pool-name">${esc(p.name)}</span><br><span class="pool-dex">${esc(p.dex || "")}</span></td>
      <td class="num">${fmtPrice(p.priceUsd)}</td>
      <td class="num">${fmtUsd(p.reserveUsd)}</td>
      <td class="num">${fmtUsd(p.volumeUsd?.h24)}</td>
      <td class="num">${p.turnover24h == null ? "—" : p.turnover24h.toFixed(2) + "×"}</td>
      <td class="num ${(p.priceChange?.h24 ?? 0) >= 0 ? "pos" : "neg"}">${fmtPct(p.priceChange?.h24)}</td>
    </tr>`).join("") || `<tr><td colspan="6" class="muted">No pools returned.</td></tr>`;
  for (const row of $("poolRows").querySelectorAll("tr[data-address]")) {
    row.addEventListener("click", () => selectPool(row.dataset.address));
  }
}

async function selectPool(address) {
  state.selected = state.pools.find((p) => p.address === address) || null;
  state.sigmaDaily = null;
  renderPools();
  renderPlanner();
  if (!state.selected) return;
  try {
    const res = await fetch(`/api/pool/${encodeURIComponent(address)}/ohlcv`);
    const data = await res.json();
    if (res.ok && data.sigmaDaily) state.sigmaDaily = data.sigmaDaily;
  } catch { /* volatility falls back to 24h move below */ }
  renderPlanner();
}

function sigma() {
  if (state.sigmaDaily) return { value: state.sigmaDaily, source: "72h hourly OHLCV" };
  const move = Math.abs(state.selected?.priceChange?.h24 ?? 8) / 100;
  return { value: Math.max(0.02, move), source: "fallback: |24h move|" };
}

function renderPlanner() {
  const pool = state.selected;
  const { capital, width, feeTier, horizonDays } = inputs();
  $("capitalOut").textContent = fmtUsd(capital);
  $("widthOut").textContent = `${Math.round(width * 100)}%`;
  $("horizonOut").textContent = `${horizonDays}d`;
  if (!pool) return;

  const { value: sigmaDaily, source: sigmaSource } = sigma();
  $("plannerTitle").textContent = `Planner — ${pool.name}`;
  $("sigmaBadge").textContent = `σ ${(sigmaDaily * 100).toFixed(1)}%/day · ${sigmaSource}`;
  $("poolLinks").innerHTML =
    `${esc(pool.dex || "DEX")} · reserve ${fmtUsd(pool.reserveUsd)} · 24h volume ${fmtUsd(pool.volumeUsd?.h24)} · ` +
    `<a href="${esc(pool.links.geckoTerminal)}" target="_blank" rel="noopener">GeckoTerminal</a>` +
    `<a href="${esc(pool.links.solscanPool)}" target="_blank" rel="noopener">Solscan pool</a>` +
    (pool.links.solscanBase ? `<a href="${esc(pool.links.solscanBase)}" target="_blank" rel="noopener">Solscan token</a>` : "");

  const plan = evaluateRange({
    capital, volume24h: pool.volumeUsd?.h24 ?? 0, reserveUsd: pool.reserveUsd ?? 0,
    feeTier, sigmaDaily, horizonDays, width,
  });
  const bounds = rangeBounds(pool.priceUsd ?? 0, width);
  const holdings = entryHoldings(width);
  const kpi = (label, value, sub) => `<div class="kpi"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
  $("kpis").innerHTML = [
    kpi("Fee / day (concentrated est.)", fmtUsd(plan.feePerDayConcentrated, 2),
      `base ${fmtUsd(plan.feePerDayBase, 2)} × ${plan.cappedEfficiency.toFixed(1)} damped concentration`),
    kpi("Fee APR (concentrated est.)", `${plan.feeAprConcentratedPct.toFixed(1)}%`,
      `base APR ${plan.feeAprBasePct.toFixed(1)}% at ${(feeTier * 100).toFixed(2)}% tier`),
    kpi(`In-range prob. (${horizonDays}d)`, `${(plan.inRangeProbability * 100).toFixed(0)}%`,
      `σ ${(sigmaDaily * 100).toFixed(1)}%/day, lognormal approx.`),
    kpi("Range bounds", `${fmtPrice(bounds.lower)} – ${fmtPrice(bounds.upper)}`,
      `entry ${fmtPrice(pool.priceUsd)} ±${Math.round(width * 100)}%`),
    kpi("Entry split", `${fmtUsd(capital * holdings.baseShare)} / ${fmtUsd(capital * holdings.quoteShare)}`,
      `${esc(pool.baseToken?.symbol || "base")} / ${esc(pool.quoteToken?.symbol || "quote")}`),
    kpi(`Expected net (${horizonDays}d, 1σ)`, fmtUsd(plan.expectedNetUsd, 2),
      `fees ${fmtUsd(plan.expectedFeesUsd, 2)} − IL ${fmtUsd(plan.expectedIlUsd, 2)}`),
  ].join("");

  renderChart(pool, { capital, width, horizonDays, plan });
  renderPresets(pool, { capital, feeTier, sigmaDaily, horizonDays });
  renderScenarios({ capital, width, feePerDay: plan.feePerDayConcentrated });
}

function renderChart(pool, { capital, width, horizonDays, plan }) {
  const W = 720, H = 300, padL = 64, padR = 16, padT = 18, padB = 38;
  const ratios = Array.from({ length: 81 }, (_, i) => 0.4 + (i / 80) * 1.8); // 0.4× .. 2.2×
  const ilUsd = ratios.map((r) => capital * (positionValue(r, width) - hodlValue(r, width)));
  const feeHorizon = plan.feePerDayConcentrated * plan.inRangeProbability * horizonDays;
  const yMin = Math.min(...ilUsd, 0) * 1.15;
  const yMax = Math.max(feeHorizon, capital * 0.02) * 1.3;
  const x = (r) => padL + ((r - 0.4) / 1.8) * (W - padL - padR);
  const y = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * (H - padT - padB);
  const line = ilUsd.map((v, i) => `${i ? "L" : "M"}${x(ratios[i]).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const ticks = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  $("chart").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="presentation">
    <rect x="${x(1 - width)}" y="${padT}" width="${x(1 + width) - x(1 - width)}" height="${H - padT - padB}" fill="#3ddc97" opacity="0.07"/>
    <line x1="${padL}" y1="${y(0)}" x2="${W - padR}" y2="${y(0)}" stroke="#33506b"/>
    <line x1="${padL}" y1="${y(feeHorizon)}" x2="${W - padR}" y2="${y(feeHorizon)}" stroke="#3ddc97" stroke-dasharray="6 4"/>
    <path d="${line}" fill="none" stroke="#ffb454" stroke-width="2.5"/>
    ${ticks.map((r) => `<text x="${x(r)}" y="${H - 14}" fill="#8fa5b8" font-size="12" text-anchor="middle">${r === 1 ? "entry" : (r > 1 ? "+" : "") + Math.round((r - 1) * 100) + "%"}</text>`).join("")}
    <text x="${W - padR}" y="${y(feeHorizon) - 6}" fill="#3ddc97" font-size="12" text-anchor="end">fees over ${horizonDays}d ≈ ${fmtUsd(feeHorizon, 2)}</text>
    <text x="${padL + 4}" y="${H - padB - 8}" fill="#ffb454" font-size="12">IL vs HODL (USD)</text>
    <text x="${x(1)}" y="${H - padB + 30}" fill="#8fa5b8" font-size="11" text-anchor="middle"></text>
    <text x="8" y="${y(0) - 6}" fill="#8fa5b8" font-size="12">$0</text>
    <text x="8" y="${y(yMin / 1.15) + 4}" fill="#8fa5b8" font-size="12">${fmtUsd(yMin / 1.15)}</text>
  </svg>`;
  const ilAt = (r) => (impermanentLoss(r, width) * 100).toFixed(2);
  $("chartNote").textContent =
    `Shaded band = your ±${Math.round(width * 100)}% range. IL at −50% is ${ilAt(0.5)}%, at +100% is ${ilAt(2)}% of the HODL value. ` +
    `Where the orange IL curve stays above the green fee line, fees cover the loss over ${horizonDays} days at today's volume.`;
}

function renderPresets(pool, { capital, feeTier, sigmaDaily, horizonDays }) {
  const { presets, recommendedId } = recommendRanges({
    capital, volume24h: pool.volumeUsd?.h24 ?? 0, reserveUsd: pool.reserveUsd ?? 0,
    feeTier, sigmaDaily, horizonDays,
  });
  $("presets").innerHTML = presets.map((p) => `
    <button class="preset ${p.id === recommendedId ? "recommended" : ""}" data-width="${Math.round(p.width * 100)}">
      <h4>${esc(p.label)} ${p.id === recommendedId ? `<span class="rec">· recommended</span>` : ""}</h4>
      <dl>
        <dt>Fee/day est.</dt><dd>${fmtUsd(p.feePerDayConcentrated, 2)}</dd>
        <dt>In-range ${horizonDays}d</dt><dd>${(p.inRangeProbability * 100).toFixed(0)}%</dd>
        <dt>Expected IL (1σ)</dt><dd>${fmtUsd(p.expectedIlUsd, 2)}</dd>
        <dt>Expected net</dt><dd class="${p.expectedNetUsd >= 0 ? "pos" : "neg"}">${fmtUsd(p.expectedNetUsd, 2)}</dd>
        <dt>Break-even</dt><dd>${p.breakEvenDaysAt1Sigma == null ? "—" : p.breakEvenDaysAt1Sigma.toFixed(1) + "d"}</dd>
      </dl>
    </button>`).join("");
  for (const el of $("presets").querySelectorAll(".preset")) {
    el.addEventListener("click", () => { $("width").value = el.dataset.width; renderPlanner(); });
  }
}

function renderScenarios({ capital, width, feePerDay }) {
  $("scenarioRows").innerHTML = scenarioTable({ capital, width, feePerDay }).map((s) => `
    <tr>
      <td class="num">${fmtPct(s.priceChangePct, 0)}</td>
      <td>${s.inRange ? "yes" : "no"}</td>
      <td class="num">${fmtUsd(s.positionUsd, 2)}</td>
      <td class="num">${fmtUsd(s.hodlUsd, 2)}</td>
      <td class="num ${s.ilUsd < -0.005 ? "neg" : ""}">${s.ilPct.toFixed(2)}% (${fmtUsd(s.ilUsd, 2)})</td>
      <td class="num">${s.breakEvenDays == null ? "—" : s.breakEvenDays < 0.05 ? "immediate" : s.breakEvenDays.toFixed(1) + "d"}</td>
    </tr>`).join("");
}

for (const id of ["capital", "width", "feeTier", "horizon"]) $(id).addEventListener("input", renderPlanner);
for (const tab of document.querySelectorAll(".tab")) {
  tab.addEventListener("click", async () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    await loadPools(tab.dataset.source).catch(showError);
  });
}
$("searchForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const q = $("searchInput").value.trim();
  await loadPools(q ? "search" : "trending", q).catch(showError);
});

function showError(error) {
  $("poolRows").innerHTML = `<tr><td colspan="6" class="neg">Failed to load pools: ${esc(error.message)}</td></tr>`;
}

const params = new URLSearchParams(location.search);
if (params.get("width")) $("width").value = params.get("width");
if (params.get("capital")) $("capital").value = params.get("capital");
const initialSource = params.get("source") || "trending";
document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.source === initialSource));
loadPools(initialSource).catch(showError);
