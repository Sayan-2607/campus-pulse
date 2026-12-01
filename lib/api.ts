"use client";

import { getEngine } from "./engine/browser";

/**
 * Where API calls go:
 *  - default ("browser"): the Campus Pulse engine runs inside the page. Zero setup, works on Vercel.
 *  - NEXT_PUBLIC_API_MODE=server: same-origin HTTP calls to /api/v1/* (Vercel serverless route).
 *  - NEXT_PUBLIC_API_URL=https://...: an external API with the same contract.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
export const API_MODE: "browser" | "http" = API_URL || process.env.NEXT_PUBLIC_API_MODE === "server" ? "http" : "browser";

export type Persona = {
  id: string;
  name: string;
  role: "student" | "restaurant" | "admin";
  holdout: boolean;
  restaurant_id?: string;
  zone_id?: string;
  segment?: string;
};

const KEY = "cp_persona";

export function getPersona(): Persona | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Persona) : null;
  } catch {
    return null;
  }
}

export function setPersona(p: Persona | null) {
  try {
    if (p) window.localStorage.setItem(KEY, JSON.stringify(p));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: session-only */
  }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const p = getPersona();
  if (API_MODE === "browser") {
    const [pathname, qs] = path.split("?");
    let body = init.json;
    if (body === undefined && typeof init.body === "string") body = JSON.parse(init.body);
    const res = await getEngine().handle({
      method: init.method ?? "GET",
      path: pathname,
      query: Object.fromEntries(new URLSearchParams(qs ?? "")),
      userId: p?.id ?? null,
      body,
    });
    if (res.status >= 400) throw new ApiError(res.status, res.body?.error ?? "error");
    return JSON.parse(JSON.stringify(res.body)) as T; // detach from engine state, like a network call
  }
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (p) headers["X-Demo-User"] = p.id;
  let body = init.body;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`${API_URL}/api/v1${path}`, { ...init, headers, body, cache: "no-store" });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? res.statusText);
  return data as T;
}

export const inr = (n: number | null | undefined) =>
  n == null ? "—" : "₹" + Math.round(n).toLocaleString("en-IN");
export const pct = (n: number | null | undefined, d = 0) => (n == null ? "—" : (n * 100).toFixed(d) + "%");
export const label = (s: string) => s.replace(/_/g, " ");

export function fmtCountdown(sec: number) {
  if (sec <= 0) return "closed";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${String(s).padStart(2, "0")}s`;
}
