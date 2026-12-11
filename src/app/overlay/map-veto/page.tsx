"use client";

import React from "react";
import { useOverlayStream } from "@/hooks/useOverlayStream";
import { MapVetoOverlay } from "@/components/overlay/MapVetoOverlay";
import { OverlayScaleWrapper } from "@/components/overlay/OverlayScaleWrapper";

export default function MapVetoOverlayPage() {
  const { state, mapsById } = useOverlayStream();

  if (!state) {
    return null;
  }

  return (
    <OverlayScaleWrapper width={1920} height={1080} align="center">
      <MapVetoOverlay state={state} mapsById={mapsById} />
    </OverlayScaleWrapper>
  );
}
