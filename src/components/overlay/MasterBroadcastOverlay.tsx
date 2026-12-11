"use client";

import React, { useEffect, useMemo, useState } from "react";
import type {
  OverlayState,
  ValorantAgent,
  ValorantMap,
  ValorantWeapon,
} from "@/types/overlay";
import {
  getActiveOverlaySource,
  type OverlaySourceKey,
} from "@/lib/overlay-visibility";
import { MapVetoOverlay } from "./MapVetoOverlay";
import { AgentPickOverlay } from "./AgentPickOverlay";
import { InGameOverlay } from "./InGameOverlay";
import { AfterMatchOverlay } from "./AfterMatchOverlay";

interface MasterBroadcastOverlayProps {
  state: OverlayState;
  agentsById: Map<string, ValorantAgent>;
  mapsById: Map<string, ValorantMap>;
  weaponsById: Map<string, ValorantWeapon>;
  isPreview?: boolean;
}

const SCENE_EXIT_MS = 410;

/**
 * Single Master 1920x1080 Broadcast Output (/overlay/live).
 * Renders whichever single scene is currently active (Map Veto, Agent Pick,
 * In-Game HUD, or After Match), or a 100% transparent canvas when all are OFF.
 * Automatically sequences smooth Exit -> Enter transitions whenever switching
 * between scenes so OBS needs only ONE Browser Source link.
 */
export function MasterBroadcastOverlay({
  state,
  agentsById,
  mapsById,
  weaponsById,
  isPreview = false,
}: MasterBroadcastOverlayProps) {
  const activeSource = getActiveOverlaySource(state.overlayVisibility);
  const [renderedSource, setRenderedSource] = useState<OverlaySourceKey | null>(
    activeSource
  );

  useEffect(() => {
    if (activeSource === renderedSource) return;

    // Switching from transparent (OFF) directly into a scene: mount immediately for entrance animation
    if (renderedSource === null) {
      setRenderedSource(activeSource);
      return;
    }

    // Switching from Scene A -> Scene B (or Scene A -> OFF):
    // Let Scene A finish its full directional exit animation before mounting Scene B
    const timer = setTimeout(() => {
      setRenderedSource(activeSource);
    }, SCENE_EXIT_MS);

    return () => clearTimeout(timer);
  }, [activeSource, renderedSource]);

  const effectiveState = useMemo<OverlayState>(() => {
    const isCurrentVisible =
      renderedSource !== null && renderedSource === activeSource;
    return {
      ...state,
      overlayVisibility: {
        ...state.overlayVisibility,
        mapVeto: renderedSource === "mapVeto" && isCurrentVisible,
        agentPick: renderedSource === "agentPick" && isCurrentVisible,
        inGame: renderedSource === "inGame" && isCurrentVisible,
        afterMatch: renderedSource === "afterMatch" && isCurrentVisible,
      },
    };
  }, [state, renderedSource, activeSource]);

  if (!renderedSource) {
    return (
      <div className="relative w-[1920px] h-[1080px] bg-transparent overflow-hidden pointer-events-none" />
    );
  }

  return (
    <div className="relative w-[1920px] h-[1080px] bg-transparent overflow-hidden">
      {renderedSource === "mapVeto" && (
        <MapVetoOverlay
          state={effectiveState}
          mapsById={mapsById}
          isPreview={isPreview}
        />
      )}
      {renderedSource === "agentPick" && (
        <AgentPickOverlay
          state={effectiveState}
          agentsById={agentsById}
          mapsById={mapsById}
          cropBar={false}
          isPreview={isPreview}
        />
      )}
      {renderedSource === "inGame" && (
        <InGameOverlay
          state={effectiveState}
          agentsById={agentsById}
          mapsById={mapsById}
          weaponsById={weaponsById}
          isPreview={isPreview}
        />
      )}
      {renderedSource === "afterMatch" && (
        <AfterMatchOverlay
          state={effectiveState}
          agentsById={agentsById}
          mapsById={mapsById}
          isPreview={isPreview}
        />
      )}
    </div>
  );
}
