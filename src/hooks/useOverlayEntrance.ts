"use client";

import { useEffect, useRef, useState } from "react";

interface ObsStudioBridge {
  onVisibilityChange?: (visible: boolean) => void;
  onActiveChange?: (active: boolean) => void;
}

declare global {
  interface Window {
    obsstudio?: ObsStudioBridge;
  }
}

interface UseOverlayEntranceOptions {
  /** Whether this overlay source is switched ON in the Control Panel */
  visible: boolean;
  /** Monotonic activation sequence bumped when toggled ON or Replay FX is pressed */
  serverSeq: number;
  /** Disable OBS browser-source visibility listeners inside Control Panel preview */
  isPreview?: boolean;
}

interface UseOverlayEntranceResult {
  /** Whether the overlay DOM should stay mounted (false = 100% transparent) */
  shouldRender: boolean;
  /** True during the 260ms exit animation right after toggling OFF */
  isExiting: boolean;
  /** React key that changes whenever entrance animations must replay from frame 0 */
  animKey: string;
}

const EXIT_DURATION_MS = 400;

/**
 * Coordinates smooth ON/OFF exit & entrance animations AND automatically replays
 * entrance animations whenever OBS Studio switches back to this Browser Source
 * (e.g. after returning from a Replay scene or Stinger transition).
 */
export function useOverlayEntrance({
  visible,
  serverSeq,
  isPreview = false,
}: UseOverlayEntranceOptions): UseOverlayEntranceResult {
  const [shouldRender, setShouldRender] = useState(visible);
  const [isExiting, setIsExiting] = useState(false);
  const [localTrigger, setLocalTrigger] = useState(0);
  const prevVisibleRef = useRef(visible);
  const lastTriggerAtRef = useRef(0);

  useEffect(() => {
    if (visible) {
      setIsExiting(false);
      setShouldRender(true);
      if (!prevVisibleRef.current) {
        lastTriggerAtRef.current = Date.now();
        setLocalTrigger((n) => n + 1);
      }
      prevVisibleRef.current = true;
      return;
    }

    prevVisibleRef.current = false;
    setIsExiting(true);
    const timer = setTimeout(() => {
      setShouldRender(false);
      setIsExiting(false);
    }, EXIT_DURATION_MS);

    return () => clearTimeout(timer);
  }, [visible]);

  // Auto-replay entrance animation whenever OBS Studio re-activates this source (e.g. back from Replay!)
  useEffect(() => {
    if (isPreview || typeof window === "undefined") return;

    const triggerReplay = () => {
      if (!prevVisibleRef.current) return;
      const now = Date.now();
      // Coalesce simultaneous OBS visibilitychange + obsSourceVisibleChanged + obsSourceActiveChanged events
      if (now - lastTriggerAtRef.current < 350) return;
      lastTriggerAtRef.current = now;
      setLocalTrigger((n) => n + 1);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        triggerReplay();
      }
    };

    const handleObsVisibleEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ visible?: boolean }>).detail;
      if (detail?.visible) triggerReplay();
    };

    const handleObsActiveEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean }>).detail;
      if (detail?.active) triggerReplay();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("obsSourceVisibleChanged", handleObsVisibleEvent);
    window.addEventListener("obsSourceActiveChanged", handleObsActiveEvent);

    // OBS Browser Source legacy callback API (window.obsstudio)
    const obs = window.obsstudio;
    const prevObsVis = obs?.onVisibilityChange;
    const prevObsAct = obs?.onActiveChange;
    if (obs) {
      obs.onVisibilityChange = (isVis: boolean) => {
        prevObsVis?.(isVis);
        if (isVis) triggerReplay();
      };
      obs.onActiveChange = (isAct: boolean) => {
        prevObsAct?.(isAct);
        if (isAct) triggerReplay();
      };
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("obsSourceVisibleChanged", handleObsVisibleEvent);
      window.removeEventListener("obsSourceActiveChanged", handleObsActiveEvent);
      if (obs) {
        obs.onVisibilityChange = prevObsVis;
        obs.onActiveChange = prevObsAct;
      }
    };
  }, [isPreview]);

  return {
    shouldRender,
    isExiting,
    animKey: `v-${serverSeq}-${localTrigger}`,
  };
}
