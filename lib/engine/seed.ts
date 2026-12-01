// Deterministic SYNTHETIC KIIT dataset. Everything is fictional and flagged synthetic.
// Plants a known treatment effect so the incrementality estimator can be checked.
import { FreeSlot, inHoldout, priceFor, Tier } from "./domain";
import { DropRow, HistRow, Intent, Order, Participant, Restaurant, State, STATE_VERSION, User, Zone } from "./store";
import { DAY, HOUR, iso, istDay, istMidnight, MIN, Rng } from "./util";

export const SALT = "campus-pulse-demo";
export const HOLDOUT_PCT = 10;
export const POINTS_PER_ORDER = 10;

const zones: Zone[] = [
  { id: "kp_north", name: "KP Hostels North", kind: "hostel", x: 18, y: 20, pickup_point: true },
  { id: "kp_south", name: "KP Hostels South", kind: "hostel", x: 24, y: 38, pickup_point: true },
  { id: "qc_hostels", name: "QC Hostels", kind: "hostel", x: 70, y: 22, pickup_point: true },
  { id: "campus_15", name: "Campus 15 (Academic)", kind: "academic", x: 48, y: 50, pickup_point: false },
  { id: "campus_3", name: "Campus 3 (Academic)", kind: "academic", x: 36, y: 66, pickup_point: false },
  { id: "campus_6", name: "Campus 6 (Academic)", kind: "academic", x: 62, y: 62, pickup_point: false },
  { id: "library", name: "Central Library", kind: "academic", x: 50, y: 34, pickup_point: false },
  { id: "main_gate", name: "Main Gate Pickup", kind: "gate", x: 84, y: 80, pickup_point: true },
  { id: "patia", name: "Patia (off-campus)", kind: "offcampus", x: 90, y: 52, pickup_point: false },
];

const R = (id: string, name: string, categories: string[], veg_only: boolean, capacity_per_slot: number, food_cost_ratio: number, avg_price: number): Restaurant =>
  ({ id, name, campus_id: "kiit", categories, veg_only, capacity_per_slot, food_cost_ratio, avg_price });
const rests: Restaurant[] = [
  R("r01", "Spice Route Biryani", ["biryani", "rolls"], false, 40, 0.42, 180),
  R("r02", "Odia Thali House", ["thali", "healthy"], true, 35, 0.4, 140),
  R("r03", "Campus Burger Co.", ["fast_food", "snacks"], false, 45, 0.38, 160),
  R("r04", "Roll Republic", ["rolls", "snacks"], false, 30, 0.4, 120),
  R("r05", "Green Bowl", ["healthy"], true, 20, 0.45, 190),
  R("r06", "Wok Express", ["chinese"], false, 35, 0.37, 150),
  R("r07", "Sweet Tooth", ["desserts"], true, 25, 0.35, 110),
  R("r08", "Chai & Chaat Corner", ["snacks"], true, 40, 0.33, 80),
  R("r09", "Night Owl Kitchen", ["fast_food", "biryani", "chinese"], false, 30, 0.41, 170),
  R("r10", "Dakshin Dosa", ["thali", "snacks"], true, 35, 0.36, 110),
];

export const CATEGORIES = ["biryani", "thali", "fast_food", "snacks", "healthy", "desserts", "chinese", "rolls"];
const catWeights: Record<string, number> = { biryani: 0.18, thali: 0.14, fast_food: 0.17, snacks: 0.15, healthy: 0.07, desserts: 0.07, chinese: 0.13, rolls: 0.09 };
const items: Record<string, string> = { biryani: "Chicken Dum Biryani", thali: "Veg Odia Thali", fast_food: "Burger + Fries Combo", snacks: "Samosa Chaat Box", healthy: "Paneer Protein Bowl", desserts: "Rasgulla Cup (4 pcs)", chinese: "Hakka Noodles + Manchurian", rolls: "Egg Chicken Roll" };
const vegItems: Record<string, string> = { biryani: "Veg Biryani", rolls: "Paneer Roll", fast_food: "Veg Burger Combo", chinese: "Veg Hakka Noodles" };
const titleCat: Record<string, string> = { biryani: "Biryani", thali: "Thali", fast_food: "Fast Food", snacks: "Snacks", healthy: "Healthy", desserts: "Dessert", chinese: "Chinese", rolls: "Roll" };

type Stu = { id: string; zone: string; diet: string; seg: string; budget: number; holdout: boolean };

export function seed(now = Date.now()): State {
  const rng = new Rng(42);
  const pickW = (w: Record<string, number>) => {
    const r = rng.float();
    let acc = 0;
    for (const k of CATEGORIES) {
      acc += w[k] ?? 0;
      if (r <= acc) return k;
    }
    return CATEGORIES.at(-1)!;
  };
  const today = istMidnight(now);
  const at = (dayOffset: number, h: number, m: number) => today + dayOffset * DAY + (h * 60 + m) * MIN;

  const s: State = {
    version: STATE_VERSION, seeded_at: iso(now), campus: { id: "kiit", name: "KIIT University (synthetic demo)", city: "Bhubaneswar" },
    zones, restaurants: rests, users: [], prefs: {}, intents: [], drops: [], participants: [], orders: [], checkout_events: [], rewards: [], history: [], learnings: {},
    seq: { intent: 0, order: 0 },
  };
  for (const r of rests) s.users.push({ id: `u_${r.id}`, name: `${r.name} (manager)`, role: "restaurant", campus_id: "kiit", restaurant_id: r.id, holdout: false });
  s.users.push({ id: "admin", name: "Swiggy Pulse Analyst", role: "admin", campus_id: "kiit", holdout: false });

  // ---- students ----
  const hostel = ["kp_north", "kp_south", "qc_hostels"], acad = ["campus_15", "campus_3", "campus_6", "library"];
  const students: Stu[] = [];
  for (let i = 1; i <= 200; i++) {
    const id = `s${String(i).padStart(3, "0")}`;
    const r1 = rng.float();
    const [seg, zone] = r1 < 0.55 ? ["hostel", rng.pick(hostel)] : r1 < 0.85 ? ["day_scholar", rng.pick(acad)] : ["off_campus", rng.pick(["patia", "main_gate"])];
    const r2 = rng.float();
    const diet = r2 < 0.45 ? "veg" : r2 < 0.55 ? "egg" : r2 < 0.9 ? "nonveg" : "any";
    const budget = Math.round(Math.exp(rng.normal() * 0.3 + Math.log(150)) / 10) * 10;
    const st: Stu = { id, zone, diet, seg, budget, holdout: inHoldout(id, SALT, HOLDOUT_PCT) };
    students.push(st);
    s.users.push({ id, name: `Student ${String(i).padStart(3, "0")}`, role: "student", campus_id: "kiit", zone_id: zone, segment: seg, holdout: st.holdout });
    const slots: FreeSlot[] = [];
    for (let dow = 1; dow <= 6; dow++) {
      const start = rng.pick(["12:00", "12:30", "13:00", "13:30"]);
      const end = ({ "12:00": "13:30", "12:30": "14:00", "13:00": "14:30", "13:30": "15:00" } as Record<string, string>)[start];
      slots.push({ dow, start, end }, { dow, start: "19:30", end: "22:30" });
    }
    slots.push({ dow: 0, start: "11:30", end: "15:00" }, { dow: 0, start: "19:00", end: "22:30" });
    s.prefs[id] = { budget, diet, free_slots: slots };
  }
  const treated = students.filter((x) => !x.holdout);

  const addIntent = (st: Stu, cat: string, t: number, budget: number) => {
    let diet = st.diet;
    if ((cat === "desserts" || cat === "healthy" || cat === "thali") && diet !== "veg") diet = "any";
    const intent: Intent = { id: ++s.seq.intent, user_id: st.id, campus_id: "kiit", category: cat, budget, diet, preferred_at: iso(t), zone_id: st.zone, created_at: iso(t - (30 + rng.int(120)) * MIN), synthetic: true };
    s.intents.push(intent);
  };
  const jb = (b: number) => Math.max(60, b + rng.int(41) - 20);
  const addOrder = (o: Omit<Order, "id">) => s.orders.push({ id: ++s.seq.order, ...o });

  // ---- 30 historical drops (ended on first tick -> Empty Plate learnings) ----
  const meals: [number, number, string][] = [[13, 0, "Lunch"], [13, 30, "Lunch"], [17, 30, "Snack"], [20, 30, "Dinner"], [21, 0, "Dinner"]];
  for (let i = 0; i < 30; i++) {
    const r = rests[i % rests.length];
    const cat = rng.pick(r.categories);
    const day = 1 + rng.int(14);
    const [h, m, mealName] = rng.pick(meals);
    const perf = rng.float();
    const serve = at(-day, h, m);
    const joinDL = serve - 40 * MIN, coDL = serve - 10 * MIN;
    let diet = "nonveg", item = items[cat];
    if (r.veg_only) {
      diet = "veg";
      item = vegItems[cat] ?? item;
    } else if (["thali", "healthy", "desserts", "snacks"].includes(cat)) diet = "veg";
    const base = r.avg_price;
    const disc = rng.pick([0.08, 0.12, 0.16, 0.2]);
    const m1 = rng.pick([6, 8, 10, 12, 15]);
    let tiers: Tier[] = [{ min: m1, price: Math.floor(base * (1 - disc)) }, { min: m1 * 2, price: Math.floor(base * (1 - disc - 0.07)) }];
    if (tiers[1].min > r.capacity_per_slot) tiers = tiers.slice(0, 1);
    const reachN = 22 + rng.int(18);
    const pool = rng.perm(treated.length).slice(0, reachN);
    const reachers: Stu[] = [];
    for (const idx of pool) {
      const st = treated[idx];
      if (diet === "nonveg" && st.diet === "veg") continue;
      reachers.push(st);
      addIntent(st, cat, serve + (rng.int(61) - 30) * MIN, jb(st.budget));
    }
    for (const st of students) if (st.holdout && rng.float() < 0.05) addIntent(st, cat, serve + (rng.int(61) - 30) * MIN, jb(st.budget));
    const pj = 1 / (1 + Math.exp(-(-0.5 + 7 * (disc + 0.035) + 1.6 * (perf - 0.5))));
    const joiners = reachers.filter((st) => rng.float() < (tiers[0].price > st.budget * 1.1 ? pj * 0.5 : pj));
    const id = `drop_hist_${String(i + 1).padStart(2, "0")}`;
    const unlocked = joiners.length >= tiers[0].min;
    const pickup = reachers[0] && hostel.includes(reachers[0].zone) ? reachers[0].zone : "kp_north";
    s.drops.push({
      id, restaurant_id: r.id, campus_id: "kiit", title: `${mealName} ${titleCat[cat]} Drop`, item_name: item, category: cat, diet, base_price: base, tiers,
      capacity: r.capacity_per_slot, pickup_zone_id: pickup, join_deadline: iso(joinDL), checkout_deadline: iso(coDL), status: unlocked ? "unlocked" : "active",
      created_at: iso(joinDL - 3 * HOUR), unlocked_at: unlocked ? iso(joinDL - (5 + rng.int(15)) * MIN) : null, synthetic: true,
    });
    joiners.forEach((st, j) => s.participants.push({ drop_id: id, user_id: st.id, status: "joined", joined_at: iso(joinDL - (150 - j * 3) * MIN) }));
    if (!unlocked) continue;
    joiners.forEach((st, j) => {
      if (rng.float() > 0.95) return;
      const t = joinDL + rng.int(25) * MIN;
      s.checkout_events.push({ drop_id: id, user_id: st.id, stage: "started", created_at: iso(t) });
      if (rng.float() > 0.9) return;
      const paid = priceFor(base, tiers, Math.max(j + 1, tiers[0].min)); // early payers paid a higher rung
      addOrder({ user_id: st.id, restaurant_id: r.id, drop_id: id, channel: "crowddrop", unit_price: paid, total: paid, status: "completed", simulated: true, protection_credit: 0, created_at: iso(t + 2 * MIN), synthetic: true });
      s.checkout_events.push({ drop_id: id, user_id: st.id, stage: "completed", created_at: iso(t + 2 * MIN) });
      s.rewards.push({ user_id: st.id, points: POINTS_PER_ORDER, activity_type: "crowddrop_order", ref: id, created_at: iso(t) });
    });
  }

  // ---- 10 live drops (deadlines relative to seed time) ----
  const live: [number, string, string, number, Tier[], number, number, string, string][] = [
    [0, "biryani", "Campus Biryani Drop", 180, [{ min: 25, price: 149 }, { min: 35, price: 139 }], 18, 150, "kp_north", "nonveg"],
    [1, "thali", "Veg Thali Lunch Drop", 140, [{ min: 10, price: 119 }, { min: 20, price: 109 }], 7, 180, "qc_hostels", "veg"],
    [2, "fast_food", "Burger Combo Night Drop", 160, [{ min: 12, price: 139 }, { min: 24, price: 129 }], 14, 200, "kp_south", "nonveg"],
    [5, "chinese", "Noodle Night Drop", 150, [{ min: 8, price: 129 }, { min: 16, price: 119 }], 3, 120, "main_gate", "nonveg"],
    [7, "snacks", "Evening Chaat Drop", 80, [{ min: 10, price: 69 }, { min: 20, price: 62 }], 9, 240, "library", "veg"],
    [3, "rolls", "Roll Rush Drop", 120, [{ min: 6, price: 105 }], 2, 90, "kp_north", "nonveg"],
    [6, "desserts", "Rasgulla Study Break", 110, [{ min: 8, price: 95 }, { min: 15, price: 88 }], 11, 160, "qc_hostels", "veg"],
    [9, "thali", "Dosa Breakfast Drop", 110, [{ min: 10, price: 95 }], 4, 210, "kp_south", "veg"],
    [4, "healthy", "Protein Bowl Drop", 190, [{ min: 6, price: 169 }, { min: 12, price: 159 }], 6, 150, "campus_15", "veg"],
    [8, "biryani", "Late Night Biryani", 170, [{ min: 10, price: 145 }, { min: 20, price: 135 }], 5, 300, "kp_south", "nonveg"],
  ];
  live.forEach(([ri, cat, title, base, tiers, joined, joinMin, pickup, diet], i) => {
    const r = rests[ri];
    const id = `drop_live_${String(i + 1).padStart(2, "0")}`;
    const joinDL = now + joinMin * MIN;
    const unlocked = joined >= tiers[0].min;
    let item = diet === "veg" ? vegItems[cat] ?? items[cat] : items[cat];
    if (r.id === "r10") item = "Masala Dosa + Filter Coffee";
    s.drops.push({ id, restaurant_id: r.id, campus_id: "kiit", title, item_name: item, category: cat, diet, base_price: base, tiers, capacity: r.capacity_per_slot,
      pickup_zone_id: pickup, join_deadline: iso(joinDL), checkout_deadline: iso(joinDL + 45 * MIN), status: unlocked ? "unlocked" : "active",
      created_at: iso(now - HOUR), unlocked_at: unlocked ? iso(now - 10 * MIN) : null, synthetic: true });
    let n = 0;
    for (const idx of rng.perm(treated.length)) {
      if (n >= joined) break;
      const st = treated[idx];
      if (st.id <= "s005" || (diet === "nonveg" && st.diet === "veg")) continue; // keep login personas free to join
      s.participants.push({ drop_id: id, user_id: st.id, status: "joined", joined_at: iso(now - (60 - n) * MIN) });
      n++;
    }
  });

  // ---- upcoming cravings clustered around the next meal peaks ----
  const next = (h: number, m: number) => {
    let t = at(0, h, m);
    if (t < now + 20 * MIN) t += DAY;
    return t;
  };
  const peaks: [number, Record<string, number>, number][] = [
    [next(13, 0), { biryani: 0.35, thali: 0.3, fast_food: 0.1, snacks: 0.05, healthy: 0.1, desserts: 0.02, chinese: 0.05, rolls: 0.03 }, 90],
    [next(17, 30), { biryani: 0.02, thali: 0.03, fast_food: 0.15, snacks: 0.45, healthy: 0.05, desserts: 0.15, chinese: 0.05, rolls: 0.1 }, 40],
    [next(20, 30), { biryani: 0.25, thali: 0.1, fast_food: 0.25, snacks: 0.05, healthy: 0.03, desserts: 0.05, chinese: 0.2, rolls: 0.07 }, 70],
  ];
  for (const [t0, w, n] of peaks)
    for (let k = 0; k < n; k++) {
      const st = rng.pick(students);
      let cat = pickW(w);
      if (cat === "biryani" && st.diet === "veg" && rng.float() < 0.7) cat = "thali";
      addIntent(st, cat, t0 + Math.round(rng.normal() * 20) * MIN, jb(st.budget));
    }
  while (s.intents.length < 1000) {
    const st = rng.pick(students);
    addIntent(st, pickW(catWeights), now - (1 + rng.int(14)) * DAY + (rng.int(600) - 300) * MIN, jb(st.budget));
  }

  // ---- organic orders (planted effect: holdout λ=3.2, treated λ=2.9 + CrowdDrop orders) ----
  for (const st of students) {
    for (let k = rng.poisson(st.holdout ? 3.2 : 2.9); k > 0; k--) {
      const r = rng.pick(rests);
      const price = Math.floor(r.avg_price * (0.8 + rng.float() * 0.6));
      addOrder({ user_id: st.id, restaurant_id: r.id, drop_id: null, channel: "organic", unit_price: price, total: price, status: "completed", simulated: true, protection_credit: 0, created_at: iso(now - rng.int(27) * DAY - rng.int(600) * MIN), synthetic: true });
    }
  }

  // ---- 8 weeks of daily demand history ----
  const base: Record<string, Record<string, number>> = {
    breakfast: { thali: 6, snacks: 5, healthy: 2 },
    lunch: { biryani: 22, thali: 18, fast_food: 9, chinese: 7, healthy: 5, rolls: 6 },
    snacks: { snacks: 16, desserts: 7, fast_food: 8, rolls: 6 },
    dinner: { biryani: 20, fast_food: 18, chinese: 15, thali: 9, rolls: 7, desserts: 5 },
    late_night: { fast_food: 9, biryani: 6, desserts: 3 },
  };
  const weekday = [1.25, 0.95, 0.9, 0.95, 1.0, 1.15, 1.3];
  const hist: HistRow[] = [];
  for (let d = 56; d >= 1; d--) {
    const t = today - d * DAY + 12 * HOUR;
    const dow = new Date(t + 330 * MIN).getUTCDay();
    const exam = d >= 22 && d <= 28;
    for (const [meal, cats] of Object.entries(base))
      for (const [cat, mu] of Object.entries(cats)) {
        let f = weekday[dow];
        if (exam && (meal === "dinner" || meal === "late_night")) f *= 0.7;
        if (meal === "lunch" && dow === 0) f *= 1.2;
        const n = rng.poisson(mu * f * (1 + 0.004 * (56 - d)));
        let o = 0;
        for (let i = 0; i < n; i++) if (rng.float() < 0.62) o++;
        hist.push({ day: istDay(t), meal, category: cat, intents: n, orders: o });
      }
  }
  s.history = hist;
  return s;
}

export type { DropRow, Participant, User };
