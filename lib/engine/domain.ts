// Pure business rules (port of the original Go domain package). No I/O.
import { hash53, mean, round, toMinutes, hhmm } from "./util";

export type Tier = { min: number; price: number };
export type Status = "draft" | "active" | "unlocked" | "expired" | "closed";

export class RuleError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export const E = {
  notJoinable: () => new RuleError(409, "drop is not accepting joins"),
  deadline: () => new RuleError(409, "join deadline has passed"),
  capacity: () => new RuleError(409, "restaurant capacity for this drop is full"),
  holdout: () => new RuleError(403, "user is in the measurement holdout group"),
  notUnlocked: () => new RuleError(409, "offer is not unlocked yet; participation is not an order"),
  checkoutClosed: () => new RuleError(409, "checkout window has closed"),
  notParticipant: () => new RuleError(403, "only participants who joined can check out"),
  tiers: () => new RuleError(400, "tiers must have strictly ascending min and strictly descending price, all below base price"),
  deadlines: () => new RuleError(400, "deadlines must be in the future and checkout_deadline >= join_deadline"),
  alreadyJoined: () => new RuleError(409, "already joined this drop"),
  notJoined: () => new RuleError(409, "you have not joined this drop"),
  alreadyOrdered: () => new RuleError(409, "you already checked out for this drop"),
  notFound: () => new RuleError(404, "not found"),
};

export function validateTiers(base: number, tiers: Tier[], capacity: number) {
  if (!Array.isArray(tiers) || tiers.length === 0 || tiers.length > 5) throw E.tiers();
  tiers.forEach((t, i) => {
    if (t.min < 2 || t.price <= 0 || t.price > base || t.min > capacity) throw E.tiers();
    if (i > 0 && (t.min <= tiers[i - 1].min || t.price >= tiers[i - 1].price)) throw E.tiers();
  });
}

export function currentTier(tiers: Tier[], n: number) {
  let idx = -1;
  tiers.forEach((t, i) => {
    if (n >= t.min) idx = i;
  });
  return idx;
}
export const priceFor = (base: number, tiers: Tier[], n: number) => {
  const i = currentTier(tiers, n);
  return i >= 0 ? tiers[i].price : base;
};
export function nextTier(tiers: Tier[], n: number) {
  for (const t of tiers) if (n < t.min) return { needed: t.min - n, price: t.price };
  return null;
}
export const describeLadder = (base: number, tiers: Tier[]) =>
  `base ₹${base}` + [...tiers].sort((a, b) => a.min - b.min).map((t) => ` → ${t.min}+ ₹${t.price}`).join("");

type DropLike = { status: Status; join_deadline: string; checkout_deadline: string; capacity: number; tiers: Tier[] };

export function canJoin(d: DropLike, participants: number, holdout: boolean, now: number) {
  if (holdout) throw E.holdout();
  if (d.status !== "active" && d.status !== "unlocked") throw E.notJoinable();
  if (now >= Date.parse(d.join_deadline)) throw E.deadline();
  if (participants >= d.capacity) throw E.capacity();
}
export const afterJoin = (d: DropLike, n: number): Status => (d.status === "active" && n >= d.tiers[0].min ? "unlocked" : d.status);
export function canCheckout(d: DropLike, isParticipant: boolean, now: number) {
  if (d.status !== "unlocked") throw E.notUnlocked();
  if (now >= Date.parse(d.checkout_deadline)) throw E.checkoutClosed();
  if (!isParticipant) throw E.notParticipant();
}
export function timeTransition(d: DropLike, now: number): Status | null {
  if (d.status === "active" && now >= Date.parse(d.join_deadline)) return "expired";
  if (d.status === "unlocked" && now >= Date.parse(d.checkout_deadline)) return "closed";
  return null;
}
/** Never-regret pricing: refund the difference if the group later reached a cheaper rung. */
export const priceProtection = (paid: number, finalPrice: number) => Math.max(0, paid - finalPrice);

// ---------- privacy ----------
export type PrivacyConfig = { k: number; epsilon: number; salt: string };

/** k-anonymity + Laplace(1/ε) noise, seeded per (bucket, hour) so repeated queries can't be averaged. */
export function noisyCount(p: PrivacyConfig, bucket: string, trueCount: number, now: number): { value: number; suppressed: boolean } {
  if (trueCount < p.k) return { value: 0, suppressed: true };
  if (p.epsilon <= 0) return { value: trueCount, suppressed: false };
  const hourKey = new Date(now).toISOString().slice(0, 13);
  const u = (hash53(`${p.salt}|${bucket}|${hourKey}`) % 1e9) / 1e9 - 0.5; // uniform(-0.5, 0.5)
  const b = 1 / p.epsilon;
  const noise = -b * Math.sign(u) * Math.log(1 - 2 * Math.abs(u) + 1e-12);
  return { value: Math.max(p.k, Math.round(trueCount + noise)), suppressed: false };
}

/** Deterministic, behaviour-independent assignment to the measurement holdout. */
export const inHoldout = (userId: string, salt: string, pct: number) => hash53(`${salt}:${userId}`) % 100 < pct;

// ---------- statistics ----------
function meanVar(xs: number[]) {
  const m = mean(xs);
  if (xs.length < 2) return [m, 0];
  return [m, xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)];
}

export function incrementality(treated: number[], holdout: number[]) {
  const [mt, vt] = meanVar(treated), [mh, vh] = meanVar(holdout);
  const out = {
    treated_n: treated.length, holdout_n: holdout.length, treated_mean_orders: mt, holdout_mean_orders: mh,
    lift_orders_per_student: 0, lift_pct: 0, ci95_low: 0, ci95_high: 0, significant_at_95: false,
    estimated_incremental_orders: 0, note: "insufficient sample for inference",
  };
  if (treated.length < 2 || holdout.length < 2) return out;
  const lift = mt - mh;
  const se = Math.sqrt(vt / treated.length + vh / holdout.length);
  out.lift_orders_per_student = lift;
  out.lift_pct = mh > 0 ? (100 * lift) / mh : 0;
  out.ci95_low = lift - 1.96 * se;
  out.ci95_high = lift + 1.96 * se;
  out.significant_at_95 = out.ci95_low > 0 || out.ci95_high < 0;
  out.estimated_incremental_orders = lift * treated.length;
  out.note = "difference in means vs randomised holdout; Welch SE, normal approx. Synthetic data.";
  return out;
}

export const TRIP_COST = 40, PER_ORDER_HANDLE = 4, RIDER_BAG = 12;
export function podEconomics(orders: number) {
  const pe = { orders, solo_cost_per_order: TRIP_COST, pod_cost_per_order: TRIP_COST, saving_per_order: 0, riders_needed: 0,
    assumptions: "₹40/trip, ₹4/extra order handling, 12 orders/rider bag — illustrative, not Swiggy data" };
  if (orders <= 0) return pe;
  const riders = Math.ceil(orders / RIDER_BAG);
  const total = riders * TRIP_COST + (orders - riders) * PER_ORDER_HANDLE;
  pe.riders_needed = riders;
  pe.pod_cost_per_order = round(total / orders, 2);
  pe.saving_per_order = round(TRIP_COST - pe.pod_cost_per_order, 2);
  return pe;
}

// ---------- Class-Gap Windows ----------
export type FreeSlot = { dow: number; start: string; end: string };
const level = (l: number) => (l >= 1 ? "overloaded" : l >= 0.8 ? "very_high" : l >= 0.55 ? "high" : l >= 0.3 ? "moderate" : "low");

export function buildWindows(from: string, to: string, demand: Record<string, number>, capacity: number, free: FreeSlot[], dow: number) {
  const out: { start: string; end: string; demand: number; capacity: number; load: number; level: string; student_free: boolean; suggested: boolean }[] = [];
  for (let t = toMinutes(from); t + 30 <= toMinutes(to); t += 30) {
    const d = demand[hhmm(t)] ?? 0;
    const load = capacity > 0 ? d / capacity : 0;
    out.push({
      start: hhmm(t), end: hhmm(t + 30), demand: d, capacity, load: round(load, 2), level: level(load),
      student_free: free.some((f) => f.dow === dow && toMinutes(f.start) <= t && t + 30 <= toMinutes(f.end)), suggested: false,
    });
  }
  out.map((w, i) => ({ w, i })).filter(({ w }) => w.student_free && w.load < 0.55).sort((a, b) => a.w.load - b.w.load).slice(0, 2)
    .forEach(({ i }) => (out[i].suggested = true));
  return out;
}
