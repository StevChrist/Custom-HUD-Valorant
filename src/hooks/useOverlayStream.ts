"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  OverlayState,
  ValorantAgent,
  ValorantCatalog,
  ValorantMap,
  ValorantWeapon,
} from "@/types/overlay";

interface UseOverlayStreamResult {
  state: OverlayState | null;
  catalog: ValorantCatalog | null;
  agentsById: Map<string, ValorantAgent>;
  mapsById: Map<string, ValorantMap>;
  weaponsById: Map<string, ValorantWeapon>;
  connected: boolean;
  error: string | null;
  refreshCatalog: () => Promise<void>;
}

export function useOverlayStream(): UseOverlayStreamResult {
  const [state, setState] = useState<OverlayState | null>(null);
  const [catalog, setCatalog] = useState<ValorantCatalog | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastRevisionRef = useRef<number>(-1);

  const getKeyQuery = useCallback(() => {
    if (typeof window === "undefined") return "";
    const key = new URLSearchParams(window.location.search).get("key");
    return key ? `?key=${encodeURIComponent(key)}` : "";
  }, []);

  const loadCatalog = useCallback(
    async (force = false) => {
      try {
        const res = await fetch(`/api/valorant${getKeyQuery()}`, {
          method: force ? "POST" : "GET",
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as ValorantCatalog;
        setCatalog(data);
      } catch (err) {
        console.error("[useOverlayStream] Catalog load failed:", err);
        setError("Failed to load agents, maps, and weapons from Valorant API.");
      }
    },
    [getKeyQuery]
  );

  useEffect(() => {
    const keyQuery = getKeyQuery();
    loadCatalog(false);

    fetch(`/api/state${keyQuery}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: { state?: OverlayState } | null) => {
        if (payload?.state && payload.state.revision > lastRevisionRef.current) {
          lastRevisionRef.current = payload.state.revision;
          setState(payload.state);
        }
      })
      .catch(() => {
        // SSE reconnect handles fallback
      });

    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      eventSource = new EventSource(`/api/stream${keyQuery}`);

      eventSource.onopen = () => {
        setConnected(true);
        setError(null);
      };

      eventSource.addEventListener("state", (evt) => {
        try {
          const next = JSON.parse((evt as MessageEvent).data) as OverlayState;
          if (next.revision !== lastRevisionRef.current) {
            lastRevisionRef.current = next.revision;
            setState(next);
          }
        } catch (err) {
          console.error("[useOverlayStream] Failed to parse state event:", err);
        }
      });

      eventSource.onerror = () => {
        setConnected(false);
        eventSource?.close();
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      eventSource?.close();
    };
  }, [getKeyQuery, loadCatalog]);

  const agentsById = useMemo(() => {
    const map = new Map<string, ValorantAgent>();
    for (const agent of catalog?.agents ?? []) {
      map.set(agent.uuid, agent);
    }
    return map;
  }, [catalog]);

  const mapsById = useMemo(() => {
    const map = new Map<string, ValorantMap>();
    for (const m of catalog?.maps ?? []) {
      map.set(m.uuid, m);
    }
    return map;
  }, [catalog]);

  const weaponsById = useMemo(() => {
    const map = new Map<string, ValorantWeapon>();
    for (const w of catalog?.weapons ?? []) {
      map.set(w.uuid, w);
    }
    return map;
  }, [catalog]);

  const refreshCatalog = useCallback(async () => {
    await loadCatalog(true);
  }, [loadCatalog]);

  return {
    state,
    catalog,
    agentsById,
    mapsById,
    weaponsById,
    connected,
    error,
    refreshCatalog,
  };
}
