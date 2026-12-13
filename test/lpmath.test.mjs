import test from "node:test";
import assert from "node:assert/strict";
import {
  breakEvenDays, concentrationEfficiency, dailyFeeBase, dailyFeeConcentrated,
  entryHoldings, evaluateRange, fullRangeIl, hodlValue, impermanentLoss,
  inRangeProbability, normCdf, positionValue, recommendRanges, scenarioTable,
  volatilityFromOhlcv,
} from "../src/lpmath.mjs";

const close = (actual, expected, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < tol, `${actual} !~= ${expected}`);

// Reference values computed independently (Python, same published formulas).
test("entry holdings sum to the full capital and value at entry is 1", () => {
  for (const w of [0.05, 0.15, 0.35, 0.6]) {
    const h = entryHoldings(w);
    close(h.baseShare + h.quoteShare, 1, 1e-12);
    close(positionValue(1, w), 1, 1e-12);
    close(hodlValue(1, w), 1, 1e-12);
    close(impermanentLoss(1, w), 0, 1e-12);
  }
});

test("impermanent loss matches independent reference values", () => {
  close(impermanentLoss(2, 0.5), -0.2155810797, 1e-9);
  close(impermanentLoss(0.5, 0.5), -0.2230276063, 1e-9);
  close(impermanentLoss(1.2, 0.35), -0.0252363113, 1e-9);
  close(impermanentLoss(0.8, 0.35), -0.0365138164, 1e-9);
  close(impermanentLoss(1.1, 0.15), -0.0156431776, 1e-9);
  close(impermanentLoss(0.9, 0.15), -0.0189738499, 1e-9);
  close(impermanentLoss(1.5, 0.15), -0.1609823475, 1e-9);
  close(impermanentLoss(0.5, 0.15), -0.319513402, 1e-9);
});

test("IL is never positive and narrower ranges lose more for the same move", () => {
  for (const r of [0.4, 0.7, 0.9, 1.1, 1.4, 2, 3]) {
    assert.ok(impermanentLoss(r, 0.15) <= 1e-12);
    assert.ok(impermanentLoss(r, 0.05) <= impermanentLoss(r, 0.35) + 1e-12);
  }
});

test("position value is continuous at both range bounds", () => {
  for (const w of [0.05, 0.15, 0.35]) {
    close(positionValue(1 - w, w), positionValue(1 - w + 1e-7, w), 1e-5);
    close(positionValue(1 + w, w), positionValue(1 + w - 1e-7, w), 1e-5);
  }
});

test("full-range IL reference: doubling or halving costs about 5.72%", () => {
  close(fullRangeIl(2), -0.0571909584, 1e-9);
  close(fullRangeIl(0.5), -0.0571909584, 1e-9);
});

test("concentration efficiency reference values", () => {
  close(concentrationEfficiency(0.05), 40.4690422125, 1e-7);
  close(concentrationEfficiency(0.15), 13.7418561781, 1e-7);
  close(concentrationEfficiency(0.35), 6.004, 1e-6);
});

test("fee model: capital x volume/reserve x tier, damped concentration", () => {
  const input = { capital: 1000, volume24h: 4_000_000, reserveUsd: 500_000, feeTier: 0.0025 };
  close(dailyFeeBase(input), 20, 1e-12);
  close(dailyFeeConcentrated({ ...input, width: 0.35 }), 20 * Math.sqrt(6.004), 1e-6);
  close(dailyFeeConcentrated({ ...input, width: 0.05 }), 20 * 6, 1e-9); // sqrt(40.47)=6.36 -> capped at 6
  assert.ok(dailyFeeConcentrated({ ...input, width: 0.05 }) > dailyFeeConcentrated({ ...input, width: 0.35 }));
  assert.equal(dailyFeeBase({ ...input, reserveUsd: 0 }), 0);
});

test("normal CDF and in-range probability reference values", () => {
  close(normCdf(0), 0.5, 1e-7);
  close(normCdf(1.96), 0.9750021, 1e-6);
  close(inRangeProbability(0.15, 0.08, 7), 0.52417937799, 1e-6);
  assert.ok(inRangeProbability(0.35, 0.08, 7) > inRangeProbability(0.05, 0.08, 7));
  assert.ok(inRangeProbability(0.15, 0.08, 30) < inRangeProbability(0.15, 0.08, 1));
});

test("volatility from OHLCV: constant-growth series has near-zero sigma", () => {
  const rows = Array.from({ length: 72 }, (_, i) => [i * 3600, 1, 1, 1, Math.exp(0.01 * i), 100]);
  assert.ok(volatilityFromOhlcv(rows) < 1e-9);
  assert.equal(volatilityFromOhlcv(rows.slice(0, 4)), null);
});

test("break-even days and scenario table arithmetic", () => {
  close(breakEvenDays(-50, 10), 5, 1e-12);
  assert.equal(breakEvenDays(-50, 0), null);
  const rows = scenarioTable({ capital: 1000, width: 0.15, feePerDay: 10 });
  const flat = rows.find((r) => r.ratio === 1);
  close(flat.positionUsd, 1000, 1e-9);
  close(flat.ilUsd, 0, 1e-9);
  const doubled = rows.find((r) => r.ratio === 2);
  assert.equal(doubled.inRange, false);
  close(doubled.ilPct, impermanentLoss(2, 0.15) * 100, 1e-9);
  close(doubled.breakEvenDays, Math.abs(doubled.ilUsd) / 10, 1e-9);
});

test("evaluateRange and recommendation are internally consistent", () => {
  const input = { capital: 1000, volume24h: 400_000, reserveUsd: 500_000, feeTier: 0.0025, sigmaDaily: 0.06, horizonDays: 7 };
  const plan = evaluateRange({ ...input, width: 0.15 });
  close(plan.expectedNetUsd, plan.expectedFeesUsd - plan.expectedIlUsd, 1e-9);
  assert.ok(plan.feePerDayConcentrated >= plan.feePerDayBase);
  const { presets, recommendedId } = recommendRanges(input);
  assert.equal(presets.length, 3);
  const best = [...presets].sort((a, b) => b.expectedNetUsd - a.expectedNetUsd)[0];
  assert.equal(recommendedId, best.id);
});

// Regression: Vercel tree-shakes the server bundle, so /shared/lpmath.mjs
// served from src/ lost every export except volatilityFromOhlcv and the
// browser app died on import (stuck LOADING). The browser copy must be a
// real static file under public/, byte-identical to src/.
test("browser copy public/shared/lpmath.mjs is identical to src/lpmath.mjs", async () => {
  const { readFile } = await import("node:fs/promises");
  const [src, pub] = await Promise.all([
    readFile(new URL("../src/lpmath.mjs", import.meta.url), "utf8"),
    readFile(new URL("../public/shared/lpmath.mjs", import.meta.url), "utf8"),
  ]);
  assert.equal(pub, src);
  for (const name of ["entryHoldings", "evaluateRange", "impermanentLoss", "positionValue", "hodlValue", "rangeBounds", "recommendRanges", "scenarioTable"]) {
    assert.match(pub, new RegExp(`export function ${name}\\b`), `missing export ${name}`);
  }
});
