"use client";

import React, { useEffect, useRef, useState } from "react";
import type {
  OverlayState,
  PlayerSlot,
  ValorantAgent,
  ValorantMap,
} from "@/types/overlay";
import { getActivePlayers, getSeriesTargetWins } from "@/lib/stats";
import { useOverlayEntrance } from "@/hooks/useOverlayEntrance";
import { DefaultTournamentLogo, TeamLogoDisplay } from "./BroadcastLogos";

interface AgentPickOverlayProps {
  state: OverlayState;
  agentsById: Map<string, ValorantAgent>;
  mapsById: Map<string, ValorantMap>;
  cropBar?: boolean;
  isPreview?: boolean;
}

interface AgentCardProps {
  player: PlayerSlot;
  agent: ValorantAgent | undefined;
  side: "left" | "right";
  teamColor: string;
  accentPrimary: string;
  triggerBurst: boolean;
  cardWidth: number;
}

function AgentCard({
  player,
  agent,
  side,
  teamColor,
  accentPrimary,
  triggerBurst,
  cardWidth,
}: AgentCardProps) {
  const isRight = side === "right";
  const hasAgent = Boolean(agent && player.pickStatus !== "empty");
  const isLocked = Boolean(agent && player.pickStatus === "locked");
  const isPicking = Boolean(agent && player.pickStatus === "picking");

  const clipPath = isRight
    ? "polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%)"
    : "polygon(14px 0, 100% 0, 100% 100%, 0 100%, 0 14px)";

  const portraitScale = cardWidth >= 220 ? 1.48 : 1.66;

  return (
    <div
      className="relative h-full flex flex-col overflow-hidden bg-[#0c101b] shrink-0"
      style={{
        width: `${cardWidth}px`,
        clipPath,
        boxShadow: isLocked
          ? `inset 0 0 0 1px ${teamColor}66`
          : isPicking
            ? `inset 0 0 0 1px ${accentPrimary}99`
            : "inset 0 0 0 1px rgba(255,255,255,0.08)",
      }}
    >
      {/* Top Team Accent Bar */}
      <div
        key={`bar-${player.id}-${isLocked && triggerBurst ? player.lockedAt : "base"}`}
        className={`relative z-30 h-[4px] w-full shrink-0 ${
          isLocked && triggerBurst ? "animate-val-lock-bar" : ""
        }`}
        style={{
          backgroundColor: isLocked
            ? teamColor
            : isPicking
              ? accentPrimary
              : `${teamColor}38`,
          boxShadow: isLocked ? `0 0 14px ${teamColor}` : "none",
        }}
      />

      {/* Portrait Stage */}
      <div className="relative flex-1 w-full overflow-hidden">
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: isLocked
              ? `radial-gradient(circle at 50% 28%, ${teamColor}32 0%, #0d1220 74%)`
              : "linear-gradient(180deg, #13192b 0%, #0a0e18 100%)",
          }}
        />

        <div
          className="absolute inset-0 pointer-events-none opacity-[0.06]"
          style={{
            backgroundImage:
              "repeating-linear-gradient(135deg, #ffffff 0px, #ffffff 1px, transparent 1px, transparent 10px)",
          }}
        />

        {!hasAgent && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <div className="w-9 h-9 rotate-45 border border-white/15 flex items-center justify-center">
              <div className="w-2 h-2 bg-white/20" />
            </div>
            <span className="mt-3 font-broadcast text-[10px] tracking-[0.24em] text-white/30 uppercase">
              STANDBY
            </span>
          </div>
        )}

        {hasAgent && agent && (
          <div
            key={`${player.id}-${agent.uuid}-${player.pickStatus}-${
              triggerBurst ? player.lockedAt ?? 0 : "idle"
            }`}
            className={`absolute inset-0 pointer-events-none ${
              isLocked && triggerBurst
                ? "animate-val-lock-portrait"
                : isPicking
                  ? "animate-val-pick-hover"
                  : ""
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={agent.fullPortrait}
              alt={agent.displayName}
              className="w-full h-full object-cover transition-all duration-300"
              style={{
                objectPosition: "50% 8%",
                transform: isRight
                  ? `scale(${portraitScale}) translateY(14%) scaleX(-1)`
                  : `scale(${portraitScale}) translateY(14%)`,
                filter: isPicking
                  ? "brightness(0.54) grayscale(0.45)"
                  : "brightness(1.04) contrast(1.05)",
              }}
            />
          </div>
        )}

        {isPicking && (
          <div
            className="absolute bottom-2 left-1/2 -translate-x-1/2 z-20 px-2.5 py-0.5 text-[10px] font-broadcast font-bold tracking-[0.18em] uppercase bg-[#090d17]/90 animate-val-pick-scan"
            style={{
              color: accentPrimary,
              border: `1px solid ${accentPrimary}99`,
            }}
          >
            SELECTING
          </div>
        )}

        {isLocked && triggerBurst && (
          <div
            key={`fx-${player.id}-${player.lockedAt}`}
            className="absolute inset-0 pointer-events-none z-20 overflow-hidden"
          >
            <div
              className="absolute inset-0 animate-val-lock-flash"
              style={{
                background: `radial-gradient(circle at 50% 42%, #ffffffbb 0%, ${teamColor}88 55%, transparent 100%)`,
              }}
            />
            <div
              className="absolute -inset-y-8 w-24 animate-val-lock-sweep"
              style={{
                background: `linear-gradient(90deg, transparent 0%, ${accentPrimary}66 28%, #ffffffea 52%, ${teamColor}77 76%, transparent 100%)`,
              }}
            />
          </div>
        )}

        <div
          className="absolute inset-x-0 bottom-0 h-10 pointer-events-none z-10"
          style={{
            background:
              "linear-gradient(180deg, rgba(11,15,26,0) 0%, rgba(11,15,26,0.92) 100%)",
          }}
        />
      </div>

      {/* Dedicated Solid Obsidian Nameplate */}
      <div
        className={`relative z-20 h-[56px] px-3 flex flex-col justify-center bg-[#090d17] border-t ${
          isRight ? "items-end text-right" : "items-start text-left"
        }`}
        style={{
          borderColor: isLocked ? `${teamColor}55` : "rgba(255,255,255,0.08)",
        }}
      >
        <div
          className="font-broadcast font-bold uppercase tracking-[0.03em] leading-none truncate max-w-full"
          style={{
            fontSize: cardWidth >= 220 ? "21px" : "17px",
            color: hasAgent ? "#FFFFFF" : "rgba(255,255,255,0.45)",
          }}
        >
          {player.name || "PLAYER"}
        </div>

        <div
          className={`flex items-center gap-1.5 mt-1 max-w-full ${
            isRight ? "flex-row-reverse" : "flex-row"
          }`}
        >
          {hasAgent && agent?.roleIcon && (
            <div
              key={`role-${player.id}-${agent.uuid}-${
                isLocked && triggerBurst ? player.lockedAt : "static"
              }`}
              className={`w-[13px] h-[13px] shrink-0 ${
                isLocked && triggerBurst ? "animate-val-lock-role" : ""
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={agent.roleIcon}
                alt={agent.roleName}
                className="w-full h-full object-contain opacity-90"
              />
            </div>
          )}
          <span
            className="font-broadcast font-bold uppercase tracking-[0.09em] leading-none truncate"
            style={{
              fontSize: cardWidth >= 220 ? "13px" : "11px",
              color: isLocked
                ? teamColor
                : isPicking
                  ? accentPrimary
                  : "rgba(255,255,255,0.28)",
            }}
          >
            {hasAgent && agent ? agent.displayName : "UNPICKED"}
          </span>
        </div>
      </div>
    </div>
  );
}

function getDynamicCardWidth(maxTeamCount: number): number {
  if (maxTeamCount <= 1) return 260;
  if (maxTeamCount === 2) return 210;
  if (maxTeamCount === 3) return 182;
  if (maxTeamCount === 4) return 164;
  return 152;
}

export function AgentPickOverlay({
  state,
  agentsById,
  mapsById,
  cropBar = false,
  isPreview = false,
}: AgentPickOverlayProps) {
  const { leftTeam, rightTeam, bestOf, mapId, theme, overlayVisibility } =
    state;
  const { shouldRender, isExiting, animKey } = useOverlayEntrance({
    visible: overlayVisibility?.agentPick ?? true,
    serverSeq: overlayVisibility?.agentPickSeq ?? 1,
    isPreview,
  });
  const targetWins = getSeriesTargetWins(bestOf);
  const activeMap = mapsById.get(mapId);

  const leftActive = getActivePlayers(leftTeam);
  const rightActive = getActivePlayers(rightTeam);
  const maxPerSide = Math.max(leftActive.length, rightActive.length, 1);
  const cardWidth = getDynamicCardWidth(maxPerSide);
  const cardGap = 8;

  const leftWingWidth = Math.max(
    cardWidth,
    leftActive.length * cardWidth + Math.max(0, leftActive.length - 1) * cardGap
  );
  const rightWingWidth = Math.max(
    cardWidth,
    rightActive.length * cardWidth +
      Math.max(0, rightActive.length - 1) * cardGap
  );

  const prevLockMapRef = useRef<Record<string, number | null> | null>(null);
  const [burstSlots, setBurstSlots] = useState<Record<string, number>>({});

  useEffect(() => {
    const allPlayers = [...leftTeam.players, ...rightTeam.players];
    if (prevLockMapRef.current === null) {
      const initial: Record<string, number | null> = {};
      for (const p of allPlayers) {
        initial[p.id] = p.lockedAt;
      }
      prevLockMapRef.current = initial;
      return;
    }

    const newlyLocked: Record<string, number> = {};
    for (const p of allPlayers) {
      const prev = prevLockMapRef.current[p.id];
      if (p.pickStatus === "locked" && p.lockedAt && p.lockedAt !== prev) {
        newlyLocked[p.id] = p.lockedAt;
      }
      prevLockMapRef.current[p.id] = p.lockedAt;
    }

    if (Object.keys(newlyLocked).length > 0) {
      setBurstSlots((prev) => ({ ...prev, ...newlyLocked }));
    }
  }, [leftTeam.players, rightTeam.players]);

  if (!shouldRender) {
    return (
      <div
        className={`${
          cropBar ? "w-[1920px] h-[368px]" : "w-[1920px] h-[1080px]"
        } bg-transparent pointer-events-none`}
      />
    );
  }

  const dockContent = (
    <div
      key={animKey}
      className="w-[1920px] h-[368px] px-[24px] pb-[20px] flex items-end justify-center bg-transparent"
    >
      {/* Centered dynamically sized split-wing dock: shrinks & centers cleanly for 1v1, 2v2, 3v3, 4v4, 5v5 */}
      <div className="flex items-end justify-center gap-[14px]">
        {/* LEFT WING */}
        <div
          className={`flex flex-col gap-[8px] transition-all duration-300 ${
            isExiting ? "animate-hud-exit-left" : ""
          }`}
          style={{ width: `${leftWingWidth}px` }}
        >
          <div
            className={`h-[52px] w-full flex items-center justify-between px-3.5 border border-white/10 ${
              isExiting ? "" : "animate-hud-wing-left"
            }`}
            style={{
              animationDelay: isExiting ? "0ms" : "90ms",
              background: `linear-gradient(90deg, ${theme.headerBgFrom} 0%, ${theme.headerBgTo} 100%)`,
              borderLeft: `4px solid ${theme.teamLeftBar}`,
              clipPath:
                "polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%)",
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamLogoDisplay
                logoUrl={leftTeam.logoUrl}
                teamName={leftTeam.name}
                accentColor={theme.teamLeftBar}
                sizeClass="w-8 h-8"
                compact
              />
              <span className="font-broadcast font-bold uppercase tracking-[0.05em] text-[24px] leading-none text-white truncate">
                {leftTeam.name || "TEAM A"}
              </span>

              {leftWingWidth >= 340 && (
                <div className="flex items-center gap-1.5 ml-1.5">
                  {Array.from({ length: targetWins }).map((_, idx) => {
                    const filled = idx < leftTeam.seriesScore;
                    return (
                      <span
                        key={`l-pip-${idx}`}
                        className="w-5 h-2.5 -skew-x-[24deg] transition-all duration-300"
                        style={{
                          backgroundColor: filled
                            ? theme.accentPrimary
                            : "rgba(255,255,255,0.16)",
                          boxShadow: filled
                            ? `0 0 10px ${theme.accentPrimary}99`
                            : "none",
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            <div
              className="px-2.5 py-1 font-broadcast font-bold uppercase tracking-[0.15em] text-[14px] leading-none shrink-0"
              style={{
                backgroundColor: `${theme.teamLeftBar}22`,
                border: `1px solid ${theme.teamLeftBar}88`,
                color: theme.teamLeftBar,
              }}
            >
              {leftTeam.side}
            </div>
          </div>

          <div
            className="h-[252px] flex items-stretch justify-end"
            style={{ gap: `${cardGap}px` }}
          >
            {leftActive.map((player, idx) => (
              <div
                key={player.id}
                className={`h-full shrink-0 ${
                  isExiting ? "animate-hud-exit-bottom" : "animate-hud-rise-up"
                }`}
                style={{
                  animationDelay: isExiting
                    ? `${idx * 25}ms`
                    : `${120 + (leftActive.length - 1 - idx) * 55}ms`,
                }}
              >
                <AgentCard
                  player={player}
                  agent={
                    player.agentId ? agentsById.get(player.agentId) : undefined
                  }
                  side="left"
                  teamColor={theme.teamLeftBar}
                  accentPrimary={theme.accentPrimary}
                  triggerBurst={Boolean(
                    player.lockedAt && burstSlots[player.id] === player.lockedAt
                  )}
                  cardWidth={cardWidth}
                />
              </div>
            ))}
          </div>
        </div>

        {/* ELEVATED CENTER COMMAND TOWER */}
        <div
          className={`h-[344px] w-[248px] shrink-0 flex flex-col overflow-hidden border border-white/15 ${
            isExiting ? "animate-hud-exit-bottom" : "animate-hud-rise-up"
          }`}
          style={{
            animationDelay: isExiting ? "45ms" : "0ms",
            background: `linear-gradient(180deg, ${theme.headerBgFrom} 0%, ${theme.headerBgTo} 100%)`,
            clipPath:
              "polygon(18px 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 0 100%, 0 18px)",
          }}
        >
          <div
            className="h-[4px] w-full shrink-0"
            style={{ backgroundColor: theme.accentPrimary }}
          />

          {/* Tournament Logo Showcase (Replaces Timer, 5V5, and BO3) */}
          <div className="relative h-[140px] w-full flex flex-col items-center justify-center p-4 overflow-hidden bg-[#0a0e19]">
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: `radial-gradient(circle at 50% 50%, ${theme.accentPrimary}22 0%, transparent 68%)`,
              }}
            />
            <div className="relative z-10 flex items-center justify-center w-full h-full">
              {theme.tournamentLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={theme.tournamentLogoUrl}
                  alt="Tournament Logo"
                  className="max-h-[96px] max-w-[192px] object-contain drop-shadow-[0_4px_16px_rgba(0,0,0,0.65)]"
                />
              ) : (
                <DefaultTournamentLogo
                  className="w-[74px] h-[74px] drop-shadow-[0_0_16px_rgba(245,184,46,0.35)]"
                  color="#FFFFFF"
                  accent={theme.accentPrimary}
                />
              )}
            </div>
            <div
              className="absolute bottom-0 inset-x-0 h-[2px]"
              style={{
                background: `linear-gradient(90deg, ${theme.teamLeftBar}, ${theme.accentPrimary}, ${theme.teamRightBar})`,
              }}
            />
          </div>

          <div className="relative flex-1 w-full overflow-hidden flex flex-col justify-end border-t border-white/10">
            {activeMap ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={activeMap.listViewIconTall || activeMap.splash}
                alt={activeMap.displayName}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-[#101626]" />
            )}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  "linear-gradient(180deg, rgba(10,14,25,0.22) 0%, rgba(10,14,25,0.38) 52%, rgba(8,11,20,0.95) 100%)",
              }}
            />
            <div className="relative z-10 pb-3 pt-2 px-3 flex flex-col items-center text-center">
              <span
                className="font-broadcast font-bold uppercase tracking-[0.24em] text-[10px]"
                style={{ color: theme.accentPrimary }}
              >
                BATTLEGROUND
              </span>
              <span className="font-broadcast font-bold uppercase tracking-[0.1em] text-[24px] leading-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                {activeMap?.displayName ?? "MAP"}
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT WING (Mirrored) */}
        <div
          className={`flex flex-col gap-[8px] transition-all duration-300 ${
            isExiting ? "animate-hud-exit-right" : ""
          }`}
          style={{ width: `${rightWingWidth}px` }}
        >
          <div
            className={`h-[52px] w-full flex items-center justify-between px-3.5 border border-white/10 ${
              isExiting ? "" : "animate-hud-wing-right"
            }`}
            style={{
              animationDelay: isExiting ? "0ms" : "90ms",
              background: `linear-gradient(270deg, ${theme.headerBgFrom} 0%, ${theme.headerBgTo} 100%)`,
              borderRight: `4px solid ${theme.teamRightBar}`,
              clipPath:
                "polygon(14px 0, 100% 0, 100% 100%, 0 100%, 0 14px)",
            }}
          >
            <div
              className="px-2.5 py-1 font-broadcast font-bold uppercase tracking-[0.15em] text-[14px] leading-none shrink-0"
              style={{
                backgroundColor: `${theme.teamRightBar}22`,
                border: `1px solid ${theme.teamRightBar}88`,
                color: theme.teamRightBar,
              }}
            >
              {rightTeam.side}
            </div>

            <div className="flex items-center gap-2.5 min-w-0">
              {rightWingWidth >= 340 && (
                <div className="flex items-center gap-1.5 mr-1.5">
                  {Array.from({ length: targetWins }).map((_, idx) => {
                    const filled = targetWins - 1 - idx < rightTeam.seriesScore;
                    return (
                      <span
                        key={`r-pip-${idx}`}
                        className="w-5 h-2.5 skew-x-[24deg] transition-all duration-300"
                        style={{
                          backgroundColor: filled
                            ? theme.accentPrimary
                            : "rgba(255,255,255,0.16)",
                          boxShadow: filled
                            ? `0 0 10px ${theme.accentPrimary}99`
                            : "none",
                        }}
                      />
                    );
                  })}
                </div>
              )}

              <span className="font-broadcast font-bold uppercase tracking-[0.05em] text-[24px] leading-none text-white truncate">
                {rightTeam.name || "TEAM B"}
              </span>

              <TeamLogoDisplay
                logoUrl={rightTeam.logoUrl}
                teamName={rightTeam.name}
                accentColor={theme.teamRightBar}
                sizeClass="w-8 h-8"
                compact
              />
            </div>
          </div>

          <div
            className="h-[252px] flex items-stretch justify-start"
            style={{ gap: `${cardGap}px` }}
          >
            {rightActive.map((player, idx) => (
              <div
                key={player.id}
                className={`h-full shrink-0 ${
                  isExiting ? "animate-hud-exit-bottom" : "animate-hud-rise-up"
                }`}
                style={{
                  animationDelay: isExiting
                    ? `${(rightActive.length - 1 - idx) * 25}ms`
                    : `${120 + idx * 55}ms`,
                }}
              >
                <AgentCard
                  player={player}
                  agent={
                    player.agentId ? agentsById.get(player.agentId) : undefined
                  }
                  side="right"
                  teamColor={theme.teamRightBar}
                  accentPrimary={theme.accentPrimary}
                  triggerBurst={Boolean(
                    player.lockedAt && burstSlots[player.id] === player.lockedAt
                  )}
                  cardWidth={cardWidth}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  if (cropBar) {
    return dockContent;
  }

  return (
    <div className="w-[1920px] h-[1080px] bg-transparent flex flex-col justify-end">
      {dockContent}
    </div>
  );
}
