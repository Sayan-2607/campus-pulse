"use client";

import { useEffect, useMemo, useState } from "react";
import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, inr, label, pct } from "@/lib/api";
import { Cluster, Zone } from "@/lib/types";
import { Nav, useRole } from "@/components/Nav";
import { CampusMap } from "@/components/CampusMap";
import { Learnings } from "@/components/Learnings";
import { Badge, Bar, Button, Card, Note, Stat, Tabs } from "@/components/ui";

type Tab = "overview" | "forecast" | "clusters" | "learn" | "integration";

export default function AdminPage() {
  const p = useRole("admin");
  const [tab, setTab] = useState<Tab>("overview");
  const [an, setAn] = useState<any>(null);
  const [intel, setIntel] = useState<any>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [mcp, setMcp] = useState<any>(null);
  useEffect(() => {
    if (!p) return;
    api("/admin/analytics").then(setAn);
    api("/admin/intelligence").then(setIntel);
    api("/campus").then((c) => setZones(c.zones));
    api("/integration/status").then(setMcp);
  }, [p]);
  if (!p) return null;

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-7xl px-5 py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Swiggy Pulse Intelligence</h1>
            <p className="text-sm text-muted">Campus demand, forecasts and whether CrowdDrops create orders that would not otherwise exist.</p>
          </div>
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "overview", label: "Truth funnel" },
              { id: "forecast", label: "Forecast" },
              { id: "clusters", label: "Demand clusters" },
              { id: "learn", label: "Empty Plate" },
              { id: "integration", label: "Swiggy MCP" },
            ]}
          />
        </div>
        {an && <p className="mt-3 text-xs text-amber">{an.data_disclaimer}</p>}
        <div className="mt-5">
          {tab === "overview" && an && <Overview an={an} />}
          {tab === "forecast" && <Forecast intel={intel} />}
          {tab === "clusters" && <Clusters intel={intel} zones={zones} />}
          {tab === "learn" && an && <LearnTab an={an} />}
          {tab === "integration" && <Integration mcp={mcp} />}
        </div>
      </main>
    </>
  );
}

function Overview({ an }: { an: any }) {
  const k = an.kpis, f = an.truth_funnel, inc = an.incrementality;
  const steps = [
    { k: "Compatible cravings (reach)", v: f.intents, tone: "sky" as const },
    { k: "Joined a drop", v: f.joined, tone: "signal" as const },
    { k: "Opened checkout", v: f.checkout_started, tone: "amber" as const },
    { k: "Completed order", v: f.completed, tone: "mint" as const },
  ];
  // CI visual scale
  const lo = Math.min(0, inc.ci95_low), hi = Math.max(inc.ci95_high, 0.1);
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Stat label="Students" value={k.students} hint={`${k.active_students_30d} active 30d`} />
        <Stat label="Live drops" value={k.drops_live} tone="signal" />
        <Stat label="Unlock rate" value={pct(k.unlock_rate)} hint={`${k.drops_ever_unlocked} unlocked / ${k.drops_expired} expired`} />
        <Stat label="Join → order" value={pct(k.join_to_order_rate)} />
        <Stat label="CrowdDrop orders" value={k.crowddrop_orders} />
        <Stat label="CrowdDrop GMV" value={inr(k.crowddrop_gmv)} />
        <Stat label="Price protection" value={inr(k.price_protection_credits)} tone="mint" hint="credited as points" />
        <Stat label="Points issued" value={k.points_issued} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Truth funnel" sub="Over ended drops only. Interest, participation and purchase are never conflated.">
          <div className="space-y-4">
            {steps.map((s, i) => (
              <div key={s.k}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{s.k}</span>
                  <span className="num">
                    {s.v} {i > 0 && <span className="text-muted">({pct(steps[i - 1].v ? s.v / steps[i - 1].v : 0)} of prev.)</span>}
                  </span>
                </div>
                <Bar value={s.v} max={steps[0].v} tone={s.tone} />
              </div>
            ))}
          </div>
        </Card>
        <Card title="Incrementality vs randomised holdout" sub="Orders per student over the last 28 days, all channels. Holdout students never see drops.">
          <div className="grid grid-cols-3 gap-3">
            <Stat label={`Treated (n=${inc.treated_n})`} value={inc.treated_mean_orders.toFixed(2)} />
            <Stat label={`Holdout (n=${inc.holdout_n})`} value={inc.holdout_mean_orders.toFixed(2)} />
            <Stat label="Lift / student" value={(inc.lift_orders_per_student >= 0 ? "+" : "") + inc.lift_orders_per_student.toFixed(2)} tone={inc.significant_at_95 ? "mint" : "amber"} hint={`${inc.lift_pct.toFixed(0)}%`} />
          </div>
          <div className="mt-6">
            <div className="relative h-10">
              <div className="absolute top-1/2 h-px w-full bg-line" />
              <div className="absolute top-1/2 h-4 -translate-y-1/2 border-l border-dashed border-muted" style={{ left: x(0) }} />
              <div className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-mint/40" style={{ left: x(inc.ci95_low), width: `calc(${x(inc.ci95_high)} - ${x(inc.ci95_low)})` }} />
              <div className="absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded bg-mint" style={{ left: x(inc.lift_orders_per_student) }} />
            </div>
            <div className="num flex justify-between text-[11px] text-muted">
              <span>95% CI [{inc.ci95_low.toFixed(2)}, {inc.ci95_high.toFixed(2)}]</span>
              <span>{inc.significant_at_95 ? "excludes 0" : "includes 0: not significant"}</span>
            </div>
          </div>
          <div className="mt-4 rounded-xl border border-line bg-panel2 p-3 text-sm">
            Estimated incremental GMV: <span className="num font-semibold text-mint">{inr(an.incremental_gmv_estimate.value)}</span>{" "}
            <span className="num text-muted">(95% CI {inr(an.incremental_gmv_estimate.ci95[0])}–{inr(an.incremental_gmv_estimate.ci95[1])})</span>
            <p className="mt-1 text-xs text-muted">{an.incremental_gmv_estimate.method}. {inc.note}</p>
            {inc.holdout_n < 30 && <p className="mt-1 text-xs text-amber">Holdout n={inc.holdout_n} is small: the interval is wide. A real pilot needs a pre-registered holdout size.</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}

function Forecast({ intel }: { intel: any }) {
  const fc = intel?.forecast;
  const keys: string[] = fc ? fc.forecasts.map((f: any) => f.key) : [];
  const [key, setKey] = useState<string>("");
  useEffect(() => {
    if (keys.length && !key) setKey(keys.includes("lunch|biryani") ? "lunch|biryani" : keys[0]);
  }, [keys, key]);
  const sel = fc?.forecasts.find((f: any) => f.key === key);
  const data = useMemo(() => {
    if (!sel) return [];
    const h = fc.history[key];
    const rows: any[] = h.days.map((d: string, i: number) => ({ d: d.slice(5), actual: h.values[i] }));
    const last = new Date(h.days[h.days.length - 1]);
    sel.forecast.forEach((v: number, i: number) => {
      const dt = new Date(last.getTime() + (i + 1) * 86400000);
      rows.push({ d: dt.toISOString().slice(5, 10), fc: v, band: [Math.max(0, v - sel.interval_halfwidth), v + sel.interval_halfwidth] });
    });
    return rows;
  }, [sel, fc, key]);
  if (!intel) return <p className="text-muted">Running forecasts…</p>;
  if (!fc) return <Note tone="rose">{intel.forecast_error}</Note>;
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
      <Card
        title="7-day demand forecast"
        sub="Daily craving signals. Shaded = approx. 80% interval from backtest error."
        right={
          <select className="rounded-lg border border-line bg-ink px-2 py-1 text-sm" value={key} onChange={(e) => setKey(e.target.value)}>
            {keys.map((k) => <option key={k} value={k}>{k.replace("|", " · ").replace(/_/g, " ")}</option>)}
          </select>
        }
      >
        <div className="h-72">
          <ResponsiveContainer>
            <ComposedChart data={data}>
              <XAxis dataKey="d" tick={{ fill: "#8a909b", fontSize: 11 }} axisLine={false} tickLine={false} interval={2} />
              <YAxis tick={{ fill: "#8a909b", fontSize: 11 }} axisLine={false} tickLine={false} width={30} />
              <Tooltip contentStyle={{ background: "#14161b", border: "1px solid #262a32", borderRadius: 8 }} />
              <Area dataKey="band" stroke="none" fill="#ff6a2b" fillOpacity={0.15} />
              <Line dataKey="actual" stroke="#5cc8ff" strokeWidth={2} dot={false} />
              <Line dataKey="fc" stroke="#ff6a2b" strokeWidth={2} strokeDasharray="5 4" dot={{ r: 2 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {sel && (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <Badge tone="signal">selected: {label(sel.model)}</Badge>
            <Badge>MAE {sel.mae}</Badge>
            <Badge>seasonal-naive MAE {sel.baseline_mae}</Badge>
            <Badge tone={sel.skill > 0 ? "mint" : "rose"}>skill {sel.skill != null ? (sel.skill * 100).toFixed(0) + "%" : "—"}</Badge>
          </div>
        )}
      </Card>
      <Card title="Honest model selection" sub="Rolling-origin backtest, last 14 days, 1-step ahead. Lowest MAE wins.">
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Stat label="Mean skill vs naive" value={fc.summary.mean_skill_vs_seasonal_naive != null ? (fc.summary.mean_skill_vs_seasonal_naive * 100).toFixed(0) + "%" : "—"} tone="mint" />
          <Stat label="Series beating naive" value={`${fc.summary.series_beating_baseline}/${fc.summary.series}`} />
        </div>
        {sel && (
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-muted"><tr><th className="pb-1">Model</th><th className="text-right">MAE</th></tr></thead>
            <tbody>
              {Object.entries(sel.maes as Record<string, number>).sort((a, b) => a[1] - b[1]).map(([m, v]) => (
                <tr key={m} className={m === sel.model ? "text-signal" : ""}><td className="py-1">{label(m)}</td><td className="num text-right">{v}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-xs text-muted">Skill = 1 − MAE/MAE(seasonal naive). Negative skill would mean the trivial baseline wins, and the UI would show it.</p>
      </Card>
    </div>
  );
}

function Clusters({ intel, zones }: { intel: any; zones: Zone[] }) {
  const cl = intel?.clusters;
  const [sel, setSel] = useState<number>(-1);
  if (!intel) return <p className="text-muted">Clustering…</p>;
  if (!cl) return <Note tone="rose">{intel.clusters_error}</Note>;
  const list: Cluster[] = cl.clusters;
  const demand: Record<string, number> = {};
  (sel >= 0 ? [list[sel]] : list).forEach((c) => Object.entries(c.zones).forEach(([z, n]) => (demand[z] = (demand[z] ?? 0) + n)));
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <Card title="Where demand is forming (next 24h)" sub={sel >= 0 ? list[sel].explanation : "All clusters. Click a cluster to isolate it."}>
        <CampusMap zones={zones} demand={demand} />
      </Card>
      <Card title={`${list.length} demand clusters`} sub={`DBSCAN on ${cl.n} cravings · ${cl.noise} unclustered · k=${cl.params.k}, eps=${cl.params.eps}`}>
        <ul className="max-h-[520px] space-y-2 overflow-auto pr-1">
          {list.map((c, i) => (
            <li key={c.cluster_id}>
              <button onClick={() => setSel(sel === i ? -1 : i)} className={`w-full rounded-xl border p-3 text-left transition ${sel === i ? "border-signal" : "border-line hover:border-signal/50"}`}>
                <div className="flex items-center justify-between">
                  <span className="font-medium">{label(c.category)} <span className="num text-muted">@ {c.window_center}</span></span>
                  <span className="num text-signal">{c.size}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone={c.diet === "veg" ? "mint" : "muted"}>{c.diet}</Badge>
                  <Badge>₹{c.budget_iqr[0].toFixed(0)}–{c.budget_iqr[1].toFixed(0)}</Badge>
                  <Badge>{c.window[0]}–{c.window[1]}</Badge>
                  <Badge tone="sky">{c.top_zone}</Badge>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function LearnTab({ an }: { an: any }) {
  const causes = Object.entries(an.failure_causes as Record<string, number>).sort((a, b) => b[1] - a[1]);
  const total = causes.reduce((s, [, n]) => s + n, 0);
  return (
    <div className="space-y-5">
      <Card title="Primary diagnosis across recent drops">
        <div className="space-y-2">
          {causes.map(([c, n]) => (
            <div key={c} className="grid grid-cols-[180px_1fr_40px] items-center gap-3 text-sm">
              <span>{label(c)}</span>
              <Bar value={n} max={total} tone={c === "success" ? "mint" : "amber"} />
              <span className="num text-right">{n}</span>
            </div>
          ))}
        </div>
      </Card>
      <Learnings items={an.learnings} />
    </div>
  );
}

function Integration({ mcp }: { mcp: any }) {
  const [tick, setTick] = useState<string | null>(null);
  if (!mcp) return <p className="text-muted">Checking…</p>;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Swiggy MCP adapter" right={<Badge tone={mcp.mode === "connected" ? "mint" : mcp.mode === "error" ? "rose" : "amber"}>{mcp.mode}</Badge>}>
        <p className="text-sm text-muted">
          Planned boundary: standard MCP over Streamable HTTP to Swiggy&apos;s Food server, with tools discovered at runtime. Only read-only tools
          (search_/get_, no order/cart/pay/book words) would be callable. This deployment runs in <b>simulation mode</b>: every checkout is simulated
          and no Swiggy system is contacted.
        </p>
        {mcp.error && <div className="mt-3"><Note tone={mcp.mode === "error" ? "rose" : "amber"}>{mcp.error}</Note></div>}
        {mcp.tools?.length > 0 && (
          <ul className="mt-4 space-y-1 text-sm">
            {mcp.tools.map((t: any) => (
              <li key={t.name} className="flex justify-between">
                <span className="num">{t.name}</span>
                <Badge tone={t.allowed ? "mint" : "rose"}>{t.allowed ? "allowed (read-only)" : "blocked"}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Integrated vs simulated" sub="What the demo actually does, stated plainly.">
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <div className="mb-2 text-[11px] uppercase tracking-wider text-mint">Integrated</div>
            <ul className="space-y-1">{(mcp.integrated?.length ? mcp.integrated : ["nothing yet (no token)"]).map((x: string) => <li key={x}>{x}</li>)}</ul>
          </div>
          <div>
            <div className="mb-2 text-[11px] uppercase tracking-wider text-amber">Simulated</div>
            <ul className="space-y-1">{mcp.simulated.map((x: string) => <li key={x}>{x}</li>)}</ul>
          </div>
        </div>
        <div className="mt-5 flex items-center gap-3">
          <Button variant="outline" onClick={() => api("/admin/tick", { method: "POST" }).then((r) => setTick(`${r.ended} drop(s) ended`))}>Run lifecycle tick</Button>
          {tick && <span className="text-xs text-muted">{tick}</span>}
        </div>
      </Card>
    </div>
  );
}
