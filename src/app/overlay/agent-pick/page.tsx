"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useOverlayStream } from "@/hooks/useOverlayStream";
import { AgentPickOverlay } from "@/components/overlay/AgentPickOverlay";
import { OverlayScaleWrapper } from "@/components/overlay/OverlayScaleWrapper";

function AgentPickPageContent() {
  const searchParams = useSearchParams();
  const cropBar = searchParams.get("crop") === "bar";
  const { state, agentsById, mapsById } = useOverlayStream();

  if (!state) {
    return null;
  }

  return (
    <OverlayScaleWrapper
      width={1920}
      height={cropBar ? 368 : 1080}
      align={cropBar ? "center" : "bottom"}
    >
      <AgentPickOverlay
        state={state}
        agentsById={agentsById}
        mapsById={mapsById}
        cropBar={cropBar}
      />
    </OverlayScaleWrapper>
  );
}

export default function AgentPickOverlayPage() {
  return (
    <Suspense fallback={null}>
      <AgentPickPageContent />
    </Suspense>
  );
}
