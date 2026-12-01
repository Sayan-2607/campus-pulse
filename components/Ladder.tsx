"use client";

import { Tier } from "@/lib/types";

/** Elastic price ladder: progress bar with a marker at each tier's threshold. */
export function Ladder({ participants, tiers, capacity, base }: { participants: number; tiers: Tier[]; capacity: number; base: number }) {
  const top = Math.max(capacity, tiers[tiers.length - 1].min);
  const fill = Math.min(100, (100 * participants) / top);
  return (
    <div className="pt-10 pb-7">
      <div className="relative h-3 rounded-full bg-line">
        <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-signal/70 to-signal transition-all duration-500" style={{ width: `${fill}%` }} />
        {tiers.map((t, i) => {
          const left = (100 * t.min) / top;
          const reached = participants >= t.min;
          return (
            <div key={i} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${left}%` }}>
              <div className={`h-5 w-5 rounded-full border-2 ${reached ? "border-mint bg-mint" : "border-muted bg-ink"}`} />
              <div className={`num absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold ${reached ? "text-mint" : "text-fg"}`}>₹{t.price}</div>
              <div className="num absolute top-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-muted">{t.min}+</div>
            </div>
          );
        })}
      </div>
      <div className="mt-8 flex justify-between text-[10px] text-muted">
        <span className="num">solo ₹{base}</span>
        <span className="num">cap {capacity}</span>
      </div>
    </div>
  );
}
