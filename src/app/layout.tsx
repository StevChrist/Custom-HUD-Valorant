import type { Metadata } from "next";
import { Chakra_Petch, Inter, Oxanium } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const chakra = Chakra_Petch({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-chakra",
  display: "swap",
});

const oxanium = Oxanium({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-oxanium",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Custom HUD — Valorant OBS Broadcast",
  description:
    "Real-time OBS Browser Source overlays for Valorant Map Veto, Agent Pick, In-Game HUD, and After Match Results",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${chakra.variable} ${oxanium.variable}`}
    >
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
