"use client";

import { useCallback, useEffect, useState } from "react";
import { Bar as RBar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, inr, label, pct } from "@/lib/api";
import { Bucket, Cluster, Tier, Zone } from "@/lib/types";
import { Nav, useRole } from "@/components/Nav";
import { Badge, Bar, Button, Card, Field, inputCls, Note, Stat, Tabs } from "@/components/ui";
import { Learnings } from "@/components/Learnings";

type Tab = "bids" | "drops" | "demand" | "learn";

export default function RestaurantPage() {
  const p = useRole("restaurant");
  const [tab, setTab] = useState<Tab>("bids");
  const [a, setA] = useState<any>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const load = useCallback(() => api("/restaurant/analytics").then(setA), []);
  useEffect(() => {
    if (!p) return;
    load();
    api("/campus").then((c) => setZones(c.zones));
  }, [p, load]);
  if (!p) return null;

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-7xl px-5 py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Restaurant Pulse</h1>
            <p className="text-sm text-muted">{a?.restaurant?.name ?? "…"} · bid on campus demand before it becomes an order.</p>
          </div>
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "bids", label: "Pulse Bids" },
              { id: "drops", label: "My drops" },
              { id: "demand", label: "Demand" },
              { id: "learn", label: "Empty Plate" },
            ]}
          />
        </div>

        {a && (
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-6">
            <Stat label="Drops run" value={a.stats.drops} />
            <Stat label="Participants" value={a.stats.participants} />
            <Stat label="Completed orders" value={a.stats.completed_orders} tone="signal" />
            <Stat label="Join → order" value={pct(a.stats.participant_to_order)} hint="participation ≠ purchase" />
            <Stat label="CrowdDrop GMV" value={inr(a.stats.gmv)} />
            <Stat label="Repeat customers" value={pct(a.stats.repeat_rate)} hint={`${a.stats.repeat_customers} of ${a.stats.unique_customers}`} />
          </div>
        )}

        <div className="mt-6">
          {tab === "bids" && a && <Bids restaurant={a.restaurant} zones={zones} onLaunched={() => { load(); setTab("drops"); }} />}
          {tab === "drops" && a && <MyDrops a={a} zones={zones} onChange={load} />}
          {tab === "demand" && a && <Demand a={a} />}
          {tab === "learn" && a && <Learnings items={a.learnings} />}
        </div>
      </main>
    </>
  );
}

function Bids({ restaurant, zones, onLaunched }: { restaurant: any; zones: Zone[]; onLaunched: () => void }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    api("/restaurant/opportunities").then(setData).catch((e) => setErr(e.message));
  }, []);

  const launch = async (c: Cluster, rec: any) => {
    const best = rec.recommended ?? rec.best_candidate;
    setBusy(c.cluster_id);
    try {
      const pod = zones.find((z) => z.id === c.top_zone && z.pickup_point)?.id ?? zones.find((z) => z.pickup_point)?.id;
      await api("/drops", {
        method: "POST",
        json: {
          title: `${c.window_center} ${label(c.category)} Drop`,
          item_name: `${c.diet === "veg" ? "Veg " : ""}${label(c.category)} special · ${restaurant.name}`,
          category: c.category,
          diet: c.diet === "any" ? (restaurant.veg_only ? "veg" : "nonveg") : c.diet,
          base_price: rec.base_price,
          tiers: best.tiers,
          capacity: Math.min(restaurant.capacity_per_slot, Math.max(best.tiers[best.tiers.length - 1].min, Math.ceil(c.size * 1.5))),
          pickup_zone_id: pod,
          join_minutes: 60,
          checkout_minutes: 100,
          publish: true,
          source_cluster: { cluster_id: c.cluster_id, explanation: c.explanation, size: c.size_display ?? null },
        },
      });
      onLaunched();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(null);
    }
  };

  if (err) return <Note tone="rose">{err}</Note>;
  if (!data) return <p className="text-muted">Clustering campus cravings and pricing ladders…</p>;
  return (
    <div className="space-y-4">
      <Note>
        Clusters come from DBSCAN over anonymised cravings (min {">"}= k students). Each ladder is chosen to maximise <b>incremental</b> contribution:
        expected orders × [(1 − c)·margin − c·discount], where c is the share of orders that would have happened anyway. Join model:{" "}
        {data.opportunities?.[0]?.recommendation?.model_source === "fitted" ? `fitted on ${data.join_history_drops} past drops` : "prior assumptions"}.
      </Note>
      {data.opportunities.length === 0 && <p className="text-muted">{data.note}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {data.opportunities.map(({ cluster: c, recommendation: r }: { cluster: Cluster; recommendation: any }) => {
          const best = r.recommended ?? r.best_candidate;
          return (
            <Card
              key={c.cluster_id}
              title={<span>{label(c.category)} around <span className="num">{c.window_center}</span></span>}
              sub={c.explanation}
              right={r.worth_running ? <Badge tone="mint">worth running</Badge> : <Badge tone="rose">not profitable</Badge>}
            >
              <div className="grid grid-cols-3 gap-2 text-center">
                <Stat label="students" value={c.size_display ?? "≥5"} hint="noised" />
                <Stat label="P(unlock)" value={pct(best.p_unlock)} />
                <Stat label="exp. orders" value={best.expected_orders} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted">Ladder:</span>
                <span className="num text-sm">solo ₹{r.base_price}</span>
                {best.tiers.map((t: Tier, i: number) => (
                  <span key={i} className="num rounded-md border border-signal/40 bg-signal/10 px-2 py-0.5 text-sm text-signal">
                    {t.min}+ → ₹{t.price}
                  </span>
                ))}
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                <dt className="text-muted">Incremental contribution</dt><dd className="num text-right">{inr(best.expected_incremental_contribution)}</dd>
                <dt className="text-muted">Incentive cost</dt><dd className="num text-right">{inr(best.expected_incentive_cost)}</dd>
                <dt className="text-muted">Pod delivery / order</dt><dd className="num text-right">₹{best.pod_cost_per_order}</dd>
                <dt className="text-muted">Ladders evaluated</dt><dd className="num text-right">{r.evaluated}</dd>
              </dl>
              <p className="mt-3 text-xs text-muted">{r.reason}</p>
              <div className="mt-4">
                <Button onClick={() => launch(c, r)} disabled={!r.worth_running || busy === c.cluster_id}>
                  {busy === c.cluster_id ? "Launching…" : "Launch this drop"}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function MyDrops({ a, zones, onChange }: { a: any; zones: Zone[]; onChange: () => void }) {
  const [form, setForm] = useState({ title: "", item_name: "", category: a.restaurant.categories[0], diet: a.restaurant.veg_only ? "veg" : "nonveg", base_price: a.restaurant.avg_price, t1min: 8, t1: Math.round(a.restaurant.avg_price * 0.88), t2min: 16, t2: Math.round(a.restaurant.avg_price * 0.8), capacity: a.restaurant.capacity_per_slot, pickup_zone_id: zones.find((z) => z.pickup_point)?.id ?? "kp_north", join_minutes: 45 });
  const [msg, setMsg] = useState<{ tone: "rose" | "mint"; text: string } | null>(null);
  const create = async () => {
    setMsg(null);
    try {
      await api("/drops", {
        method: "POST",
        json: {
          title: form.title, item_name: form.item_name, category: form.category, diet: form.diet, base_price: Number(form.base_price),
          tiers: [{ min: Number(form.t1min), price: Number(form.t1) }, { min: Number(form.t2min), price: Number(form.t2) }],
          capacity: Number(form.capacity), pickup_zone_id: form.pickup_zone_id, join_minutes: Number(form.join_minutes), publish: true,
        },
      });
      setMsg({ tone: "mint", text: "Drop published." });
      onChange();
    } catch (e: any) {
      setMsg({ tone: "rose", text: e.message });
    }
  };
  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <Card title="Drops: participation vs completed orders" sub="Reported separately. Joining is not buying.">
        <table className="w-full text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wider text-muted">
            <tr><th className="pb-2">Drop</th><th>Status</th><th className="w-40">Reach → join → order</th><th className="text-right">Price</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {a.drops?.map(({ drop: d, funnel: f, current_price }: any) => (
              <tr key={d.id}>
                <td className="py-2.5">
                  <div className="font-medium">{d.title}</div>
                  <div className="text-xs text-muted">{new Date(d.join_deadline).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</div>
                </td>
                <td><Badge tone={d.status === "closed" ? "mint" : d.status === "expired" ? "rose" : d.status === "unlocked" ? "mint" : "signal"}>{d.status}</Badge></td>
                <td className="pr-4">
                  <div className="space-y-1">
                    <Bar value={f.joined} max={Math.max(f.reach, 1)} tone="sky" />
                    <Bar value={f.completed} max={Math.max(f.reach, 1)} tone="mint" />
                  </div>
                  <div className="num mt-1 text-[11px] text-muted">{f.reach} → {f.joined} → {f.completed}</div>
                </td>
                <td className="num text-right">{inr(current_price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Create a drop manually">
        <div className="space-y-3">
          <Field label="Title"><input className={inputCls} value={form.title} onChange={set("title")} placeholder="Friday Lunch Drop" /></Field>
          <Field label="Item"><input className={inputCls} value={form.item_name} onChange={set("item_name")} placeholder="Chicken Dum Biryani" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <select className={inputCls} value={form.category} onChange={set("category")}>{a.restaurant.categories.map((c: string) => <option key={c}>{c}</option>)}</select>
            </Field>
            <Field label="Diet">
              <select className={inputCls} value={form.diet} onChange={set("diet")}>{(a.restaurant.veg_only ? ["veg"] : ["veg", "egg", "nonveg"]).map((d) => <option key={d}>{d}</option>)}</select>
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Solo ₹"><input className={`${inputCls} num`} type="number" value={form.base_price} onChange={set("base_price")} /></Field>
            <Field label="Capacity"><input className={`${inputCls} num`} type="number" value={form.capacity} onChange={set("capacity")} /></Field>
            <Field label="Join (min)"><input className={`${inputCls} num`} type="number" value={form.join_minutes} onChange={set("join_minutes")} /></Field>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <Field label="Tier 1 at"><input className={`${inputCls} num`} type="number" value={form.t1min} onChange={set("t1min")} /></Field>
            <Field label="₹"><input className={`${inputCls} num`} type="number" value={form.t1} onChange={set("t1")} /></Field>
            <Field label="Tier 2 at"><input className={`${inputCls} num`} type="number" value={form.t2min} onChange={set("t2min")} /></Field>
            <Field label="₹"><input className={`${inputCls} num`} type="number" value={form.t2} onChange={set("t2")} /></Field>
          </div>
          <Field label="Pickup pod">
            <select className={inputCls} value={form.pickup_zone_id} onChange={set("pickup_zone_id")}>{zones.filter((z) => z.pickup_point).map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select>
          </Field>
          <Button onClick={create} className="w-full">Publish drop</Button>
          {msg && <Note tone={msg.tone}>{msg.text}</Note>}
          <p className="text-[11px] text-muted">
            Guardrails: tiers must be monotone, capacity ≤ your declared {a.restaurant.capacity_per_slot}/slot, and the lowest price ≥ food-cost floor
            (₹{Math.ceil(a.restaurant.food_cost_ratio * form.base_price)}).
          </p>
        </div>
      </Card>
    </div>
  );
}

function Demand({ a }: { a: any }) {
  const chart = (rows: Bucket[]) => rows?.map((b) => ({ k: label(b.key), v: b.count ?? 0, s: b.suppressed })) ?? [];
  return (
    <div className="space-y-4">
      <Note>{a.privacy_note}</Note>
      <div className="grid gap-4 lg:grid-cols-3">
        {(["category", "hour", "budget"] as const).map((dim) => (
          <Card key={dim} title={`Upcoming demand by ${dim}`} sub="next 12h">
            <div className="h-52">
              <ResponsiveContainer>
                <BarChart data={chart(a.demand_next_12h[dim])} layout="vertical" margin={{ left: 10 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="k" tick={{ fill: "#8a909b", fontSize: 11 }} axisLine={false} tickLine={false} width={72} />
                  <Tooltip cursor={{ fill: "#ffffff08" }} contentStyle={{ background: "#14161b", border: "1px solid #262a32", borderRadius: 8 }} />
                  <RBar dataKey="v" radius={[0, 4, 4, 0]}>
                    {chart(a.demand_next_12h[dim]).map((d, i) => <Cell key={i} fill={d.s ? "#262a32" : "#ff6a2b"} />)}
                  </RBar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
