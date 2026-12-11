"use client";

import React from "react";
import type { RoundWinType } from "@/types/overlay";

interface RoundWinGlyphProps {
  winType: RoundWinType;
  color: string;
  sizeClass?: string;
}

/**
 * Shared crisp Valorant Broadcast Round Win Icons
 * Used identically in both InGameOverlay (OBS Buy Phase) and InGameEditor (Control Panel).
 */
export function RoundWinGlyph({
  winType,
  color,
  sizeClass = "w-[22px] h-[22px]",
}: RoundWinGlyphProps) {
  if (winType === "detonated") {
    /* Bold Spike Detonated flame-burst silhouette */
    return (
      <svg
        viewBox="0 0 24 24"
        className={sizeClass}
        fill="none"
        style={{ filter: `drop-shadow(0 0 4px ${color}55)` }}
      >
        <path
          d="M12 2.2L14.3 9.2L18.4 5.4L16.8 11.4L21.5 10.6L18.2 15.8L20.5 19.6H3.5L5.8 15.8L2.5 10.6L7.2 11.4L5.6 5.4L9.7 9.2L12 2.2Z"
          fill={color}
        />
        <path
          d="M12 12.2L14.2 19.6H9.8L12 12.2Z"
          fill="#0a101b"
          fillOpacity="0.6"
        />
      </svg>
    );
  }
  if (winType === "defused") {
    /* Bold Defuse Pliers / Calipers silhouette */
    return (
      <svg
        viewBox="0 0 24 24"
        className={sizeClass}
        fill="none"
        style={{ filter: `drop-shadow(0 0 4px ${color}55)` }}
      >
        <path
          d="M10.4 3.2L12 6.8L13.6 3.2C15.5 4.8 16.4 7.4 15.4 10.1L14.3 12.1L18.4 20.6H14.8L12 14.8L9.2 20.6H5.6L9.7 12.1L8.6 10.1C7.6 7.4 8.5 4.8 10.4 3.2Z"
          fill={color}
        />
        <circle cx="12" cy="10.4" r="1.4" fill="#0a101b" />
      </svg>
    );
  }
  if (winType === "time") {
    /* Bold Filled Hourglass silhouette */
    return (
      <svg
        viewBox="0 0 24 24"
        className={sizeClass}
        fill="none"
        style={{ filter: `drop-shadow(0 0 4px ${color}55)` }}
      >
        <rect x="5" y="2.8" width="14" height="2.4" rx="0.6" fill={color} />
        <rect x="5" y="18.8" width="14" height="2.4" rx="0.6" fill={color} />
        <path
          d="M7 5.6H17L13.1 12L17 18.4H7L10.9 12L7 5.6Z"
          stroke={color}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <polygon points="9.2,17.2 14.8,17.2 12,13.2" fill={color} />
      </svg>
    );
  }
  /* Bold Elimination X-Target ring */
  return (
    <svg
      viewBox="0 0 24 24"
      className={sizeClass}
      fill="none"
      style={{ filter: `drop-shadow(0 0 4px ${color}55)` }}
    >
      <circle cx="12" cy="12" r="6.4" stroke={color} strokeWidth="2.4" />
      <path
        d="M5.2 5.2L18.8 18.8M18.8 5.2L5.2 18.8"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle
        cx="12"
        cy="12"
        r="2.2"
        fill="#0a101b"
        stroke={color}
        strokeWidth="1.6"
      />
    </svg>
  );
}
