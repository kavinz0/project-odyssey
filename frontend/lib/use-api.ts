"use client";
import { useCallback, useEffect, useSyncExternalStore } from "react";

interface Entry {
  data?: unknown;
  error?: Error;
  loading: boolean;
  at: number;
  subs: Set<() => void>;
  snap: { data?: unknown; error?: Error; loading: boolean };
}
const cache = new Map<string, Entry>();

const entry = (key: string): Entry => {
  let e = cache.get(key);
  if (!e) cache.set(key, (e = { loading: false, at: 0, subs: new Set(), snap: { loading: true } }));
  return e;
};
const emit = (e: Entry) => {
  e.snap = { data: e.data, error: e.error, loading: e.loading };
  e.subs.forEach((f) => f());
};

async function load(key: string, fn: () => Promise<unknown>) {
  const e = entry(key);
  if (e.loading) return;
  e.loading = true;
  emit(e);
  try {
    e.data = await fn();
    e.error = undefined;
    e.at = Date.now();
  } catch (err) {
    e.error = err as Error;
  }
  e.loading = false;
  emit(e);
}

/** Marks cached answers as stale; components that show them load again. */
const stale = new Set<() => void>();
export function refresh(...prefixes: string[]) {
  for (const [k, e] of cache) if (prefixes.some((p) => k.startsWith(p))) e.at = 0;
  stale.forEach((f) => f());
}

/** Small read cache: shows the last answer at once and loads again after `ttl` ms. A null key loads nothing. */
export function useApi<T>(key: string | null, fn: () => Promise<T>, ttl = 5000) {
  const subscribe = useCallback(
    (f: () => void) => {
      if (!key) return () => {};
      const e = entry(key);
      e.subs.add(f);
      return () => void e.subs.delete(f);
    },
    [key],
  );
  const snap = useSyncExternalStore(subscribe, () => (key ? entry(key).snap : IDLE), () => IDLE);
  useEffect(() => {
    if (!key) return;
    const go = () => {
      if (Date.now() - entry(key).at > ttl) void load(key, fn);
    };
    go();
    stale.add(go);
    return () => void stale.delete(go);
    // fn is a new closure on each render; the key identifies the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ttl]);
  const retry = useCallback(() => {
    if (key) void load(key, fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data: snap.data as T | undefined, error: snap.error, loading: snap.loading, retry };
}
const IDLE: Entry["snap"] = { loading: true };
