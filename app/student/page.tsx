"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar as RBar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, inr, label } from "@/lib/api";
import { Bucket, DropView, Zone } from "@/lib/types";
import { Nav, useRole } from "@/components/Nav";
import { DropCard } from "@/components/DropCard";
import { Badge, Button, Card, Field, inputCls, Note, Stat, Tabs } from "@/components/ui";

type Tab = "radar" | "drops" | "windows" | "pass";

export default function StudentPage() {
  const p = useRole("student");
  const [tab, setTab] = useState<Tab>("drops");
  const [campus, setCampus] = useState<any>(null);
  const [me, setMe] = useState<any>(null);

  useEffect(() => {
    if (!p) return;
    api("/campus").then(setCampus);
    api("/me").then(setMe);
  }, [p]);

  const zoneName = useCallback((id: string) => campus?.zones.find((z: Zone) => z.id === id)?.name ?? id, [campus]);
  if (!p) return null;

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-7xl px-5 py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Student Pulse</h1>
            <p className="text-sm text-muted">Post cravings, join drops, pay individually, earn PulsePass.</p>
          </div>
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "drops", label: "CrowdDrops" },
              { id: "radar", label: "Craving Radar" },
              { id: "windows", label: "Class-Gap Windows" },
              { id: "pass", label: "PulsePass" },
            ]}
          />
        </div>
        {p.holdout && (
          <div className="mt-4">
            <Note tone="amber">
              This account is in the randomised <b>holdout group</b> (~10% of students). It never sees CrowdDrops, so we can measure the real incremental effect against it.
            </Note>
          </div>
        )}
        <div className="mt-6">
          {tab === "drops" && <Drops zoneName={zoneName} />}
          {tab === "radar" && campus && <Radar campus={campus} me={me} />}
          {tab === "windows" && <Windows />}
          {tab === "pass" && <Pass />}
        </div>
      </main>
    </>
  );
}

function Drops({ zoneName }: { zoneName: (id: string) => string }) {
  const [data, setData] = useState<{ drops: DropView[]; holdout?: boolean; note?: string } | null>(null);
  const load = useCallback(() => api("/drops").then(setData), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);
  if (!data) return <p className="text-muted">Loading drops…</p>;
  if (data.holdout) return <Card title="No drops for this account">{data.note}</Card>;
  const sorted = [...data.drops].sort((a, b) => Number(b.drop.status === "unlocked") - Number(a.drop.status === "unlocked") || a.unlock_needed - b.unlock_needed);
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {sorted.map((v) => (
        <DropCard key={v.drop.id} initial={v} zoneName={zoneName} />
      ))}
      {sorted.length === 0 && <p className="text-muted">No live drops right now. Post a craving: restaurants see aggregated demand and can launch one.</p>}
    </div>
  );
}

function Radar({ campus, me }: { campus: any; me: any }) {
  const prefs = me?.preferences;
  const [form, setForm] = useState({ category: "biryani", budget: prefs?.budget ?? 150, diet: prefs?.diet ?? "any", preferred_at: "13:00", zone_id: me?.user?.zone_id ?? "kp_north" });
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [trends, setTrends] = useState<any>(null);
  const [mine, setMine] = useState<any[]>([]);
  const load = useCallback(() => {
    api("/intents/trends?hours=24").then(setTrends);
    api("/intents/radar").then((r) => setMine(r.my_cravings ?? []));
  }, []);
  useEffect(load, [load]);

  const submit = async () => {
    setErr(null);
    try {
      setRes(await api("/intents", { method: "POST", json: { ...form, budget: Number(form.budget) } }));
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const hourData = useMemo(() => (trends?.hour ?? []).map((b: Bucket) => ({ k: b.key, v: b.count ?? 0, s: b.suppressed })), [trends]);
  const catData = useMemo(() => (trends?.category ?? []).map((b: Bucket) => ({ k: label(b.key), v: b.count ?? 0, s: b.suppressed })), [trends]);

  return (
    <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
      <Card title="Post a craving" sub="Not an order. A signal that helps restaurants plan drops.">
        <div className="space-y-3">
          <Field label="Craving">
            <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {campus.categories.map((c: string) => <option key={c} value={c}>{label(c)}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Budget (₹)">
              <input className={`${inputCls} num`} type="number" min={30} value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value as any })} />
            </Field>
            <Field label="When">
              <input className={`${inputCls} num`} type="time" value={form.preferred_at} onChange={(e) => setForm({ ...form, preferred_at: e.target.value })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Diet">
              <select className={inputCls} value={form.diet} onChange={(e) => setForm({ ...form, diet: e.target.value })}>
                {["veg", "egg", "nonveg", "any"].map((d) => <option key={d}>{d}</option>)}
              </select>
            </Field>
            <Field label="Zone">
              <select className={inputCls} value={form.zone_id} onChange={(e) => setForm({ ...form, zone_id: e.target.value })}>
                {campus.zones.map((z: Zone) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
            </Field>
          </div>
          <Button onClick={submit} className="w-full">Send signal</Button>
          {err && <Note tone="rose">{err}</Note>}
          {res && (
            <Note tone="mint">
              Signal saved. <b>{res.similar_students.display}</b> other students want something compatible around then.
            </Note>
          )}
          <p className="text-[11px] text-muted">Counts are k-anonymous (k={campus.privacy.k}) with Laplace noise (ε={campus.privacy.epsilon}). Nobody sees who you are.</p>
        </div>
      </Card>

      <div className="space-y-5">
        <Card title="Campus demand, next 24h" sub="Distinct students per hour. Hatched = suppressed (fewer than k).">
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={hourData}>
                <XAxis dataKey="k" tick={{ fill: "#8a909b", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#8a909b", fontSize: 11 }} axisLine={false} tickLine={false} width={28} />
                <Tooltip cursor={{ fill: "#ffffff08" }} contentStyle={{ background: "#14161b", border: "1px solid #262a32", borderRadius: 8 }} />
                <RBar dataKey="v" radius={[4, 4, 0, 0]}>
                  {hourData.map((d: any, i: number) => <Cell key={i} fill={d.s ? "#262a32" : "#ff6a2b"} />)}
                </RBar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {catData.map((c: any) => (
              <Badge key={c.k} tone={c.s ? "muted" : "signal"}>
                {c.k}: <span className="num">{c.s ? `<${campus.privacy.k}` : c.v}</span>
              </Badge>
            ))}
          </div>
        </Card>
        <Card title="My active cravings">
          {mine.length === 0 ? (
            <p className="text-sm text-muted">No active cravings. Post one to see how many students share it.</p>
          ) : (
            <ul className="divide-y divide-line">
              {mine.map((m) => (
                <li key={m.intent.id} className="flex items-center justify-between py-2.5 text-sm">
                  <span>
                    {label(m.intent.category)} · <span className="num">{inr(m.intent.budget)}</span> ·{" "}
                    <span className="num">{new Date(m.intent.preferred_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </span>
                  <Badge tone="signal">{m.similar_students.display} similar</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Windows() {
  const [meal, setMeal] = useState<"lunch" | "dinner">("lunch");
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api(`/student/windows?meal=${meal}`).then(setData);
  }, [meal]);
  const tone: Record<string, string> = { low: "#3ddc97", moderate: "#5cc8ff", high: "#ffb547", very_high: "#ff6a2b", overloaded: "#ff5470" };
  return (
    <Card
      title="Class-Gap Windows"
      sub="Suggested only inside your own free periods, and only where partner kitchens have spare capacity."
      right={<Tabs value={meal} onChange={setMeal} tabs={[{ id: "lunch", label: "Lunch" }, { id: "dinner", label: "Dinner" }]} />}
    >
      {!data ? (
        <p className="text-muted">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-7 gap-2">
            {data.windows.map((w: any) => (
              <div key={w.start} className={`rounded-xl border p-3 ${w.suggested ? "border-mint" : "border-line"} ${w.student_free ? "bg-panel2" : "bg-ink opacity-60"}`}>
                <div className="num text-sm font-semibold">{w.start}</div>
                <div className="mt-3 flex h-24 w-full flex-col justify-end overflow-hidden rounded-md bg-line">
                  <div className="w-full rounded-md" style={{ height: `${Math.max(3, Math.min(100, w.load * 100))}%`, background: tone[w.level] }} />
                </div>
                <div className="mt-2 text-[11px] text-muted">{label(w.level)}</div>
                <div className="num text-[11px] text-muted">
                  {w.demand}/{w.capacity}
                </div>
                {w.suggested && <div className="mt-1 text-[11px] font-semibold text-mint">suggested</div>}
                {!w.student_free && <div className="mt-1 text-[11px] text-muted">in class</div>}
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted">{data.method}</p>
          <p className="mt-1 text-xs text-muted">Any incentive for shifting windows would need Swiggy and restaurant approval. None is promised here.</p>
        </>
      )}
    </Card>
  );
}

function Pass() {
  const [r, setR] = useState<any>(null);
  const [o, setO] = useState<any>(null);
  useEffect(() => {
    api("/student/rewards").then(setR);
    api("/student/orders").then(setO);
  }, []);
  if (!r || !o) return <p className="text-muted">Loading…</p>;
  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <div className="space-y-3">
        <Stat label="PulsePass balance" value={r.balance} tone="signal" hint={`${r.tier} tier · demo points`} />
        <Stat label="CrowdDrop orders" value={o.orders.filter((x: any) => x.channel === "crowddrop").length} />
        <Stat label="Price-protection credits" value={inr(o.orders.reduce((s: number, x: any) => s + x.protection_credit, 0))} tone="mint" />
        <Note>{r.note}</Note>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Points history">
          <ul className="divide-y divide-line text-sm">
            {r.history.map((h: any, i: number) => (
              <li key={i} className="flex justify-between py-2">
                <span>{label(h.activity_type)}</span>
                <span className="num text-mint">+{h.points}</span>
              </li>
            ))}
            {r.history.length === 0 && <li className="py-2 text-muted">No points yet. Complete a CrowdDrop order.</li>}
          </ul>
        </Card>
        <Card title="Orders (simulated)">
          <ul className="divide-y divide-line text-sm">
            {o.orders.map((x: any) => (
              <li key={x.id} className="flex items-center justify-between py-2">
                <span>
                  {x.restaurant_name} <Badge tone={x.channel === "crowddrop" ? "signal" : "muted"}>{x.channel}</Badge>
                </span>
                <span className="num">
                  {inr(x.total)}
                  {x.protection_credit > 0 && <span className="ml-1 text-mint">(−{x.protection_credit})</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
