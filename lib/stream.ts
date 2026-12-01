"use client";

import { api, API_MODE } from "./api";
import { getEngine } from "./engine/browser";
import { DropView } from "./types";

/**
 * Live drop updates. Browser mode: direct engine events (instant).
 * HTTP mode: light polling (serverless functions can't hold SSE connections reliably).
 */
export function subscribeDrop(id: string, fn: (v: DropView) => void) {
  if (API_MODE === "browser") {
    return getEngine().subscribe((topic, payload) => {
      if (topic === `drop:${id}`) fn(JSON.parse(JSON.stringify(payload)));
    });
  }
  let stop = false;
  const t = setInterval(async () => {
    if (stop) return;
    try {
      const v = await api<DropView>(`/drops/${id}`);
      fn({ ...v, me: undefined } as DropView);
    } catch {
      /* ignore transient errors */
    }
  }, 3000);
  return () => {
    stop = true;
    clearInterval(t);
  };
}
