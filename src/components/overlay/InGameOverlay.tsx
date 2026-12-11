"use client";

import React, { useEffect, useState } from "react";
import type {
  OverlayState,
  PlayerSlot,
  SeriesMapEntry,
  ValorantAgent,
  ValorantMap,
  ValorantWeapon,
} from "@/types/overlay";
import {
  deriveTeamTag,
  getActivePlayers,
  getSeriesTargetWins,
  splitWatermarkLines,
} from "@/lib/stats";
import { formatBroadcastTimer, getLiveRemainingSeconds } from "@/lib/timer";
import { getOvertimeRoundWindow } from "@/lib/valorant-rules";
import { useOverlayEntrance } from "@/hooks/useOverlayEntrance";
import {
  DefaultTournamentLogo,
  OriginalBroadcastEmblem,
  TeamLogoDisplay,
} from "./BroadcastLogos";
import { RoundWinGlyph } from "./RoundWinGlyph";
import { InGameBroadcastBanner } from "./InGameBroadcastBanner";

interface InGameOverlayProps {
  state: OverlayState;
  agentsById: Map<string, ValorantAgent>;
  mapsById: Map<string, ValorantMap>;
  weaponsById: Map<string, ValorantWeapon>;
  isPreview?: boolean;
}

/** Compact icon-only Spike emblem (no text, clean geometric tactical mark) */
function SpikeIconOnly({
  className = "w-6 h-6",
  color = "#facc15",
}: {
  className?: string;
  color?: string;
}) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Spike"
    >
      {/* Inverted tactical spike core silhouette */}
      <polygon
        points="4,6 24,6 14,24"
        fill="#141107"
        fillOpacity="0.92"
        stroke={color}
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      <polygon points="14,10.2 17.6,12.3 17.6,16.5 14,18.6 10.4,16.5 10.4,12.3" stroke={color} strokeWidth="1.5" fill={color} fillOpacity="0.22" />
      <circle cx="14" cy="14.4" r="2.1" fill={color} />
    </svg>
  );
}

interface WeaponOpticalSpec {
  height: number;
  aspect: number;
  rightPad: number;
}

const WEAPON_OPTICAL_SPECS: Record<string, WeaponOpticalSpec> = {
  classic: { height: 19, aspect: 2.67, rightPad: 0.285 },
  frenzy: { height: 19, aspect: 2.67, rightPad: 0.273 },
  sheriff: { height: 15, aspect: 2.67, rightPad: 0.168 },
  bandit: { height: 15, aspect: 1.83, rightPad: 0.074 },
  ghost: { height: 16, aspect: 2.67, rightPad: 0.004 },
  shorty: { height: 16, aspect: 2.67, rightPad: 0.004 },
  melee: { height: 19, aspect: 2.67, rightPad: 0.0 },
  spectre: { height: 18, aspect: 2.67, rightPad: 0.004 },
  stinger: { height: 18, aspect: 2.67, rightPad: 0.02 },
  vandal: { height: 20, aspect: 4.0, rightPad: 0.109 },
  phantom: { height: 18, aspect: 4.0, rightPad: 0.003 },
  bulldog: { height: 19, aspect: 4.0, rightPad: 0.099 },
  guardian: { height: 19, aspect: 4.0, rightPad: 0.005 },
  warden: { height: 19, aspect: 3.66, rightPad: 0.014 },
  bucky: { height: 20, aspect: 4.0, rightPad: 0.005 },
  judge: { height: 19, aspect: 4.0, rightPad: 0.089 },
  marshal: { height: 18, aspect: 5.33, rightPad: 0.004 },
  operator: { height: 18, aspect: 5.33, rightPad: 0.035 },
  outlaw: { height: 18, aspect: 5.33, rightPad: 0.066 },
  ares: { height: 18, aspect: 5.33, rightPad: 0.033 },
  odin: { height: 19, aspect: 4.0, rightPad: 0.06 },
};

/**
 * Computes exact optical height and transparent right-margin compensation so every weapon
 * has uniform visual proportion AND its visible tip aligns flush under K/D/A & Credits.
 */
function getWeaponOpticalLayout(
  weapon: ValorantWeapon | undefined,
  context: "sidebar" | "tab" = "sidebar"
): { height: number; edgeTrimPx: number } {
  const scale = context === "tab" ? 1.14 : 1;
  const maxWidth = context === "tab" ? 100 : 88;
  const key = weapon?.displayName.trim().toLowerCase() ?? "";
  const spec = WEAPON_OPTICAL_SPECS[key] ?? {
    height: 18,
    aspect: 3.5,
    rightPad: 0.04,
  };
  const height = Math.round(spec.height * scale);
  const renderedWidth = Math.min(maxWidth, height * spec.aspect);
  const edgeTrimPx = Math.round(renderedWidth * spec.rightPad);
  return { height, edgeTrimPx };
}

function ShieldMicroIcon({
  armor,
  large = false,
  showZero = false,
}: {
  armor: number;
  large?: boolean;
  showZero?: boolean;
}) {
  if (armor <= 0 && !showZero) return null;
  const isEmpty = armor <= 0;
  const isHeavy = armor >= 35;
  return (
    <span
      className={`inline-flex items-center gap-1 font-numeral font-bold tabular-nums ${
        isEmpty ? "text-slate-500/55" : "text-slate-200"
      } ${large ? "text-[13px]" : "text-[11px]"}`}
    >
      <svg
        viewBox="0 0 16 16"
        className={`${large ? "w-4 h-4" : "w-3.5 h-3.5"} shrink-0`}
        fill="none"
      >
        <path
          d="M8 1.5L13.5 3.6V7.8C13.5 11 11.2 13.4 8 14.5C4.8 13.4 2.5 11 2.5 7.8V3.6L8 1.5Z"
          fill={isHeavy ? "#e2e8f0" : "none"}
          fillOpacity={isHeavy ? "0.3" : "0"}
          stroke={isEmpty ? "#64748b" : "#e2e8f0"}
          strokeWidth="1.4"
        />
      </svg>
      <span>{armor}</span>
    </span>
  );
}

function formatCredits(amount: number): string {
  return Math.max(0, Math.trunc(amount)).toLocaleString("en-US");
}

/** Minimalist LOGO-ONLY team mark (no text/abbreviations — pure emblem or uploaded logo!) */
function MicroTeamLogoOnly({
  logoUrl,
  teamName,
  accentColor,
  side,
  dimmed = false,
  winnerGlow = false,
}: {
  logoUrl: string | null;
  teamName: string;
  accentColor: string;
  side: "left" | "right";
  dimmed?: boolean;
  winnerGlow?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center justify-center w-[20px] h-[20px] shrink-0 transition-all ${
        dimmed ? "opacity-35 grayscale" : "opacity-100"
      }`}
      style={
        winnerGlow
          ? { filter: `drop-shadow(0 0 6px ${accentColor})` }
          : undefined
      }
      title={teamName}
    >
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt={teamName}
          className="max-w-full max-h-full object-contain"
        />
      ) : side === "left" ? (
        /* Clean minimalist left team emblem (shield crest, zero letters) */
        <svg viewBox="0 0 20 20" className="w-[17px] h-[17px]" fill="none">
          <path
            d="M10 1.8L17 4.6V10C17 14 14 17 10 18.5C6 17 3 14 3 10V4.6L10 1.8Z"
            fill={dimmed ? "#64748b" : accentColor}
            fillOpacity={dimmed ? "0.28" : "0.3"}
            stroke={dimmed ? "#94a3b8" : accentColor}
            strokeWidth="1.8"
          />
          <polygon
            points="10,5.5 13,10 10,14.5 7,10"
            fill={dimmed ? "#94a3b8" : accentColor}
          />
        </svg>
      ) : (
        /* Clean minimalist right team emblem (winged diamond crest, zero letters) */
        <svg viewBox="0 0 20 20" className="w-[17px] h-[17px]" fill="none">
          <polygon
            points="10,1.8 18.2,10 10,18.2 1.8,10"
            fill={dimmed ? "#64748b" : accentColor}
            fillOpacity={dimmed ? "0.28" : "0.3"}
            stroke={dimmed ? "#94a3b8" : accentColor}
            strokeWidth="1.8"
          />
          <circle
            cx="10"
            cy="10"
            r="3"
            fill={dimmed ? "#94a3b8" : accentColor}
          />
        </svg>
      )}
    </span>
  );
}

/**
 * TAB-Verified Sidebar Player Card:
 * - Zero HP clutter
 * - Dead (!alive) smoothly turns desaturated gray
 * - Compact icon-only Spike floats outside via absolute positioning (cards stay 100% aligned!)
 */
function SidebarPlayerCard({
  player,
  agent,
  weapon,
  side,
  teamColor,
  accentPrimary,
  isSpectated,
}: {
  player: PlayerSlot;
  agent: ValorantAgent | undefined;
  weapon: ValorantWeapon | undefined;
  side: "left" | "right";
  teamColor: string;
  accentPrimary: string;
  isSpectated: boolean;
}) {
  const isRight = side === "right";
  const isDead = !player.alive;
  const isUltReady = player.ultPoints >= player.ultMax;
  const showSpikeIcon = player.hasSpike && !isDead;
  const ultAbility = agent?.abilities[3];

  const clipPath = isRight
    ? "polygon(12px 0, 100% 0, 100% 100%, 0 100%, 0 12px)"
    : "polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%)";

  const borderColor = isDead
    ? "rgba(148, 163, 184, 0.22)"
    : isSpectated
      ? accentPrimary
      : "rgba(255,255,255,0.12)";

  const weaponOptical = getWeaponOpticalLayout(weapon, "sidebar");

  return (
    <div className="relative w-[310px] h-[86px]">
      {/* Compact Icon-Only Spike floats cleanly OUTSIDE the card so all 5 cards remain 100% flush! */}
      {showSpikeIcon && (
        <div
          className="absolute top-1/2 -translate-y-1/2 z-30 pointer-events-none flex items-center justify-center"
          style={
            isRight
              ? { right: "calc(100% + 12px)" }
              : { left: "calc(100% + 12px)" }
          }
        >
          <SpikeIconOnly
            className="w-[27px] h-[27px] drop-shadow-[0_0_9px_rgba(250,204,21,0.88)]"
            color="#facc15"
          />
        </div>
      )}

      {/* Main Player Card (Alive: crisp 310×86px; Dead: VCT two-tone smoky gray gradient dissolving to 0% transparent!) */}
      <div
        className={`relative w-full h-full overflow-hidden transition-all duration-300 flex ${
          isRight ? "flex-row-reverse" : "flex-row"
        } ${isDead ? "grayscale" : ""}`}
        style={
          isDead
            ? {
                background: isRight
                  ? "linear-gradient(270deg, rgba(46, 51, 60, 0.94) 0%, rgba(46, 51, 60, 0.84) 50%, rgba(46, 51, 60, 0.38) 76%, rgba(46, 51, 60, 0) 100%)"
                  : "linear-gradient(90deg, rgba(46, 51, 60, 0.94) 0%, rgba(46, 51, 60, 0.84) 50%, rgba(46, 51, 60, 0.38) 76%, rgba(46, 51, 60, 0) 100%)",
                WebkitMaskImage: isRight
                  ? "linear-gradient(270deg, #000000 0%, #000000 62%, rgba(0,0,0,0.45) 84%, transparent 100%)"
                  : "linear-gradient(90deg, #000000 0%, #000000 62%, rgba(0,0,0,0.45) 84%, transparent 100%)",
                maskImage: isRight
                  ? "linear-gradient(270deg, #000000 0%, #000000 62%, rgba(0,0,0,0.45) 84%, transparent 100%)"
                  : "linear-gradient(90deg, #000000 0%, #000000 62%, rgba(0,0,0,0.45) 84%, transparent 100%)",
                border: "none",
                boxShadow: "none",
              }
            : {
                clipPath,
                backgroundColor: "rgba(10, 14, 25, 0.92)",
                border: `1px solid ${borderColor}`,
                boxShadow: isSpectated
                  ? `0 0 18px ${accentPrimary}44, inset 0 0 14px ${accentPrimary}18`
                  : "0 4px 16px rgba(0,0,0,0.48)",
              }
        }
      >
        {/* Outer Team Accent Strip (Subtle muted slate when dead) */}
        <div
          className="w-[4px] h-full shrink-0 transition-colors duration-300"
          style={{
            backgroundColor: isDead
              ? "rgba(148, 163, 184, 0.38)"
              : isSpectated
                ? accentPrimary
                : teamColor,
          }}
        />

        {/* Agent Square Portrait (Compact 78×86px, Clean without ULT READY text ribbon!) */}
        <div
          className={`relative w-[78px] h-full shrink-0 overflow-hidden ${
            isDead ? "bg-[#22262e]/85" : "bg-[#121829]/80"
          }`}
        >
          {agent ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={agent.displayIcon}
              alt={agent.displayName}
              className={`w-full h-full object-cover transition-all duration-300 ${
                isRight ? "scale-x-[-1]" : ""
              } ${isDead ? "brightness-75 contrast-95 opacity-85" : ""}`}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[11px] text-white/30 font-broadcast">
              N/A
            </div>
          )}
        </div>

        {isDead ? (
          /* DEAD STATE: Exact VCT Two-Tone Smoky Gray Fade-Out Layout (like KRX reference!) */
          <div className="flex-1 min-w-0 flex flex-col">
            {/* Upper Deeper Charcoal Name Band */}
            <div
              className={`h-[40px] px-3 flex items-center ${
                isRight ? "justify-end text-right" : "justify-start text-left"
              }`}
              style={{
                background: isRight
                  ? "linear-gradient(270deg, rgba(28, 32, 39, 0.92) 0%, rgba(28, 32, 39, 0.72) 60%, rgba(28, 32, 39, 0) 100%)"
                  : "linear-gradient(90deg, rgba(28, 32, 39, 0.92) 0%, rgba(28, 32, 39, 0.72) 60%, rgba(28, 32, 39, 0) 100%)",
              }}
            >
              <span className="font-broadcast font-bold uppercase tracking-[0.04em] text-[19px] leading-none text-white/85 truncate max-w-[165px]">
                {player.name || "PLAYER"}
              </span>
            </div>

            {/* Subtle Dark Split Hairline Fading Out */}
            <div
              className="w-full h-[2px] shrink-0"
              style={{
                background: isRight
                  ? "linear-gradient(270deg, rgba(12, 15, 20, 0.75) 0%, rgba(12, 15, 20, 0.35) 65%, transparent 100%)"
                  : "linear-gradient(90deg, rgba(12, 15, 20, 0.75) 0%, rgba(12, 15, 20, 0.35) 65%, transparent 100%)",
              }}
            />

            {/* Lower Lighter Slate Stats Band (Ult + K/D/A + Credits tucked cleanly inside opaque zone!) */}
            <div
              className={`flex-1 px-3 flex items-center gap-3 ${
                isRight ? "flex-row-reverse justify-start" : "flex-row justify-start"
              }`}
              style={{
                background: isRight
                  ? "linear-gradient(270deg, rgba(60, 66, 76, 0.88) 0%, rgba(56, 62, 72, 0.68) 62%, rgba(56, 62, 72, 0) 100%)"
                  : "linear-gradient(90deg, rgba(60, 66, 76, 0.88) 0%, rgba(56, 62, 72, 0.68) 62%, rgba(56, 62, 72, 0) 100%)",
              }}
            >
              <div className="font-numeral font-bold text-[15px] leading-none tracking-wide text-white/80 tabular-nums shrink-0">
                <span>{player.kills}</span>
                <span className="text-white/40 mx-0.5">/</span>
                <span>{player.deaths}</span>
                <span className="text-white/40 mx-0.5">/</span>
                <span>{player.assists}</span>
              </div>

              <span className="font-numeral font-bold text-[14px] leading-none text-white/75 tabular-nums shrink-0">
                ¤{formatCredits(player.credits)}
              </span>

              {ultAbility && (
                <div className="flex items-center gap-1 opacity-65 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={ultAbility.displayIcon}
                    alt={ultAbility.displayName}
                    className="w-[14px] h-[14px] object-contain"
                  />
                  <span className="font-numeral font-bold text-[11px] leading-none text-white/75 tabular-nums">
                    {isUltReady ? "RDY" : `${player.ultPoints}/${player.ultMax}`}
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ALIVE STATE: Strict Fixed Columns + Flush Weapon Edge under K/D/A & Credits! */
          <div className="flex-1 min-w-0 px-2.5 py-1.5 flex flex-col justify-between">
            {/* Row 1: Player IGN + Fixed-Width K/D/A */}
            <div
              className={`flex items-center justify-between gap-1.5 ${
                isRight ? "flex-row-reverse" : "flex-row"
              }`}
            >
              <span
                className={`flex-1 min-w-0 font-broadcast font-bold uppercase tracking-[0.03em] text-[18px] leading-none truncate text-white ${
                  isRight ? "text-right" : "text-left"
                }`}
              >
                {player.name || "PLAYER"}
              </span>

              <div
                className={`w-[62px] font-numeral font-bold text-[15px] leading-none shrink-0 tracking-wide tabular-nums text-white ${
                  isRight ? "text-left" : "text-right"
                }`}
              >
                <span>{player.kills}</span>
                <span className="text-white/35 mx-0.5">/</span>
                <span>{player.deaths}</span>
                <span className="text-white/35 mx-0.5">/</span>
                <span className="opacity-80">{player.assists}</span>
              </div>
            </div>

            {/* Hairline Divider */}
            <div
              className="w-full h-[1px]"
              style={{
                background: isRight
                  ? `linear-gradient(270deg, ${teamColor}66, transparent)`
                  : `linear-gradient(90deg, ${teamColor}66, transparent)`,
              }}
            />

            {/* Row 2: Fixed-Width Ult Box (72px) + Flush-Edge Weapon Slot (88px) */}
            <div
              className={`flex items-center justify-between gap-2 ${
                isRight ? "flex-row-reverse" : "flex-row"
              }`}
            >
              <div
                className="w-[72px] h-[22px] flex items-center justify-center gap-1.5 rounded-sm border shrink-0"
                style={{
                  borderColor: isUltReady
                    ? accentPrimary
                    : "rgba(255,255,255,0.14)",
                  backgroundColor: isUltReady
                    ? `${accentPrimary}22`
                    : "rgba(255,255,255,0.05)",
                }}
              >
                {ultAbility && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={ultAbility.displayIcon}
                    alt={ultAbility.displayName}
                    className={`w-[14px] h-[14px] object-contain shrink-0 ${
                      isUltReady ? "opacity-100" : "opacity-50"
                    }`}
                  />
                )}
                <span
                  className="font-numeral font-bold text-[11px] leading-none tabular-nums"
                  style={{
                    color: isUltReady
                      ? accentPrimary
                      : "rgba(255,255,255,0.7)",
                  }}
                >
                  {isUltReady ? "READY" : `${player.ultPoints}/${player.ultMax}`}
                </span>
              </div>

              {/* Weapon tip aligned DEAD FLUSH under the outer edge of K/D/A & Credits */}
              <div
                className={`w-[88px] h-[22px] flex items-center shrink-0 overflow-visible ${
                  isRight ? "justify-start" : "justify-end"
                }`}
              >
                {weapon?.killStreamIcon && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={weapon.killStreamIcon}
                    alt={weapon.displayName}
                    className={`max-w-[88px] object-contain opacity-95 ${
                      isRight ? "scale-x-[-1]" : ""
                    }`}
                    style={{
                      height: `${weaponOptical.height}px`,
                      marginRight: isRight
                        ? undefined
                        : `-${weaponOptical.edgeTrimPx}px`,
                      marginLeft: isRight
                        ? `-${weaponOptical.edgeTrimPx}px`
                        : undefined,
                    }}
                  />
                )}
              </div>
            </div>

            {/* Row 3: Fixed-Width Shield Column (72px) + Flush-Edge Credits Column (88px) */}
            <div
              className={`flex items-center justify-between gap-2 ${
                isRight ? "flex-row-reverse" : "flex-row"
              }`}
            >
              <div
                className={`w-[72px] h-[16px] flex items-center shrink-0 ${
                  isRight ? "justify-end" : "justify-start"
                }`}
              >
                <ShieldMicroIcon armor={player.armor} showZero />
              </div>

              <div
                className={`w-[88px] h-[16px] flex items-center shrink-0 ${
                  isRight ? "justify-start" : "justify-end"
                }`}
              >
                <span className="font-numeral font-bold text-[13px] leading-none tracking-wide tabular-nums text-slate-200">
                  ¤{formatCredits(player.credits)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function InGameOverlay({
  state,
  agentsById,
  mapsById,
  weaponsById,
  isPreview = false,
}: InGameOverlayProps) {
  const { leftTeam, rightTeam, bestOf, mapId, theme, inGame, overlayVisibility } =
    state;
  const { shouldRender, isExiting, animKey } = useOverlayEntrance({
    visible: overlayVisibility?.inGame ?? true,
    serverSeq: overlayVisibility?.inGameSeq ?? 1,
    isPreview,
  });

  // Smooth Exit-Then-Enter Transition Machine when switching Buy Phase <-> Live Sidebars
  const targetView: "buy" | "live" = inGame.showTabOverview ? "buy" : "live";
  const [renderedView, setRenderedView] = useState<"buy" | "live">(targetView);
  const [isViewSwitchingOut, setIsViewSwitchingOut] = useState(false);
  const [viewAnimKey, setViewAnimKey] = useState(0);

  useEffect(() => {
    if (targetView === renderedView) {
      setIsViewSwitchingOut(false);
      return;
    }
    setIsViewSwitchingOut(true);
    const timer = setTimeout(() => {
      setRenderedView(targetView);
      setIsViewSwitchingOut(false);
      setViewAnimKey((n) => n + 1);
    }, 350);
    return () => clearTimeout(timer);
  }, [targetView, renderedView]);

  const sidebarsExiting =
    isExiting || (renderedView === "live" && isViewSwitchingOut);
  const buyExiting =
    isExiting || (renderedView === "buy" && isViewSwitchingOut);

  const targetWins = getSeriesTargetWins(bestOf);
  const activeMap = mapsById.get(mapId);

  // Max-5-letter crisp tags for Top Bar & Round History; full multi-line team names for Buy Phase watermark!
  const leftTag = deriveTeamTag(leftTeam.name, leftTeam.shortTag);
  const rightTag = deriveTeamTag(rightTeam.name, rightTeam.shortTag);
  const leftWatermarkLines = splitWatermarkLines(leftTeam.name);
  const rightWatermarkLines = splitWatermarkLines(rightTeam.name);

  const leftActive = getActivePlayers(leftTeam);
  const rightActive = getActivePlayers(rightTeam);
  const maxActiveSide = Math.max(leftActive.length, rightActive.length, 1);
  const isCompactDuel = maxActiveSide <= 3;

  // Sponsor & Event Rotating Carousel (Top-Left Corner Box)
  const slides =
    inGame.sponsors && inGame.sponsors.length > 0
      ? inGame.sponsors
      : [
          {
            id: "fallback-event",
            label: inGame.eventTitle || "LIVE TOURNAMENT",
            sublabel: `BO${bestOf} BROADCAST`,
            logoUrl: theme.tournamentLogoUrl,
            kind: "event" as const,
          },
        ];
  const rotateSec = Math.max(2, inGame.sponsorRotateSeconds || 5);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    setSlideIdx((prev) => (prev >= slides.length ? 0 : prev));
    if (slides.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, rotateSec * 1000);
    return () => clearInterval(timer);
  }, [slides.length, rotateSec]);

  const activeSlide = slides[slideIdx % slides.length];

  // Round Timer
  const [liveRemaining, setLiveRemaining] = useState<number>(() =>
    getLiveRemainingSeconds(inGame.roundTimer)
  );

  useEffect(() => {
    setLiveRemaining(getLiveRemainingSeconds(inGame.roundTimer));
    if (!inGame.roundTimer.running || inGame.roundTimer.startedAt === null) return;

    const interval = setInterval(() => {
      const next = getLiveRemainingSeconds(inGame.roundTimer);
      setLiveRemaining(next);
      if (next <= 0) clearInterval(interval);
    }, 100);

    return () => clearInterval(interval);
  }, [inGame.roundTimer]);

  const isSpike = inGame.phase === "spike";
  const isBuy = inGame.phase === "buy";
  const formattedRoundTime = formatBroadcastTimer(
    liveRemaining,
    isSpike && liveRemaining <= 10 ? "seconds" : inGame.roundTimer.displayFormat
  );
  const spikeProgress =
    inGame.roundTimer.durationSeconds > 0
      ? Math.max(
          0,
          Math.min(100, (liveRemaining / inGame.roundTimer.durationSeconds) * 100)
        )
      : 0;

  const historyMap = new Map(inGame.roundHistory.map((h) => [h.roundNumber, h]));
  const completedTotal = leftTeam.matchScore + rightTeam.matchScore;
  // VCT Overtime Mode (12-12+): Show ONLY the current 2-round Overtime set (never sprawl from R1!)
  const otWindow = getOvertimeRoundWindow(
    leftTeam.matchScore,
    rightTeam.matchScore
  );
  // During Regulation (< 12-12): show ONLY 01 .. lastCompletedRound (max 24)
  const lastCompletedRound = Math.min(
    24,
    completedTotal > 0
      ? Math.min(
          completedTotal,
          inGame.roundHistory.reduce((maxR, h) => Math.max(maxR, h.roundNumber), 0)
        )
      : inGame.roundHistory.reduce((maxR, h) => Math.max(maxR, h.roundNumber), 0)
  );
  const visibleRounds: number[] = otWindow
    ? [...otWindow.rounds]
    : lastCompletedRound > 0
      ? Array.from({ length: lastCompletedRound }, (_, i) => i + 1)
      : [];

  // Visible series maps matching BO1 / BO3 / BO5
  const seriesMaps: SeriesMapEntry[] = (inGame.seriesMaps ?? []).slice(0, bestOf);

  const renderSeriesMapItem = (entry: SeriesMapEntry, index: number) => {
    const isCompleted = entry.status === "completed";
    const isCurrent = entry.status === "current";
    const isDecider = entry.status === "decider";

    const pickerTeam =
      entry.pickedBy === "left"
        ? {
            logoUrl: leftTeam.logoUrl,
            name: leftTeam.name,
            color: theme.teamLeftBar,
          }
        : entry.pickedBy === "right"
          ? {
              logoUrl: rightTeam.logoUrl,
              name: rightTeam.name,
              color: theme.teamRightBar,
            }
          : null;

    if (isCompleted) {
      const ls = entry.leftScore ?? 0;
      const rs = entry.rightScore ?? 0;
      const leftWon = ls > rs;
      const rightWon = rs > ls;
      return (
        <div
          key={entry.id || index}
          className="flex items-center gap-2.5 px-5 h-full border-r border-white/10"
        >
          {/* Map Name + Minimalist Picker Tick */}
          <div className="flex items-center gap-2">
            {pickerTeam && (
              <span
                className="w-[3px] h-3.5 rounded-full shrink-0"
                style={{ backgroundColor: pickerTeam.color }}
                title={`Picked by ${pickerTeam.name}`}
              />
            )}
            <span className="font-broadcast font-bold uppercase text-[13px] tracking-[0.1em] text-white/95">
              {entry.mapName}
            </span>
          </div>

          {/* Left Team Logo Only (Vivid if Win, Dimmed Gray if Loss) */}
          <MicroTeamLogoOnly
            logoUrl={leftTeam.logoUrl}
            teamName={leftTeam.name}
            accentColor={theme.teamLeftBar}
            side="left"
            dimmed={rightWon}
            winnerGlow={leftWon}
          />

          {/* Final Round Score */}
          <span className="font-numeral font-extrabold text-[14px] leading-none tracking-tight">
            <span className={leftWon ? "text-white" : "text-white/40"}>
              {ls}
            </span>
            <span className="text-white/35 mx-0.5">-</span>
            <span className={rightWon ? "text-white" : "text-white/40"}>
              {rs}
            </span>
          </span>

          {/* Right Team Logo Only (Vivid if Win, Dimmed Gray if Loss) */}
          <MicroTeamLogoOnly
            logoUrl={rightTeam.logoUrl}
            teamName={rightTeam.name}
            accentColor={theme.teamRightBar}
            side="right"
            dimmed={leftWon}
            winnerGlow={rightWon}
          />
        </div>
      );
    }

    const prefixLabel = isCurrent
      ? "CURRENT:"
      : isDecider
        ? "DECIDER:"
        : "NEXT:";

    return (
      <div
        key={entry.id || index}
        className="flex items-center gap-2.5 px-5 h-full border-r border-white/10"
        style={
          isCurrent
            ? {
                backgroundColor: `${theme.accentPrimary}14`,
              }
            : undefined
        }
      >
        <span
          className="font-broadcast font-bold uppercase text-[12px] tracking-[0.12em]"
          style={{
            color: isCurrent ? theme.accentPrimary : "rgba(255,255,255,0.58)",
          }}
        >
          {prefixLabel}
        </span>
        <span className="font-broadcast font-bold uppercase text-[13px] tracking-[0.1em] text-white">
          {isCurrent && !entry.mapName
            ? activeMap?.displayName ?? "MAP"
            : entry.mapName}
        </span>
        {/* Minimalist Picker Team Logo Only (no team name or text!) */}
        {pickerTeam && (
          <MicroTeamLogoOnly
            logoUrl={pickerTeam.logoUrl}
            teamName={pickerTeam.name}
            accentColor={pickerTeam.color}
            side={entry.pickedBy === "left" ? "left" : "right"}
          />
        )}
      </div>
    );
  };

  const renderTabTeamRow = (
    player: PlayerSlot,
    side: "left" | "right",
    rowIndex: number
  ) => {
    const isRight = side === "right";
    const isDead = !player.alive;
    const teamColor = isRight ? theme.teamRightBar : theme.teamLeftBar;
    const agent = player.agentId ? agentsById.get(player.agentId) : undefined;
    const weapon = player.weaponId ? weaponsById.get(player.weaponId) : undefined;
    const isUltReady = player.ultPoints >= player.ultMax;
    const ultAbility = agent?.abilities[3];

    return (
      <div
        key={`tab-${player.id}`}
        className={`relative z-10 h-[50px] px-3.5 flex items-center justify-between gap-3 border-b border-white/10 bg-[#0b101d]/74 ${
          isRight ? "flex-row-reverse" : "flex-row"
        } ${isDead ? "grayscale opacity-60" : ""} ${
          buyExiting
            ? isRight
              ? "animate-hud-exit-right"
              : "animate-hud-exit-left"
            : isRight
              ? "animate-hud-slide-right"
              : "animate-hud-slide-left"
        }`}
        style={{
          animationDelay: buyExiting
            ? `${rowIndex * 22}ms`
            : `${145 + rowIndex * 55}ms`,
        }}
      >
        {/* Credits */}
        <div
          className="w-[100px] font-numeral font-bold text-[15px] text-white shrink-0"
          style={{ textAlign: isRight ? "right" : "left" }}
        >
          ¤{formatCredits(player.credits)}
        </div>

        {/* Ultimate Status */}
        <div className="w-[126px] flex items-center justify-center shrink-0">
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-sm border"
            style={{
              borderColor:
                isUltReady && !isDead
                  ? theme.accentPrimary
                  : "rgba(255,255,255,0.16)",
              backgroundColor:
                isUltReady && !isDead
                  ? `${theme.accentPrimary}22`
                  : "rgba(255,255,255,0.04)",
            }}
          >
            {ultAbility && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={ultAbility.displayIcon}
                alt={ultAbility.displayName}
                className={`w-[16px] h-[16px] object-contain ${
                  isUltReady && !isDead ? "opacity-100" : "opacity-50"
                }`}
              />
            )}
            <span
              className="font-numeral font-bold text-[12px] leading-none"
              style={{
                color:
                  isUltReady && !isDead
                    ? theme.accentPrimary
                    : "rgba(255,255,255,0.7)",
              }}
            >
              {isUltReady ? "READY" : `${player.ultPoints} / ${player.ultMax}`}
            </span>
          </div>
        </div>

        {/* Armor + Weapon Silhouette */}
        <div
          className={`w-[172px] flex items-center justify-center gap-3 shrink-0 ${
            isRight ? "flex-row-reverse" : "flex-row"
          }`}
        >
          <div className="w-[40px] flex justify-center">
            <ShieldMicroIcon armor={player.armor} />
          </div>
          <div className="w-[110px] flex items-center justify-center">
            {weapon?.killStreamIcon ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={weapon.killStreamIcon}
                alt={weapon.displayName}
                className={`max-w-[100px] object-contain opacity-95 ${
                  isRight ? "scale-x-[-1]" : ""
                }`}
                style={{
                  height: `${getWeaponOpticalLayout(weapon, "tab").height}px`,
                }}
              />
            ) : (
              <span className="text-[10px] text-white/25 uppercase">—</span>
            )}
          </div>
        </div>

        {/* Agent Avatar + Player IGN + Compact Spike Icon Only */}
        <div
          className={`flex-1 min-w-0 flex items-center gap-3 ${
            isRight ? "flex-row-reverse text-right" : "flex-row text-left"
          }`}
        >
          <div
            className="w-[40px] h-[40px] shrink-0 overflow-hidden bg-[#151d30]"
            style={{
              borderLeft: isRight
                ? "none"
                : `3px solid ${isDead ? "#64748b" : teamColor}`,
              borderRight: isRight
                ? `3px solid ${isDead ? "#64748b" : teamColor}`
                : "none",
            }}
          >
            {agent && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={agent.displayIcon}
                alt={agent.displayName}
                className={`w-full h-full object-cover ${
                  isRight ? "scale-x-[-1]" : ""
                }`}
              />
            )}
          </div>
          <div className="min-w-0">
            <div
              className={`flex items-center gap-2 ${
                isRight ? "flex-row-reverse" : "flex-row"
              }`}
            >
              <span className="font-broadcast font-bold uppercase text-[18px] leading-none text-white truncate">
                {player.name || "PLAYER"}
              </span>
              {player.hasSpike && !isDead && (
                <SpikeIconOnly
                  className="w-[18px] h-[18px] shrink-0 drop-shadow-[0_0_5px_rgba(250,204,21,0.8)]"
                  color="#facc15"
                />
              )}
            </div>
            <div
              className="font-broadcast font-semibold uppercase text-[11px] leading-tight mt-0.5 truncate"
              style={{ color: isDead ? "#94a3b8" : teamColor }}
            >
              {agent?.displayName ?? "AGENT"}
            </div>
          </div>
        </div>

        {/* K / D / A */}
        <div className="w-[122px] text-center font-numeral font-bold text-[19px] text-white tracking-wider shrink-0">
          {player.kills}{" "}
          <span className="text-white/35 text-[15px]">/</span> {player.deaths}{" "}
          <span className="text-white/35 text-[15px]">/</span> {player.assists}
        </div>
      </div>
    );
  };

  if (!shouldRender) {
    return (
      <div className="relative w-[1920px] h-[1080px] bg-transparent overflow-hidden pointer-events-none" />
    );
  }

  return (
    <div
      key={animKey}
      className="relative w-[1920px] h-[1080px] bg-transparent overflow-hidden text-white select-none"
    >
      {/* ============================================================
          1. SCULPTED AERODYNAMIC TOP BAR + ANIMATED SPONSOR BOX + BO3/5 MAP TRACKER
         ============================================================ */}
      {inGame.showTopBar && (
        <header
          className={`absolute top-0 inset-x-0 z-30 pointer-events-none ${
            isExiting ? "animate-hud-exit-top" : "animate-hud-drop-top"
          }`}
        >
          {/* Unified Slim Top Header Ribbon (36px):
              - TOP-LEFT: Generously Spaced BO1/BO3/BO5 Series Maps (Logo-Only)
              - TOP-RIGHT BETWEEN SCOREBOARD & SPONSOR: Tournament Name (e.g. CHAMPIONSHIP SERIES)
              - TOP-RIGHT CORNER: Larger Logo-Only Rotating Sponsor/Tournament Box (74px tall — stays above killfeed!) */}
          <div className="relative w-full h-[36px] bg-[#070b15]/90 border-b border-white/10 flex items-start justify-between">
            {/* TOP-LEFT: Generously Spaced Series Map Tracker */}
            <div className="h-[36px] flex items-center pl-2 max-w-[596px] overflow-hidden">
              {seriesMaps.map((entry, i) => renderSeriesMapItem(entry, i))}
            </div>

            {/* TOP-RIGHT WING: Tournament Name (between scoreboard & sponsor) + Larger Sponsor Box */}
            <div className="flex items-start justify-end">
              {/* Tournament Name cleanly positioned between Center Scoreboard & Sponsor Box */}
              {inGame.eventTitle && (
                <div className="h-[36px] w-[326px] px-4 flex items-center justify-center overflow-hidden">
                  <span className="font-broadcast font-bold uppercase text-[13px] tracking-[0.18em] text-white/85 truncate">
                    {inGame.eventTitle}
                  </span>
                </div>
              )}

              {/* Larger Logo-Only Rotating Sponsor & Tournament Showcase (256×74px, above killfeed!) */}
              <div
                className="relative self-start h-[74px] w-[256px] bg-[#090e1c]/95 border-b border-l border-white/15 flex items-center justify-center px-7 overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.6)]"
                style={{
                  borderRight: `4px solid ${theme.accentPrimary}`,
                  clipPath: "polygon(0 0, 100% 0, 100% 100%, 22px 100%)",
                }}
              >
                <div
                  key={`logo-slide-${activeSlide.id}-${slideIdx}`}
                  className="w-full h-full flex items-center justify-center py-2.5 animate-sponsor-in"
                >
                  {activeSlide.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={activeSlide.logoUrl}
                      alt={activeSlide.label}
                      className="max-h-[52px] max-w-[198px] object-contain"
                    />
                  ) : activeSlide.kind === "event" && theme.tournamentLogoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={theme.tournamentLogoUrl}
                      alt={activeSlide.label}
                      className="max-h-[52px] max-w-[198px] object-contain"
                    />
                  ) : activeSlide.kind === "event" ? (
                    <DefaultTournamentLogo
                      className="w-12 h-12"
                      color="#FFFFFF"
                      accent={theme.accentPrimary}
                    />
                  ) : (
                    <OriginalBroadcastEmblem
                      className="w-12 h-12"
                      color="#FFFFFF"
                      accent={theme.accentPrimary}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ==========================================================
              SCULPTED AERODYNAMIC CENTER SCOREBOARD (Multi-Step Angled Wing)
             ========================================================== */}
          <div className="absolute left-1/2 top-0 -translate-x-1/2 flex flex-col items-center">
            <div className="relative w-[716px] h-[82px] flex items-start justify-center">
              {/* Main Sculpted Wing Body (Notched angled outer flanges + deeper center round keel!) */}
              <div
                className="relative w-full h-[68px] grid grid-cols-[1fr_148px_1fr] items-center overflow-hidden shadow-[0_14px_36px_rgba(0,0,0,0.68)]"
                style={{
                  background: `linear-gradient(180deg, ${theme.headerBgFrom} 0%, ${theme.headerBgTo} 100%)`,
                  clipPath:
                    "polygon(0 0, 100% 0, calc(100% - 34px) 100%, calc(50% + 92px) 100%, calc(50% + 76px) 84%, calc(50% - 76px) 84%, calc(50% - 92px) 100%, 34px 100%)",
                }}
              >
                {/* Left Team Wing */}
                <div className="relative h-full flex items-center justify-between pl-12 pr-6 overflow-hidden">
                  {/* Diagonal Team Color Stage Glow */}
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: `linear-gradient(110deg, transparent 35%, ${theme.teamLeftBar}30 100%)`,
                    }}
                  />
                  {/* Bottom Left Glowing Edge Accent */}
                  <div
                    className="absolute bottom-0 left-7 right-5 h-[3px]"
                    style={{
                      backgroundColor: theme.teamLeftBar,
                      boxShadow: `0 0 12px ${theme.teamLeftBar}`,
                    }}
                  />

                  <div className="relative z-10 flex items-center gap-3 min-w-0">
                    <TeamLogoDisplay
                      logoUrl={leftTeam.logoUrl}
                      teamName={leftTeam.name}
                      accentColor={theme.teamLeftBar}
                      sizeClass="w-9 h-9"
                      compact
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="font-broadcast font-bold uppercase text-[24px] leading-none tracking-[0.06em] text-white whitespace-nowrap">
                        {leftTag}
                      </span>
                      <span
                        className="text-[10px] font-broadcast font-bold uppercase tracking-[0.18em] mt-1 leading-none"
                        style={{ color: theme.teamLeftBar }}
                      >
                        {leftTeam.side}
                      </span>
                    </div>
                  </div>

                  <span className="relative z-10 font-numeral font-extrabold text-[44px] leading-none text-white pl-2">
                    {leftTeam.matchScore}
                  </span>
                </div>

                {/* Spacer for overlapping deeper center shield */}
                <div />

                {/* Right Team Wing (Mirrored) */}
                <div className="relative h-full flex items-center justify-between pl-6 pr-12 overflow-hidden">
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: `linear-gradient(250deg, transparent 35%, ${theme.teamRightBar}30 100%)`,
                    }}
                  />
                  <div
                    className="absolute bottom-0 left-5 right-7 h-[3px]"
                    style={{
                      backgroundColor: theme.teamRightBar,
                      boxShadow: `0 0 12px ${theme.teamRightBar}`,
                    }}
                  />

                  <span className="relative z-10 font-numeral font-extrabold text-[44px] leading-none text-white pr-2">
                    {rightTeam.matchScore}
                  </span>

                  <div className="relative z-10 flex items-center gap-3 min-w-0">
                    <div className="flex flex-col items-end text-right min-w-0">
                      <span className="font-broadcast font-bold uppercase text-[24px] leading-none tracking-[0.06em] text-white whitespace-nowrap">
                        {rightTag}
                      </span>
                      <span
                        className="text-[10px] font-broadcast font-bold uppercase tracking-[0.18em] mt-1 leading-none"
                        style={{ color: theme.teamRightBar }}
                      >
                        {rightTeam.side}
                      </span>
                    </div>
                    <TeamLogoDisplay
                      logoUrl={rightTeam.logoUrl}
                      teamName={rightTeam.name}
                      accentColor={theme.teamRightBar}
                      sizeClass="w-9 h-9"
                      compact
                    />
                  </div>
                </div>
              </div>

              {/* Deeper Sculpted Center Round & Timer Shield (angled trapezoid dipping below wings!) */}
              <div
                className="absolute left-1/2 top-0 -translate-x-1/2 w-[176px] h-[78px] flex flex-col items-center justify-center pb-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.75)]"
                style={{
                  backgroundColor: isSpike
                    ? "rgba(185, 24, 42, 0.96)"
                    : "rgba(9, 13, 24, 0.98)",
                  clipPath:
                    "polygon(0 0, 100% 0, calc(100% - 22px) 100%, 22px 100%)",
                  borderTop: `3px solid ${
                    isSpike ? "#ff4655" : theme.accentPrimary
                  }`,
                }}
              >
                {/* Crisp Diagonal Side Accents */}
                <span
                  className="font-broadcast font-bold uppercase tracking-[0.2em] text-[10px] leading-none"
                  style={{
                    color: isSpike
                      ? "#FFFFFF"
                      : isBuy
                        ? theme.accentPrimary
                        : "rgba(255,255,255,0.62)",
                  }}
                >
                  {isSpike
                    ? "SPIKE PLANTED"
                    : otWindow
                      ? isBuy
                        ? `OT ${otWindow.otSetNumber} • BUY`
                        : `OVERTIME • R${inGame.roundNumber}`
                      : isBuy
                        ? `R${inGame.roundNumber} • BUY`
                        : `ROUND ${inGame.roundNumber}`}
                </span>

                <span
                  className={`font-numeral font-extrabold text-[32px] leading-none mt-1 tracking-wider ${
                    isSpike ? "animate-pulse text-white" : "text-white"
                  }`}
                >
                  {formattedRoundTime}
                </span>

                {isSpike && (
                  <div className="absolute bottom-0 left-6 right-6 h-[3px] bg-black/40">
                    <div
                      className="h-full bg-white mx-auto transition-[width] duration-100 ease-linear"
                      style={{ width: `${spikeProgress}%` }}
                    />
                  </div>
                )}
              </div>

              {/* Rotated Diamond Series Score Pips — 100% solid opaque fill so colored wing line NEVER bleeds behind! */}
              <div className="absolute left-[184px] top-[64px] z-30 flex items-center gap-2">
                {Array.from({ length: targetWins }).map((_, idx) => {
                  const won = idx < leftTeam.seriesScore;
                  return (
                    <span
                      key={`l-dia-${idx}`}
                      className="w-[10px] h-[10px] rotate-45 border-[1.5px] transition-all"
                      style={{
                        borderColor: won
                          ? theme.accentPrimary
                          : "rgba(255,255,255,0.52)",
                        backgroundColor: won
                          ? theme.accentPrimary
                          : "#090d18",
                        boxShadow: won
                          ? `0 0 8px ${theme.accentPrimary}`
                          : "0 0 0 1px #090d18",
                      }}
                    />
                  );
                })}
              </div>

              <div className="absolute right-[184px] top-[64px] z-30 flex items-center gap-2">
                {Array.from({ length: targetWins }).map((_, idx) => {
                  const won = targetWins - 1 - idx < rightTeam.seriesScore;
                  return (
                    <span
                      key={`r-dia-${idx}`}
                      className="w-[10px] h-[10px] rotate-45 border-[1.5px] transition-all"
                      style={{
                        borderColor: won
                          ? theme.accentPrimary
                          : "rgba(255,255,255,0.52)",
                        backgroundColor: won
                          ? theme.accentPrimary
                          : "#090d18",
                        boxShadow: won
                          ? `0 0 8px ${theme.accentPrimary}`
                          : "0 0 0 1px #090d18",
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </header>
      )}

      {/* ============================================================
          2. LEFT & RIGHT DYNAMIC SIDEBARS (Higher, Taller 96px Cards, Smooth Live <-> Buy Exit/Enter!)
         ============================================================ */}
      {inGame.showSidebars && renderedView === "live" && (
        <React.Fragment key={`live-sidebars-${animKey}-${viewAnimKey}`}>
          <aside
            className={`absolute left-[14px] z-20 flex flex-col items-start gap-[9px] transition-all duration-300 ${
              isCompactDuel ? "top-1/2 -translate-y-1/2" : "bottom-[22px]"
            }`}
          >
            {leftActive.map((player, idx) => (
              <div
                key={player.id}
                className={
                  sidebarsExiting
                    ? "animate-hud-exit-left"
                    : "animate-hud-slide-left"
                }
                style={{
                  animationDelay: sidebarsExiting
                    ? `${(leftActive.length - 1 - idx) * 24}ms`
                    : `${idx * 48}ms`,
                }}
              >
                <SidebarPlayerCard
                  player={player}
                  agent={
                    player.agentId ? agentsById.get(player.agentId) : undefined
                  }
                  weapon={
                    player.weaponId ? weaponsById.get(player.weaponId) : undefined
                  }
                  side="left"
                  teamColor={theme.teamLeftBar}
                  accentPrimary={theme.accentPrimary}
                  isSpectated={inGame.spectatedPlayerId === player.id}
                />
              </div>
            ))}
          </aside>

          <aside
            className={`absolute right-[14px] z-20 flex flex-col items-end gap-[9px] transition-all duration-300 ${
              isCompactDuel ? "top-1/2 -translate-y-1/2" : "bottom-[22px]"
            }`}
          >
            {rightActive.map((player, idx) => (
              <div
                key={player.id}
                className={
                  sidebarsExiting
                    ? "animate-hud-exit-right"
                    : "animate-hud-slide-right"
                }
                style={{
                  animationDelay: sidebarsExiting
                    ? `${(rightActive.length - 1 - idx) * 24}ms`
                    : `${idx * 48}ms`,
                }}
              >
                <SidebarPlayerCard
                  player={player}
                  agent={
                    player.agentId ? agentsById.get(player.agentId) : undefined
                  }
                  weapon={
                    player.weaponId ? weaponsById.get(player.weaponId) : undefined
                  }
                  side="right"
                  teamColor={theme.teamRightBar}
                  accentPrimary={theme.accentPrimary}
                  isSpectated={inGame.spectatedPlayerId === player.id}
                />
              </div>
            ))}
          </aside>
        </React.Fragment>
      )}

      {/* ============================================================
          3. TAB SCOREBOARD OVERVIEW + ROUND HISTORY TIMELINE (SMOOTH BUY <-> LIVE EXIT/ENTER!)
         ============================================================ */}
      {renderedView === "buy" && (
        <section
          key={`buy-overview-${animKey}-${viewAnimKey}`}
          className="absolute bottom-[16px] inset-x-[26px] z-30 flex flex-col items-center gap-[10px]"
        >
          {inGame.showRoundHistory && visibleRounds.length > 0 && (
            <div
              className={`w-fit max-w-[1440px] border border-white/15 bg-[#0a101b]/95 px-2.5 py-2 shadow-[0_10px_30px_rgba(0,0,0,0.72)] flex items-stretch ${
                buyExiting ? "animate-hud-exit-pop" : "animate-hud-pop-in"
              }`}
              style={{ animationDelay: buyExiting ? "0ms" : "40ms" }}
            >
              {/* Left Compact Team Column (NO "ROUND HISTORY" text — Logo + Name + Series Pips only!) */}
              <div className="w-[152px] pr-3 border-r border-white/10 flex flex-col justify-end shrink-0">
                {/* Spacer matching round number header height */}
                <div className="h-[18px]" />

                {/* Left / Top Team Row */}
                <div className="h-[32px] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-[3px] h-[24px] rounded-[1px] shrink-0"
                      style={{ backgroundColor: theme.teamLeftBar }}
                    />
                    <MicroTeamLogoOnly
                      logoUrl={leftTeam.logoUrl}
                      teamName={leftTeam.name}
                      accentColor={theme.teamLeftBar}
                      side="left"
                    />
                    <span className="font-broadcast font-bold uppercase text-[15px] leading-none tracking-[0.06em] text-white truncate">
                      {leftTag}
                    </span>
                  </div>
                  <div className="flex flex-col gap-[3px] shrink-0">
                    {Array.from({ length: targetWins }).map((_, idx) => {
                      const won = idx < leftTeam.seriesScore;
                      return (
                        <span
                          key={`rh-l-${idx}`}
                          className="w-[7px] h-[7px] border"
                          style={{
                            borderColor: won
                              ? "rgba(255,255,255,0.85)"
                              : "rgba(255,255,255,0.3)",
                            backgroundColor: won
                              ? "rgba(255,255,255,0.8)"
                              : "transparent",
                          }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="my-[2px] h-[1px] bg-white/10" />

                {/* Right / Bottom Team Row */}
                <div className="h-[32px] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-[3px] h-[24px] rounded-[1px] shrink-0"
                      style={{ backgroundColor: theme.teamRightBar }}
                    />
                    <MicroTeamLogoOnly
                      logoUrl={rightTeam.logoUrl}
                      teamName={rightTeam.name}
                      accentColor={theme.teamRightBar}
                      side="right"
                    />
                    <span className="font-broadcast font-bold uppercase text-[15px] leading-none tracking-[0.06em] text-white truncate">
                      {rightTag}
                    </span>
                  </div>
                  <div className="flex flex-col gap-[3px] shrink-0">
                    {Array.from({ length: targetWins }).map((_, idx) => {
                      const won = idx < rightTeam.seriesScore;
                      return (
                        <span
                          key={`rh-r-${idx}`}
                          className="w-[7px] h-[7px] border"
                          style={{
                            borderColor: won
                              ? "rgba(255,255,255,0.85)"
                              : "rgba(255,255,255,0.3)",
                            backgroundColor: won
                              ? "rgba(255,255,255,0.8)"
                              : "transparent",
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Dynamic Round Columns: Regulation 01..lastRound OR Compact VCT 2-Round Overtime Set! */}
              <div className="pl-2.5 flex items-end gap-[5px]">
                {visibleRounds.map((rNum, rIdx) => {
                  const entry =
                    rNum <= completedTotal ? historyMap.get(rNum) : undefined;
                  const isHalfBreak = !otWindow && rNum === 13;
                  const isActiveOtRound = otWindow?.activeRound === rNum;
                  const leftWon = entry?.winner === "left";
                  const rightWon = entry?.winner === "right";
                  return (
                    <React.Fragment key={rNum}>
                      {isHalfBreak && (
                        <div className="w-[1px] h-[72px] bg-white/20 mx-1 self-end" />
                      )}
                      <div
                        className={`flex flex-col items-center rounded-[3px] ${
                          otWindow
                            ? isActiveOtRound
                              ? "px-[3px] py-[2px] border border-amber-400/65 bg-amber-400/[0.07]"
                              : "px-[3px] py-[2px] border border-transparent"
                            : ""
                        } ${buyExiting ? "" : "animate-round-chip-pop"}`}
                        style={{
                          animationDelay: buyExiting
                            ? "0ms"
                            : `${95 + rIdx * 26}ms`,
                        }}
                      >
                        <span
                          className="h-[18px] flex items-center justify-center font-numeral font-bold text-[11px] leading-none tracking-wide"
                          style={{
                            color: isActiveOtRound
                              ? theme.accentPrimary
                              : "rgba(255,255,255,0.75)",
                          }}
                        >
                          {String(rNum).padStart(2, "0")}
                        </span>

                        {/* Top Row (Left Team Win Icon) */}
                        <div
                          className={`${otWindow ? "w-[44px]" : "w-[34px]"} h-[32px] rounded-[2px] border flex items-center justify-center`}
                          style={{
                            borderColor: leftWon
                              ? `${theme.teamLeftBar}55`
                              : isActiveOtRound
                                ? "rgba(251,191,36,0.28)"
                                : "rgba(255,255,255,0.08)",
                            backgroundColor: leftWon
                              ? `${theme.teamLeftBar}14`
                              : "rgba(255,255,255,0.02)",
                          }}
                        >
                          {leftWon && entry && (
                            <RoundWinGlyph
                              winType={entry.winType}
                              color={theme.teamLeftBar}
                            />
                          )}
                        </div>

                        {/* Bottom Row (Right Team Win Icon) */}
                        <div
                          className={`mt-[5px] ${otWindow ? "w-[44px]" : "w-[34px]"} h-[32px] rounded-[2px] border flex items-center justify-center`}
                          style={{
                            borderColor: rightWon
                              ? `${theme.teamRightBar}55`
                              : isActiveOtRound
                                ? "rgba(251,191,36,0.28)"
                                : "rgba(255,255,255,0.08)",
                            backgroundColor: rightWon
                              ? `${theme.teamRightBar}14`
                              : "rgba(255,255,255,0.02)",
                          }}
                        >
                          {rightWon && entry && (
                            <RoundWinGlyph
                              winType={entry.winType}
                              color={theme.teamRightBar}
                            />
                          )}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          )}

          <div
            className={`w-full border border-white/15 bg-[#090d18]/95 overflow-hidden shadow-[0_14px_44px_rgba(0,0,0,0.75)] ${
              buyExiting ? "animate-hud-exit-bottom" : "animate-buy-frame-in"
            }`}
            style={{
              animationDelay: buyExiting ? "40ms" : "75ms",
              clipPath:
                "polygon(16px 0, calc(100% - 16px) 0, 100% 16px, 100% 100%, 0 100%, 0 16px)",
            }}
          >
            <div className="h-[3px] w-full grid grid-cols-2">
              <div style={{ backgroundColor: theme.teamLeftBar }} />
              <div style={{ backgroundColor: theme.teamRightBar }} />
            </div>

            <div className="grid grid-cols-[1fr_2px_1fr] bg-[#070a13] border-b border-white/10 text-[10px] font-broadcast font-bold uppercase tracking-[0.18em] text-white/50">
              <div className="h-[26px] px-3.5 flex items-center justify-between gap-3">
                <span className="w-[100px] shrink-0">CREDS</span>
                <span className="w-[126px] text-center shrink-0">ULTIMATE</span>
                <span className="w-[172px] text-center shrink-0">LOADOUT</span>
                <span className="flex-1 truncate min-w-0">
                  {leftTeam.name} ROSTER
                </span>
                <span className="w-[122px] text-center shrink-0">K / D / A</span>
              </div>

              <div className="bg-white/10" />

              <div className="h-[26px] px-3.5 flex items-center justify-between gap-3 flex-row-reverse">
                <span className="w-[100px] text-right shrink-0">CREDS</span>
                <span className="w-[126px] text-center shrink-0">ULTIMATE</span>
                <span className="w-[172px] text-center shrink-0">LOADOUT</span>
                <span className="flex-1 text-right truncate min-w-0">
                  {rightTeam.name} ROSTER
                </span>
                <span className="w-[122px] text-center shrink-0">K / D / A</span>
              </div>
            </div>

            <div className="grid grid-cols-[1fr_2px_1fr] bg-[#090d18]">
              {/* LEFT TEAM ROSTER HALF + FULL TEAM NAME EDITORIAL WATERMARK (1-line or stacked 2-line!) */}
              <div className="relative overflow-hidden">
                <div
                  className="absolute inset-0 pointer-events-none select-none z-0 flex items-center justify-start px-7 overflow-hidden"
                  style={{
                    background: `radial-gradient(ellipse at 18% 50%, ${theme.teamLeftBar}20 0%, transparent 66%)`,
                  }}
                >
                  <div className="flex flex-col items-start justify-center leading-[0.84]">
                    {leftWatermarkLines.map((line, lIdx) => {
                      const isMulti = leftWatermarkLines.length > 1;
                      const fontSize = isMulti
                        ? line.length > 9
                          ? "68px"
                          : "86px"
                        : line.length > 10
                          ? "80px"
                          : line.length > 6
                            ? "104px"
                            : "126px";
                      return (
                        <span
                          key={`l-wm-${lIdx}`}
                          className="font-broadcast font-black uppercase tracking-[0.04em] whitespace-nowrap"
                          style={{
                            fontSize,
                            color: lIdx === 0 ? "#FFFFFF" : theme.teamLeftBar,
                            opacity: lIdx === 0 ? 0.11 : 0.14,
                          }}
                        >
                          {line}
                        </span>
                      );
                    })}
                  </div>
                </div>
                {leftActive.map((p, idx) => renderTabTeamRow(p, "left", idx))}
              </div>

              <div
                className="relative z-20 flex items-center justify-center"
                style={{
                  background: `linear-gradient(180deg, ${theme.accentPrimary}55 0%, rgba(255,255,255,0.12) 100%)`,
                }}
              >
                <OriginalBroadcastEmblem
                  className="hidden"
                  color="#FFFFFF"
                  accent={theme.accentPrimary}
                />
              </div>

              {/* RIGHT TEAM ROSTER HALF + FULL TEAM NAME EDITORIAL WATERMARK (Mirrored!) */}
              <div className="relative overflow-hidden">
                <div
                  className="absolute inset-0 pointer-events-none select-none z-0 flex items-center justify-end px-7 overflow-hidden"
                  style={{
                    background: `radial-gradient(ellipse at 82% 50%, ${theme.teamRightBar}20 0%, transparent 66%)`,
                  }}
                >
                  <div className="flex flex-col items-end justify-center text-right leading-[0.84]">
                    {rightWatermarkLines.map((line, lIdx) => {
                      const isMulti = rightWatermarkLines.length > 1;
                      const fontSize = isMulti
                        ? line.length > 9
                          ? "68px"
                          : "86px"
                        : line.length > 10
                          ? "80px"
                          : line.length > 6
                            ? "104px"
                            : "126px";
                      return (
                        <span
                          key={`r-wm-${lIdx}`}
                          className="font-broadcast font-black uppercase tracking-[0.04em] whitespace-nowrap"
                          style={{
                            fontSize,
                            color: lIdx === 0 ? "#FFFFFF" : theme.teamRightBar,
                            opacity: lIdx === 0 ? 0.11 : 0.14,
                          }}
                        >
                          {line}
                        </span>
                      );
                    })}
                  </div>
                </div>
                {rightActive.map((p, idx) => renderTabTeamRow(p, "right", idx))}
              </div>
            </div>
          </div>
        </section>
      )}
      {/* ============================================================
          4. CENTER-STAGE BROADCAST BANNERS (TIMEOUT, ACE, ROUND WIN)
         ============================================================ */}
      <InGameBroadcastBanner state={state} isHudExiting={isExiting} />
    </div>
  );
}
