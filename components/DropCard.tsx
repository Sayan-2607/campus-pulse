"use client";

import { useEffect, useRef, useState } from "react";
import { api, fmtCountdown, inr, label } from "@/lib/api";
import { subscribeDrop } from "@/lib/stream";
import { DropView } from "@/lib/types";
import { Ladder } from "./Ladder";
import { Badge, Button, Note } from "./ui";

/** Live CrowdDrop card: subscribes to the drop's SSE stream for real-time counts. */
export function DropCard({ initial, onChanged, zoneName }: { initial: DropView; onChanged?: () => void; zoneName: (id: string) => string }) {
  const [v, setV] = useState<DropView>(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "rose" | "mint"; text: string } | null>(null);
  const [checkout, setCheckout] = useState<any>(null);
  const [bump, setBump] = useState(false);
  const [now, setNow] = useState(Date.now());
  const me = useRef(initial.me);

  useEffect(() => setV(initial), [initial]);
  useEffect(() => {
    return subscribeDrop(initial.drop.id, (next) => {
      setV((prev) => {
        if (next.drop.participants !== prev.drop.participants) {
          setBump(true);
          setTimeout(() => setBump(false), 400);
        }
        return { ...next, me: me.current ?? prev.me };
      });
    });
  }, [initial.drop.id]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const d = v.drop;
  const unlocked = d.status === "unlocked";
  const joinLeft = Math.max(0, Math.round((new Date(d.join_deadline).getTime() - now) / 1000));
  const coLeft = Math.max(0, Math.round((new Date(d.checkout_deadline).getTime() - now) / 1000));

  const act = async (path: string, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<DropView>(`/drops/${d.id}/${path}`, { method: "POST" });
      me.current = r.me;
      setV(r);
      setMsg({ tone: "mint", text: ok });
      onChanged?.();
    } catch (e: any) {
      setMsg({ tone: "rose", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const openCheckout = async () => {
    setBusy(true);
    try {
      setCheckout(await api(`/drops/${d.id}/checkout/start`, { method: "POST" }));
    } catch (e: any) {
      setMsg({ tone: "rose", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const r = await api<any>(`/checkout/simulate`, { method: "POST", json: { drop_id: d.id } });
      me.current = { ...(me.current ?? { holdout: false, joined: true }), ordered: true };
      setV((p) => ({ ...p, me: me.current }));
      setCheckout(null);
      setMsg({ tone: "mint", text: `Simulated order #${r.order.id} at ${inr(r.order.unit_price)}. +10 PulsePass points.` });
      onChanged?.();
    } catch (e: any) {
      setMsg({ tone: "rose", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`relative overflow-hidden rounded-2xl border bg-panel ${unlocked ? "border-mint/40" : "border-line"}`}>
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <div>
          <div className="flex items-center gap-2">
            <span className={`pulse-dot ${unlocked ? "mint" : ""}`} />
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{unlocked ? "unlocked · checkout open" : "live · gathering"}</span>
          </div>
          <h3 className="mt-1.5 text-lg font-semibold">{d.title}</h3>
          <p className="text-sm text-muted">
            {d.item_name} · {d.restaurant_name}
          </p>
        </div>
        <div className="text-right">
          <div className="num text-2xl font-bold text-signal">{inr(v.current_price)}</div>
          {v.current_price < d.base_price ? <div className="num text-xs text-muted line-through">{inr(d.base_price)}</div> : <div className="text-xs text-muted">solo price</div>}
        </div>
      </div>

      <div className="px-5">
        <Ladder participants={d.participants} tiers={d.tiers} capacity={d.capacity} base={d.base_price} />
      </div>

      <div className="grid grid-cols-3 gap-px border-y border-line bg-line text-center">
        <div className="bg-panel py-2.5">
          <div className={`num text-xl font-bold ${bump ? "bump text-signal" : ""}`}>{d.participants}</div>
          <div className="text-[10px] uppercase tracking-wider text-muted">joined</div>
        </div>
        <div className="bg-panel py-2.5">
          <div className="num text-xl font-bold">{unlocked ? (v.next_tier ? v.next_tier.needed : "max") : v.unlock_needed}</div>
          <div className="text-[10px] uppercase tracking-wider text-muted">{unlocked ? (v.next_tier ? `to ₹${v.next_tier.price}` : "tier reached") : "to unlock"}</div>
        </div>
        <div className="bg-panel py-2.5">
          <div className="num text-xl font-bold">{fmtCountdown(unlocked ? coLeft : joinLeft)}</div>
          <div className="text-[10px] uppercase tracking-wider text-muted">{unlocked ? "checkout closes" : "join closes"}</div>
        </div>
      </div>

      <div className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={d.diet === "veg" ? "mint" : "rose"}>{d.diet}</Badge>
          <Badge>{label(d.category)}</Badge>
          <Badge tone="sky">pod: {zoneName(d.pickup_zone_id)}</Badge>
          <Badge>
            delivery ≈ ₹{v.pod_economics.pod_cost_per_order} vs ₹{v.pod_economics.solo_cost_per_order} solo
          </Badge>
        </div>

        {v.me?.ordered ? (
          <Note tone="mint">You have a simulated order in this drop. If the group reaches a cheaper rung, you get the difference back as points.</Note>
        ) : v.me?.joined ? (
          <div className="flex flex-wrap items-center gap-2">
            {unlocked ? (
              <Button onClick={openCheckout} disabled={busy}>Checkout individually</Button>
            ) : (
              <span className="text-sm text-muted">You're in. Checkout opens when {v.unlock_needed} more join.</span>
            )}
            <Button variant="ghost" onClick={() => act("leave", "You left the drop.")} disabled={busy}>Leave</Button>
          </div>
        ) : (
          <Button onClick={() => act("join", "Joined. Joining is free and is not an order.")} disabled={busy || joinLeft === 0 || v.seats_left === 0}>
            {v.seats_left === 0 ? "Capacity full" : "Join drop (free)"}
          </Button>
        )}
        {msg && <Note tone={msg.tone}>{msg.text}</Note>}
        {(d.status === "active" || d.status === "unlocked") && v.seats_left > 0 && (
          <button
            className="text-[11px] text-muted underline decoration-dotted hover:text-fg"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api<any>(`/demo/drops/${d.id}/fill?n=${Math.min(Math.max(v.unlock_needed, 3), 10)}`, { method: "POST" });
                setMsg({ tone: "mint", text: `${r.joined} synthetic demo students joined.` });
              } finally {
                setBusy(false);
              }
            }}
          >
            Demo: add synthetic students to this drop
          </button>
        )}
      </div>

      {checkout && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-ink/90 p-5 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-panel2 p-5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber">Simulated checkout</div>
            <h4 className="mt-1 text-lg font-semibold">{checkout.item}</h4>
            <p className="text-sm text-muted">{checkout.restaurant}</p>
            <dl className="mt-4 space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Solo price</dt><dd className="num">{inr(checkout.base_price)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">CrowdDrop price now</dt><dd className="num font-semibold text-signal">{inr(checkout.unit_price)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">You save</dt><dd className="num text-mint">{inr(checkout.you_save)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Delivery</dt><dd>{checkout.delivery.mode}</dd></div>
            </dl>
            {checkout.next_tier && (
              <p className="mt-3 text-xs text-muted">
                If {checkout.next_tier.needed} more join, price drops to ₹{checkout.next_tier.price}. You'd get the difference back automatically.
              </p>
            )}
            <p className="mt-3 text-[11px] text-amber">{checkout.disclaimer}</p>
            <div className="mt-4 flex gap-2">
              <Button onClick={confirm} disabled={busy} className="flex-1">Place simulated order</Button>
              <Button variant="outline" onClick={() => setCheckout(null)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
