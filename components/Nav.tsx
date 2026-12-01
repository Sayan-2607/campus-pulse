"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, getPersona, Persona, setPersona } from "@/lib/api";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
        <circle cx="13" cy="13" r="12" fill="none" stroke="#ff6a2b" strokeOpacity=".35" />
        <path d="M3 14h5l2.5-6 4 11 2.5-5H23" fill="none" stroke="#ff6a2b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-[15px] font-bold tracking-tight">Campus<span className="text-signal">Pulse</span></span>
    </Link>
  );
}

export function Nav() {
  const [p, setP] = useState<Persona | null>(null);
  const router = useRouter();
  useEffect(() => setP(getPersona()), []);
  const roleLabel = { student: "Student Pulse", restaurant: "Restaurant Pulse", admin: "Swiggy Pulse Intelligence" };
  return (
    <nav className="sticky top-0 z-30 border-b border-line bg-ink/85 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-3">
        <div className="flex items-center gap-6">
          <Logo />
          {p && <span className="hidden text-xs text-muted sm:inline">{roleLabel[p.role]} · KIIT pilot</span>}
        </div>
        <div className="flex items-center gap-3">
          <button
            title="Recreate the synthetic dataset (fresh live drops with new deadlines)"
            className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-fg"
            onClick={async () => {
              await api("/demo/reset", { method: "POST" });
              window.location.reload();
            }}
          >
            Reset demo data
          </button>
          <span className="hidden rounded-full border border-amber/40 bg-amber/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber md:inline">synthetic demo data</span>
          {p && (
            <>
              <span className="text-sm text-fg">{p.name}</span>
              <button
                className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:text-fg"
                onClick={() => {
                  setPersona(null);
                  router.push("/");
                }}
              >
                Switch persona
              </button>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}

/** Redirects to the landing page if no persona or wrong role. */
export function useRole(role: Persona["role"]) {
  const [p, setP] = useState<Persona | null>(null);
  const router = useRouter();
  useEffect(() => {
    const cur = getPersona();
    if (!cur || cur.role !== role) router.replace("/");
    else setP(cur);
  }, [role, router]);
  return p;
}
