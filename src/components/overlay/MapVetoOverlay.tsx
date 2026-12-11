"use client";

import React, { useEffect, useState } from "react";
import type { OverlayState, ValorantMap } from "@/types/overlay";
import { deriveTeamTag } from "@/lib/stats";
import { useOverlayEntrance } from "@/hooks/useOverlayEntrance";
import {
  DefaultTournamentLogo,
  OriginalBroadcastEmblem,
  TeamLogoDisplay,
} from "./BroadcastLogos";

interface MapVetoOverlayProps {
  state: OverlayState;
  mapsById: Map<string, ValorantMap>;
  isPreview?: boolean;
}

export function MapVetoOverlay({
  state,
  mapsById,
  isPreview = false,
}: MapVetoOverlayProps) {
  const { leftTeam, rightTeam, bestOf, theme, inGame, mapVeto, overlayVisibility } =
    state;
  const { shouldRender, isExiting, animKey } = useOverlayEntrance({
    visible: overlayVisibility?.mapVeto ?? true,
    serverSeq: overlayVisibility?.mapVetoSeq ?? 1,
    isPreview,
  });

  // Rotating Sponsor Slideshow (same cadence & animation as In-Game & After Match!)
  const sponsorSlides =
    inGame.sponsors && inGame.sponsors.length > 0
      ? inGame.sponsors
      : [
          {
            id: "fallback-event",
            label: inGame.eventTitle || "TOURNAMENT",
            sublabel: "",
            logoUrl: theme.tournamentLogoUrl,
            kind: "event" as const,
          },
        ];
  const rotateSec = Math.max(2, inGame.sponsorRotateSeconds || 5);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    setSlideIdx((prev) => (prev >= sponsorSlides.length ? 0 : prev));
    if (sponsorSlides.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % sponsorSlides.length);
    }, rotateSec * 1000);
    return () => clearInterval(timer);
  }, [sponsorSlides.length, rotateSec]);

  const activeSlide = sponsorSlides[slideIdx % sponsorSlides.length];

  if (!shouldRender) {
    return (
      <div className="relative w-[1920px] h-[1080px] bg-transparent overflow-hidden pointer-events-none" />
    );
  }

  const bans = mapVeto?.bans ?? [];
  const picks = mapVeto?.picks ?? [];
  const isBo1 = bestOf === 1;
  const isBo5 = bestOf === 5;
  const seriesMaps = inGame.seriesMaps ?? [];
  const leftTag = deriveTeamTag(leftTeam.name, leftTeam.shortTag);
  const rightTag = deriveTeamTag(rightTeam.name, rightTeam.shortTag);

  return (
    <div
      key={animKey}
      className={`relative w-[1920px] h-[1080px] overflow-hidden bg-[#050811] text-white select-none ${
        isExiting ? "animate-hud-exit" : "animate-after-backdrop"
      }`}
    >
      {/* Animated Championship Dual-Team Stage Backdrop */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(180deg, #0b1122 0%, #070b16 54%, #04070f 100%)",
        }}
      />

      {/* Drifting Left Team Energy Bloom */}
      <div
        className="absolute -left-[12%] -top-[18%] w-[1150px] h-[860px] rounded-full pointer-events-none blur-[110px] animate-veto-orb-left"
        style={{
          background: `radial-gradient(circle, ${theme.teamLeftBar}66 0%, ${theme.teamLeftBar}22 44%, transparent 72%)`,
        }}
      />

      {/* Drifting Right Team Energy Bloom */}
      <div
        className="absolute -right-[12%] -top-[14%] w-[1150px] h-[860px] rounded-full pointer-events-none blur-[110px] animate-veto-orb-right"
        style={{
          background: `radial-gradient(circle, ${theme.teamRightBar}66 0%, ${theme.teamRightBar}22 44%, transparent 72%)`,
        }}
      />

      {/* Bottom Gold/Accent Horizon Glow */}
      <div
        className="absolute inset-x-0 bottom-0 h-[420px] pointer-events-none animate-after-ambient"
        style={{
          background: `radial-gradient(ellipse at 50% 100%, ${theme.accentPrimary}26 0%, transparent 62%)`,
        }}
      />

      {/* Continuous Drifting Diagonal Broadcast Lines */}
      <div
        className="absolute -inset-[80px] pointer-events-none opacity-[0.065] animate-veto-grid-drift"
        style={{
          backgroundImage:
            "repeating-linear-gradient(-45deg, #ffffff 0px, #ffffff 1px, transparent 1px, transparent 36px)",
        }}
      />

      {/* Periodic Soft Studio Spotlight Sweep */}
      <div
        className="absolute inset-y-0 left-0 w-[44%] pointer-events-none animate-veto-stage-sweep"
        style={{
          background: `linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.22) 50%, transparent 100%)`,
        }}
      />

      {/* Main Broadcast Composition */}
      <div className="relative z-10 h-full w-full px-[44px] py-[28px] flex flex-col gap-[18px]">
        {/* ============================================================
            1. TOP MATCHUP HEADER (TEAM A VS TEAM B + TOURNAMENT BRANDING)
           ============================================================ */}
        <header
          className={`relative h-[116px] w-full shrink-0 px-8 border border-white/14 bg-[#0a1020]/92 backdrop-blur-md flex items-center justify-between overflow-hidden shadow-[0_14px_38px_rgba(0,0,0,0.6)] ${
            isExiting ? "animate-hud-exit-top" : "animate-hud-drop-top"
          }`}
          style={{
            clipPath:
              "polygon(20px 0, calc(100% - 20px) 0, 100% 20px, 100% 100%, 0 100%, 0 20px)",
          }}
        >
          {/* Top Dual-Team Gradient Bar */}
          <div
            className="absolute top-0 inset-x-0 h-[4px]"
            style={{
              background: `linear-gradient(90deg, ${theme.teamLeftBar} 0%, ${theme.accentPrimary} 50%, ${theme.teamRightBar} 100%)`,
            }}
          />

          {/* Left: TEAM A VS TEAM B (Short Nick / Tag for zero truncation) */}
          <div className="flex items-center gap-6 min-w-0">
            <div className="flex items-center gap-4 min-w-0">
              <div
                style={{
                  filter: `drop-shadow(0 0 16px ${theme.teamLeftBar}66)`,
                }}
              >
                <TeamLogoDisplay
                  logoUrl={leftTeam.logoUrl}
                  teamName={leftTeam.name}
                  accentColor={theme.teamLeftBar}
                  sizeClass="w-[66px] h-[66px]"
                />
              </div>
              <span className="font-broadcast font-bold uppercase tracking-[0.06em] text-[56px] leading-none text-white whitespace-nowrap">
                {leftTag}
              </span>
            </div>

            <div
              className="px-3.5 py-1 border font-broadcast font-bold uppercase tracking-[0.2em] text-[24px] leading-none shrink-0"
              style={{
                borderColor: `${theme.accentPrimary}88`,
                backgroundColor: `${theme.accentPrimary}18`,
                color: theme.accentPrimary,
              }}
            >
              VS
            </div>

            <div className="flex items-center gap-4 min-w-0">
              <span className="font-broadcast font-bold uppercase tracking-[0.06em] text-[56px] leading-none text-white whitespace-nowrap">
                {rightTag}
              </span>
              <div
                style={{
                  filter: `drop-shadow(0 0 16px ${theme.teamRightBar}66)`,
                }}
              >
                <TeamLogoDisplay
                  logoUrl={rightTeam.logoUrl}
                  teamName={rightTeam.name}
                  accentColor={theme.teamRightBar}
                  sizeClass="w-[66px] h-[66px]"
                />
              </div>
            </div>
          </div>

          {/* Right: Event Title + BO Format Tightly Paired Next to Tournament Logo */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex flex-col items-end text-right">
              <div className="flex items-center justify-end gap-2">
                <span
                  className="px-2.5 py-0.5 font-broadcast font-bold uppercase tracking-[0.18em] text-[13px] text-[#080b14]"
                  style={{ backgroundColor: theme.accentPrimary }}
                >
                  BO{bestOf} • MAP VETO
                </span>
              </div>
              <span className="font-broadcast font-bold uppercase tracking-[0.16em] text-[17px] text-white/80 mt-1.5 max-w-[360px] truncate">
                {inGame.eventTitle || "CHAMPIONSHIP SERIES"}
              </span>
            </div>

            <div className="h-12 w-[1px] bg-white/15 shrink-0" />

            <div className="h-[66px] flex items-center justify-end shrink-0">
              {theme.tournamentLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={theme.tournamentLogoUrl}
                  alt="Tournament Logo"
                  className="h-[58px] w-auto max-w-[92px] object-contain"
                />
              ) : (
                <DefaultTournamentLogo
                  className="w-[52px] h-[52px]"
                  color="#FFFFFF"
                  accent={theme.accentPrimary}
                />
              )}
            </div>
          </div>
        </header>

        {/* ============================================================
            2. MAIN MAP VETO STAGE: BANS COLUMN (LEFT) + PICKED MAPS (RIGHT)
           ============================================================ */}
        <section
          className={`flex-1 min-h-0 flex border border-white/14 bg-[#080d1a]/90 overflow-hidden shadow-[0_20px_54px_rgba(0,0,0,0.7)] ${
            isExiting ? "animate-hud-exit-bottom" : "animate-after-box-in"
          }`}
          style={{
            animationDelay: isExiting ? "0ms" : "90ms",
            clipPath:
              "polygon(0 0, 100% 0, 100% calc(100% - 20px), calc(100% - 20px) 100%, 0 100%)",
          }}
        >
          {/* LEFT COLUMN: BANS */}
          <div
            className={`${
              isBo1 ? "w-[440px]" : "w-[360px]"
            } shrink-0 flex flex-col border-r border-white/14 bg-[#070b15]`}
          >
            {/* BANS Header */}
            <div className="h-[56px] shrink-0 px-6 bg-[#101c34] border-b border-white/14 flex items-center justify-between">
              <span className="font-broadcast font-bold uppercase tracking-[0.22em] text-[22px] text-white">
                BANS
              </span>
              <span className="font-numeral font-bold text-[14px] text-rose-300/90 px-2 py-0.5 bg-rose-500/15 border border-rose-500/40">
                {bans.filter((b) => Boolean(b.mapId)).length}/{bans.length}
              </span>
            </div>

            {/* Stacked Banned Map Strips */}
            <div
              className="flex-1 grid min-h-0 divide-y divide-white/10"
              style={{
                gridTemplateRows: `repeat(${Math.max(1, bans.length)}, minmax(0, 1fr))`,
              }}
            >
              {bans.map((ban, idx) => {
                const mapObj = ban.mapId ? mapsById.get(ban.mapId) : undefined;
                const isLeftBan = ban.team === "left";
                const teamTag = isLeftBan ? leftTag : rightTag;
                const teamColor = isLeftBan
                  ? theme.teamLeftBar
                  : theme.teamRightBar;

                return (
                  <div
                    key={`veto-ban-${ban.id}-${ban.mapId ?? "empty"}`}
                    className={`relative overflow-hidden flex items-center justify-between px-6 ${
                      isExiting ? "" : "animate-hud-slide-left"
                    }`}
                    style={{
                      animationDelay: isExiting ? "0ms" : `${160 + idx * 75}ms`,
                      borderLeft: `4px solid ${
                        mapObj ? teamColor : "rgba(255,255,255,0.12)"
                      }`,
                    }}
                  >
                    {/* Desaturated Banned Map Splash */}
                    {mapObj && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mapObj.splash}
                        alt={mapObj.displayName}
                        className="absolute inset-0 w-full h-full object-cover grayscale brightness-[0.42] contrast-[1.12] scale-[1.06]"
                      />
                    )}

                    {/* Team-tinted Ban Wash */}
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background: mapObj
                          ? `linear-gradient(95deg, rgba(11,13,24,0.88) 0%, ${teamColor}38 55%, rgba(160,24,42,0.34) 100%)`
                          : "linear-gradient(95deg, rgba(10,14,26,0.95) 0%, rgba(15,21,38,0.85) 100%)",
                      }}
                    />

                    {/* Ban Labels */}
                    <div className="relative z-10 min-w-0">
                      <div
                        className="font-broadcast font-bold uppercase tracking-[0.18em] text-[13px] leading-none"
                        style={{
                          color: mapObj ? teamColor : "rgba(255,255,255,0.45)",
                        }}
                      >
                        {teamTag} BAN
                      </div>
                      <div
                        className={`font-broadcast font-bold uppercase tracking-[0.04em] leading-none mt-1.5 truncate ${
                          isBo1 ? "text-[26px]" : "text-[34px]"
                        } ${mapObj ? "text-white" : "text-white/25"}`}
                      >
                        {mapObj ? mapObj.displayName : "PENDING..."}
                      </div>
                    </div>

                    {/* Crisp Banned X Stamp */}
                    <div className="relative z-10 shrink-0 ml-3">
                      <div
                        className={`w-9 h-9 rounded-sm border flex items-center justify-center font-broadcast font-bold text-lg ${
                          mapObj
                            ? "border-rose-400/60 bg-rose-500/20 text-rose-300"
                            : "border-white/10 bg-white/[0.03] text-white/20"
                        }`}
                      >
                        ✕
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT AREA: PICKED MAPS + DECIDER VERTICAL SHOWCASE CARDS */}
          <div
            className="flex-1 grid min-h-0 divide-x divide-white/14"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, picks.length)}, minmax(0, 1fr))`,
            }}
          >
            {picks.map((pick, idx) => {
              const mapObj = pick.mapId ? mapsById.get(pick.mapId) : undefined;
              const isDecider = pick.pickedBy === "decider";
              const isLeftPick = pick.pickedBy === "left";
              const pickAccent = isDecider
                ? theme.accentPrimary
                : isLeftPick
                  ? theme.teamLeftBar
                  : theme.teamRightBar;

              const defIsLeft = pick.defTeam === "left";
              const defTeamObj = defIsLeft ? leftTeam : rightTeam;
              const defTeamTag = defIsLeft ? leftTag : rightTag;
              const atkTeamTag = defIsLeft ? rightTag : leftTag;
              const defColor = defIsLeft
                ? theme.teamLeftBar
                : theme.teamRightBar;
              const pickTeamObj = isLeftPick ? leftTeam : rightTeam;
              const pickTeamTag = isLeftPick ? leftTag : rightTag;

              const seriesEntry = seriesMaps[idx];
              const isCompleted =
                seriesEntry?.status === "completed" &&
                seriesEntry.leftScore !== null &&
                seriesEntry.rightScore !== null;
              const isActiveMap = idx === (mapVeto?.activeMapIndex ?? 0);

              return (
                <div
                  key={`veto-pick-${pick.id}-${pick.mapId ?? "tbd"}`}
                  className={`relative flex flex-col h-full min-h-0 overflow-hidden bg-[#090e1c] ${
                    isExiting ? "" : "animate-hud-rise-up"
                  }`}
                  style={{
                    animationDelay: isExiting ? "0ms" : `${220 + idx * 95}ms`,
                  }}
                >
                  {/* Top Team/Gold Accent Strip */}
                  <div
                    className="h-[4px] w-full shrink-0"
                    style={{ backgroundColor: pickAccent }}
                  />

                  {/* Top Map Name Bar */}
                  <div className="h-[52px] shrink-0 px-4 bg-[#101c34] border-b border-white/14 flex items-center justify-between gap-2">
                    <span
                      className="font-broadcast font-bold uppercase tracking-[0.16em] text-[12px] shrink-0"
                      style={{ color: pickAccent }}
                    >
                      {isDecider ? "DECIDER" : `MAP ${idx + 1}`}
                    </span>

                    <span
                      className={`font-broadcast font-bold uppercase tracking-[0.12em] leading-none truncate ${
                        isBo5 ? "text-[22px]" : "text-[28px]"
                      } ${mapObj ? "text-white" : "text-white/30"}`}
                    >
                      {mapObj ? mapObj.displayName : "TBD"}
                    </span>

                    <div className="shrink-0 flex items-center">
                      {isCompleted ? (
                        <span className="px-2 py-0.5 bg-white/10 border border-white/20 font-numeral font-extrabold text-[12px] text-amber-300">
                          {seriesEntry.leftScore}-{seriesEntry.rightScore}
                        </span>
                      ) : isActiveMap && mapObj ? (
                        <span
                          className="w-2.5 h-2.5 rounded-full animate-pulse"
                          style={{
                            backgroundColor: theme.accentPrimary,
                            boxShadow: `0 0 10px ${theme.accentPrimary}`,
                          }}
                          title="Active Map"
                        />
                      ) : (
                        <span className="w-2.5 h-2.5" />
                      )}
                    </div>
                  </div>

                  {/* Tall Dramatic Map Artwork */}
                  <div className="relative flex-1 min-h-0 overflow-hidden bg-[#070b15]">
                    {mapObj ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={mapObj.splash}
                          alt={mapObj.displayName}
                          className={`absolute inset-0 w-full h-full object-cover animate-after-map-motion ${
                            isCompleted ? "grayscale-[0.45] brightness-[0.62]" : "brightness-[0.94] saturate-[1.08]"
                          }`}
                        />
                        <div
                          className="absolute inset-0 pointer-events-none"
                          style={{
                            background: `linear-gradient(180deg, rgba(6,10,20,0.28) 0%, transparent 28%, transparent 72%, rgba(6,10,20,0.88) 100%)`,
                          }}
                        />
                      </>
                    ) : (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                        <span className="font-broadcast font-bold uppercase tracking-[0.26em] text-[14px] text-white/25">
                          {isDecider ? "DECIDER MAP" : `MAP ${idx + 1}`}
                        </span>
                        <span className="font-broadcast font-bold uppercase tracking-[0.1em] text-[44px] text-white/15 mt-1">
                          AWAITING PICK
                        </span>
                      </div>
                    )}

                    {/* Completed Map Score Stamp Overlay */}
                    {isCompleted && (
                      <div className="absolute inset-0 z-10 flex items-center justify-center">
                        <div className="px-6 py-3 bg-[#060912]/88 border border-amber-400/60 backdrop-blur-sm text-center shadow-[0_12px_30px_rgba(0,0,0,0.75)]">
                          <div className="font-broadcast font-bold uppercase tracking-[0.24em] text-[11px] text-amber-300">
                            COMPLETED
                          </div>
                          <div className="font-numeral font-extrabold text-[38px] leading-tight text-white tabular-nums mt-0.5">
                            {seriesEntry.leftScore} — {seriesEntry.rightScore}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Bottom DEF / PICK Footer (Inspired by VCT / Home Ground Broadcast Spec!) */}
                  <div className="h-[112px] shrink-0 bg-[#070b15]/96 border-t border-white/14 flex flex-col divide-y divide-white/10">
                    {/* Row 1: Starting Defense (DEF) + ATK tag */}
                    <div className="flex-1 px-5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-[46px] font-broadcast font-bold uppercase tracking-[0.18em] text-[13px] text-sky-300/80 shrink-0">
                          DEF
                        </span>
                        <TeamLogoDisplay
                          logoUrl={defTeamObj.logoUrl}
                          teamName={defTeamObj.name}
                          accentColor={defColor}
                          sizeClass="w-6 h-6"
                        />
                        <span
                          className={`font-broadcast font-bold uppercase tracking-[0.06em] text-white whitespace-nowrap ${
                            isBo5 ? "text-[18px]" : "text-[22px]"
                          }`}
                        >
                          {defTeamTag}
                        </span>
                      </div>

                      {!isBo5 && (
                        <span className="font-broadcast font-bold uppercase tracking-[0.14em] text-[12px] text-white/50 shrink-0">
                          ATK: {atkTeamTag}
                        </span>
                      )}
                    </div>

                    {/* Row 2: Picked By / DECIDER */}
                    <div className="flex-1 px-5 flex items-center gap-3 min-w-0">
                      <span className="w-[46px] font-broadcast font-bold uppercase tracking-[0.18em] text-[13px] text-white/50 shrink-0">
                        PICK
                      </span>
                      {isDecider ? (
                        <span
                          className={`font-broadcast font-bold uppercase tracking-[0.14em] ${
                            isBo5 ? "text-[18px]" : "text-[22px]"
                          }`}
                          style={{ color: theme.accentPrimary }}
                        >
                          ★ DECIDER
                        </span>
                      ) : (
                        <div className="flex items-center gap-2.5 min-w-0">
                          <TeamLogoDisplay
                            logoUrl={pickTeamObj.logoUrl}
                            teamName={pickTeamObj.name}
                            accentColor={pickAccent}
                            sizeClass="w-6 h-6"
                          />
                          <span
                            className={`font-broadcast font-bold uppercase tracking-[0.06em] whitespace-nowrap ${
                              isBo5 ? "text-[18px]" : "text-[22px]"
                            }`}
                            style={{ color: pickAccent }}
                          >
                            {pickTeamTag}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ============================================================
            3. BOTTOM BAR: SINGLE ROTATING SPONSOR SLIDESHOW (CLEAN & CONSISTENT!)
           ============================================================ */}
        <div
          className={`h-[68px] shrink-0 flex items-center justify-center ${
            isExiting ? "animate-hud-exit-bottom" : "animate-after-box-in"
          }`}
          style={{ animationDelay: isExiting ? "0ms" : "260ms" }}
        >
          <div
            className="w-[320px] h-full px-7 border border-white/15 bg-[#070b15]/86 backdrop-blur-md flex items-center justify-center overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
            style={{
              borderBottom: `3px solid ${theme.accentPrimary}`,
              clipPath:
                "polygon(14px 0, calc(100% - 14px) 0, 100% 100%, 0 100%)",
            }}
          >
            <div
              key={`mv-sponsor-${activeSlide.id}-${slideIdx}`}
              className="w-full h-full flex items-center justify-center py-2 animate-sponsor-in"
            >
              {activeSlide.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activeSlide.logoUrl}
                  alt={activeSlide.label}
                  className="max-h-[46px] max-w-[250px] object-contain"
                />
              ) : activeSlide.kind === "event" && theme.tournamentLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={theme.tournamentLogoUrl}
                  alt={activeSlide.label}
                  className="max-h-[46px] max-w-[250px] object-contain"
                />
              ) : activeSlide.kind === "event" ? (
                <DefaultTournamentLogo
                  className="w-10 h-10"
                  color="#FFFFFF"
                  accent={theme.accentPrimary}
                />
              ) : (
                <OriginalBroadcastEmblem
                  className="w-10 h-10"
                  color="#FFFFFF"
                  accent={theme.accentPrimary}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
