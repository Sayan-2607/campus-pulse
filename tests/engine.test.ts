// Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import * as ai from "../lib/engine/ai";
import { Engine } from "../lib/engine/api";
import * as D from "../lib/engine/domain";
import { seed } from "../lib/engine/seed";

const now = Date.now();
const drop = (status: D.Status = "active") => ({
  status, capacity: 30, tiers: [{ min: 5, price: 160 }, { min: 10, price: 145 }, { min: 20, price: 130 }],
  join_deadline: new Date(now + 30 * 60e3).toISOString(), checkout_deadline: new Date(now + 60 * 60e3).toISOString(),
});

test("ladder validation", () => {
  D.validateTiers(180, [{ min: 5, price: 160 }, { min: 10, price: 145 }], 30);
  for (const bad of [[], [{ min: 5, price: 190 }], [{ min: 10, price: 150 }, { min: 5, price: 140 }], [{ min: 5, price: 150 }, { min: 10, price: 150 }], [{ min: 40, price: 100 }], [{ min: 1, price: 100 }]])
    assert.throws(() => D.validateTiers(180, bad, 30));
});

test("pricing and next tier", () => {
  const t = drop().tiers;
  assert.deepEqual([0, 4, 5, 9, 10, 25].map((n) => D.priceFor(180, t, n)), [180, 180, 160, 160, 145, 130]);
  assert.deepEqual(D.nextTier(t, 7), { needed: 3, price: 145 });
  assert.equal(D.nextTier(t, 20), null);
});

test("state machine: participation is not an order", () => {
  const d = drop();
  assert.throws(() => D.canJoin(d, 0, true, now), /holdout/);
  assert.throws(() => D.canJoin(d, 30, false, now), /capacity/);
  assert.equal(D.afterJoin(d, 4), "active");
  assert.equal(D.afterJoin(d, 5), "unlocked");
  assert.throws(() => D.canCheckout(d, true, now), /not unlocked/);
  const u = drop("unlocked");
  assert.throws(() => D.canCheckout(u, false, now), /participants/);
  D.canCheckout(u, true, now);
  assert.equal(D.timeTransition(u, now + 61 * 60e3), "closed");
  assert.equal(D.timeTransition(d, now + 31 * 60e3), "expired");
  assert.equal(D.priceProtection(160, 130), 30);
});

test("privacy: k-suppression, stable noise, sane magnitude", () => {
  const p = { k: 5, epsilon: 1, salt: "s" };
  assert.equal(D.noisyCount(p, "a", 4, now).suppressed, true);
  assert.equal(D.noisyCount(p, "a", 40, now).value, D.noisyCount(p, "a", 40, now).value);
  let sum = 0;
  for (let i = 0; i < 2000; i++) sum += Math.abs(D.noisyCount(p, "b" + i, 100, now).value - 100);
  const m = sum / 2000; // E|Laplace(1)| = 1
  assert.ok(m > 0.6 && m < 1.5, `mean abs noise ${m}`);
});

test("holdout ≈ 10%", () => {
  let n = 0;
  for (let i = 0; i < 10000; i++) if (D.inHoldout("u" + i, "salt", 10)) n++;
  assert.ok(n > 850 && n < 1150, `${n}`);
});

test("incrementality CI", () => {
  const r = D.incrementality([3, 4, 5, 4, 3, 5, 4, 4, 5, 3], [2, 3, 3, 2, 3, 2, 3, 2, 3, 2]);
  assert.ok(Math.abs(r.lift_orders_per_student - 1.5) < 1e-9 && r.significant_at_95);
});

test("clustering keeps diets apart and respects k", () => {
  const diets = ["veg", "nonveg", "any"];
  const rows = Array.from({ length: 18 }, (_, i) => ({ id: i, category: "biryani", diet: diets[i % 3], budget: 150, minute_of_day: 780, zone_id: "z" }));
  const r = ai.clusterIntents(rows, { z: [10, 10] }, 5);
  assert.equal(r.clusters.length, 2);
  for (const c of r.clusters) assert.ok(!("veg" in c.diet_mix && "nonveg" in c.diet_mix));
  assert.ok(r.clusters.every((c) => c.size >= 5));
});

test("forecast picks a seasonal model on seasonal data", () => {
  const week = [30, 32, 31, 33, 40, 55, 50];
  const y = Array.from({ length: 63 }, (_, i) => week[i % 7] + Math.sin(i * 12.9898) * 2);
  const r = ai.forecastSeries(y);
  assert.ok(["holt_winters", "seasonal_naive"].includes(r.model));
  assert.equal(r.forecast.length, 7);
});

test("optimizer refuses pure cannibalisation", () => {
  const c = { cluster_id: "c0", size: 30, budget_median: 150, budget_iqr: [130, 170] };
  const r = { id: "r1", avg_price: 160, capacity_per_slot: 40, food_cost_ratio: 0.45 };
  assert.equal(ai.recommend(c, r, [], 1.0).worth_running, false);
  const good = ai.recommend(c, r, [], 0.2);
  assert.equal(good.worth_running, true);
  for (const t of good.recommended!.tiers) assert.ok(t.price >= 0.45 * 160);
});

test("diagnosis always explains an expired drop", () => {
  const d = ai.diagnose({ tiers: [{ min: 12, price: 138 }] }, { reach: 20, joined: 10, checkout_started: 0, completed: 0 }, { cluster_budget_median: 150 });
  assert.equal(d.primary_cause, "threshold_too_high");
  assert.ok(d.suggested_threshold! < 12);
});

test("seed shape", () => {
  const s = seed(now);
  assert.equal(s.users.filter((u) => u.role === "student").length, 200);
  assert.equal(s.restaurants.length, 10);
  assert.equal(s.drops.length, 40);
  assert.ok(s.intents.length >= 1000);
  assert.ok(s.orders.filter((o) => o.channel === "crowddrop").length > 200);
});

test("full API flow: join → unlock → checkout, holdout hidden, conflicts", async () => {
  const e = new Engine(seed(now), undefined, "server");
  const call = (method: string, path: string, userId: string | null, body?: any, query?: any) => e.handle({ method, path, userId, body, query }, Date.now());
  assert.equal((await call("GET", "/health", null)).status, 200);
  const personas = (await call("GET", "/demo/personas", null)).body.personas;
  const holdout = personas.find((p: any) => p.holdout);
  assert.deepEqual((await call("GET", "/drops", holdout.id)).body.drops, []);

  const intent = await call("POST", "/intents", "s001", { category: "biryani", budget: 160, diet: "nonveg", preferred_at: "13:00", zone_id: "kp_north" });
  assert.equal(intent.status, 201);
  assert.equal((await call("POST", "/drops/drop_live_01/checkout/start", "s001")).status, 409);
  const j = await call("POST", "/drops/drop_live_01/join", "s001");
  assert.equal(j.status, 200);
  assert.equal(j.body.me.joined, true);
  assert.equal((await call("POST", "/drops/drop_live_01/join", "s001")).status, 409);
  const fill = await call("POST", "/demo/drops/drop_live_01/fill", null, undefined, { n: "6" });
  assert.equal(fill.body.drop.status, "unlocked");
  const co = await call("POST", "/checkout/simulate", "s001", { drop_id: "drop_live_01" });
  assert.equal(co.status, 201);
  assert.equal(co.body.order.unit_price, 149);
  assert.equal((await call("POST", "/checkout/simulate", "s001", { drop_id: "drop_live_01" })).status, 409);

  const an = (await call("GET", "/admin/analytics", "admin")).body;
  assert.ok(an.kpis.crowddrop_orders > 0 && an.incrementality.treated_n > 0);
  assert.ok(an.learnings.length > 0);
  const intel = (await call("GET", "/admin/intelligence", "admin")).body;
  assert.ok(intel.clusters.clusters.length > 0 && intel.forecast.forecasts.length > 0);
  const opp = (await call("GET", "/restaurant/opportunities", "u_r01")).body;
  assert.ok(Array.isArray(opp.opportunities));
  assert.equal((await call("GET", "/admin/analytics", "s001")).status, 403);
});
