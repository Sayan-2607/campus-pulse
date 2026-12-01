// Campus Pulse API: one transport-independent handler.
// The same code serves the in-browser engine and the /api/v1/* route on Vercel.
import * as ai from "./ai";
import * as D from "./domain";
import { E, RuleError } from "./domain";
import { CATEGORIES, POINTS_PER_ORDER, SALT, seed } from "./seed";
import * as S from "./store";
import { State } from "./store";
import { DAY, HOUR, iso, istDay, istDow, istMidnight, istMinuteOfDay, MIN, ms, round } from "./util";

export const PRIVACY: D.PrivacyConfig = { k: 5, epsilon: 1.0, salt: SALT };
const WINDOW_CAPACITY_SHARE = 0.25;
const DIETS = new Set(["veg", "nonveg", "egg", "any"]);

export type Req = { method: string; path: string; query?: Record<string, string>; userId?: string | null; body?: any };
export type Res = { status: number; body: any };

type Listener = (topic: string, payload: any) => void;

export class Engine {
  state: State;
  private listeners = new Set<Listener>();
  constructor(state?: State, private onChange?: (s: State) => void, public mode: "browser" | "server" = "browser") {
    this.state = state ?? seed();
  }
  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private pub(topic: string, payload: any) {
    this.listeners.forEach((l) => l(topic, payload));
  }
  private changed() {
    this.onChange?.(this.state);
  }
  reset(now = Date.now()) {
    this.state = seed(now);
    this.tick(now);
    this.changed();
    this.pub("reset", {});
  }

  // ---------------- lifecycle ----------------
  tick(now = Date.now()) {
    const s = this.state;
    let ended = 0;
    for (const d of s.drops) {
      const ns = D.timeTransition(d, now);
      if (!ns) continue;
      if (ns === "closed") {
        const final = D.priceFor(d.base_price, d.tiers, S.activeCount(s, d.id));
        for (const o of s.orders)
          if (o.drop_id === d.id && o.status === "completed" && o.protection_credit === 0) {
            const c = D.priceProtection(o.unit_price, final);
            if (c > 0) {
              o.protection_credit = c;
              s.rewards.push({ user_id: o.user_id, points: c, activity_type: "price_protection", ref: d.id, created_at: iso(now) });
            }
          }
      }
      d.status = ns;
      d.ended_at = iso(now);
      ended++;
      const { funnel, ctx } = S.dropFunnel(s, d);
      s.learnings[d.id] = { drop_id: d.id, outcome: ns as "expired" | "closed", funnel, diagnosis: ai.diagnose(d, funnel, ctx), created_at: iso(now) };
      this.pub(`drop:${d.id}`, this.view(d, null, now));
    }
    if (ended) this.changed();
    return ended;
  }

  // ---------------- view helpers ----------------
  view(d: S.DropRow, u: S.User | null, now = Date.now()) {
    const s = this.state;
    const out = S.dropOut(s, d);
    const n = out.participants;
    const price = D.priceFor(d.base_price, d.tiers, n);
    const v: any = {
      drop: out, current_price: price, current_tier: D.currentTier(d.tiers, n), next_tier: D.nextTier(d.tiers, n),
      discount_pct: Math.round((100 * (d.base_price - price)) / d.base_price), unlock_needed: Math.max(d.tiers[0].min - n, 0),
      seats_left: Math.max(d.capacity - n, 0), join_seconds_left: Math.max(Math.floor((ms(d.join_deadline) - now) / 1000), 0),
      checkout_seconds_left: Math.max(Math.floor((ms(d.checkout_deadline) - now) / 1000), 0), ladder: D.describeLadder(d.base_price, d.tiers),
      pod_economics: D.podEconomics(Math.max(n, d.tiers[0].min)),
      rules: ["Joining is free and is not an order.", "Checkout opens only after the first tier unlocks; each student pays individually.",
        "Price protection: if the group later reaches a cheaper tier, the difference is credited as PulsePass points.", "Offer terms are set by the restaurant (demo terms, not a live Swiggy offer)."],
    };
    if (u?.role === "student") v.me = { joined: S.isJoined(s, d.id, u.id), ordered: S.hasOrdered(s, d.id, u.id), holdout: u.holdout };
    return v;
  }
  private matchCount(cat: string, diet: string, budget: number, when: number, now: number) {
    const users = new Set<string>();
    for (const i of S.intentsBetween(this.state, when - 45 * MIN, when + 45 * MIN)) {
      if (i.category !== cat || Math.abs(i.budget - budget) > 60) continue;
      if ((diet === "veg" && (i.diet === "nonveg" || i.diet === "egg")) || (i.diet === "veg" && (diet === "nonveg" || diet === "egg"))) continue;
      users.add(i.user_id);
    }
    const r = D.noisyCount(PRIVACY, `match|${cat}|${new Date(when).toISOString().slice(0, 13)}`, users.size, now);
    return r.suppressed ? { display: `fewer than ${PRIVACY.k}`, value: null } : { display: `about ${r.value}`, value: r.value };
  }
  private privateBuckets(dim: string, from: number, to: number, now: number) {
    return S.rawBuckets(this.state, dim, from, to).map((b) => {
      const r = D.noisyCount(PRIVACY, `${dim}|${b.key}`, b.count, now);
      return r.suppressed ? { key: b.key, suppressed: true } : { key: b.key, suppressed: false, count: r.value };
    });
  }
  private zoneMap() {
    return Object.fromEntries(this.state.zones.map((z) => [z.id, [z.x, z.y] as [number, number]]));
  }
  private clusters(hours: number, now: number) {
    const ins = S.intentsBetween(this.state, now - 30 * MIN, now + hours * HOUR);
    return ai.clusterIntents(ins.map((i) => ({ id: i.id, category: i.category, diet: i.diet, budget: i.budget, minute_of_day: istMinuteOfDay(ms(i.preferred_at)), zone_id: i.zone_id })), this.zoneMap(), PRIVACY.k);
  }
  private joinHistory() {
    const s = this.state;
    return Object.values(s.learnings).flatMap((l) => {
      const d = S.dropRow(s, l.drop_id);
      if (!d || !d.tiers.length) return [];
      return [{ discount: 1 - d.tiers.at(-1)!.price / d.base_price, invited: l.funnel.reach, joined: l.funnel.joined }];
    });
  }
  private learnings(restaurantId = "", limit = 15) {
    const s = this.state;
    return Object.values(s.learnings)
      .map((l) => ({ l, d: S.dropRow(s, l.drop_id)! }))
      .filter(({ d }) => d && (!restaurantId || d.restaurant_id === restaurantId))
      .sort((a, b) => ms(b.d.join_deadline) - ms(a.d.join_deadline))
      .slice(0, limit)
      .map(({ l, d }) => ({ drop_id: l.drop_id, title: d.title, restaurant: S.restaurant(s, d.restaurant_id)?.name ?? "", outcome: l.outcome, funnel: l.funnel, diagnosis: l.diagnosis, created_at: l.created_at }));
  }

  // ---------------- dispatcher ----------------
  async handle(req: Req, now = Date.now()): Promise<Res> {
    try {
      this.tick(now);
      return await this.route(req, now);
    } catch (e) {
      if (e instanceof RuleError) return { status: e.status, body: { error: e.message } };
      console.error(e);
      return { status: 500, body: { error: "internal error" } };
    }
  }

  private async route(req: Req, now: number): Promise<Res> {
    const s = this.state;
    const M = req.method.toUpperCase();
    const p = req.path.replace(/\/+$/, "") || "/";
    const q = req.query ?? {};
    const ok = (body: any, status = 200): Res => ({ status, body });
    const bad = (msg: string, status = 400): Res => ({ status, body: { error: msg } });
    const m = (re: RegExp) => p.match(re);

    // ---- public ----
    if (M === "GET" && p === "/health")
      return ok({ status: "ok", engine: this.mode, storage: this.mode === "browser" ? "localStorage" : "memory", ai: "built-in", mcp_mode: "simulation", demo_mode: true, seeded_at: s.seeded_at });
    if (M === "GET" && p === "/demo/personas") {
      const st = s.users.filter((u) => u.role === "student").sort((a, b) => a.id.localeCompare(b.id));
      const personas = [...st.filter((u) => !u.holdout).slice(0, 4), ...st.filter((u) => u.holdout).slice(0, 1), ...s.users.filter((u) => u.role === "restaurant").slice(0, 4), ...s.users.filter((u) => u.role === "admin").slice(0, 1)];
      return ok({ personas, note: "Demo accounts. All data is synthetic." });
    }
    if (M === "POST" && p === "/demo/reset") {
      this.reset(now);
      return ok({ reset: true, seeded_at: this.state.seeded_at });
    }
    if (M === "GET" && p === "/campus")
      return ok({ campus_id: s.campus.id, timezone: "Asia/Kolkata", zones: s.zones, restaurants: s.restaurants, categories: [...CATEGORIES].sort(), privacy: { k: PRIVACY.k, epsilon: PRIVACY.epsilon } });
    if (M === "GET" && p === "/integration/status")
      return ok({
        mode: "simulation", tools: [], integrated: [], checked_at: iso(now),
        simulated: ["restaurant discovery", "menus", "payment", "order placement", "delivery allocation", "restaurant inventory", "checkout (always simulated in this prototype)"],
        error: "Swiggy MCP (https://mcp.swiggy.com/food) needs an OAuth token from Swiggy's consent flow; this deployment runs in simulation mode.",
      });
    let mm: RegExpMatchArray | null;
    if (M === "POST" && (mm = m(/^\/demo\/drops\/([^/]+)\/fill$/))) return this.demoFill(mm[1], Number(q.n) || 5);

    // ---- authenticated ----
    const u = req.userId ? S.user(s, req.userId) : undefined;
    if (!u) return bad(req.userId ? "unknown demo user" : "missing X-Demo-User header (demo auth)", 401);
    const need = (role: S.User["role"]) => {
      if (u.role !== role) throw new RuleError(403, `requires role "${role}"`);
    };

    if (M === "GET" && p === "/me") {
      const out: any = { user: u };
      if (u.role === "student") {
        out.preferences = s.prefs[u.id] ?? { budget: 150, diet: "any", free_slots: [] };
        out.points = s.rewards.filter((r) => r.user_id === u.id).reduce((a, r) => a + r.points, 0);
      }
      if (u.restaurant_id) out.restaurant = S.restaurant(s, u.restaurant_id);
      return ok(out);
    }
    if (M === "PUT" && p === "/me/preferences") {
      need("student");
      const b = req.body ?? {};
      if (!(b.budget > 0) || !DIETS.has(b.diet)) return bad("invalid preferences");
      s.prefs[u.id] = { budget: b.budget, diet: b.diet, free_slots: b.free_slots ?? [] };
      this.changed();
      return ok(s.prefs[u.id]);
    }

    // ---- Craving Radar ----
    if (M === "POST" && p === "/intents") {
      need("student");
      const b = req.body ?? {};
      if (!CATEGORIES.includes(b.category) || !DIETS.has(b.diet) || !(b.budget >= 30 && b.budget <= 2000) || !b.zone_id)
        return bad("category, diet, zone_id and budget (₹30–2000) are required");
      let when = Date.parse(b.preferred_at);
      if (Number.isNaN(when) && /^\d{1,2}:\d{2}$/.test(b.preferred_at ?? "")) {
        const [h, mi] = b.preferred_at.split(":").map(Number);
        when = istMidnight(now) + (h * 60 + mi) * MIN;
        if (when < now - 30 * MIN) when += DAY;
      }
      if (Number.isNaN(when) || when > now + 48 * HOUR) return bad("preferred_at must be ISO time or HH:MM within the next 48h");
      const intent: S.Intent = { id: ++s.seq.intent, user_id: u.id, campus_id: s.campus.id, category: b.category, budget: Number(b.budget), diet: b.diet, preferred_at: iso(when), zone_id: b.zone_id, restaurant_pref: b.restaurant_pref ?? null, created_at: iso(now), synthetic: false };
      s.intents.push(intent);
      this.changed();
      return ok({ id: intent.id, preferred_at: intent.preferred_at, similar_students: this.matchCount(b.category, b.diet, Number(b.budget), when, now) }, 201);
    }
    if (M === "GET" && p === "/intents/trends") {
      const hours = Math.min(Math.max(Number(q.hours) || 24, 1), 48);
      const from = now - 30 * MIN, to = now + hours * HOUR;
      const out: any = { window: { from: iso(from), to: iso(to) }, privacy: { k: PRIVACY.k, epsilon: PRIVACY.epsilon, mechanism: "k-anonymity suppression + Laplace noise, stable per hour" } };
      for (const dim of ["category", "hour", "budget", "zone"]) out[dim] = this.privateBuckets(dim, from, to, now);
      return ok(out);
    }
    if (M === "GET" && p === "/intents/radar") {
      need("student");
      const mine = s.intents.filter((i) => i.user_id === u.id && ms(i.preferred_at) >= now - 2 * HOUR).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10);
      return ok({ my_cravings: mine.map((i) => ({ intent: i, similar_students: this.matchCount(i.category, i.diet, i.budget, ms(i.preferred_at), now) })) });
    }

    // ---- CrowdDrops ----
    if (M === "GET" && p === "/drops") {
      const scope = q.scope ?? "";
      let st: string[] | null = scope === "ended" ? ["expired", "closed"] : scope === "all" ? null : ["active", "unlocked"];
      let list = s.drops.filter((d) => d.campus_id === s.campus.id);
      if (u.role === "restaurant") {
        list = list.filter((d) => d.restaurant_id === u.restaurant_id);
        if (!scope && st) st = [...st, "draft"];
      }
      if (u.role === "student" && u.holdout)
        return ok({ drops: [], holdout: true, note: "You are in the randomised measurement group for this pilot, so CrowdDrops are hidden. This lets us measure true incremental impact." });
      if (st) list = list.filter((d) => st!.includes(d.status));
      list.sort((a, b) => ms(b.join_deadline) - ms(a.join_deadline));
      return ok({ drops: list.slice(0, 100).map((d) => this.view(d, u, now)) });
    }
    if (M === "POST" && p === "/drops") {
      need("restaurant");
      const r = S.restaurant(s, u.restaurant_id!);
      if (!r) return bad("account is not linked to a restaurant", 403);
      const b = req.body ?? {};
      if (!b.title || !b.item_name || !CATEGORIES.includes(b.category) || !DIETS.has(b.diet) || !b.pickup_zone_id) return bad("title, item_name, category, diet, pickup_zone_id are required");
      if (r.veg_only && b.diet !== "veg") return bad("veg-only restaurant can only create veg drops");
      const capacity = Number(b.capacity), base = Number(b.base_price);
      if (!(capacity > 0) || capacity > r.capacity_per_slot) return bad(`capacity must be 1..${r.capacity_per_slot} (your declared kitchen capacity per slot)`);
      const tiers: D.Tier[] = (b.tiers ?? []).map((t: any) => ({ min: Number(t.min), price: Number(t.price) }));
      D.validateTiers(base, tiers, capacity);
      const floor = Math.ceil(r.food_cost_ratio * base);
      if (tiers.at(-1)!.price < floor) return bad(`lowest tier ₹${tiers.at(-1)!.price} is below your food-cost floor ₹${floor}`);
      const joinMin = Number(b.join_minutes) > 0 ? Number(b.join_minutes) : 30;
      const coMin = Number(b.checkout_minutes) >= joinMin ? Number(b.checkout_minutes) : joinMin + 20;
      const d: S.DropRow = {
        id: "drop_" + Math.random().toString(16).slice(2, 14), restaurant_id: r.id, campus_id: r.campus_id, title: String(b.title), item_name: String(b.item_name),
        category: b.category, diet: b.diet, base_price: base, tiers, capacity, pickup_zone_id: b.pickup_zone_id,
        join_deadline: iso(now + joinMin * MIN), checkout_deadline: iso(now + coMin * MIN), status: b.publish ? "active" : "draft",
        source_cluster: b.source_cluster ?? null, created_at: iso(now), synthetic: false,
      };
      s.drops.push(d);
      this.changed();
      return ok(this.view(d, u, now), 201);
    }
    if ((mm = m(/^\/drops\/([^/]+)$/)) && M === "GET") {
      const d = S.dropRow(s, mm[1]);
      if (!d || (d.status === "draft" && u.restaurant_id !== d.restaurant_id)) throw E.notFound();
      const v = this.view(d, u, now);
      if (u.role !== "student") {
        const f = S.dropFunnel(s, d);
        v.funnel = f.funnel;
        v.funnel_context = f.ctx;
      }
      return ok(v);
    }
    if ((mm = m(/^\/drops\/([^/]+)\/(publish|join|leave|checkout\/start)$/)) && M === "POST") {
      const d = S.dropRow(s, mm[1]);
      if (!d) throw E.notFound();
      const action = mm[2];
      if (action === "publish") {
        need("restaurant");
        if (d.restaurant_id !== u.restaurant_id || d.status !== "draft" || ms(d.join_deadline) <= now) throw E.notFound();
        d.status = "active";
        this.changed();
        return ok(this.view(d, u, now));
      }
      need("student");
      if (action === "join") {
        this.join(d, u, now);
        return ok(this.view(d, u, now));
      }
      if (action === "leave") {
        if (d.status !== "active" && d.status !== "unlocked") throw E.notJoinable();
        if (S.hasOrdered(s, d.id, u.id)) throw E.alreadyOrdered();
        const part = s.participants.find((x) => x.drop_id === d.id && x.user_id === u.id && x.status === "joined");
        if (!part) throw E.notJoined();
        part.status = "left";
        part.left_at = iso(now);
        this.changed();
        this.pub(`drop:${d.id}`, this.view(d, null, now));
        return ok(this.view(d, u, now));
      }
      // checkout/start
      if (S.hasOrdered(s, d.id, u.id)) throw E.alreadyOrdered();
      D.canCheckout(d, S.isJoined(s, d.id, u.id), now);
      s.checkout_events.push({ drop_id: d.id, user_id: u.id, stage: "started", created_at: iso(now) });
      this.changed();
      const n = S.activeCount(s, d.id), price = D.priceFor(d.base_price, d.tiers, n);
      return ok({
        simulated: true, drop_id: d.id, item: d.item_name, restaurant: S.restaurant(s, d.restaurant_id)?.name, unit_price: price, base_price: d.base_price,
        you_save: d.base_price - price, delivery: { pickup_zone_id: d.pickup_zone_id, mode: "pickup pod (batched)" }, next_tier: D.nextTier(d.tiers, n),
        disclaimer: "Simulated checkout. No payment is taken and no Swiggy order is created.",
      });
    }
    if (M === "POST" && p === "/checkout/simulate") {
      need("student");
      const d = S.dropRow(s, req.body?.drop_id ?? "");
      if (!d) return bad("drop_id required");
      if (S.hasOrdered(s, d.id, u.id)) throw E.alreadyOrdered();
      D.canCheckout(d, S.isJoined(s, d.id, u.id), now);
      const price = D.priceFor(d.base_price, d.tiers, S.activeCount(s, d.id));
      const prior = s.orders.some((o) => o.user_id === u.id && o.restaurant_id === d.restaurant_id && o.status === "completed");
      const o: S.Order = { id: ++s.seq.order, user_id: u.id, restaurant_id: d.restaurant_id, drop_id: d.id, channel: "crowddrop", unit_price: price, total: price, status: "completed", simulated: true, protection_credit: 0, created_at: iso(now), synthetic: false };
      s.orders.push(o);
      s.checkout_events.push({ drop_id: d.id, user_id: u.id, stage: "completed", created_at: iso(now) });
      s.rewards.push({ user_id: u.id, points: POINTS_PER_ORDER, activity_type: "crowddrop_order", ref: d.id, created_at: iso(now) });
      if (!prior) s.rewards.push({ user_id: u.id, points: 15, activity_type: "new_restaurant", ref: d.restaurant_id, created_at: iso(now) });
      this.changed();
      this.pub(`drop:${d.id}`, this.view(d, null, now));
      return ok({ order: o, simulated: true, message: "Simulated order recorded. Real payment/order creation would go through authorised Swiggy flows only." }, 201);
    }

    // ---- student ----
    if (M === "GET" && p === "/student/rewards") {
      need("student");
      const mine = s.rewards.filter((r) => r.user_id === u.id);
      const bal = mine.reduce((a, r) => a + r.points, 0);
      return ok({
        balance: bal, tier: bal >= 300 ? "Gold" : bal >= 100 ? "Silver" : "Bronze",
        history: [...mine].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 30),
        earning_rules: { crowddrop_order: POINTS_PER_ORDER, new_restaurant: 15, price_protection: -1 },
        note: "Demonstration points only; real rewards subject to Swiggy approval and loyalty rules.",
      });
    }
    if (M === "GET" && p === "/student/orders") {
      need("student");
      const orders = s.orders.filter((o) => o.user_id === u.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 30)
        .map((o) => ({ ...o, restaurant_name: S.restaurant(s, o.restaurant_id)?.name }));
      return ok({ orders });
    }
    if (M === "GET" && p === "/student/windows") {
      need("student");
      const meal = q.meal === "dinner" ? "dinner" : "lunch";
      const [from, to] = meal === "dinner" ? ["19:00", "22:30"] : ["11:30", "15:00"];
      const dayStart = istMidnight(now);
      const total = s.restaurants.reduce((a, r) => a + r.capacity_per_slot, 0);
      const capacity = Math.round(total * WINDOW_CAPACITY_SHARE);
      const prefs = s.prefs[u.id] ?? { budget: 150, diet: "any", free_slots: [] };
      return ok({
        meal, date: istDay(now), windows: D.buildWindows(from, to, S.halfHourDemand(s, dayStart), capacity, prefs.free_slots, istDow(now)), free_slots: prefs.free_slots,
        method: `load = craving intents in window / Pulse-available capacity (${WINDOW_CAPACITY_SHARE * 100}% of partner kitchen capacity per 30 min, assumption); suggestions only inside your class gaps with load < 0.55`,
      });
    }

    // ---- restaurant ----
    if (M === "GET" && p === "/restaurant/analytics") {
      need("restaurant");
      const r = S.restaurant(s, u.restaurant_id!)!;
      const myDrops = s.drops.filter((d) => d.restaurant_id === r.id);
      const ids = new Set(myDrops.map((d) => d.id));
      const myOrders = s.orders.filter((o) => o.restaurant_id === r.id && o.status === "completed");
      const cd = myOrders.filter((o) => o.channel === "crowddrop");
      const byUser: Record<string, number> = {};
      myOrders.forEach((o) => (byUser[o.user_id] = (byUser[o.user_id] ?? 0) + 1));
      const customers = Object.keys(byUser).length, repeat = Object.values(byUser).filter((n) => n >= 2).length;
      const participants = s.participants.filter((x) => ids.has(x.drop_id)).length;
      const stats = { drops: myDrops.length, participants, completed_orders: cd.length, gmv: cd.reduce((a, o) => a + o.total, 0), unique_customers: customers, repeat_customers: repeat, repeat_rate: customers ? repeat / customers : 0, participant_to_order: participants ? cd.length / participants : 0 };
      const drops = [...myDrops].sort((a, b) => ms(b.join_deadline) - ms(a.join_deadline)).slice(0, 30)
        .map((d) => ({ drop: S.dropOut(s, d), funnel: S.dropFunnel(s, d).funnel, current_price: D.priceFor(d.base_price, d.tiers, S.activeCount(s, d.id)) }));
      const demand: any = {};
      for (const dim of ["category", "hour", "budget"]) demand[dim] = this.privateBuckets(dim, now - 30 * MIN, now + 12 * HOUR, now);
      return ok({ restaurant: r, stats, drops, learnings: this.learnings(r.id, 10), demand_next_12h: demand,
        privacy_note: `Counts are distinct students, suppressed below k=${PRIVACY.k}, with Laplace noise ε=${PRIVACY.epsilon.toFixed(1)}. No individual student data is shown.` });
    }
    if (M === "GET" && p === "/restaurant/opportunities") {
      need("restaurant");
      const r = S.restaurant(s, u.restaurant_id!)!;
      const cl = this.clusters(24, now);
      const mine = cl.clusters
        .filter((c) => r.categories.includes(c.category) && (!r.veg_only || c.diet === "veg" || c.diet === "any"))
        .map(({ intent_ids, ...c }) => {
          void intent_ids; // never expose row ids to restaurants
          const nz = D.noisyCount(PRIVACY, `cluster|${c.category}|${c.window_center}`, c.size, now);
          return nz.suppressed ? c : { ...c, size_display: nz.value };
        });
      if (!mine.length) return ok({ restaurant: r, opportunities: [], note: "No demand cluster ≥ k matches your menu in the next 24h." });
      const hist = this.joinHistory();
      const opportunities = mine
        .map((c) => ({ cluster: c, recommendation: ai.recommend(c, r, hist) }))
        .sort((a, b) => (b.recommendation.best_candidate?.expected_incremental_contribution ?? -1e9) - (a.recommendation.best_candidate?.expected_incremental_contribution ?? -1e9));
      return ok({ restaurant: r, opportunities, join_history_drops: hist.length });
    }

    // ---- admin ----
    if (M === "GET" && p === "/admin/analytics") {
      need("admin");
      return ok(this.adminAnalytics(now));
    }
    if (M === "GET" && p === "/admin/intelligence") {
      need("admin");
      const cl = this.clusters(24, now);
      const clusters = { ...cl, clusters: cl.clusters.map(({ intent_ids, ...c }) => (void intent_ids, c)) };
      const series = S.demandSeries(s, 56, now);
      const forecasts = series.map((sr) => ({ key: sr.key, ...ai.forecastSeries(sr.values, 7, 14) }));
      const skills = forecasts.map((f) => f.skill).filter((x): x is number => x != null);
      const history = Object.fromEntries(series.map((sr) => [sr.key, { days: sr.days.slice(-21), values: sr.values.slice(-21) }]));
      return ok({
        generated_at: iso(now), clusters,
        forecast: { forecasts, history, summary: { series: forecasts.length, mean_skill_vs_seasonal_naive: skills.length ? round(skills.reduce((a, b) => a + b, 0) / skills.length, 3) : null, series_beating_baseline: skills.filter((x) => x > 0).length } },
      });
    }
    if (M === "POST" && p === "/admin/tick") {
      need("admin");
      return ok({ ended: this.tick(now) });
    }
    return bad("not found", 404);
  }

  private join(d: S.DropRow, u: S.User, now: number) {
    const s = this.state;
    if (S.isJoined(s, d.id, u.id)) throw E.alreadyJoined();
    const n = S.activeCount(s, d.id);
    D.canJoin(d, n, u.holdout, now);
    const prev = s.participants.find((x) => x.drop_id === d.id && x.user_id === u.id);
    if (prev) {
      prev.status = "joined";
      prev.joined_at = iso(now);
      prev.left_at = null;
    } else s.participants.push({ drop_id: d.id, user_id: u.id, status: "joined", joined_at: iso(now) });
    const ns = D.afterJoin(d, n + 1);
    if (ns !== d.status) {
      d.status = ns;
      d.unlocked_at = iso(now);
    }
    this.changed();
    this.pub(`drop:${d.id}`, this.view(d, null, now));
  }

  private async demoFill(dropId: string, n: number) {
    const s = this.state;
    const d = S.dropRow(s, dropId);
    if (!d) throw E.notFound();
    n = Math.min(Math.max(n, 1), 50);
    const cands = s.users.filter((x) => x.role === "student" && !x.holdout && !S.isJoined(s, dropId, x.id) && x.id > "s005").sort(() => Math.random() - 0.5).slice(0, n);
    let joined = 0;
    for (const c of cands) {
      try {
        this.join(d, c, Date.now());
        joined++;
        await new Promise((r) => setTimeout(r, 120)); // visible animation in the live counter
      } catch {
        /* capacity / deadline: stop quietly */
      }
    }
    return { status: 200, body: { joined, drop: S.dropOut(s, d), note: "synthetic demo accounts" } };
  }

  private adminAnalytics(now: number) {
    const s = this.state;
    const students = s.users.filter((u) => u.role === "student");
    const since30 = now - 30 * DAY;
    const active = new Set([...s.intents.filter((i) => ms(i.created_at) > since30).map((i) => i.user_id), ...s.orders.filter((o) => ms(o.created_at) > since30).map((o) => o.user_id)]);
    const done = s.orders.filter((o) => o.status === "completed");
    const cd = done.filter((o) => o.channel === "crowddrop"), org = done.filter((o) => o.channel === "organic");
    const unlockedEver = s.drops.filter((d) => d.unlocked_at).length, expired = s.drops.filter((d) => d.status === "expired").length;
    const joins = s.participants.length;
    const k = {
      students: students.length, active_students_30d: active.size, restaurants: s.restaurants.length, drops_total: s.drops.length,
      drops_live: s.drops.filter((d) => d.status === "active" || d.status === "unlocked").length, drops_ever_unlocked: unlockedEver, drops_expired: expired,
      unlock_rate: unlockedEver + expired ? unlockedEver / (unlockedEver + expired) : 0,
      crowddrop_orders: cd.length, crowddrop_gmv: cd.reduce((a, o) => a + o.total, 0), organic_orders: org.length, organic_gmv: org.reduce((a, o) => a + o.total, 0),
      points_issued: s.rewards.reduce((a, r) => a + r.points, 0), price_protection_credits: done.reduce((a, o) => a + o.protection_credit, 0),
      join_to_order_rate: joins ? cd.length / joins : 0, intents_30d: s.intents.filter((i) => ms(i.created_at) > since30).length, joins_total: joins,
      checkout_starts: new Set(s.checkout_events.filter((c) => c.stage === "started").map((c) => c.drop_id + c.user_id)).size,
      synthetic_share_orders: done.length ? done.filter((o) => o.synthetic).length / done.length : 0,
    };
    const from = now - 28 * DAY;
    const per: Record<string, number> = Object.fromEntries(students.map((x) => [x.id, 0]));
    done.forEach((o) => {
      const t = ms(o.created_at);
      if (t >= from && t < now + HOUR && o.user_id in per) per[o.user_id]++;
    });
    const inc = D.incrementality(students.filter((x) => !x.holdout).map((x) => per[x.id]), students.filter((x) => x.holdout).map((x) => per[x.id]));
    const ls = Object.values(s.learnings);
    const funnel = ls.reduce((a, l) => ({ intents: a.intents + l.funnel.reach, joined: a.joined + l.funnel.joined, checkout_started: a.checkout_started + l.funnel.checkout_started, completed: a.completed + l.funnel.completed }), { intents: 0, joined: 0, checkout_started: 0, completed: 0 });
    const learnings = this.learnings("", 15);
    const causes: Record<string, number> = {};
    learnings.forEach((l) => l.diagnosis?.primary_cause && (causes[l.diagnosis.primary_cause] = (causes[l.diagnosis.primary_cause] ?? 0) + 1));
    const aov = cd.length ? k.crowddrop_gmv / cd.length : 0;
    return {
      kpis: k, truth_funnel: funnel, incrementality: inc, learnings, failure_causes: causes,
      incremental_gmv_estimate: {
        value: Math.round(inc.estimated_incremental_orders * aov),
        ci95: [Math.round(inc.ci95_low * inc.treated_n * aov), Math.round(inc.ci95_high * inc.treated_n * aov)],
        method: "incremental orders (vs randomised holdout, last 28 days) × average CrowdDrop order value",
      },
      data_disclaimer: "All figures are computed from synthetic demonstration data, not KIIT or Swiggy records.",
    };
  }
}

