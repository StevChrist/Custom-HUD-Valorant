"use client";

import React from "react";
import { useOverlayStream } from "@/hooks/useOverlayStream";
import { InGameOverlay } from "@/components/overlay/InGameOverlay";
import { OverlayScaleWrapper } from "@/components/overlay/OverlayScaleWrapper";

export default function InGameOverlayPage() {
  const { state, agentsById, mapsById, weaponsById } = useOverlayStream();

  if (!state) {
    return null;
  }

  return (
    <OverlayScaleWrapper width={1920} height={1080} align="center">
      <InGameOverlay
        state={state}
        agentsById={agentsById}
        mapsById={mapsById}
        weaponsById={weaponsById}
      />
    </OverlayScaleWrapper>
  );
}
