"use client";

import { ReactNode } from "react";

export function Card({ children, className = "", title, right, sub }: { children: ReactNode; className?: string; title?: ReactNode; right?: ReactNode; sub?: ReactNode }) {
  return (
    <section className={`rounded-2xl border border-line bg-panel ${className}`}>
      {(title || right) && (
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold tracking-wide text-fg">{title}</h3>
            {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
          </div>
          {right}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone = "fg" }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "fg" | "signal" | "mint" | "amber" | "rose" }) {
  const c = { fg: "text-fg", signal: "text-signal", mint: "text-mint", amber: "text-amber", rose: "text-rose" }[tone];
  return (
    <div className="rounded-xl border border-line bg-panel2 px-4 py-3">
      <div className="text-[11px] uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className={`num mt-1 text-2xl font-semibold ${c}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "signal" | "mint" | "amber" | "rose" | "sky" }) {
  const c = {
    muted: "border-line text-muted",
    signal: "border-signal/40 text-signal bg-signal/10",
    mint: "border-mint/40 text-mint bg-mint/10",
    amber: "border-amber/40 text-amber bg-amber/10",
    rose: "border-rose/40 text-rose bg-rose/10",
    sky: "border-sky/40 text-sky bg-sky/10",
  }[tone];
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${c}`}>{children}</span>;
}

export function Button({ children, onClick, variant = "primary", disabled, className = "", type = "button" }: { children: ReactNode; onClick?: () => void; variant?: "primary" | "ghost" | "outline"; disabled?: boolean; className?: string; type?: "button" | "submit" }) {
  const v = {
    primary: "bg-signal text-ink hover:brightness-110",
    outline: "border border-line text-fg hover:border-signal/60",
    ghost: "text-muted hover:text-fg",
  }[variant];
  return (
    <button type={type} disabled={disabled} onClick={onClick} className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${v} ${className}`}>
      {children}
    </button>
  );
}

export function Note({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "rose" | "mint" | "amber" }) {
  const c = { muted: "border-line text-muted", rose: "border-rose/40 text-rose", mint: "border-mint/40 text-mint", amber: "border-amber/40 text-amber" }[tone];
  return <div className={`rounded-lg border border-dashed px-3 py-2 text-xs ${c}`}>{children}</div>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-panel p-1">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)} className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${value === t.id ? "bg-panel2 text-fg shadow" : "text-muted hover:text-fg"}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] uppercase tracking-[0.12em] text-muted">{label}</span>
      {children}
    </label>
  );
}

export const inputCls = "w-full rounded-lg border border-line bg-ink px-3 py-2 text-sm text-fg outline-none focus:border-signal/70";

export function Bar({ value, max, tone = "signal" }: { value: number; max: number; tone?: "signal" | "mint" | "amber" | "sky" | "rose" }) {
  const w = max > 0 ? Math.min(100, (100 * value) / max) : 0;
  const c = { signal: "bg-signal", mint: "bg-mint", amber: "bg-amber", sky: "bg-sky", rose: "bg-rose" }[tone];
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-line">
      <div className={`h-full rounded-full ${c} transition-all duration-500`} style={{ width: `${w}%` }} />
    </div>
  );
}
