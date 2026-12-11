import type { Metadata, Viewport } from "next";
import { MobileHudDeck } from "@/components/control/MobileHudDeck";

export const metadata: Metadata = {
  title: "HUD Deck — VALORANT OBS Suite",
  description:
    "Mobile & Tablet Broadcast Stream Deck for OBS Master HUD Output, Tactical Timeouts, ACE & Round Win banners, and Live OBS Monitor.",
  appleWebApp: {
    capable: true,
    title: "HUD Deck",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#09090b",
};

export default function HudDeckPage() {
  return <MobileHudDeck />;
}
