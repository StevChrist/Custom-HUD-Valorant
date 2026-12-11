"use client";

import React from "react";
import { useOverlayStream } from "@/hooks/useOverlayStream";
import { MasterBroadcastOverlay } from "@/components/overlay/MasterBroadcastOverlay";
import { OverlayScaleWrapper } from "@/components/overlay/OverlayScaleWrapper";

export default function MasterLiveOverlayPage() {
  const { state, agentsById, mapsById, weaponsById } = useOverlayStream();

  if (!state) {
    return null;
  }

  return (
    <OverlayScaleWrapper width={1920} height={1080} align="center">
      <MasterBroadcastOverlay
        state={state}
        agentsById={agentsById}
        mapsById={mapsById}
        weaponsById={weaponsById}
      />
    </OverlayScaleWrapper>
  );
}
