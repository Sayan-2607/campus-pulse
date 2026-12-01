"use client";

import { Zone } from "@/lib/types";

/** Schematic campus map (normalised 0–100 coordinates, not GPS). Bubbles = demand. */
export function CampusMap({ zones, demand = {}, highlight }: { zones: Zone[]; demand?: Record<string, number>; highlight?: string }) {
  const max = Math.max(1, ...Object.values(demand));
  const color = (k: string) => ({ hostel: "#5cc8ff", academic: "#8a909b", gate: "#3ddc97", offcampus: "#ffb547" })[k] ?? "#8a909b";
  return (
    <svg viewBox="0 0 100 100" className="w-full rounded-xl border border-line bg-ink" role="img" aria-label="Campus demand map">
      <defs>
        <pattern id="g" width="10" height="10" patternUnits="userSpaceOnUse">
          <path d="M10 0H0V10" fill="none" stroke="#ffffff0d" strokeWidth=".3" />
        </pattern>
        <radialGradient id="heat">
          <stop offset="0%" stopColor="#ff6a2b" stopOpacity=".55" />
          <stop offset="100%" stopColor="#ff6a2b" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill="url(#g)" />
      <path d="M8 88 C 30 70, 45 72, 60 58 S 85 30, 96 18" fill="none" stroke="#ffffff14" strokeWidth="2.4" strokeLinecap="round" />
      {zones.map((z) => {
        const d = demand[z.id] ?? 0;
        const r = d > 0 ? 4 + 12 * Math.sqrt(d / max) : 0;
        return (
          <g key={z.id}>
            {r > 0 && <circle cx={z.x} cy={z.y} r={r} fill="url(#heat)" />}
            <circle cx={z.x} cy={z.y} r={z.pickup_point ? 1.9 : 1.3} fill={color(z.kind)} stroke={highlight === z.id ? "#ff6a2b" : "none"} strokeWidth=".8" />
            {z.pickup_point && <circle cx={z.x} cy={z.y} r="3" fill="none" stroke={color(z.kind)} strokeOpacity=".5" strokeWidth=".4" strokeDasharray="1 .8" />}
            <text x={z.x > 80 ? z.x + 2 : z.x} y={z.y - 3.6} textAnchor={z.x > 80 ? "end" : "middle"} fontSize="2.6" fill="#eceef1" opacity=".85">{z.name.replace(" (Academic)", "")}</text>
            {d > 0 && <text x={z.x} y={z.y + 5.4} textAnchor="middle" fontSize="2.4" fill="#ff6a2b" className="num">{d}</text>}
          </g>
        );
      })}
      <g fontSize="2.3" fill="#8a909b">
        <circle cx="5" cy="5" r="1.3" fill="#5cc8ff" /><text x="7.5" y="5.8">hostel</text>
        <circle cx="20" cy="5" r="1.3" fill="#8a909b" /><text x="22.5" y="5.8">academic</text>
        <circle cx="38" cy="5" r="1.9" fill="none" stroke="#3ddc97" strokeWidth=".4" strokeDasharray="1 .8" /><text x="41" y="5.8">pickup pod</text>
      </g>
    </svg>
  );
}
