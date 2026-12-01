"use client";

import { label } from "@/lib/api";
import { Learning } from "@/lib/types";
import { Badge, Card } from "./ui";

export function Learnings({ items }: { items: Learning[] }) {
  if (!items?.length) return <p className="text-muted">No ended drops yet.</p>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {items.map((l) => {
        const f = l.funnel;
        const top = l.diagnosis.causes?.[0];
        return (
          <Card key={l.drop_id} title={l.title} sub={l.restaurant} right={<Badge tone={l.outcome === "closed" ? "mint" : "rose"}>{l.outcome === "closed" ? "completed" : "expired"}</Badge>}>
            <div className="grid grid-cols-4 gap-2 text-center">
              {[["reach", f.reach], ["joined", f.joined], ["checkout", f.checkout_started], ["orders", f.completed]].map(([k, v]) => (
                <div key={k as string} className="rounded-lg bg-panel2 py-2">
                  <div className="num text-lg font-semibold">{v as number}</div>
                  <div className="text-[10px] uppercase tracking-wider text-muted">{k}</div>
                </div>
              ))}
            </div>
            {l.diagnosis.status === "pending" ? (
              <p className="mt-3 text-xs text-amber">Diagnosis pending (AI service unavailable at close time).</p>
            ) : top ? (
              <div className="mt-3 space-y-1 text-sm">
                <div><Badge tone="amber">{label(top.cause)}</Badge></div>
                <p className="text-muted">{top.evidence}</p>
                <p><span className="text-signal">Next time:</span> {top.fix}</p>
                {l.diagnosis.suggested_threshold != null && (
                  <p className="text-xs text-muted">Threshold with ≥70% unlock probability at the observed join rate: <span className="num text-fg">{l.diagnosis.suggested_threshold}</span></p>
                )}
              </div>
            ) : (
              <p className="mt-3 text-sm text-mint">No leakage beyond reference rates.</p>
            )}
          </Card>
        );
      })}
    </div>
  );
}
