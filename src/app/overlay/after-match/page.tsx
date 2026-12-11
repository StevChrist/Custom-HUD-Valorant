"use client";

import React from "react";
import { useOverlayStream } from "@/hooks/useOverlayStream";
import { AfterMatchOverlay } from "@/components/overlay/AfterMatchOverlay";
import { OverlayScaleWrapper } from "@/components/overlay/OverlayScaleWrapper";

export default function AfterMatchOverlayPage() {
  const { state, agentsById, mapsById } = useOverlayStream();

  if (!state) {
    return null;
  }

  return (
    <OverlayScaleWrapper width={1920} height={1080} align="center">
      <AfterMatchOverlay
        state={state}
        agentsById={agentsById}
        mapsById={mapsById}
      />
    </OverlayScaleWrapper>
  );
}
