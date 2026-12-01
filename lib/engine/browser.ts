"use client";
// The in-browser API: the whole backend runs inside the page, persisted to localStorage.
// This is why the deployed app works on Vercel with no server, database or setup.
import { Engine } from "./api";
import { State, STATE_VERSION } from "./store";

const KEY = "cp_engine_state_v" + STATE_VERSION;
const MAX_AGE_MS = 12 * 3600 * 1000; // live demo drops have real deadlines; reseed stale demos

let engine: Engine | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function load(): State | undefined {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return undefined;
    const s = JSON.parse(raw) as State;
    if (s.version !== STATE_VERSION || Date.now() - Date.parse(s.seeded_at) > MAX_AGE_MS) return undefined;
    return s;
  } catch {
    return undefined;
  }
}

function save(s: State) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* storage full or unavailable: keep working in memory */
    }
  }, 250);
}

export function getEngine(): Engine {
  if (engine) return engine;
  const stored = load();
  engine = new Engine(stored, save, "browser");
  if (!stored) {
    engine.tick();
    save(engine.state);
  }
  setInterval(() => engine!.tick(), 10_000); // lifecycle: expire / close drops, price protection
  return engine;
}
