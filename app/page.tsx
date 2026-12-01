"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Persona, setPersona } from "@/lib/api";
import { Logo } from "@/components/Nav";
import { Badge } from "@/components/ui";

const DIFFERENTIATORS = [
  { k: "Demand before the order", v: "Students post cravings, not orders. The system sees demand forming hours before checkout." },
  { k: "Elastic CrowdDrops", v: "Price ladders: every rung unlocks a lower price. Everyone pays individually. Joining is never an order." },
  { k: "Never-regret pricing", v: "Checked out early, then the group hit a cheaper rung? The difference comes back as PulsePass points." },
  { k: "Pulse Bids", v: "Restaurants bid on anonymised demand clusters with an AI-designed ladder scored on incremental profit, not volume." },
  { k: "Class-Gap Windows", v: "Off-peak nudges only inside your own free periods between classes, and only where kitchens have capacity." },
  { k: "Truth-first measurement", v: "A randomised holdout group measures what CrowdDrops actually add, with a confidence interval." },
  { k: "Privacy by construction", v: "Restaurants only see k-anonymous, Laplace-noised counts. No individual student is ever exposed." },
  { k: "Empty Plate learning", v: "Every failed drop is diagnosed: where demand leaked, why, and what threshold would have worked." },
];

export default function Landing() {
  const [ps, setPs] = useState<Persona[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [health, setHealth] = useState<any>(null);
  const router = useRouter();

  useEffect(() => {
    api<{ personas: Persona[] }>("/demo/personas").then((r) => setPs(r.personas)).catch((e) => setErr(e.message));
    api("/health").then(setHealth).catch(() => {});
  }, []);

  const go = (p: Persona) => {
    setPersona(p);
    router.push(p.role === "student" ? "/student" : p.role === "restaurant" ? "/restaurant" : "/admin");
  };

  const group = (role: Persona["role"]) => ps.filter((p) => p.role === role);

  return (
    <main className="grid-bg min-h-screen">
      <div className="mx-auto max-w-7xl px-5 py-8">
        <div className="flex items-center justify-between">
          <Logo />
          <div className="flex items-center gap-2 text-xs">
            {health && (
              <>
                <Badge tone="mint">api running · {health.engine} engine</Badge>
                <Badge tone="mint">ai ready</Badge>
                <Badge tone={health.mcp_mode === "configured" ? "mint" : "amber"}>swiggy mcp: {health.mcp_mode}</Badge>
              </>
            )}
          </div>
        </div>

        <section className="mt-16 grid gap-10 lg:grid-cols-[1.25fr_1fr]">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-signal">
              <span className="pulse-dot" /> KIIT Bhubaneswar · pilot prototype
            </div>
            <h1 className="mt-4 text-5xl font-bold leading-[1.05] tracking-tight md:text-6xl">
              Every craving is a <span className="text-signal">signal</span>.
              <br />Every signal is an opportunity.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted">
              Campus Pulse is a demand-intelligence layer for Swiggy. It finds the campus orders that would otherwise never happen,
              and it measures whether they really are new orders.
            </p>
            <div className="mt-6 flex flex-wrap gap-2 text-xs">
              <Badge tone="amber">all data synthetic</Badge>
              <Badge tone="amber">checkout simulated, no payments</Badge>
              <Badge>not affiliated with or endorsed by Swiggy or KIIT</Badge>
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-panel/90 p-5 backdrop-blur">
            <div className="text-sm font-semibold">Choose a demo persona</div>
            <p className="mt-1 text-xs text-muted">Three products on one intelligence layer. Switch any time.</p>
            {err && <p className="mt-4 text-sm text-rose">API error: {err}</p>}
            {(["student", "restaurant", "admin"] as const).map((role) => (
              <div key={role} className="mt-5">
                <div className="mb-2 text-[11px] uppercase tracking-[0.14em] text-muted">
                  {role === "student" ? "Student Pulse" : role === "restaurant" ? "Restaurant Pulse" : "Swiggy Pulse Intelligence"}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {group(role).map((p) => (
                    <button key={p.id} onClick={() => go(p)} className="group rounded-xl border border-line bg-panel2 px-3 py-2.5 text-left transition hover:border-signal/60">
                      <div className="text-sm font-medium group-hover:text-signal">{p.name}</div>
                      <div className="mt-0.5 text-[11px] text-muted">
                        {p.role === "student" ? `${(p.segment ?? "").replace("_", " ")} · ${p.zone_id ?? ""}` : p.id}
                        {p.holdout && <span className="ml-1 text-amber">· holdout group</span>}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-20">
          <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">What makes this different</h2>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {DIFFERENTIATORS.map((d, i) => (
              <div key={d.k} className="rounded-2xl border border-line bg-panel p-4">
                <div className="num text-xs text-signal">{String(i + 1).padStart(2, "0")}</div>
                <div className="mt-2 font-semibold">{d.k}</div>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{d.v}</p>
              </div>
            ))}
          </div>
        </section>
        <footer className="mt-16 border-t border-line pt-6 text-xs text-muted">
          Campus Pulse · Swiggy Food for Thought 2.0 entry · prototype. Restaurant names, students and orders are fictional.
        </footer>
      </div>
    </main>
  );
}
