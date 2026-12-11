"use client";

import { useEffect } from "react";

export default function OverlayLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  useEffect(() => {
    document.documentElement.classList.add("obs-transparent");
    document.body.classList.add("obs-transparent");
    return () => {
      document.documentElement.classList.remove("obs-transparent");
      document.body.classList.remove("obs-transparent");
    };
  }, []);

  return (
    <div className="h-screen w-screen overflow-hidden bg-transparent select-none">
      {children}
    </div>
  );
}
