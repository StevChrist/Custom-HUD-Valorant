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
  obsClients: number;
  error: string | null;
  refreshCatalog: () => Promise<void>;
}

export function useOverlayStream(): UseOverlayStreamResult {
  const [state, setState] = useState<OverlayState | null>(null);
  const [catalog, setCatalog] = useState<ValorantCatalog | null>(null);
  const [connected, setConnected] = useState(false);
  const [obsClients, setObsClients] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const lastRevisionRef = useRef<number>(-1);
  const hadConnectedRef = useRef<boolean>(false);
  const lastLoggedErrorRef = useRef<string>("");

  const reportClientError = useCallback((action: string, details: string) => {
    if (typeof window === "undefined") return;
    if (window.location.pathname.startsWith("/overlay/")) return;
    const sig = `${action}:${details}`;
    if (lastLoggedErrorRef.current === sig) return;
    lastLoggedErrorRef.current = sig;
    fetch("/api/logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "ERROR", action, details }),
    }).catch(() => {
      // Server unreachable; ignore secondary log error
    });
  }, []);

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
        const msg = "Failed to load agents, maps, and weapons from Valorant API.";
        setError(msg);
        reportClientError("Valorant Catalog Error", String(err));
      }
    },
    [getKeyQuery, reportClientError]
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
      const isOverlayRoute =
        typeof window !== "undefined" &&
        window.location.pathname.startsWith("/overlay/");
      const rolePart = isOverlayRoute ? "role=overlay" : "role=control";
      const streamUrl = keyQuery
        ? `/api/stream${keyQuery}&${rolePart}`
        : `/api/stream?${rolePart}`;
      eventSource = new EventSource(streamUrl);

      eventSource.onopen = () => {
        hadConnectedRef.current = true;
        lastLoggedErrorRef.current = "";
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
          reportClientError("SSE State Parse Error", String(err));
        }
      });

      eventSource.addEventListener("presence", (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as {
            obsClients?: number;
          };
          if (typeof data.obsClients === "number") {
            setObsClients(data.obsClients);
          }
        } catch {
          // Ignore malformed presence frame
        }
      });

      eventSource.onerror = () => {
        setConnected(false);
        if (hadConnectedRef.current) {
          setError("Lost live SSE connection to server — retrying...");
          reportClientError(
            "SSE Connection Lost",
            `EventSource disconnected on ${window.location.pathname}`
          );
        }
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
  }, [getKeyQuery, loadCatalog, reportClientError]);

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
    obsClients,
    error,
    refreshCatalog,
  };
}
