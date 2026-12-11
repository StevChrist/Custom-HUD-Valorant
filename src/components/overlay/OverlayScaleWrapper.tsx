"use client";

import React, { useEffect, useRef, useState } from "react";

interface OverlayScaleWrapperProps {
  width?: number;
  height?: number;
  align?: "center" | "bottom";
  children: React.ReactNode;
}

/**
 * Renders a fixed broadcast artboard (e.g. 1920x1080) and scales it uniformly
 * to fit the host container or OBS Browser Source viewport cleanly.
 * At exact 1920x1080 in OBS, scale is strictly 1.0 (pixel-perfect).
 */
export function OverlayScaleWrapper({
  width = 1920,
  height = 1080,
  align = "center",
  children,
}: OverlayScaleWrapperProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const updateScale = () => {
      const el = containerRef.current;
      const vw = el ? el.clientWidth : window.innerWidth;
      const vh = el ? el.clientHeight : window.innerHeight;
      if (vw > 0 && vh > 0) {
        setScale(Math.min(vw / width, vh / height));
      }
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener("resize", updateScale);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateScale);
    };
  }, [width, height]);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden"
    >
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: align === "bottom" ? "auto" : "50%",
          bottom: align === "bottom" ? 0 : "auto",
          width: `${width}px`,
          height: `${height}px`,
          transform:
            align === "bottom"
              ? `translateX(-50%) scale(${scale})`
              : `translate(-50%, -50%) scale(${scale})`,
          transformOrigin: align === "bottom" ? "bottom center" : "center center",
        }}
      >
        {children}
      </div>
    </div>
  );
}
