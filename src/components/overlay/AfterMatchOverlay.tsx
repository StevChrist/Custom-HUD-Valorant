"use client";

import React, { useEffect, useState } from "react";
import type {
  OverlayState,
  PlayerSlot,
  ResolvedMatchResult,
  TeamState,
  ValorantAgent,
  ValorantMap,
} from "@/types/overlay";
import {
  deriveTeamTag,
  formatKDRatio,
  resolveAfterMatchRoster,
  resolveMatchObjectives,
  resolveTeamResult,
  type TeamObjectiveStats,
} from "@/lib/stats";
import {
  DefaultTournamentLogo,
  OriginalBroadcastEmblem,
  TeamLogoDisplay,
} from "./BroadcastLogos";
import { useOverlayEntrance } from "@/hooks/useOverlayEntrance";

interface AfterMatchOverlayProps {
  state: OverlayState;
  agentsById: Map<string, ValorantAgent>;
  mapsById: Map<string, ValorantMap>;
  isPreview?: boolean;
}

function formatKDA(kills: number, deaths: number, assists: number): string {
  return `${kills}/${deaths}/${assists}`;
}

/**
 * Epic 1v1 Duelist Showdown Finale Layout
 */
function DuelOneVsOneStage({
  leftTeam,
  rightTeam,
  leftPlayer,
  rightPlayer,
  leftResult,
  rightResult,
  leftAgent,
  rightAgent,
  theme,
  isExiting,
}: {
  leftTeam: TeamState;
  rightTeam: TeamState;
  leftPlayer: PlayerSlot;
  rightPlayer: PlayerSlot;
  leftResult: ResolvedMatchResult;
  rightResult: ResolvedMatchResult;
  leftAgent: ValorantAgent | undefined;
  rightAgent: ValorantAgent | undefined;
  theme: OverlayState["theme"];
  isExiting: boolean;
}) {
  const renderDuelist = (
    team: TeamState,
    player: PlayerSlot,
    agent: ValorantAgent | undefined,
    result: ResolvedMatchResult,
    side: "left" | "right",
    teamColor: string
  ) => {
    const isRight = side === "right";
    const isWinner = result === "WIN";

    return (
      <div
        className={`relative h-full w-full overflow-hidden border flex flex-col justify-between ${
          isExiting
            ? isRight
              ? "animate-hud-exit-right"
              : "animate-hud-exit-left"
            : "animate-after-box-in"
        }`}
        style={{
          animationDelay: isExiting ? "20ms" : "90ms",
          background: isWinner
            ? `linear-gradient(155deg, ${theme.accentPrimary}1f 0%, #0b1020 45%, #070a14 100%)`
            : `linear-gradient(155deg, ${teamColor}16 0%, #0a0f1c 50%, #070a14 100%)`,
          borderColor: isWinner
            ? `${theme.accentPrimary}cc`
            : "rgba(255,255,255,0.14)",
          boxShadow: isWinner
            ? `0 0 50px ${theme.accentPrimary}26, inset 0 0 40px ${theme.accentPrimary}12`
            : "0 20px 50px rgba(0,0,0,0.55)",
          clipPath: isRight
            ? "polygon(0 0, calc(100% - 28px) 0, 100% 28px, 100% 100%, 28px 100%, 0 calc(100% - 28px))"
            : "polygon(28px 0, 100% 0, 100% calc(100% - 28px), calc(100% - 28px) 100%, 0 100%, 0 28px)",
        }}
      >
        {/* Top Glowing Color Ribbon */}
        <div
          className="h-[5px] w-full shrink-0"
          style={{
            backgroundColor: isWinner ? theme.accentPrimary : teamColor,
            boxShadow: `0 0 22px ${isWinner ? theme.accentPrimary : teamColor}`,
          }}
        />

        {/* Giant Stylized Watermark Agent Name */}
        <div
          className={`absolute top-12 pointer-events-none select-none font-broadcast font-bold uppercase leading-none tracking-tight opacity-[0.06] whitespace-nowrap ${
            isRight ? "left-6" : "right-6"
          }`}
          style={{ fontSize: "148px", color: "#FFFFFF" }}
        >
          {agent?.displayName ?? "AGENT"}
        </div>

        {/* Vibrant Atmospheric Spotlight Behind Agent */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at 50% 42%, ${
              isWinner ? theme.accentPrimary : teamColor
            }3a 0%, transparent 60%)`,
          }}
        />

        {/* Stage 2: Full-Height Dramatic Agent Portrait */}
        {agent && (
          <div
            className={`absolute inset-x-0 top-[24px] bottom-[150px] pointer-events-none z-10 flex items-center justify-center overflow-hidden ${
              isExiting
                ? ""
                : isRight
                  ? "animate-after-agent-right"
                  : "animate-after-agent-left"
            }`}
            style={{ animationDelay: isExiting ? "0ms" : "340ms" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={agent.fullPortrait}
              alt={agent.displayName}
              className="h-[118%] w-auto object-contain"
              style={{
                transform: isRight
                  ? "translateY(7%) scaleX(-1)"
                  : "translateY(7%)",
                filter: `drop-shadow(0 0 28px ${
                  isWinner ? theme.accentPrimary : teamColor
                }66)`,
              }}
            />
          </div>
        )}

        {/* Stage 3: Top Badges Row */}
        <div
          className={`relative z-20 px-7 pt-5 flex items-center justify-between ${
            isRight ? "flex-row-reverse" : "flex-row"
          } ${isExiting ? "" : "animate-after-name-in"}`}
          style={{ animationDelay: isExiting ? "0ms" : "520ms" }}
        >
          <div
            className="px-4 py-1.5 font-broadcast font-bold uppercase tracking-[0.2em] text-[15px]"
            style={
              isWinner
                ? {
                    backgroundColor: theme.accentPrimary,
                    color: "#080b14",
                    boxShadow: `0 0 24px ${theme.accentPrimary}88`,
                  }
                : {
                    backgroundColor: "rgba(255,255,255,0.08)",
                    color: "rgba(255,255,255,0.7)",
                    border: "1px solid rgba(255,255,255,0.16)",
                  }
            }
          >
            {isWinner ? "★ 1V1 WINNER" : result}
          </div>

          {agent && (
            <div className="flex items-center gap-2 px-3 py-1 bg-[#080b15]/80 border border-white/10">
              {agent.roleIcon && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={agent.roleIcon}
                  alt={agent.roleName}
                  className="w-4 h-4 object-contain"
                />
              )}
              <span
                className="font-broadcast font-bold uppercase tracking-[0.14em] text-[14px]"
                style={{ color: teamColor }}
              >
                {agent.displayName}
              </span>
            </div>
          )}
        </div>

        {/* Bottom Glass Stat Pedestal */}
        <div className="relative z-20 mt-auto bg-gradient-to-t from-[#060912] via-[#080c18]/95 to-transparent pt-16 pb-6 px-7">
          {/* Stage 3: Player Name */}
          <div
            className={`mb-4 ${isRight ? "text-right" : "text-left"} ${
              isExiting ? "" : "animate-after-name-in"
            }`}
            style={{ animationDelay: isExiting ? "0ms" : "580ms" }}
          >
            <div
              className="font-broadcast font-bold uppercase tracking-[0.2em] text-[14px]"
              style={{ color: teamColor }}
            >
              {team.name}
            </div>
            <div className="font-broadcast font-bold uppercase tracking-[0.03em] text-[56px] leading-none text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)] truncate">
              {player.name}
            </div>
          </div>

          {/* Stage 4: Kills / ACS / First Kills / K-D Ratio */}
          <div className="grid grid-cols-4 gap-3">
            <div
              className={`bg-[#0b1020]/95 border border-white/12 px-2 py-3 text-center ${
                isExiting ? "" : "animate-after-stat-in"
              }`}
              style={{ animationDelay: isExiting ? "0ms" : "760ms" }}
            >
              <div className="font-broadcast font-bold uppercase tracking-[0.18em] text-[11px] text-white/50">
                K/D/A
              </div>
              <div className="font-numeral font-extrabold text-[26px] leading-tight text-white mt-0.5 tabular-nums whitespace-nowrap">
                {formatKDA(player.kills, player.deaths, player.assists)}
              </div>
            </div>

            <div
              className={`border px-3 py-3 text-center ${
                isExiting ? "" : "animate-after-stat-in"
              }`}
              style={{
                animationDelay: isExiting ? "0ms" : "820ms",
                backgroundColor: `${theme.accentPrimary}1a`,
                borderColor: `${theme.accentPrimary}88`,
              }}
            >
              <div
                className="font-broadcast font-bold uppercase tracking-[0.18em] text-[11px]"
                style={{ color: theme.accentPrimary }}
              >
                ACS
              </div>
              <div
                className="font-numeral font-extrabold text-[32px] leading-tight mt-0.5"
                style={{ color: theme.accentPrimary }}
              >
                {player.acs}
              </div>
            </div>

            <div
              className={`bg-[#0b1020]/95 border border-white/12 px-3 py-3 text-center ${
                isExiting ? "" : "animate-after-stat-in"
              }`}
              style={{ animationDelay: isExiting ? "0ms" : "880ms" }}
            >
              <div className="font-broadcast font-bold uppercase tracking-[0.14em] text-[11px] text-white/50">
                FIRST KILLS
              </div>
              <div className="font-numeral font-extrabold text-[32px] leading-tight text-white mt-0.5">
                {player.firstKills}
              </div>
            </div>

            <div
              className={`bg-[#0b1020]/95 border border-white/12 px-3 py-3 text-center ${
                isExiting ? "" : "animate-after-stat-in"
              }`}
              style={{ animationDelay: isExiting ? "0ms" : "940ms" }}
            >
              <div className="font-broadcast font-bold uppercase tracking-[0.16em] text-[11px] text-white/50">
                K/D RATIO
              </div>
              <div className="font-numeral font-extrabold text-[32px] leading-tight text-white mt-0.5">
                {formatKDRatio(player.kills, player.deaths)}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="relative flex-1 w-full max-w-[1640px] mx-auto grid grid-cols-[1fr_104px_1fr] items-center gap-4 min-h-0">
      {renderDuelist(
        leftTeam,
        leftPlayer,
        leftAgent,
        leftResult,
        "left",
        theme.teamLeftBar
      )}

      {/* Center Glowing VS Crest */}
      <div className="flex flex-col items-center justify-center gap-3">
        <div
          className="w-[2px] h-28"
          style={{
            background: `linear-gradient(180deg, transparent, ${theme.accentPrimary})`,
          }}
        />
        <div
          className="w-[74px] h-[74px] rotate-45 flex items-center justify-center border-2"
          style={{
            backgroundColor: "#090d19",
            borderColor: theme.accentPrimary,
            boxShadow: `0 0 32px ${theme.accentPrimary}66`,
          }}
        >
          <span
            className="-rotate-45 font-broadcast font-bold text-[28px] tracking-wider"
            style={{ color: theme.accentPrimary }}
          >
            VS
          </span>
        </div>
        <div
          className="w-[2px] h-28"
          style={{
            background: `linear-gradient(180deg, ${theme.accentPrimary}, transparent)`,
          }}
        />
      </div>

      {renderDuelist(
        rightTeam,
        rightPlayer,
        rightAgent,
        rightResult,
        "right",
        theme.teamRightBar
      )}
    </div>
  );
}

/**
 * Crisp VCT-style Spike Triangle Icon for Post-Plants stat
 */
function PostPlantSpikeIcon({
  className = "w-10 h-10",
  color = "#f5b82e",
}: {
  className?: string;
  color?: string;
}) {
  return (
    <svg
      viewBox="0 0 40 40"
      className={className}
      fill="none"
      style={{ filter: `drop-shadow(0 0 10px ${color}55)` }}
    >
      {/* Outer inverted Valorant Spike triangular frame */}
      <path
        d="M5.5 7.5H34.5L20 34.5L5.5 7.5Z"
        stroke={color}
        strokeWidth="2.4"
        strokeLinejoin="round"
        fill={`${color}18`}
      />
      {/* Top-left, top-right, bottom inner corner notches */}
      <polygon points="10.2,10.8 14.4,10.8 12.3,14.6" fill={color} />
      <polygon points="25.6,10.8 29.8,10.8 27.7,14.6" fill={color} />
      <polygon points="17.8,24.6 22.2,24.6 20,28.8" fill={color} />
      {/* Center hexagonal Spike core */}
      <polygon
        points="20,13.6 24.1,16 24.1,20.8 20,23.2 15.9,20.8 15.9,16"
        stroke={color}
        strokeWidth="2"
        fill="#080d1a"
      />
      <circle cx="20" cy="18.4" r="2.2" fill={color} />
    </svg>
  );
}

/**
 * Crisp Valorant Defuse Kit / Pliers Icon for Defuses stat
 */
function DefuseKitIcon({
  className = "w-10 h-10",
  color = "#f5b82e",
}: {
  className?: string;
  color?: string;
}) {
  return (
    <svg
      viewBox="0 0 40 40"
      className={className}
      fill="none"
      style={{ filter: `drop-shadow(0 0 10px ${color}55)` }}
    >
      {/* Upper cutting jaws */}
      <path
        d="M15.5 7L20 16.5L24.5 7"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Central pivot bolt */}
      <circle
        cx="20"
        cy="19"
        r="3.4"
        fill="#080d1a"
        stroke={color}
        strokeWidth="2.4"
      />
      {/* Left & right angled handles */}
      <path
        d="M17.4 21.8L10.8 32.8"
        stroke={color}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M22.6 21.8L29.2 32.8"
        stroke={color}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      {/* Inner spark / cut mark */}
      <path
        d="M20 5.5V9.5"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.7"
      />
    </svg>
  );
}

/**
 * Center Team Objectives Box placed symmetrically between Players #2–#5
 * Shows Post Plants (Wins / Total Plants) and Defuses for both teams.
 */
function TeamObjectivesCenterBox({
  leftStats,
  rightStats,
  leftColor,
  rightColor,
  accentPrimary,
  isExiting,
}: {
  leftStats: TeamObjectiveStats;
  rightStats: TeamObjectiveStats;
  leftColor: string;
  rightColor: string;
  accentPrimary: string;
  isExiting: boolean;
}) {
  const leftLeadsPostPlant =
    leftStats.postPlantWins > rightStats.postPlantWins ||
    (leftStats.postPlantWins === rightStats.postPlantWins &&
      leftStats.postPlantTotal > rightStats.postPlantTotal);
  const rightLeadsPostPlant =
    rightStats.postPlantWins > leftStats.postPlantWins ||
    (rightStats.postPlantWins === leftStats.postPlantWins &&
      rightStats.postPlantTotal > leftStats.postPlantTotal);

  const leftLeadsDefuses = leftStats.defuses > rightStats.defuses;
  const rightLeadsDefuses = rightStats.defuses > leftStats.defuses;

  return (
    <div
      className={`relative h-full w-full overflow-hidden border border-white/14 bg-[#080d1a]/86 backdrop-blur-[6px] shadow-[0_14px_38px_rgba(0,0,0,0.55)] flex flex-col ${
        isExiting ? "animate-hud-exit-bottom" : "animate-after-box-in"
      }`}
      style={{
        animationDelay: isExiting ? "10ms" : "210ms",
        clipPath:
          "polygon(16px 0, calc(100% - 16px) 0, 100% 16px, 100% calc(100% - 16px), calc(100% - 16px) 100%, 16px 100%, 0 calc(100% - 16px), 0 16px)",
      }}
    >
      {/* Top Split Team Glow Bar */}
      <div
        className="h-[3px] w-full shrink-0"
        style={{
          background: `linear-gradient(90deg, ${leftColor} 0%, ${accentPrimary} 50%, ${rightColor} 100%)`,
        }}
      />

      {/* Subtle VCT-style Diagonal Golden Light Streak */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `
            linear-gradient(132deg, transparent 42%, ${accentPrimary}16 49.5%, ${accentPrimary}28 50.2%, transparent 52.5%),
            radial-gradient(circle at 0% 50%, ${leftColor}14 0%, transparent 45%),
            radial-gradient(circle at 100% 50%, ${rightColor}14 0%, transparent 45%)
          `,
        }}
      />

      {/* Subtle Outer Team Side Indicator Ticks */}
      <div
        className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[54%] rounded-r opacity-75 pointer-events-none"
        style={{ backgroundColor: leftColor }}
      />
      <div
        className="absolute right-0 top-1/2 -translate-y-1/2 w-[3px] h-[54%] rounded-l opacity-75 pointer-events-none"
        style={{ backgroundColor: rightColor }}
      />

      {/* Compact Top Label Strip */}
      <div className="relative z-10 py-2.5 px-4 border-b border-white/10 flex items-center justify-center gap-2.5 shrink-0">
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{ backgroundColor: leftColor }}
        />
        <span className="font-broadcast font-bold uppercase tracking-[0.26em] text-[11px] text-white/55">
          OBJECTIVES
        </span>
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{ backgroundColor: rightColor }}
        />
      </div>

      {/* Main Comparison Rows: POST PLANTS & DEFUSES */}
      <div className="relative z-10 flex-1 flex flex-col justify-evenly px-5 py-4">
        {/* ROW 1: POST PLANTS */}
        <div
          className={`grid grid-cols-[1fr_114px_1fr] items-center gap-2 ${
            isExiting ? "" : "animate-after-stat-in"
          }`}
          style={{ animationDelay: isExiting ? "0ms" : "760ms" }}
        >
          <div
            className="text-right font-numeral font-extrabold text-[34px] leading-none tabular-nums whitespace-nowrap"
            style={{
              color: leftLeadsPostPlant ? accentPrimary : "#FFFFFF",
              textShadow: leftLeadsPostPlant
                ? `0 0 22px ${accentPrimary}44`
                : "0 2px 10px rgba(0,0,0,0.7)",
            }}
          >
            {leftStats.postPlantWins}
            <span className="opacity-45 mx-0.5 text-[28px]">/</span>
            {leftStats.postPlantTotal}
          </div>

          <div className="flex flex-col items-center justify-center gap-2 text-center">
            <PostPlantSpikeIcon
              className="w-[42px] h-[42px]"
              color={accentPrimary}
            />
            <span className="font-broadcast font-bold uppercase tracking-[0.16em] text-[13px] leading-none text-white/90 whitespace-nowrap">
              POST PLANTS
            </span>
          </div>

          <div
            className="text-left font-numeral font-extrabold text-[34px] leading-none tabular-nums whitespace-nowrap"
            style={{
              color: rightLeadsPostPlant ? accentPrimary : "#FFFFFF",
              textShadow: rightLeadsPostPlant
                ? `0 0 22px ${accentPrimary}44`
                : "0 2px 10px rgba(0,0,0,0.7)",
            }}
          >
            {rightStats.postPlantWins}
            <span className="opacity-45 mx-0.5 text-[28px]">/</span>
            {rightStats.postPlantTotal}
          </div>
        </div>

        {/* Hairline Horizontal Divider */}
        <div className="h-[1px] w-full bg-gradient-to-r from-transparent via-white/16 to-transparent" />

        {/* ROW 2: DEFUSES */}
        <div
          className={`grid grid-cols-[1fr_114px_1fr] items-center gap-2 ${
            isExiting ? "" : "animate-after-stat-in"
          }`}
          style={{ animationDelay: isExiting ? "0ms" : "860ms" }}
        >
          <div
            className="text-right font-numeral font-extrabold text-[44px] leading-none tabular-nums whitespace-nowrap"
            style={{
              color: leftLeadsDefuses ? accentPrimary : "#FFFFFF",
              textShadow: leftLeadsDefuses
                ? `0 0 22px ${accentPrimary}44`
                : "0 2px 10px rgba(0,0,0,0.7)",
            }}
          >
            {leftStats.defuses}
          </div>

          <div className="flex flex-col items-center justify-center gap-2 text-center">
            <DefuseKitIcon
              className="w-[42px] h-[42px]"
              color={accentPrimary}
            />
            <span className="font-broadcast font-bold uppercase tracking-[0.18em] text-[13px] leading-none text-white/90 whitespace-nowrap">
              DEFUSES
            </span>
          </div>

          <div
            className="text-left font-numeral font-extrabold text-[44px] leading-none tabular-nums whitespace-nowrap"
            style={{
              color: rightLeadsDefuses ? accentPrimary : "#FFFFFF",
              textShadow: rightLeadsDefuses
                ? `0 0 22px ${accentPrimary}44`
                : "0 2px 10px rgba(0,0,0,0.7)",
            }}
          >
            {rightStats.defuses}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * High-Impact Cinematic MVP Hero Card (Clean "MVP" Badge, No Redundant Agent/Role Pill!)
 */
function MvpHeroCard({
  team,
  side,
  teamColor,
  accentPrimary,
  result,
  mvp,
  agentsById,
  isExiting,
}: {
  team: TeamState;
  side: "left" | "right";
  teamColor: string;
  accentPrimary: string;
  result: ResolvedMatchResult;
  mvp: PlayerSlot;
  agentsById: Map<string, ValorantAgent>;
  isExiting: boolean;
}) {
  const isRight = side === "right";
  const isWinner = result === "WIN";
  const mvpAgent = mvp.agentId ? agentsById.get(mvp.agentId) : undefined;

  return (
    <div
      className={`relative h-full w-full overflow-hidden border ${
        isExiting ? "" : "animate-after-box-in"
      }`}
      style={{
        animationDelay: isExiting ? "0ms" : "90ms",
        background: isWinner
          ? `linear-gradient(${isRight ? "220deg" : "140deg"}, ${accentPrimary}22 0%, #0d1326 42%, #070b15 100%)`
          : `linear-gradient(${isRight ? "220deg" : "140deg"}, ${teamColor}1c 0%, #0b1121 44%, #070b15 100%)`,
        borderColor: isWinner ? `${accentPrimary}99` : `${teamColor}55`,
        boxShadow: isWinner
          ? `0 14px 44px rgba(0,0,0,0.6), 0 0 34px ${accentPrimary}24`
          : "0 14px 44px rgba(0,0,0,0.55)",
        clipPath: isRight
          ? "polygon(0 0, calc(100% - 26px) 0, 100% 26px, 100% 100%, 0 100%)"
          : "polygon(26px 0, 100% 0, 100% 100%, 0 100%, 0 26px)",
      }}
    >
      {/* Top Glowing Team/Gold Bar */}
      <div
        className="h-[4px] w-full"
        style={{
          background: isWinner
            ? `linear-gradient(90deg, ${teamColor}, ${accentPrimary})`
            : teamColor,
        }}
      />

      {/* Giant Editorial Watermark Behind Character */}
      <div
        className={`absolute top-6 pointer-events-none select-none font-broadcast font-bold uppercase leading-none opacity-[0.06] whitespace-nowrap ${
          isRight ? "left-6" : "right-6"
        }`}
        style={{ fontSize: "126px", color: "#FFFFFF" }}
      >
        {mvpAgent?.displayName ?? "MVP"}
      </div>

      {/* Dynamic Diagonal Stage Beam */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isRight
            ? `radial-gradient(circle at 82% 46%, ${teamColor}48 0%, transparent 52%)`
            : `radial-gradient(circle at 18% 46%, ${teamColor}48 0%, transparent 52%)`,
        }}
      />

      {/* Stage 2: Vibrant Full-Color MVP Cutout with Rim Drop-Shadow */}
      {mvpAgent && (
        <div
          className={`absolute top-[-14px] bottom-[-6px] w-[356px] pointer-events-none z-10 overflow-hidden ${
            isRight ? "right-[4px]" : "left-[4px]"
          } ${
            isExiting
              ? ""
              : isRight
                ? "animate-after-agent-right"
                : "animate-after-agent-left"
          }`}
          style={{ animationDelay: isExiting ? "0ms" : "360ms" }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={mvpAgent.fullPortrait}
            alt={mvpAgent.displayName}
            className="w-full h-full object-cover"
            style={{
              objectPosition: "50% 6%",
              transform: isRight
                ? "scale(1.62) translateY(15%) scaleX(-1)"
                : "scale(1.62) translateY(15%)",
              filter: `drop-shadow(0 0 22px ${teamColor}80) saturate(1.12)`,
            }}
          />
        </div>
      )}

      {/* Content Block cleanly opposite the portrait */}
      <div
        className={`relative z-20 h-[calc(100%-4px)] flex flex-col justify-between py-5 px-7 ${
          isRight
            ? "pr-[334px] items-start text-left"
            : "pl-[334px] items-end text-right"
        }`}
      >
        {/* Stage 3: Clean "MVP" Ribbon ONLY (no redundant Agent/Role pill box!) */}
        <div
          className={`w-full flex items-center ${
            isRight ? "justify-start" : "justify-end"
          } ${isExiting ? "" : "animate-after-name-in"}`}
          style={{ animationDelay: isExiting ? "0ms" : "540ms" }}
        >
          <div
            className="px-4 py-1 font-broadcast font-bold uppercase tracking-[0.2em] text-[14px] text-[#080b14] flex items-center gap-1.5"
            style={{
              backgroundColor: accentPrimary,
              boxShadow: `0 0 18px ${accentPrimary}66`,
            }}
          >
            <span>★</span>
            <span>MVP</span>
          </div>
        </div>

        {/* Stage 3: Giant Player Name */}
        <div
          className={`w-full my-auto ${
            isExiting ? "" : "animate-after-name-in"
          }`}
          style={{ animationDelay: isExiting ? "0ms" : "600ms" }}
        >
          <div className="font-broadcast font-bold uppercase tracking-[0.18em] text-[12px] text-white/55 mb-1">
            {team.name} • TOP RATING
          </div>
          <div className="font-broadcast font-bold uppercase tracking-[0.02em] text-[50px] leading-none text-white truncate drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)]">
            {mvp.name || "MVP"}
          </div>
        </div>

        {/* Stage 4: 4 Glass Metric Callouts: K/D/A | ACS (Gold Glow) | FK | K/D */}
        <div className="w-full grid grid-cols-4 gap-2.5">
          <div
            className={`bg-[#070b15]/90 border border-white/10 py-2.5 px-1.5 text-center ${
              isExiting ? "" : "animate-after-stat-in"
            }`}
            style={{ animationDelay: isExiting ? "0ms" : "760ms" }}
          >
            <div className="font-broadcast font-bold uppercase tracking-[0.16em] text-[10px] text-white/50">
              K/D/A
            </div>
            <div className="font-numeral font-extrabold text-[24px] leading-tight text-white mt-0.5 tabular-nums whitespace-nowrap">
              {formatKDA(mvp.kills, mvp.deaths, mvp.assists)}
            </div>
          </div>

          <div
            className={`border py-2.5 px-2 text-center ${
              isExiting ? "" : "animate-after-stat-in"
            }`}
            style={{
              animationDelay: isExiting ? "0ms" : "820ms",
              backgroundColor: `${accentPrimary}1a`,
              borderColor: `${accentPrimary}80`,
              boxShadow: `inset 0 0 18px ${accentPrimary}18`,
            }}
          >
            <div
              className="font-broadcast font-bold uppercase tracking-[0.16em] text-[10px]"
              style={{ color: accentPrimary }}
            >
              ACS
            </div>
            <div
              className="font-numeral font-extrabold text-[28px] leading-tight mt-0.5"
              style={{ color: accentPrimary }}
            >
              {mvp.acs}
            </div>
          </div>

          <div
            className={`bg-[#070b15]/90 border border-white/10 py-2.5 px-2 text-center ${
              isExiting ? "" : "animate-after-stat-in"
            }`}
            style={{ animationDelay: isExiting ? "0ms" : "880ms" }}
          >
            <div className="font-broadcast font-bold uppercase tracking-[0.12em] text-[10px] text-white/50">
              FIRST KILLS
            </div>
            <div className="font-numeral font-extrabold text-[28px] leading-tight text-white mt-0.5">
              {mvp.firstKills}
            </div>
          </div>

          <div
            className={`bg-[#070b15]/90 border border-white/10 py-2.5 px-2 text-center ${
              isExiting ? "" : "animate-after-stat-in"
            }`}
            style={{ animationDelay: isExiting ? "0ms" : "940ms" }}
          >
            <div className="font-broadcast font-bold uppercase tracking-[0.14em] text-[10px] text-white/50">
              K/D
            </div>
            <div
              className="font-numeral font-extrabold text-[28px] leading-tight mt-0.5"
              style={{ color: teamColor }}
            >
              {formatKDRatio(mvp.kills, mvp.deaths)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Dynamic Roster Performance Stack (#2..#5) Flanking the Center Objectives Box
 */
function RosterCardsStack({
  side,
  teamColor,
  accentPrimary,
  others,
  agentsById,
  isExiting,
}: {
  side: "left" | "right";
  teamColor: string;
  accentPrimary: string;
  others: PlayerSlot[];
  agentsById: Map<string, ValorantAgent>;
  isExiting: boolean;
}) {
  const isRight = side === "right";
  if (others.length === 0) return <div className="h-full" />;

  return (
    <div
      className="h-full grid gap-[10px] min-h-0"
      style={{
        gridTemplateRows: `repeat(${others.length}, minmax(0, 1fr))`,
      }}
    >
      {others.map((player, idx) => {
        const agent = player.agentId
          ? agentsById.get(player.agentId)
          : undefined;

        return (
          <div
            key={`card-${side}-${player.id}-${idx}`}
            className={`relative flex items-center justify-between overflow-hidden border border-white/12 bg-[#0a101e]/82 backdrop-blur-[4px] shadow-[0_8px_24px_rgba(0,0,0,0.45)] ${
              isRight ? "flex-row-reverse pl-5" : "flex-row pr-5"
            } ${isExiting ? "" : "animate-after-box-in"}`}
            style={{
              animationDelay: isExiting ? "0ms" : `${140 + idx * 45}ms`,
              borderLeft: isRight ? undefined : `4px solid ${teamColor}`,
              borderRight: isRight ? `4px solid ${teamColor}` : undefined,
              clipPath: isRight
                ? "polygon(14px 0, 100% 0, 100% 100%, 0 100%, 0 14px)"
                : "polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%)",
            }}
          >
            {/* Stage 2: Slanted Vibrant Agent Portrait (Far Left for Blue, Far Right for Red!) */}
            <div
              className={`flex items-center gap-4 h-full min-w-0 ${
                isRight ? "flex-row-reverse text-right" : "flex-row text-left"
              }`}
            >
              <div
                className={`relative h-full w-[110px] shrink-0 overflow-hidden bg-[#121a2f] ${
                  isExiting
                    ? ""
                    : isRight
                      ? "animate-after-agent-right"
                      : "animate-after-agent-left"
                }`}
                style={{
                  animationDelay: isExiting ? "0ms" : `${420 + idx * 55}ms`,
                  clipPath: isRight
                    ? "polygon(0 0, 100% 0, 100% 100%, 16% 100%)"
                    : "polygon(0 0, 100% 0, 84% 100%, 0 100%)",
                }}
              >
                <div
                  className="absolute inset-0"
                  style={{
                    background: `radial-gradient(circle at ${
                      isRight ? "60%" : "40%"
                    } 35%, ${teamColor}40 0%, #0d1426 80%)`,
                  }}
                />
                {agent ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={agent.displayIcon}
                    alt={agent.displayName}
                    className={`relative z-10 w-full h-full object-cover ${
                      isRight ? "scale-x-[-1]" : ""
                    }`}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-white/30">
                    N/A
                  </div>
                )}
              </div>

              {/* Stage 3: Clean Player Identity */}
              <div
                className={`flex flex-col justify-center min-w-0 py-2 ${
                  isRight ? "items-end" : "items-start"
                } ${isExiting ? "" : "animate-after-name-in"}`}
                style={{
                  animationDelay: isExiting ? "0ms" : `${610 + idx * 50}ms`,
                }}
              >
                <div className="flex items-center gap-2 max-w-full">
                  <span className="font-broadcast font-bold uppercase tracking-[0.03em] text-[28px] leading-none text-white truncate">
                    {player.name || "PLAYER"}
                  </span>
                </div>
                <div
                  className={`flex items-center gap-1.5 mt-1.5 ${
                    isRight ? "flex-row-reverse" : "flex-row"
                  }`}
                >
                  {agent?.roleIcon && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={agent.roleIcon}
                      alt={agent.roleName}
                      className="w-4 h-4 object-contain opacity-85"
                    />
                  )}
                  <span
                    className="font-broadcast font-bold uppercase tracking-[0.14em] text-[13px]"
                    style={{ color: teamColor }}
                  >
                    {agent?.displayName ?? "UNPICKED"}
                  </span>
                </div>
              </div>
            </div>

            {/* Stage 4: Inner Center Metrics (K/D/A & ACS flanking Objectives Box!) */}
            <div
              className={`flex items-center gap-4 shrink-0 ${
                isRight ? "flex-row-reverse" : "flex-row"
              } ${isExiting ? "" : "animate-after-stat-in"}`}
              style={{
                animationDelay: isExiting ? "0ms" : `${790 + idx * 55}ms`,
              }}
            >
              <div
                className={`min-w-[114px] ${
                  isRight ? "text-left" : "text-right"
                }`}
              >
                <div className="font-broadcast font-bold uppercase tracking-[0.18em] text-[10px] text-white/45 leading-none">
                  K/D/A
                </div>
                <div className="font-numeral font-extrabold text-[26px] leading-tight text-white mt-0.5 tabular-nums whitespace-nowrap">
                  {formatKDA(player.kills, player.deaths, player.assists)}
                </div>
              </div>

              <div className="w-[1px] h-9 bg-white/10" />

              <div
                className={`min-w-[66px] ${
                  isRight ? "text-left" : "text-right"
                }`}
              >
                <div
                  className="font-broadcast font-bold uppercase tracking-[0.18em] text-[10px] leading-none"
                  style={{ color: accentPrimary }}
                >
                  ACS
                </div>
                <div
                  className="font-numeral font-extrabold text-[30px] leading-tight mt-0.5 tabular-nums"
                  style={{ color: accentPrimary }}
                >
                  {player.acs}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AfterMatchOverlay({
  state,
  agentsById,
  mapsById,
  isPreview = false,
}: AfterMatchOverlayProps) {
  const { theme, overlayVisibility } = state;
  const { shouldRender, isExiting, animKey } = useOverlayEntrance({
    visible: overlayVisibility?.afterMatch ?? true,
    serverSeq: overlayVisibility?.afterMatchSeq ?? 1,
    isPreview,
  });

  // Auto-DB mode seamlessly pulls the latest saved match snapshot from SQLite!
  const snapshot =
    state.afterMatchMode === "auto-db" && state.afterMatchSnapshot
      ? state.afterMatchSnapshot
      : null;

  const leftTeam = snapshot ? snapshot.leftTeam : state.leftTeam;
  const rightTeam = snapshot ? snapshot.rightTeam : state.rightTeam;
  const autoSort = snapshot
    ? snapshot.autoSortAfterMatch
    : state.autoSortAfterMatch;
  const activeMapId = snapshot
    ? snapshot.mapId
    : state.afterMatchMapId || state.mapId;
  const activeMap = mapsById.get(activeMapId);
  const eventTitle = snapshot?.eventTitle || state.inGame.eventTitle || "POST-MATCH REPORT";

  const leftResult = resolveTeamResult(leftTeam, rightTeam);
  const rightResult = resolveTeamResult(rightTeam, leftTeam);

  const leftRoster = resolveAfterMatchRoster(leftTeam, autoSort);
  const rightRoster = resolveAfterMatchRoster(rightTeam, autoSort);
  const activeRoundHistory = snapshot
    ? snapshot.roundHistory
    : state.inGame.roundHistory;
  const objectives = resolveMatchObjectives(
    leftTeam,
    rightTeam,
    activeRoundHistory
  );

  const isOneVsOne =
    leftRoster.totalActive === 1 && rightRoster.totalActive === 1;

  // Single Rotating Sponsor Slideshow (identical cadence & animation as In-Game HUD!)
  const sponsorSlides =
    state.inGame.sponsors && state.inGame.sponsors.length > 0
      ? state.inGame.sponsors
      : [
          {
            id: "fallback-event",
            label: eventTitle,
            sublabel: "",
            logoUrl: theme.tournamentLogoUrl,
            kind: "event" as const,
          },
        ];
  const rotateSec = Math.max(2, state.inGame.sponsorRotateSeconds || 5);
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

  return (
    <div
      key={animKey}
      className={`relative w-[1920px] h-[1080px] overflow-hidden bg-[#060912] text-white select-none ${
        isExiting ? "animate-hud-exit" : "animate-after-backdrop"
      }`}
    >
      {/* 1. Animated Full-Bleed Map Backdrop (Smooth 60fps Ken Burns Pan + Slow Zoom!) */}
      {activeMap && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={activeMap.splash}
          alt={activeMap.displayName}
          className="absolute inset-0 w-full h-full object-cover opacity-55 brightness-[0.84] saturate-[1.08] blur-[1.2px] animate-after-map-motion"
        />
      )}

      {/* 2. Breathing Dual Team Gradient + Atmospheric Vignette */}
      <div
        className="absolute inset-0 pointer-events-none animate-after-ambient"
        style={{
          background: `
            radial-gradient(ellipse at 12% 20%, ${theme.teamLeftBar}38 0%, transparent 48%),
            radial-gradient(ellipse at 88% 20%, ${theme.teamRightBar}38 0%, transparent 48%),
            radial-gradient(ellipse at 50% 0%, ${theme.accentPrimary}18 0%, transparent 46%),
            linear-gradient(180deg, rgba(6,10,18,0.48) 0%, rgba(6,10,18,0.68) 48%, rgba(5,8,15,0.86) 100%)
          `,
        }}
      />

      {/* Subtle Architectural Diagonal Light Beams */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.04]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(-45deg, #ffffff 0px, #ffffff 1px, transparent 1px, transparent 36px)",
        }}
      />

      {/* Main Broadcast Composition */}
      <div className="relative z-10 h-full w-full px-[44px] py-[24px] flex flex-col gap-[18px]">
        {/* ============================================================
            MONUMENTAL EDITORIAL SCORE HEADER (146px)
           ============================================================ */}
        <header
          className={`relative h-[146px] w-full shrink-0 flex items-center justify-between ${
            isExiting ? "animate-hud-exit-top" : "animate-hud-drop-top"
          }`}
        >
          {/* Left Team Monumental Block */}
          <div className="flex-1 flex items-center justify-between pr-10">
            <div className="flex items-center gap-6 min-w-0">
              <div
                className="relative flex items-center justify-center"
                style={{
                  filter: `drop-shadow(0 0 22px ${theme.teamLeftBar}66)`,
                }}
              >
                <TeamLogoDisplay
                  logoUrl={leftTeam.logoUrl}
                  teamName={leftTeam.name}
                  accentColor={theme.teamLeftBar}
                  sizeClass="w-[92px] h-[92px]"
                />
              </div>

              <div className="flex flex-col items-start min-w-0">
                <span className="font-broadcast font-bold uppercase tracking-[0.06em] text-[58px] leading-none text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.8)] whitespace-nowrap">
                  {deriveTeamTag(leftTeam.name || "TEAM A", leftTeam.shortTag)}
                </span>
                <div className="flex items-center gap-3 mt-2">
                  <span
                    className="px-3.5 py-0.5 font-broadcast font-bold uppercase tracking-[0.2em] text-[15px]"
                    style={
                      leftResult === "WIN"
                        ? {
                            backgroundColor: theme.accentPrimary,
                            color: "#070a14",
                            boxShadow: `0 0 20px ${theme.accentPrimary}80`,
                          }
                        : {
                            backgroundColor: "rgba(255,255,255,0.08)",
                            color: "rgba(255,255,255,0.65)",
                            border: "1px solid rgba(255,255,255,0.14)",
                          }
                    }
                  >
                    {leftResult === "WIN" ? "VICTORY" : leftResult}
                  </span>
                </div>
              </div>
            </div>

            <div
              key={`lscore-${leftTeam.matchScore}`}
              className="font-numeral font-extrabold text-[104px] leading-none tracking-tight animate-val-score-pop pl-4"
              style={{
                color: leftResult === "WIN" ? theme.accentPrimary : "#FFFFFF",
                textShadow:
                  leftResult === "WIN"
                    ? `0 0 36px ${theme.accentPrimary}77`
                    : "0 4px 18px rgba(0,0,0,0.7)",
              }}
            >
              {leftTeam.matchScore}
            </div>
          </div>

          {/* Center Championship Crest — Clean Event Title + Logo + Map Name ONLY! */}
          <div className="w-[330px] shrink-0 flex flex-col items-center justify-center text-center px-4">
            <span className="font-broadcast font-bold uppercase tracking-[0.28em] text-[13px] text-white/65 truncate max-w-full">
              {eventTitle}
            </span>

            <div className="flex items-center gap-3 my-1.5">
              <span
                className="h-[2px] w-9"
                style={{ backgroundColor: theme.teamLeftBar }}
              />
              {theme.tournamentLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={theme.tournamentLogoUrl}
                  alt="Tournament Logo"
                  className="h-10 max-w-[104px] object-contain"
                />
              ) : (
                <OriginalBroadcastEmblem
                  className="w-10 h-10"
                  color="#FFFFFF"
                  accent={theme.accentPrimary}
                />
              )}
              <span
                className="h-[2px] w-9"
                style={{ backgroundColor: theme.teamRightBar }}
              />
            </div>

            <div className="font-broadcast font-bold uppercase tracking-[0.24em] text-[24px] leading-tight text-white">
              {activeMap?.displayName ?? snapshot?.mapName ?? "MAP"}
            </div>
          </div>

          {/* Right Team Monumental Block (Mirrored) */}
          <div className="flex-1 flex items-center justify-between pl-10">
            <div
              key={`rscore-${rightTeam.matchScore}`}
              className="font-numeral font-extrabold text-[104px] leading-none tracking-tight animate-val-score-pop pr-4"
              style={{
                color: rightResult === "WIN" ? theme.accentPrimary : "#FFFFFF",
                textShadow:
                  rightResult === "WIN"
                    ? `0 0 36px ${theme.accentPrimary}77`
                    : "0 4px 18px rgba(0,0,0,0.7)",
              }}
            >
              {rightTeam.matchScore}
            </div>

            <div className="flex items-center gap-6 min-w-0">
              <div className="flex flex-col items-end text-right min-w-0">
                <span className="font-broadcast font-bold uppercase tracking-[0.06em] text-[58px] leading-none text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.8)] whitespace-nowrap">
                  {deriveTeamTag(rightTeam.name || "TEAM B", rightTeam.shortTag)}
                </span>
                <div className="flex items-center gap-3 mt-2">
                  <span
                    className="px-3.5 py-0.5 font-broadcast font-bold uppercase tracking-[0.2em] text-[15px]"
                    style={
                      rightResult === "WIN"
                        ? {
                            backgroundColor: theme.accentPrimary,
                            color: "#070a14",
                            boxShadow: `0 0 20px ${theme.accentPrimary}80`,
                          }
                        : {
                            backgroundColor: "rgba(255,255,255,0.08)",
                            color: "rgba(255,255,255,0.65)",
                            border: "1px solid rgba(255,255,255,0.14)",
                          }
                    }
                  >
                    {rightResult === "WIN" ? "VICTORY" : rightResult}
                  </span>
                </div>
              </div>

              <div
                className="relative flex items-center justify-center"
                style={{
                  filter: `drop-shadow(0 0 22px ${theme.teamRightBar}66)`,
                }}
              >
                <TeamLogoDisplay
                  logoUrl={rightTeam.logoUrl}
                  teamName={rightTeam.name}
                  accentColor={theme.teamRightBar}
                  sizeClass="w-[92px] h-[92px]"
                />
              </div>
            </div>
          </div>

          {/* Sleek Glowing Bottom Hairline Divider */}
          <div
            className="absolute bottom-0 inset-x-0 h-[2px]"
            style={{
              background: `linear-gradient(90deg, ${theme.teamLeftBar} 0%, ${theme.accentPrimary} 50%, ${theme.teamRightBar} 100%)`,
              boxShadow: `0 0 18px ${theme.accentPrimary}55`,
            }}
          />
        </header>

        {/* ============================================================
            MAIN ADAPTIVE STAGE: 1v1 DUEL FINALE vs 2v2–5v5 SHOWCASE
           ============================================================ */}
        {isOneVsOne ? (
          <div className="flex-1 min-h-0 flex">
            <DuelOneVsOneStage
              leftTeam={leftTeam}
              rightTeam={rightTeam}
              leftPlayer={leftRoster.mvp}
              rightPlayer={rightRoster.mvp}
              leftResult={leftResult}
              rightResult={rightResult}
              leftAgent={
                leftRoster.mvp.agentId
                  ? agentsById.get(leftRoster.mvp.agentId)
                  : undefined
              }
              rightAgent={
                rightRoster.mvp.agentId
                  ? agentsById.get(rightRoster.mvp.agentId)
                  : undefined
              }
              theme={theme}
              isExiting={isExiting}
            />
          </div>
        ) : (
          <section className="flex-1 flex flex-col gap-[16px] min-h-0">
            {/* TOP ROW: Symmetric Dual MVP Hero Showcase */}
            <div className="h-[304px] shrink-0 grid grid-cols-2 gap-[24px]">
              <div
                className={`h-full min-h-0 ${
                  isExiting ? "animate-hud-exit-left" : ""
                }`}
                style={{ animationDelay: isExiting ? "20ms" : "0ms" }}
              >
                <MvpHeroCard
                  team={leftTeam}
                  side="left"
                  teamColor={theme.teamLeftBar}
                  accentPrimary={theme.accentPrimary}
                  result={leftResult}
                  mvp={leftRoster.mvp}
                  agentsById={agentsById}
                  isExiting={isExiting}
                />
              </div>
              <div
                className={`h-full min-h-0 ${
                  isExiting ? "animate-hud-exit-right" : ""
                }`}
                style={{ animationDelay: isExiting ? "20ms" : "0ms" }}
              >
                <MvpHeroCard
                  team={rightTeam}
                  side="right"
                  teamColor={theme.teamRightBar}
                  accentPrimary={theme.accentPrimary}
                  result={rightResult}
                  mvp={rightRoster.mvp}
                  agentsById={agentsById}
                  isExiting={isExiting}
                />
              </div>
            </div>

            {/* BOTTOM ROW: Players #2–#5 Left | Center Post-Plants & Defuses Box | Players #2–#5 Right */}
            {(leftRoster.others.length > 0 || rightRoster.others.length > 0) && (
              <div className="flex-1 grid grid-cols-[1fr_336px_1fr] gap-[18px] min-h-0">
                <div
                  className={`h-full min-h-0 ${
                    isExiting ? "animate-hud-exit-left" : ""
                  }`}
                  style={{ animationDelay: isExiting ? "35ms" : "0ms" }}
                >
                  <RosterCardsStack
                    side="left"
                    teamColor={theme.teamLeftBar}
                    accentPrimary={theme.accentPrimary}
                    others={leftRoster.others}
                    agentsById={agentsById}
                    isExiting={isExiting}
                  />
                </div>

                <TeamObjectivesCenterBox
                  leftStats={objectives.left}
                  rightStats={objectives.right}
                  leftColor={theme.teamLeftBar}
                  rightColor={theme.teamRightBar}
                  accentPrimary={theme.accentPrimary}
                  isExiting={isExiting}
                />

                <div
                  className={`h-full min-h-0 ${
                    isExiting ? "animate-hud-exit-right" : ""
                  }`}
                  style={{ animationDelay: isExiting ? "35ms" : "0ms" }}
                >
                  <RosterCardsStack
                    side="right"
                    teamColor={theme.teamRightBar}
                    accentPrimary={theme.accentPrimary}
                    others={rightRoster.others}
                    agentsById={agentsById}
                    isExiting={isExiting}
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {/* ============================================================
            SINGLE LARGER ROTATING SPONSOR SLIDESHOW BOX (Like In-Game HUD!)
           ============================================================ */}
        <div
          className={`h-[76px] shrink-0 flex items-center justify-center ${
            isExiting ? "animate-hud-exit-bottom" : "animate-after-box-in"
          }`}
          style={{ animationDelay: isExiting ? "0ms" : "240ms" }}
        >
          <div
            className="w-[340px] h-full px-8 border border-white/15 bg-[#070b15]/84 backdrop-blur-md flex items-center justify-center overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
            style={{
              borderBottom: `3px solid ${theme.accentPrimary}`,
              clipPath:
                "polygon(16px 0, calc(100% - 16px) 0, 100% 100%, 0 100%)",
            }}
          >
            <div
              key={`am-sponsor-${activeSlide.id}-${slideIdx}`}
              className="w-full h-full flex items-center justify-center py-2 animate-sponsor-in"
            >
              {activeSlide.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activeSlide.logoUrl}
                  alt={activeSlide.label}
                  className="max-h-[54px] max-w-[270px] object-contain"
                />
              ) : activeSlide.kind === "event" && theme.tournamentLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={theme.tournamentLogoUrl}
                  alt={activeSlide.label}
                  className="max-h-[54px] max-w-[270px] object-contain"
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
    </div>
  );
}
