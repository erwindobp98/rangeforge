// RangeForge LP mathematics — pure functions, shared by server, browser and tests.
//
// Model (concentrated liquidity, Uniswap-v3 style, entry price normalised to 1):
//   range [1-w, 1+w], sa = sqrt(1-w), sb = sqrt(1+w), s = sqrt(r), r = P/P0.
//   Liquidity L is normalised so the position is worth exactly 1 unit at entry:
//     V(1) = L * (2 - 1/sb - sa) = 1
//   Entry holdings: x0 = L*(1 - 1/sb) base, y0 = L*(1 - sa) quote (x0 + y0 = 1).
//   Position value at ratio r:
//     r <= 1-w : V = L*(1/sa - 1/sb) * r        (all base, out of range low)
//     r >= 1+w : V = L*(sb - sa)                (all quote, out of range high)
//     else     : V = L*(2s - r/sb - sa)
//   HODL value = r*x0 + y0.  Impermanent loss = V / HODL - 1  (always <= 0).
//
// Fee model (explicit assumption, shown in the UI):
//   baseFeePerDay = capital * (volume24h / reserveUsd) * feeTier
//   i.e. your capital share of pool reserve, times daily volume, times the
//   assumed fee tier. A concentrated position can earn more per dollar than a
//   full-range one; the theoretical multiplier is concentrationEfficiency(w),
//   but pool reserve already contains other concentrated LPs, so applying the
//   full multiplier would double-count. The planner therefore uses a damped
//   multiplier, sqrt(efficiency) capped at FEE_CONCENTRATION_CAP, and labels
//   the result an estimate, never a promise.

export const FEE_CONCENTRATION_CAP = 6;
export const RANGE_PRESETS = [
  { id: "narrow", label: "Narrow ±5%", width: 0.05 },
  { id: "medium", label: "Medium ±15%", width: 0.15 },
  { id: "wide", label: "Wide ±35%", width: 0.35 },
];
export const SCENARIO_RATIOS = [0.5, 0.65, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 2];

const clampWidth = (w) => Math.min(0.95, Math.max(0.005, Number(w) || 0.15));

export function rangeBounds(price, width) {
  const w = clampWidth(width);
  return { lower: price * (1 - w), upper: price * (1 + w), width: w };
}

export function entryHoldings(width) {
  const w = clampWidth(width);
  const sa = Math.sqrt(1 - w);
  const sb = Math.sqrt(1 + w);
  const L = 1 / (2 - 1 / sb - sa);
  return { L, sa, sb, baseShare: L * (1 - 1 / sb), quoteShare: L * (1 - sa) };
}

export function positionValue(ratio, width) {
  const w = clampWidth(width);
  const { L, sa, sb } = entryHoldings(w);
  const r = Math.max(0, Number(ratio) || 0);
  if (r <= 1 - w) return L * (1 / sa - 1 / sb) * r;
  if (r >= 1 + w) return L * (sb - sa);
  return L * (2 * Math.sqrt(r) - r / sb - sa);
}

export function hodlValue(ratio, width) {
  const { baseShare, quoteShare } = entryHoldings(width);
  return Math.max(0, Number(ratio) || 0) * baseShare + quoteShare;
}

export function impermanentLoss(ratio, width) {
  const hodl = hodlValue(ratio, width);
  if (hodl <= 0) return 0;
  return positionValue(ratio, width) / hodl - 1;
}

export function fullRangeIl(ratio) {
  const r = Math.max(0, Number(ratio) || 0);
  return (2 * Math.sqrt(r)) / (1 + r) - 1;
}

export function concentrationEfficiency(width) {
  const w = clampWidth(width);
  const sa = Math.sqrt(1 - w);
  const sb = Math.sqrt(1 + w);
  return 2 / (2 - 1 / sb - sa);
}

export function dailyFeeBase({ capital, volume24h, reserveUsd, feeTier }) {
  if (!(capital > 0) || !(volume24h >= 0) || !(reserveUsd > 0) || !(feeTier >= 0)) return 0;
  return capital * (volume24h / reserveUsd) * feeTier;
}

export function dampedEfficiency(width) {
  return Math.min(Math.sqrt(concentrationEfficiency(width)), FEE_CONCENTRATION_CAP);
}

export function dailyFeeConcentrated({ capital, volume24h, reserveUsd, feeTier, width }) {
  return dailyFeeBase({ capital, volume24h, reserveUsd, feeTier }) * dampedEfficiency(width);
}

// Abramowitz–Stegun erf approximation (|error| < 1.5e-7).
export function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

// Probability the price is still inside [1-w, 1+w] after `days`, lognormal
// random walk with daily volatility sigmaDaily (drift 0). Approximation:
// it values the end point, not every path crossing — labelled as such.
export function inRangeProbability(width, sigmaDaily, days) {
  const w = clampWidth(width);
  const sigma = Math.max(0.001, Number(sigmaDaily) || 0.08);
  const horizon = Math.max(0.01, Number(days) || 1);
  const denom = sigma * Math.sqrt(horizon);
  return normCdf(Math.log(1 + w) / denom) - normCdf(Math.log(1 - w) / denom);
}

// Daily volatility from OHLCV rows [ts, open, high, low, close, volume].
export function volatilityFromOhlcv(rows, periodsPerDay = 24) {
  const closes = [...(rows ?? [])]
    .sort((a, b) => a[0] - b[0])
    .map((r) => Number(r[4]))
    .filter((c) => c > 0);
  if (closes.length < 8) return null;
  const returns = [];
  for (let i = 1; i < closes.length; i++) returns.push(Math.log(closes[i] / closes[i - 1]));
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(periodsPerDay);
}

export function breakEvenDays(ilUsdAbs, feePerDay) {
  if (!(feePerDay > 0)) return null;
  return Math.abs(ilUsdAbs) / feePerDay;
}

export function scenarioTable({ capital, width, feePerDay }) {
  return SCENARIO_RATIOS.map((ratio) => {
    const il = impermanentLoss(ratio, width);
    const hodlUsd = capital * hodlValue(ratio, width);
    const positionUsd = capital * positionValue(ratio, width);
    const ilUsd = positionUsd - hodlUsd;
    return {
      ratio,
      priceChangePct: (ratio - 1) * 100,
      inRange: ratio > 1 - clampWidth(width) && ratio < 1 + clampWidth(width),
      positionUsd,
      hodlUsd,
      ilPct: il * 100,
      ilUsd,
      breakEvenDays: breakEvenDays(ilUsd, feePerDay),
    };
  });
}

export function evaluateRange({ capital, volume24h, reserveUsd, feeTier, sigmaDaily, horizonDays = 7, width }) {
  const feeBase = dailyFeeBase({ capital, volume24h, reserveUsd, feeTier });
  const feeConc = dailyFeeConcentrated({ capital, volume24h, reserveUsd, feeTier, width });
  const inRange = inRangeProbability(width, sigmaDaily, horizonDays);
  const sigmaHorizon = Math.max(0.001, sigmaDaily || 0.08) * Math.sqrt(horizonDays);
  // 1-sigma move, capped at -50% / +100% so an extreme-volatility pool does
  // not produce an expected-IL figure larger than the capital at risk.
  const rUp = Math.min(Math.exp(sigmaHorizon), 2);
  const rDown = Math.max(Math.exp(-sigmaHorizon), 0.5);
  const ilUp = Math.abs(capital * (positionValue(rUp, width) - hodlValue(rUp, width)));
  const ilDown = Math.abs(capital * (positionValue(rDown, width) - hodlValue(rDown, width)));
  const expectedIlUsd = (ilUp + ilDown) / 2;
  const expectedFeesUsd = feeConc * inRange * horizonDays;
  return {
    width,
    efficiency: concentrationEfficiency(width),
    cappedEfficiency: dampedEfficiency(width),
    feePerDayBase: feeBase,
    feePerDayConcentrated: feeConc,
    feeAprBasePct: capital > 0 ? (feeBase * 365 / capital) * 100 : 0,
    feeAprConcentratedPct: capital > 0 ? (feeConc * 365 / capital) * 100 : 0,
    inRangeProbability: inRange,
    expectedIlUsd,
    expectedFeesUsd,
    expectedNetUsd: expectedFeesUsd - expectedIlUsd,
    breakEvenDaysAt1Sigma: breakEvenDays(expectedIlUsd, feeConc * inRange),
  };
}

export function recommendRanges(input) {
  const evaluated = RANGE_PRESETS.map((preset) => ({ ...preset, ...evaluateRange({ ...input, width: preset.width }) }));
  const best = [...evaluated].sort((a, b) => b.expectedNetUsd - a.expectedNetUsd)[0];
  return { presets: evaluated, recommendedId: best.id };
}
