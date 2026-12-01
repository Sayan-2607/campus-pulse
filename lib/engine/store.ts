// In-memory data model + queries (replaces PostgreSQL). Serialisable to JSON for persistence.
import { FreeSlot, Status, Tier } from "./domain";
import { DAY, istDay, istHHMM, istMidnight, istMinuteOfDay, MIN, ms, percentile } from "./util";

export type Zone = { id: string; name: string; kind: string; x: number; y: number; pickup_point: boolean };
export type Restaurant = { id: string; name: string; campus_id: string; categories: string[]; veg_only: boolean; capacity_per_slot: number; food_cost_ratio: number; avg_price: number };
export type User = { id: string; name: string; role: "student" | "restaurant" | "admin"; campus_id: string; zone_id?: string; restaurant_id?: string; segment?: string; holdout: boolean };
export type Prefs = { budget: number; diet: string; free_slots: FreeSlot[] };
export type Intent = { id: number; user_id: string; campus_id: string; category: string; budget: number; diet: string; preferred_at: string; zone_id: string; restaurant_pref?: string | null; created_at: string; synthetic: boolean };
export type DropRow = {
  id: string; restaurant_id: string; campus_id: string; title: string; item_name: string; category: string; diet: string; base_price: number;
  tiers: Tier[]; capacity: number; pickup_zone_id: string; join_deadline: string; checkout_deadline: string; status: Status;
  source_cluster?: Record<string, unknown> | null; created_at: string; unlocked_at?: string | null; ended_at?: string | null; synthetic: boolean;
};
export type Participant = { drop_id: string; user_id: string; status: "joined" | "left"; joined_at: string; left_at?: string | null };
export type Order = { id: number; user_id: string; restaurant_id: string; drop_id?: string | null; channel: "crowddrop" | "organic"; unit_price: number; total: number; status: "completed" | "cancelled"; simulated: boolean; protection_credit: number; created_at: string; synthetic: boolean };
export type CheckoutEvent = { drop_id: string; user_id: string; stage: "started" | "completed"; created_at: string };
export type Reward = { user_id: string; points: number; activity_type: string; ref?: string | null; created_at: string };
export type HistRow = { day: string; meal: string; category: string; intents: number; orders: number };
export type LearningRow = { drop_id: string; outcome: "expired" | "closed"; funnel: Funnel; diagnosis: any; created_at: string };
export type Funnel = { reach: number; joined: number; left: number; checkout_started: number; completed: number };

export type State = {
  version: number;
  seeded_at: string;
  campus: { id: string; name: string; city: string };
  zones: Zone[];
  restaurants: Restaurant[];
  users: User[];
  prefs: Record<string, Prefs>;
  intents: Intent[];
  drops: DropRow[];
  participants: Participant[];
  orders: Order[];
  checkout_events: CheckoutEvent[];
  rewards: Reward[];
  history: HistRow[];
  learnings: Record<string, LearningRow>;
  seq: { intent: number; order: number };
};

export const STATE_VERSION = 3;

// ---------- helpers ----------
export const user = (s: State, id: string) => s.users.find((u) => u.id === id);
export const restaurant = (s: State, id: string) => s.restaurants.find((r) => r.id === id);
export const dropRow = (s: State, id: string) => s.drops.find((d) => d.id === id);
export const activeCount = (s: State, dropId: string) => s.participants.filter((p) => p.drop_id === dropId && p.status === "joined").length;
export const completedCount = (s: State, dropId: string) => s.orders.filter((o) => o.drop_id === dropId && o.status === "completed").length;
export const isJoined = (s: State, dropId: string, uid: string) => s.participants.some((p) => p.drop_id === dropId && p.user_id === uid && p.status === "joined");
export const hasOrdered = (s: State, dropId: string, uid: string) => s.orders.some((o) => o.drop_id === dropId && o.user_id === uid && o.status === "completed");

export function dropOut(s: State, d: DropRow) {
  return { ...d, restaurant_name: restaurant(s, d.restaurant_id)?.name, participants: activeCount(s, d.id), completed_orders: completedCount(s, d.id) };
}
export type DropOut = ReturnType<typeof dropOut>;

/** One latest intent per (user, category, hour) in [from, to): keeps sensitivity = 1. */
export function intentsBetween(s: State, from: number, to: number) {
  const best = new Map<string, Intent>();
  for (const i of s.intents) {
    const t = ms(i.preferred_at);
    if (t < from || t >= to) continue;
    const key = `${i.user_id}|${i.category}|${Math.floor(t / 3600000)}`;
    const prev = best.get(key);
    if (!prev || prev.created_at < i.created_at) best.set(key, i);
  }
  return [...best.values()];
}

const budgetBand = (b: number) => (b < 100 ? "<₹100" : b < 150 ? "₹100–149" : b < 250 ? "₹150–249" : b < 400 ? "₹250–399" : "₹400+");

/** True distinct-student counts per bucket. Caller MUST apply the privacy mechanism. */
export function rawBuckets(s: State, dim: string, from: number, to: number) {
  const keyOf = (i: Intent) =>
    dim === "budget" ? budgetBand(i.budget) : dim === "hour" ? istHHMM(ms(i.preferred_at)).slice(0, 2) + ":00" : dim === "zone" ? i.zone_id : i.category;
  const m = new Map<string, Set<string>>();
  for (const i of s.intents) {
    const t = ms(i.preferred_at);
    if (t < from || t >= to) continue;
    const k = keyOf(i);
    if (!m.has(k)) m.set(k, new Set());
    m.get(k)!.add(i.user_id);
  }
  return [...m.entries()].map(([key, set]) => ({ key, count: set.size })).sort((a, b) => a.key.localeCompare(b.key));
}

export function halfHourDemand(s: State, dayStart: number) {
  const out: Record<string, number> = {};
  for (const i of s.intents) {
    const t = ms(i.preferred_at);
    if (t < dayStart || t >= dayStart + DAY) continue;
    const m = istMinuteOfDay(t);
    const k = `${String(Math.floor(m / 60)).padStart(2, "0")}:${m % 60 < 30 ? "00" : "30"}`;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

export function dropFunnel(s: State, d: DropRow) {
  const from = ms(d.join_deadline) - 90 * MIN, to = ms(d.checkout_deadline) + 90 * MIN;
  const same = s.intents.filter((i) => i.campus_id === d.campus_id && i.category === d.category);
  const inWin = same.filter((i) => {
    const t = ms(i.preferred_at);
    return t >= from && t <= to;
  });
  const parts = s.participants.filter((p) => p.drop_id === d.id);
  const f: Funnel = {
    reach: new Set(inWin.map((i) => i.user_id)).size,
    joined: parts.length,
    left: parts.filter((p) => p.status === "left").length,
    checkout_started: new Set(s.checkout_events.filter((c) => c.drop_id === d.id && c.stage === "started").map((c) => c.user_id)).size,
    completed: completedCount(s, d.id),
  };
  if (f.reach < f.joined) f.reach = f.joined;
  const ctx: { cluster_budget_median?: number; intents_outside_window_share?: number; peak_window?: string } = {};
  if (inWin.length) ctx.cluster_budget_median = percentile(inWin.map((i) => i.budget), 0.5);
  const dayStart = istMidnight(ms(d.join_deadline));
  const day = same.filter((i) => {
    const t = ms(i.preferred_at);
    return t >= dayStart && t < dayStart + DAY;
  });
  if (day.length) {
    const inside = day.filter((i) => {
      const t = ms(i.preferred_at);
      return t >= from && t <= to;
    }).length;
    ctx.intents_outside_window_share = 1 - inside / day.length;
    const byHour: Record<string, number> = {};
    day.forEach((i) => {
      const h = istHHMM(ms(i.preferred_at)).slice(0, 2);
      byHour[h] = (byHour[h] ?? 0) + 1;
    });
    const peak = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0][0];
    ctx.peak_window = `${peak}:00–${String((Number(peak) + 1) % 24).padStart(2, "0")}:00`;
  }
  return { funnel: f, ctx };
}

/** Daily intent series per (meal, category) for the last `days` days, zero-filled. */
export function demandSeries(s: State, days: number, now: number) {
  const today = istMidnight(now);
  const dayKeys = Array.from({ length: days }, (_, i) => istDay(today - (days - i) * DAY));
  const idx = new Map<string, number>();
  s.history.forEach((h) => idx.set(`${h.meal}|${h.category}|${h.day}`, h.intents));
  const keys = [...new Set(s.history.map((h) => `${h.meal}|${h.category}`))].sort();
  return keys.map((key) => ({ key, days: dayKeys, values: dayKeys.map((d) => idx.get(`${key}|${d}`) ?? 0) }));
}
