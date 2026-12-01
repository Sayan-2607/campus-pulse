// Campus Pulse intelligence (TypeScript port of the original Python/scikit-learn service).
import { hhmm, lgamma, percentile, round, sigmoid } from "./util";

// =====================================================================================
// 1. Intent clustering: DBSCAN on a domain distance, partitioned by diet side
// =====================================================================================
export type AIIntent = { id: number; category: string; diet: string; budget: number; minute_of_day: number; zone_id: string };

export const T_SCALE = 45, B_SCALE = 80, Z_SCALE = 50, FAR = 10;
const dietSide = (d: string) => (d === "veg" || d === "any" ? "veg" : "nonveg");

function dbscan(n: number, dist: (i: number, j: number) => number, eps: number, minPts: number): number[] {
  const labels = new Array<number>(n).fill(-2); // -2 unvisited, -1 noise
  const neighbours = (i: number) => {
    const out: number[] = [];
    for (let j = 0; j < n; j++) if (dist(i, j) <= eps) out.push(j); // includes i (sklearn semantics)
    return out;
  };
  let c = 0;
  for (let i = 0; i < n; i++) {
    if (labels[i] !== -2) continue;
    const nb = neighbours(i);
    if (nb.length < minPts) {
      labels[i] = -1;
      continue;
    }
    labels[i] = c;
    const queue = [...nb];
    for (let q = 0; q < queue.length; q++) {
      const j = queue[q];
      if (labels[j] === -1) labels[j] = c; // border point
      if (labels[j] !== -2) continue;
      labels[j] = c;
      const nb2 = neighbours(j);
      if (nb2.length >= minPts) queue.push(...nb2);
    }
    c++;
  }
  return labels;
}

export function clusterIntents(intents: AIIntent[], zones: Record<string, [number, number]>, k = 5, eps = 1.2) {
  const params = { k, eps, t_scale_min: T_SCALE, budget_scale: B_SCALE, zone_scale: Z_SCALE };
  if (intents.length < k) return { clusters: [], noise: intents.length, n: intents.length, params };
  const xy = intents.map((i) => zones[i.zone_id] ?? [50, 50]);
  const d = (a: number, b: number) => {
    const A = intents[a], B = intents[b];
    if (A.category !== B.category) return FAR;
    const dt = (A.minute_of_day - B.minute_of_day) / T_SCALE;
    const db = (A.budget - B.budget) / B_SCALE;
    const dz = Math.hypot(xy[a][0] - xy[b][0], xy[a][1] - xy[b][1]) / Z_SCALE;
    return Math.sqrt(dt * dt + db * db + dz * dz);
  };
  // DBSCAN is transitive; 'any' cravings could chain veg and non-veg students together,
  // so each diet side is clustered separately.
  const labels = new Array<number>(intents.length).fill(-1);
  let next = 0;
  for (const side of ["veg", "nonveg"]) {
    const idx = intents.map((x, i) => (dietSide(x.diet) === side ? i : -1)).filter((i) => i >= 0);
    if (idx.length < k) continue;
    const sub = dbscan(idx.length, (a, b) => d(idx[a], idx[b]), eps, k);
    const map = new Map<number, number>();
    sub.forEach((l, j) => {
      if (l < 0) return;
      if (!map.has(l)) map.set(l, next++);
      labels[idx[j]] = map.get(l)!;
    });
  }

  const clusters = [];
  for (let lab = 0; lab < next; lab++) {
    const idx = labels.map((l, i) => (l === lab ? i : -1)).filter((i) => i >= 0);
    if (idx.length < k) continue;
    const m = idx.map((i) => intents[i]);
    const budgets = m.map((x) => x.budget), times = m.map((x) => x.minute_of_day);
    const diets: Record<string, number> = {};
    m.forEach((x) => (diets[x.diet] = (diets[x.diet] ?? 0) + 1));
    const zc: Record<string, number> = {};
    m.forEach((x) => (zc[x.zone_id] = (zc[x.zone_id] ?? 0) + 1));
    const zonesSorted = Object.entries(zc).sort((a, b) => b[1] - a[1]);
    const eff = dietSide(m[0].diet) === "veg" ? (diets.veg ? "veg" : "any") : diets.egg ? "egg" : "nonveg";
    let s = 0, cnt = 0;
    for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) { s += d(idx[a], idx[b]); cnt++; }
    const [q1, med, q3] = [0.25, 0.5, 0.75].map((q) => percentile(budgets, q));
    const center = hhmm(percentile(times, 0.5));
    clusters.push({
      cluster_id: `c${lab}`, size: idx.length, category: m[0].category, diet: eff, diet_mix: diets,
      budget_median: med, budget_iqr: [q1, q3] as [number, number],
      window: [hhmm(percentile(times, 0.1)), hhmm(percentile(times, 0.9))] as [string, string], window_center: center,
      zones: Object.fromEntries(zonesSorted), top_zone: zonesSorted[0][0], cohesion: round(cnt ? s / cnt : 0, 3),
      intent_ids: m.map((x) => x.id),
      explanation: `${idx.length} students want ${m[0].category} (${eff}) around ${center}, median budget ₹${med.toFixed(0)} (IQR ₹${q1.toFixed(0)}–₹${q3.toFixed(0)}), mostly near ${zonesSorted[0][0]}.`,
    });
  }
  clusters.sort((a, b) => b.size - a.size);
  return { clusters, noise: labels.filter((l) => l < 0).length, n: intents.length, params };
}

// =====================================================================================
// 2. Forecasting with honest model selection (rolling-origin backtest vs seasonal naive)
// =====================================================================================
const SEASON = 7;
const seasonalNaive = (y: number[], h: number) =>
  y.length < SEASON ? Array(h).fill(y.at(-1) ?? 0) : Array.from({ length: h }, (_, i) => y[y.length - SEASON + (i % SEASON)]);
const movingAvg = (y: number[], h: number) => {
  const w = y.slice(-7);
  return Array(h).fill(w.length ? w.reduce((a, b) => a + b, 0) / w.length : 0);
};
function hwFit(y: number[], alpha: number, gamma: number) {
  let level = y.slice(0, SEASON).reduce((a, b) => a + b, 0) / SEASON;
  const season = y.slice(0, SEASON).map((v) => v - level);
  let sse = 0;
  for (let t = SEASON; t < y.length; t++) {
    const s = season[t % SEASON];
    const err = y[t] - (level + s);
    sse += err * err;
    const nl = alpha * (y[t] - s) + (1 - alpha) * level;
    season[t % SEASON] = gamma * (y[t] - nl) + (1 - gamma) * s;
    level = nl;
  }
  return { level, season, sse };
}
function holtWinters(y: number[], h: number): { fc: number[]; params: Record<string, number | string> } {
  if (y.length < 2 * SEASON) return { fc: seasonalNaive(y, h), params: { fallback: "too_short" } };
  let best: { sse: number; a: number; g: number; level: number; season: number[] } | null = null;
  for (const a of [0.1, 0.2, 0.3, 0.5, 0.7])
    for (const g of [0.05, 0.1, 0.2, 0.3]) {
      const f = hwFit(y, a, g);
      if (!best || f.sse < best.sse) best = { ...f, a, g };
    }
  const b = best!;
  return { fc: Array.from({ length: h }, (_, i) => Math.max(0, b.level + b.season[(y.length + i) % SEASON])), params: { alpha: b.a, gamma: b.g } };
}
const MODELS: Record<string, (y: number[], h: number) => number[]> = {
  seasonal_naive: seasonalNaive,
  moving_avg_7: movingAvg,
  holt_winters: (y, h) => holtWinters(y, h).fc,
};

export function forecastSeries(values: number[], horizon = 7, testDays = 14) {
  const y = values;
  const td = Math.min(testDays, Math.max(y.length - 2 * SEASON, 0));
  if (td <= 0) return { model: "moving_avg_7", forecast: movingAvg(y, horizon).map((v) => round(v, 2)), mae: null, baseline_mae: null, skill: null, maes: {}, interval_halfwidth: 0, params: {} };
  const errs: Record<string, number[]> = { seasonal_naive: [], moving_avg_7: [], holt_winters: [] };
  for (let o = y.length - td; o < y.length; o++) for (const [name, fn] of Object.entries(MODELS)) errs[name].push(Math.abs(fn(y.slice(0, o), 1)[0] - y[o]));
  const maes = Object.fromEntries(Object.entries(errs).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  const chosen = Object.entries(maes).sort((a, b) => a[1] - b[1])[0][0];
  const { fc, params } = chosen === "holt_winters" ? holtWinters(y, horizon) : { fc: MODELS[chosen](y, horizon), params: {} };
  const base = maes.seasonal_naive;
  return {
    model: chosen, params, forecast: fc.map((v) => round(Math.max(0, v), 2)),
    interval_halfwidth: round(1.28 * maes[chosen] * 1.25, 2),
    mae: round(maes[chosen], 3), baseline_mae: round(base, 3), skill: base === 0 ? null : round(1 - maes[chosen] / base, 3),
    maes: Object.fromEntries(Object.entries(maes).map(([k, v]) => [k, round(v, 3)])),
  };
}

// =====================================================================================
// 3. Offer optimizer (Pulse Bids): maximise INCREMENTAL contribution
// =====================================================================================
export const PRIOR_A = -1.6, PRIOR_B = 7.0, P_CHECKOUT = 0.72, BAG = 12, TRIP = 40, HANDLE = 4;

function logBinomPmf(x: number, n: number, p: number) {
  return lgamma(n + 1) - lgamma(x + 1) - lgamma(n - x + 1) + x * Math.log(p) + (n - x) * Math.log(1 - p);
}
export function binomSf(k: number, n: number, p: number) {
  if (k <= 0) return 1;
  if (k > n) return 0;
  p = Math.min(Math.max(p, 1e-12), 1 - 1e-12);
  let t = 0;
  for (let x = k; x <= n; x++) t += Math.exp(logBinomPmf(x, n, p));
  return Math.min(t, 1);
}
function binomMeanGe(k: number, n: number, p: number) {
  const sf = binomSf(k, n, p);
  if (sf <= 0) return 0;
  p = Math.min(Math.max(p, 1e-12), 1 - 1e-12);
  let s = 0;
  for (let x = Math.max(k, 0); x <= n; x++) s += x * Math.exp(logBinomPmf(x, n, p));
  return s / sf;
}
export function podCost(orders: number) {
  if (orders <= 0) return TRIP;
  const r = Math.ceil(orders / BAG);
  return (r * TRIP + Math.max(orders - r, 0) * HANDLE) / orders;
}

/** Weighted 2-parameter logistic regression (Newton–Raphson, L2 on slope ≈ sklearn C=10). */
export function fitJoinModel(history: { discount: number; invited: number; joined: number }[]) {
  const rows = history.filter((h) => h.invited > 0);
  if (rows.length < 5 || new Set(rows.map((r) => r.discount.toFixed(3))).size < 2) return { a: PRIOR_A, b: PRIOR_B, source: "prior" };
  let a = 0, b = 0;
  const lam = 1 / 10;
  for (let it = 0; it < 100; it++) {
    let ga = 0, gb = -lam * b, haa = 0, hab = 0, hbb = -lam;
    for (const r of rows) {
      const j = Math.min(r.joined, r.invited), p = sigmoid(a + b * r.discount), w = r.invited * p * (1 - p);
      ga += j - r.invited * p;
      gb += (j - r.invited * p) * r.discount;
      haa -= w;
      hab -= w * r.discount;
      hbb -= w * r.discount * r.discount;
    }
    const det = haa * hbb - hab * hab;
    if (Math.abs(det) < 1e-12) break;
    const da = (hbb * ga - hab * gb) / det, db = (-hab * ga + haa * gb) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return { a, b, source: "fitted" };
}

function evaluateLadder(n: number, base: number, tiers: [number, number][], capacity: number, fcr: number, c: number, a: number, b: number) {
  const topDisc = 1 - tiers.at(-1)![1] / base;
  const pJoin = sigmoid(a + b * topDisc);
  const pUnlock = binomSf(tiers[0][0], n, pJoin);
  const expJoined = Math.min(binomMeanGe(tiers[0][0], n, pJoin), capacity);
  let price = base;
  for (const [m, pr] of tiers) if (expJoined >= m) price = pr;
  const orders = pUnlock * expJoined * P_CHECKOUT;
  const deliv = podCost(expJoined * P_CHECKOUT);
  const unitMargin = price - fcr * base - deliv;
  const discCost = base - price;
  const perOrder = (1 - c) * unitMargin - c * discCost;
  return {
    tiers: tiers.map(([m, p]) => ({ min: m, price: Math.round(p) })),
    p_join: round(pJoin, 3), p_unlock: round(pUnlock, 3), expected_joins: round(expJoined, 1), expected_orders: round(orders, 2),
    expected_final_price: Math.round(price), pod_cost_per_order: round(deliv, 2),
    incremental_contribution_per_order: round(perOrder, 2), expected_incremental_contribution: round(orders * perOrder, 2),
    expected_incentive_cost: round(orders * discCost, 2),
  };
}

export function recommend(cluster: any, restaurant: any, history: any[] = [], cannibalisation = 0.55) {
  const { a, b, source } = fitJoinModel(history);
  const base = Number(restaurant.avg_price || cluster.budget_median || 150);
  const budgetCap = cluster.budget_iqr?.[1] ?? base;
  const n = Math.max(Math.round(cluster.size), 1);
  const capacity = Number(restaurant.capacity_per_slot);
  const fcr = Number(restaurant.food_cost_ratio);
  const cands: ReturnType<typeof evaluateLadder>[] = [];
  const mins = [3, 5, 8, 10, 15, 20].filter((m) => m <= Math.min(n, capacity));
  for (const m1 of mins)
    for (const d1 of [0.05, 0.1, 0.15, 0.2, 0.25, 0.3])
      for (const shape of ["single", "double"]) {
        const tiers: [number, number][] = [[m1, base * (1 - d1)]];
        if (shape === "double") {
          const m2 = m1 * 2;
          if (m2 > capacity || m2 > n) continue;
          tiers.push([m2, base * (1 - Math.min(d1 + 0.07, 0.4))]);
        }
        if (tiers.at(-1)![1] > budgetCap * 1.15) continue;
        if (tiers.at(-1)![1] < fcr * base) continue;
        cands.push(evaluateLadder(n, base, tiers, capacity, fcr, cannibalisation, a, b));
      }
  if (!cands.length) return { cluster_id: cluster.cluster_id, restaurant_id: restaurant.id, base_price: base, recommended: null, best_candidate: null, worth_running: false, alternatives: [], evaluated: 0, model_source: source, join_model: { a: round(a, 3), b: round(b, 3) }, reason: "no ladder fits cluster budget and food-cost floor" };
  cands.sort((x, y) => y.expected_incremental_contribution - x.expected_incremental_contribution);
  const best = cands[0];
  const worth = best.expected_incremental_contribution > 0;
  return {
    cluster_id: cluster.cluster_id, restaurant_id: restaurant.id, base_price: Math.round(base),
    recommended: worth ? best : null, best_candidate: best, worth_running: worth, alternatives: cands.slice(1, 4), evaluated: cands.length,
    model_source: source, join_model: { a: round(a, 3), b: round(b, 3) },
    assumptions: { cannibalisation, p_checkout: P_CHECKOUT, trip_cost: TRIP, handling_per_order: HANDLE, bag_size: BAG },
    reason:
      `Best ladder: ${best.tiers.map((t) => `${t.min}+ @ ₹${t.price}`).join(" → ")}. P(unlock)=${Math.round(best.p_unlock * 100)}%, expected ${best.expected_orders.toFixed(1)} orders, ` +
      `₹${best.expected_incremental_contribution.toFixed(0)} incremental contribution after ${Math.round(cannibalisation * 100)}% assumed cannibalisation.` +
      (worth ? "" : " Not recommended: expected incremental contribution ≤ 0."),
  };
}

// =====================================================================================
// 4. Empty Plate diagnosis
// =====================================================================================
const PRIORS = { join_rate: 0.3, start_rate: 0.85, complete_rate: 0.8 };
const rate = (a: number, b: number) => (b > 0 ? a / b : null);

export function diagnose(drop: { tiers: { min: number; price: number }[] }, f: { reach: number; joined: number; checkout_started: number; completed: number }, ctx: { cluster_budget_median?: number; intents_outside_window_share?: number; peak_window?: string } = {}) {
  const ref = PRIORS;
  const { reach, joined, checkout_started: started, completed } = f;
  const threshold = drop.tiers[0].min, entry = drop.tiers[0].price;
  const rates = { join_rate: rate(joined, reach), start_rate: rate(started, joined), complete_rate: rate(completed, started) };
  const causes: { cause: string; severity: number; evidence: string; fix: string }[] = [];
  if (reach < threshold)
    causes.push({ cause: "insufficient_demand", severity: round(1 - reach / Math.max(threshold, 1), 2), evidence: `Only ${reach} compatible cravings for a threshold of ${threshold}.`, fix: `Lower threshold to ≤${Math.max(Math.floor(reach / 2), 2)} or widen category/zone; or run when forecast demand is higher.` });
  if (reach >= threshold && joined < threshold)
    causes.push({ cause: "threshold_too_high", severity: round(1 - joined / threshold, 2), evidence: `${joined} of ${reach} reached students joined (${Math.round((100 * joined) / reach)}%); unlocking needed ${Math.round((100 * threshold) / reach)}% of everyone reached.`, fix: "Set the first tier near the expected joiners (reach × observed join rate) and put the deeper discount on a second tier." });
  const mb = ctx.cluster_budget_median;
  if (mb && entry > mb)
    causes.push({ cause: "price_above_budget", severity: round(Math.min(((entry - mb) / mb) * 3, 1), 2), evidence: `Entry price ₹${entry} vs median stated budget ₹${mb.toFixed(0)}.`, fix: `Bring first tier to ≈₹${Math.floor(mb)} or add a smaller portion SKU.` });
  const ow = ctx.intents_outside_window_share;
  if (ow != null && ow > 0.4)
    causes.push({ cause: "timing_mismatch", severity: round(ow, 2), evidence: `${Math.round(ow * 100)}% of matching cravings were for a different time window.`, fix: `Move drop to the peak craving window ${ctx.peak_window ?? ""}.`.trim() });
  if (rates.join_rate != null && rates.join_rate < ref.join_rate * 0.7)
    causes.push({ cause: "weak_offer_appeal", severity: round(1 - rates.join_rate / ref.join_rate, 2), evidence: `Join rate ${Math.round(rates.join_rate * 100)}% vs reference ${ref.join_rate * 100}%.`, fix: "Test a different item or a deeper top tier; check menu fit with cluster category." });
  if (rates.start_rate != null && joined >= threshold && rates.start_rate < ref.start_rate * 0.8)
    causes.push({ cause: "post_unlock_dropoff", severity: round(1 - rates.start_rate / ref.start_rate, 2), evidence: `Only ${Math.round(rates.start_rate * 100)}% of joiners opened checkout after unlock.`, fix: "Send unlock notification immediately; shorten gap between join deadline and meal time." });
  if (rates.complete_rate != null && started > 0 && rates.complete_rate < ref.complete_rate * 0.8)
    causes.push({ cause: "checkout_friction", severity: round(1 - rates.complete_rate / ref.complete_rate, 2), evidence: `${started - completed} of ${started} started checkouts were not completed.`, fix: "Show the all-in total (fees included) on the drop card before joining." });
  causes.sort((a, b) => b.severity - a.severity);
  let suggested: number | null = null;
  if (reach > 0 && rates.join_rate)
    for (let m = threshold; m > 1; m--)
      if (binomSf(m, reach, rates.join_rate) >= 0.7) {
        suggested = m;
        break;
      }
  return {
    rates: Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, v == null ? null : round(v, 3)])),
    reference: ref,
    primary_cause: causes[0]?.cause ?? (completed > 0 ? "success" : "unknown"),
    causes, suggested_threshold: suggested,
    leakage: { reach_to_join: reach - joined, join_to_start: joined - started, start_to_complete: started - completed },
  };
}
