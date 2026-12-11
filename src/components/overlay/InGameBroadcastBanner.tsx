"use client";

import React, { useEffect, useState } from "react";
import type { BroadcastBannerState, OverlayState } from "@/types/overlay";
import { deriveTeamTag } from "@/lib/stats";
import { getActiveOverlaySource } from "@/lib/overlay-visibility";
import { DefaultTournamentLogo, TeamLogoDisplay } from "./BroadcastLogos";

interface InGameBroadcastBannerProps {
  state: OverlayState;
  isHudExiting?: boolean;
}

const BANNER_EXIT_MS = 320;

function formatMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * 100% Original Championship Broadcast Banners for In-Game HUD:
 * 1. TACTICAL TIMEOUT (Calling Team ATK/DEF, Logo, Nick, Remaining Timeouts 0..2 + Live 60s Clock)
 * 2. ACE (Tournament Crest, ACE Kinetic Ribbon, Calling Team ATK/DEF, Logo, Nick)
 * 3. ROUND WIN (Tournament Crest, ROUND WIN Kinetic Ribbon, Winning Team ATK/DEF, Logo, Nick)
 */
export function InGameBroadcastBanner({
  state,
  isHudExiting = false,
}: InGameBroadcastBannerProps) {
  // Broadcast Banners (Timeout, ACE, Round Win) are strictly restricted to In-Game Live
  // (never rendered on In-Game Buy, Map Veto, Agent Pick, After Match, or OBS OFF).
  const isInGameLive =
    getActiveOverlaySource(state.overlayVisibility) === "inGame" &&
    state.inGame.phase !== "buy" &&
    !state.inGame.showTabOverview;
  const incoming = isInGameLive ? (state.inGame.activeBanner ?? null) : null;

  const isBannerStillLive = (b: BroadcastBannerState | null): boolean => {
    if (!b) return false;
    if (b.durationMs === null) return true;
    return Date.now() < b.triggeredAt + b.durationMs;
  };

  const [rendered, setRendered] = useState<BroadcastBannerState | null>(() =>
    isBannerStillLive(incoming) ? incoming : null
  );
  const [exiting, setExiting] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number>(60);

  // Lifecycle: smooth entrance, auto-expiration, and smooth exit
  useEffect(() => {
    if (!incoming || !isBannerStillLive(incoming)) {
      if (!rendered) return;
      setExiting(true);
      const t = setTimeout(() => {
        setRendered(null);
        setExiting(false);
      }, BANNER_EXIT_MS);
      return () => clearTimeout(t);
    }

    setExiting(false);
    setRendered(incoming);

    if (incoming.durationMs === null) return;

    const msLeft = Math.max(
      0,
      incoming.triggeredAt + incoming.durationMs - Date.now()
    );
    const expireTimer = setTimeout(() => {
      setExiting(true);
      setTimeout(() => {
        setRendered((curr) =>
          curr?.triggeredAt === incoming.triggeredAt ? null : curr
        );
        setExiting(false);
      }, BANNER_EXIT_MS);
    }, msLeft);

    return () => clearTimeout(expireTimer);
  }, [incoming?.triggeredAt, incoming?.type, incoming?.team, incoming?.durationMs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live countdown ticker for Tactical Timeout
  useEffect(() => {
    if (!rendered || rendered.type !== "timeout" || !rendered.durationMs) return;
    const updateTick = () => {
      const left = Math.max(
        0,
        (rendered.triggeredAt + rendered.durationMs! - Date.now()) / 1000
      );
      setRemainingSec(left);
    };
    updateTick();
    const interval = setInterval(updateTick, 200);
    return () => clearInterval(interval);
  }, [rendered]);

  if (!rendered) return null;

  const isLeft = rendered.team === "left";
  const team = isLeft ? state.leftTeam : state.rightTeam;
  const teamColor = isLeft
    ? state.theme.teamLeftBar
    : state.theme.teamRightBar;
  const teamTag = deriveTeamTag(team.name, team.shortTag);
  const bannerSide = rendered.side ?? team.side;
  const accentGold = state.theme.accentPrimary;
  const isAnimatingOut = exiting || isHudExiting;

  // =========================================================================
  // 1. TACTICAL TIMEOUT — Original Chamfered Architectural Slab
  // =========================================================================
  if (rendered.type === "timeout") {
    const remainingTimeouts = isLeft
      ? state.inGame.leftTimeoutsRemaining
      : state.inGame.rightTimeoutsRemaining;
    const maxTimeouts = 2;

    const renderWingPips = (side: "left" | "right") => (
      <div
        className="w-[74px] shrink-0 flex flex-col items-center justify-center gap-2.5 bg-[#070b14]/95 border-white/10"
        style={{
          borderRight:
            side === "left" ? "1px solid rgba(255,255,255,0.09)" : "none",
          borderLeft:
            side === "right" ? "1px solid rgba(255,255,255,0.09)" : "none",
        }}
      >
        <div className="flex flex-col items-center gap-2">
          {Array.from({ length: maxTimeouts }).map((_, idx) => {
            const lit = idx < remainingTimeouts;
            return (
              <span
                key={`to-pip-${side}-${idx}`}
                className="w-[14px] h-[28px] transition-all duration-300"
                style={{
                  clipPath:
                    "polygon(3px 0, 100% 0, 100% calc(100% - 3px), calc(100% - 3px) 100%, 0 100%, 0 3px)",
                  backgroundColor: lit ? "#FFFFFF" : "rgba(255,255,255,0.11)",
                  border: lit
                    ? `1px solid ${teamColor}`
                    : "1px solid rgba(255,255,255,0.16)",
                  boxShadow: lit ? `0 0 12px ${teamColor}aa` : "none",
                }}
              />
            );
          })}
        </div>
        <span className="font-numeral font-bold text-[12px] tracking-wider text-white/65">
          {remainingTimeouts}/{maxTimeouts}
        </span>
      </div>
    );

    return (
      <div className="absolute inset-0 z-40 pointer-events-none">
        {/* Full-screen subtle gray dimming wash so the centered TIMEOUT slab stands out */}
        <div
          key={`banner-to-bg-${rendered.triggeredAt}`}
          className={`absolute inset-0 ${
            isAnimatingOut ? "animate-hud-exit" : "animate-after-backdrop"
          }`}
          style={{
            background:
              "radial-gradient(ellipse at 50% 24%, rgba(39, 39, 46, 0.28) 0%, rgba(24, 24, 29, 0.46) 56%, rgba(18, 18, 22, 0.56) 100%)",
          }}
        />

        <div className="relative z-10 mt-[156px] w-full flex justify-center">
          <div
            key={`banner-to-${rendered.triggeredAt}`}
            className={`relative w-[780px] ${
              isAnimatingOut
                ? "animate-broadcast-banner-out"
                : "animate-broadcast-banner-in"
            }`}
          >
          {/* Main Chamfered Tactical Frame */}
          <div
            className="relative flex items-stretch overflow-hidden border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.78)]"
            style={{
              background: "#080c17",
              clipPath:
                "polygon(22px 0, calc(100% - 22px) 0, 100% 22px, 100% calc(100% - 22px), calc(100% - 22px) 100%, 22px 100%, 0 calc(100% - 22px), 0 22px)",
            }}
          >
            {/* Outer Team Accent Edge Blades */}
            <div
              className="w-[6px] shrink-0"
              style={{
                backgroundColor: teamColor,
                boxShadow: `0 0 18px ${teamColor}`,
              }}
            />

            {/* Left Remaining Timeout Pips */}
            {renderWingPips("left")}

            {/* Center Editorial Core */}
            <div className="relative flex-1 px-8 py-5 flex flex-col items-center justify-center overflow-hidden">
              {/* Atmospheric Team Spotlight & Architectural Diagonal Texture */}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `radial-gradient(ellipse at 50% 48%, ${teamColor}36 0%, rgba(8,12,23,0.92) 72%)`,
                }}
              />
              <div
                className="absolute inset-0 pointer-events-none opacity-[0.045]"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(-45deg, #ffffff 0px, #ffffff 1px, transparent 1px, transparent 22px)",
                }}
              />

              {/* Subtle Giant Watermark */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
                <span className="font-broadcast font-black uppercase text-[134px] leading-none tracking-[0.12em] text-white opacity-[0.04] whitespace-nowrap">
                  TIMEOUT
                </span>
              </div>

              {/* Top Eyebrow + Live 60s Timer Pill */}
              <div className="relative z-10 w-full flex items-center justify-between mb-1">
                <span
                  className="font-broadcast font-bold uppercase text-[12px] tracking-[0.26em]"
                  style={{ color: teamColor }}
                >
                  TACTICAL PAUSE
                </span>

                <span
                  className="px-2.5 py-0.5 font-numeral font-extrabold text-[15px] tracking-wider bg-black/60 border tabular-nums"
                  style={{
                    borderColor: `${accentGold}77`,
                    color: accentGold,
                  }}
                >
                  {formatMmSs(remainingSec)}
                </span>
              </div>

              {/* Monumental TIMEOUT Headline */}
              <div className="relative z-10 font-broadcast font-black uppercase text-[62px] leading-[0.95] tracking-[0.14em] text-white drop-shadow-[0_6px_20px_rgba(0,0,0,0.85)]">
                TIMEOUT
              </div>

              {/* Calling Team Identity + Remaining Readout */}
              <div className="relative z-10 mt-3.5 flex items-center gap-3.5 px-5 py-1.5 bg-[#050811]/90 border border-white/12">
                <span
                  className="px-2 py-0.5 font-broadcast font-bold uppercase text-[13px] tracking-[0.16em]"
                  style={{
                    backgroundColor: `${teamColor}26`,
                    color: teamColor,
                    border: `1px solid ${teamColor}88`,
                  }}
                >
                  {team.side}
                </span>

                <TeamLogoDisplay
                  logoUrl={team.logoUrl}
                  teamName={team.name}
                  accentColor={teamColor}
                  sizeClass="w-[26px] h-[26px]"
                />

                <span className="font-broadcast font-bold uppercase text-[22px] leading-none tracking-[0.1em] text-white">
                  {teamTag}
                </span>

                <span className="w-[1px] h-4 bg-white/20" />

                <span className="font-broadcast font-bold uppercase text-[12px] tracking-[0.18em] text-white/75">
                  {remainingTimeouts > 0
                    ? `${remainingTimeouts} LEFT`
                    : "0 LEFT"}
                </span>
              </div>
            </div>

            {/* Right Remaining Timeout Pips (Symmetrical) */}
            {renderWingPips("right")}

            <div
              className="w-[6px] shrink-0"
              style={{
                backgroundColor: teamColor,
                boxShadow: `0 0 18px ${teamColor}`,
              }}
            />
          </div>
        </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2 & 3. ACE & ROUND WIN — Original Angular Championship Kinetic Banners
  // =========================================================================
  const isAce = rendered.type === "ace";
  const headline = isAce ? "ACE" : "ROUND WIN";
  const eyebrow = isAce
    ? "5× ELIMINATION"
    : `ROUND ${String(rendered.roundNumber ?? state.inGame.roundNumber).padStart(2, "0")}`;

  return (
    <div className="absolute top-[146px] inset-x-0 z-40 flex justify-center pointer-events-none">
      <div
        key={`banner-${rendered.type}-${rendered.triggeredAt}`}
        className={`relative w-[720px] flex flex-col items-center ${
          isAnimatingOut
            ? "animate-broadcast-banner-out"
            : "animate-broadcast-banner-in"
        }`}
      >
        {/* Top Floating Octagonal Tournament Crest */}
        <div
          className="relative z-20 -mb-[18px] px-5 h-[44px] flex items-center justify-center bg-[#090d18] border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.85)]"
          style={{
            borderTop: `2px solid ${isAce ? accentGold : teamColor}`,
            clipPath:
              "polygon(12px 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%, 0 12px)",
          }}
        >
          {state.theme.tournamentLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={state.theme.tournamentLogoUrl}
              alt="Tournament"
              className="max-h-[28px] max-w-[110px] object-contain"
            />
          ) : (
            <DefaultTournamentLogo
              accent={isAce ? accentGold : teamColor}
              className="h-[24px] w-auto"
            />
          )}
        </div>

        {/* Main Kinetic Chamfered Blade Ribbon */}
        <div
          className="relative z-10 w-full py-6 px-12 flex flex-col items-center justify-center overflow-hidden shadow-[0_22px_58px_rgba(0,0,0,0.8)]"
          style={{
            background: isAce
              ? `linear-gradient(90deg, rgba(8,12,22,0.92) 0%, ${teamColor}cc 30%, ${teamColor}ee 50%, ${teamColor}cc 70%, rgba(8,12,22,0.92) 100%)`
              : `linear-gradient(90deg, rgba(8,12,22,0.9) 0%, ${teamColor}bb 26%, ${teamColor}dd 50%, ${teamColor}bb 74%, rgba(8,12,22,0.9) 100%)`,
            clipPath:
              "polygon(36px 0, calc(100% - 36px) 0, 100% 50%, calc(100% - 36px) 100%, 36px 100%, 0 50%)",
          }}
        >
          {/* Top & Bottom Precision Laser Edges */}
          <div
            className="absolute top-0 inset-x-[36px] h-[2px]"
            style={{
              background: isAce
                ? `linear-gradient(90deg, transparent, ${accentGold}, #ffffff, ${accentGold}, transparent)`
                : `linear-gradient(90deg, transparent, #ffffffcc, transparent)`,
            }}
          />
          <div
            className="absolute bottom-0 inset-x-[36px] h-[2px]"
            style={{
              background: isAce
                ? `linear-gradient(90deg, transparent, ${accentGold}, #ffffff, ${accentGold}, transparent)`
                : `linear-gradient(90deg, transparent, #ffffffaa, transparent)`,
            }}
          />

          {/* Subtle Architectural Scanlines */}
          <div
            className="absolute inset-0 pointer-events-none opacity-[0.07]"
            style={{
              backgroundImage:
                "repeating-linear-gradient(-45deg, #ffffff 0px, #ffffff 1px, transparent 1px, transparent 18px)",
            }}
          />

          {/* Diagonal Kinetic Light Sweep */}
          <div
            className="pointer-events-none absolute inset-y-0 w-32 animate-val-lock-sweep"
            style={{
              background:
                "linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent)",
            }}
          />

          {/* Micro Eyebrow */}
          <span
            className="relative z-10 font-broadcast font-bold uppercase text-[12px] tracking-[0.32em] mb-0.5"
            style={{
              color: isAce ? "#fff4cc" : "rgba(255,255,255,0.85)",
              textShadow: "0 2px 8px rgba(0,0,0,0.65)",
            }}
          >
            {eyebrow}
          </span>

          {/* Giant Headline (ACE / ROUND WIN) */}
          <div
            className={`relative z-10 font-broadcast font-black uppercase leading-none text-white ${
              isAce
                ? "text-[76px] tracking-[0.2em]"
                : "text-[64px] tracking-[0.14em]"
            }`}
            style={{
              textShadow: "0 6px 24px rgba(0,0,0,0.7)",
            }}
          >
            {headline}
          </div>
        </div>

        {/* Lower Stepped Identity Plinth (Position ATK/DEF + Team Logo + Team Nick) */}
        <div
          className="relative z-20 -mt-[4px] min-w-[360px] h-[48px] px-8 border-b border-x border-white/15 flex items-center justify-center gap-4 shadow-[0_14px_34px_rgba(0,0,0,0.8)]"
          style={{
            backgroundColor: "#080c17",
            borderBottom: `3px solid ${isAce ? accentGold : teamColor}`,
            clipPath:
              "polygon(0 0, 100% 0, calc(100% - 16px) 100%, 16px 100%)",
          }}
        >
          <span
            className="font-broadcast font-bold uppercase text-[17px] tracking-[0.18em]"
            style={{ color: teamColor }}
          >
            {bannerSide}
          </span>

          <span className="w-[1px] h-5 bg-white/20" />

          <TeamLogoDisplay
            logoUrl={team.logoUrl}
            teamName={team.name}
            accentColor={teamColor}
            sizeClass="w-[28px] h-[28px]"
          />

          <span className="font-broadcast font-bold uppercase text-[24px] leading-none tracking-[0.12em] text-white">
            {teamTag}
          </span>
        </div>
      </div>
    </div>
  );
}
