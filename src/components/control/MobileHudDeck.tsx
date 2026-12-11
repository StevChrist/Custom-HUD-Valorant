"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  Flame,
  LayoutDashboard,
  LogOut,
  Minus,
  Monitor,
  Plus,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
  X,
} from "lucide-react";
import type {
  BroadcastBannerType,
  InGameHudState,
  InGamePhase,
  OverlayState,
} from "@/types/overlay";
import { DEFAULT_OVERLAY_VISIBILITY, DEFAULT_THEME } from "@/lib/defaults";
import {
  buildExclusiveVisibility,
  getActiveOverlaySource,
  type OverlaySourceKey,
} from "@/lib/overlay-visibility";
import { deriveTeamTag } from "@/lib/stats";
import { applySyncedRoundWin } from "@/lib/round-sync";
import { useOverlayStream } from "@/hooks/useOverlayStream";
import { MapVetoOverlay } from "@/components/overlay/MapVetoOverlay";
import { AgentPickOverlay } from "@/components/overlay/AgentPickOverlay";
import { InGameOverlay } from "@/components/overlay/InGameOverlay";
import { AfterMatchOverlay } from "@/components/overlay/AfterMatchOverlay";
import { OverlayScaleWrapper } from "@/components/overlay/OverlayScaleWrapper";

type MasterSceneId =
  | "map-veto"
  | "agent-pick"
  | "in-game-buy"
  | "in-game-live"
  | "after-match";

const DECK_SCENES: {
  id: MasterSceneId;
  num: string;
  label: string;
  shortLabel: string;
  fullWidth?: boolean;
}[] = [
  { id: "map-veto", num: "01", label: "Map Veto", shortLabel: "Veto" },
  { id: "agent-pick", num: "02", label: "Agent Pick", shortLabel: "Pick" },
  { id: "in-game-buy", num: "03", label: "In-Game Buy", shortLabel: "Buy" },
  { id: "in-game-live", num: "04", label: "In-Game Live", shortLabel: "Live" },
  {
    id: "after-match",
    num: "05",
    label: "After Match",
    shortLabel: "After",
    fullWidth: true,
  },
];

export function MobileHudDeck() {
  const router = useRouter();
  const { state, agentsById, mapsById, weaponsById, connected, obsClients, error } =
    useOverlayStream();

  const [origin, setOrigin] = useState("http://localhost:3080");
  const [copiedMaster, setCopiedMaster] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  const activeBanner = state?.inGame.activeBanner ?? null;

  // Live 250ms tick only while a Timeout / ACE / Round Win banner is active
  useEffect(() => {
    if (!activeBanner) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, [activeBanner]);

  const activeSource = state
    ? getActiveOverlaySource(state.overlayVisibility)
    : null;
  const isInGameBuyOn =
    activeSource === "inGame" &&
    (state?.inGame.phase === "buy" || Boolean(state?.inGame.showTabOverview));
  const activeMasterScene: MasterSceneId | null =
    activeSource === "mapVeto"
      ? "map-veto"
      : activeSource === "agentPick"
        ? "agent-pick"
        : activeSource === "inGame"
          ? isInGameBuyOn
            ? "in-game-buy"
            : "in-game-live"
          : activeSource === "afterMatch"
            ? "after-match"
            : null;
  const isInGameLiveOn = activeMasterScene === "in-game-live";

  const commitState = useCallback(
    async (next: OverlayState) => {
      try {
        const res = await fetch("/api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(next),
        });
        if (res.status === 401) {
          router.replace("/login?next=/hud");
          return;
        }
        if (!res.ok) {
          const msg = `Mobile Deck save failed (HTTP ${res.status})`;
          setSaveError(msg);
          fetch("/api/logs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              category: "ERROR",
              action: "HUD Deck Save Failed",
              details: msg,
            }),
          }).catch(() => {});
          return;
        }
        setSaveError(null);
      } catch (err) {
        console.error("[MobileHudDeck] Failed to save state:", err);
        const msg = err instanceof Error ? err.message : "Network error";
        setSaveError(msg);
        fetch("/api/logs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: "ERROR",
            action: "HUD Deck Save Network Error",
            details: msg,
          }),
        }).catch(() => {});
      }
    },
    [router]
  );

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login?next=/hud");
      router.refresh();
    }
  };

  const handleSelectMasterScene = (
    sceneId: MasterSceneId,
    forceReplay = false
  ) => {
    if (!state) return;
    const vis = state.overlayVisibility ?? DEFAULT_OVERLAY_VISIBILITY;
    const isAlreadyActive = activeMasterScene === sceneId;
    const turnOn = forceReplay ? true : !isAlreadyActive;

    if (!turnOn) {
      commitState({
        ...state,
        inGame: {
          ...state.inGame,
          activeBanner: null,
        },
        overlayVisibility: buildExclusiveVisibility(vis, null, false),
      });
      return;
    }

    if (sceneId === "in-game-buy" || sceneId === "in-game-live") {
      const targetPhase: InGamePhase =
        sceneId === "in-game-buy" ? "buy" : "combat";
      const dur =
        targetPhase === "buy"
          ? (state.inGame.buyDurationSeconds ?? 30)
          : (state.inGame.combatDurationSeconds ?? 100);
      const switchingWithinInGame = activeSource === "inGame" && !forceReplay;

      commitState({
        ...state,
        inGame: {
          ...state.inGame,
          phase: targetPhase,
          showTabOverview: targetPhase === "buy",
          preSpikeSnapshot:
            targetPhase === "buy" ? null : state.inGame.preSpikeSnapshot,
          // Broadcast Banners are strictly restricted to In-Game Live
          activeBanner:
            targetPhase === "buy" ? null : state.inGame.activeBanner,
          roundTimer:
            state.inGame.phase !== targetPhase
              ? {
                  ...state.inGame.roundTimer,
                  durationSeconds: dur,
                  remainingSeconds: dur,
                  running: true,
                  startedAt: Date.now(),
                  displayFormat: "mmss",
                }
              : state.inGame.roundTimer,
        },
        overlayVisibility: switchingWithinInGame
          ? {
              ...vis,
              mapVeto: false,
              agentPick: false,
              inGame: true,
              afterMatch: false,
            }
          : buildExclusiveVisibility(vis, "inGame", true),
      });
      return;
    }

    const visKey: OverlaySourceKey =
      sceneId === "map-veto"
        ? "mapVeto"
        : sceneId === "agent-pick"
          ? "agentPick"
          : "afterMatch";

    commitState({
      ...state,
      inGame: {
        ...state.inGame,
        activeBanner: null,
      },
      overlayVisibility: buildExclusiveVisibility(vis, visKey, true),
    });
  };

  const handleHideAllOverlays = () => {
    if (!state) return;
    const vis = state.overlayVisibility ?? DEFAULT_OVERLAY_VISIBILITY;
    commitState({
      ...state,
      inGame: {
        ...state.inGame,
        activeBanner: null,
      },
      overlayVisibility: buildExclusiveVisibility(vis, null, false),
    });
  };

  const updateInGame = (fn: (curr: InGameHudState) => InGameHudState) => {
    if (!state) return;
    commitState({
      ...state,
      inGame: fn(state.inGame),
    });
  };

  const leftTeam = state?.leftTeam;
  const rightTeam = state?.rightTeam;
  const theme = state?.theme ?? DEFAULT_THEME;
  const leftTag = leftTeam
    ? deriveTeamTag(leftTeam.name, leftTeam.shortTag)
    : "TEAM A";
  const rightTag = rightTeam
    ? deriveTeamTag(rightTeam.name, rightTeam.shortTag)
    : "TEAM B";
  const leftTimeouts = state?.inGame.leftTimeoutsRemaining ?? 2;
  const rightTimeouts = state?.inGame.rightTimeoutsRemaining ?? 2;

  const liveBanner =
    isInGameLiveOn &&
    activeBanner &&
    (activeBanner.durationMs === null ||
      nowMs < activeBanner.triggeredAt + activeBanner.durationMs)
      ? activeBanner
      : null;

  const liveBannerRemainingSec =
    liveBanner && liveBanner.durationMs
      ? Math.max(
          0,
          Math.ceil(
            (liveBanner.triggeredAt + liveBanner.durationMs - nowMs) / 1000
          )
        )
      : null;

  const handleCallTimeout = (side: "left" | "right") => {
    if (!isInGameLiveOn) return;
    const isSameTimeoutActive =
      liveBanner?.type === "timeout" && liveBanner.team === side;
    if (isSameTimeoutActive) {
      updateInGame((curr) => ({ ...curr, activeBanner: null }));
      return;
    }
    const remField =
      side === "left" ? "leftTimeoutsRemaining" : "rightTimeoutsRemaining";
    const currentRem = side === "left" ? leftTimeouts : rightTimeouts;
    if (currentRem <= 0) return;

    const now = Date.now();
    setNowMs(now);
    updateInGame((curr) => ({
      ...curr,
      [remField]: Math.max(0, currentRem - 1),
      activeBanner: {
        type: "timeout",
        team: side,
        triggeredAt: now,
        durationMs: 60000,
      },
    }));
  };

  const handleAdjustTimeouts = (side: "left" | "right", delta: number) => {
    const remField =
      side === "left" ? "leftTimeoutsRemaining" : "rightTimeoutsRemaining";
    const currentRem = side === "left" ? leftTimeouts : rightTimeouts;
    const nextVal = Math.max(0, Math.min(2, currentRem + delta));
    if (nextVal === currentRem) return;
    updateInGame((curr) => ({ ...curr, [remField]: nextVal }));
  };

  const handleResetTimeouts = () => {
    updateInGame((curr) => ({
      ...curr,
      leftTimeoutsRemaining: 2,
      rightTimeoutsRemaining: 2,
      activeBanner:
        curr.activeBanner?.type === "timeout" ? null : curr.activeBanner,
    }));
  };

  const handleTriggerCelebration = (
    type: Extract<BroadcastBannerType, "ace" | "round-win">,
    side: "left" | "right"
  ) => {
    if (!isInGameLiveOn || !state || !leftTeam || !rightTeam) return;
    const now = Date.now();
    setNowMs(now);
    if (type === "round-win") {
      const result = applySyncedRoundWin(state, side, {
        showBanner: true,
        transitionToBuy: false,
        now,
      });
      if (result.state !== state) {
        commitState(result.state);
      }
      return;
    }

    const teamSide = side === "left" ? leftTeam.side : rightTeam.side;
    updateInGame((curr) => ({
      ...curr,
      activeBanner: {
        type: "ace",
        team: side,
        side: teamSide,
        triggeredAt: now,
        durationMs: 5500,
        roundNumber: Math.max(
          1,
          leftTeam.matchScore + rightTeam.matchScore || curr.roundNumber
        ),
      },
    }));
  };

  const handleDismissBanner = () => {
    updateInGame((curr) => ({ ...curr, activeBanner: null }));
  };

  const masterOverlayPath = "/overlay/live";
  const masterOverlayUrl = `${origin}${masterOverlayPath}`;

  const copyMasterUrl = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(masterOverlayUrl);
      setCopiedMaster(true);
      setTimeout(() => setCopiedMaster(false), 1800);
    }
  };

  const activeSceneMeta = DECK_SCENES.find((s) => s.id === activeMasterScene);
  const isVisionOnline =
    Boolean(state?.inGame.visionConnectedAt) &&
    nowMs - (state?.inGame.visionConnectedAt ?? 0) < 12000;
  const activeErrorMsg = error || saveError;
  const statusDotMode: "error" | "active" | "idle" =
    !connected || Boolean(activeErrorMsg)
      ? "error"
      : obsClients > 0 || isVisionOnline
        ? "active"
        : "idle";
  const statusDotTitle =
    statusDotMode === "error"
      ? `Error: ${activeErrorMsg || "Disconnected"}`
      : statusDotMode === "active"
        ? `Connected: VPS + ${[
            obsClients > 0 ? `OBS (${obsClients})` : null,
            isVisionOnline ? "Vision OCR" : null,
          ]
            .filter(Boolean)
            .join(" & ")}`
        : "Standby: Connected to VPS (OBS & OCR idle)";

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col overflow-x-hidden pb-[env(safe-area-inset-bottom)]">
      {/* ============================================================
          SLIM STICKY STREAM-DECK TOP BAR (PHONE & TABLET)
         ============================================================ */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-[#0c0c0f]/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-3 sm:px-5 h-13 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-broadcast font-bold text-sm sm:text-base uppercase tracking-[0.08em] text-white whitespace-nowrap">
              CUSTOM <span className="text-zinc-400">HUD</span>
            </span>

            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 transition-all ${
                statusDotMode === "error"
                  ? "bg-rose-500 animate-pulse shadow-[0_0_10px_rgba(244,63,94,0.9)]"
                  : statusDotMode === "active"
                    ? "bg-emerald-400 animate-pulse shadow-[0_0_10px_rgba(52,211,153,0.9)]"
                    : "bg-zinc-500"
              }`}
              title={statusDotTitle}
              aria-label={statusDotTitle}
              data-status-dot={statusDotMode}
            />
          </div>

          {/* Read-only live match score chip so operator always sees instant +1 score on phone & tablet */}
          {leftTeam && rightTeam && (
            <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg bg-[#111114] border border-zinc-800 text-[10px] sm:text-[11px] font-broadcast font-bold uppercase tracking-wider shrink-0">
              <span
                className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0"
                style={{ backgroundColor: theme.teamLeftBar }}
              />
              <span className="text-zinc-200 max-w-[44px] sm:max-w-none truncate">
                {leftTag}
              </span>
              <span className="font-mono text-white px-0.5 sm:px-1">
                {leftTeam.matchScore}–{rightTeam.matchScore}
              </span>
              <span className="text-zinc-200 max-w-[44px] sm:max-w-none truncate">
                {rightTag}
              </span>
              <span
                className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0"
                style={{ backgroundColor: theme.teamRightBar }}
              />
            </div>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              href="/"
              className="p-2 sm:px-2.5 sm:py-1.5 rounded-lg bg-[#111114] border border-zinc-800 hover:border-zinc-500 text-zinc-300 hover:text-white text-[11px] font-semibold flex items-center gap-1.5 transition-colors touch-manipulation"
              title="Open Full Laptop Control Panel"
            >
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Full Panel</span>
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="p-2 rounded-lg bg-[#111114] border border-zinc-800 hover:border-rose-500/60 text-zinc-400 hover:text-rose-300 transition-colors touch-manipulation"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* ============================================================
          MAIN DECK BODY:
          1. OBS MASTER HUD OUTPUT (Top)
          2. IN-GAME BROADCAST BANNERS (Middle / Right on Tablet Landscape)
          3. LIVE OBS MONITOR (Always at Bottom!)
         ============================================================ */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-5 py-3.5 sm:py-5 flex flex-col gap-4">
        {/* TOP BUTTON DECKS (1-col on Phone, 2-col on Tablet Landscape / Desktop) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {/* 1. OBS MASTER HUD OUTPUT — 5 EXCLUSIVE TACTILE SCENE PADS */}
          <section className="bg-[#111114] border border-zinc-800 rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-broadcast font-bold uppercase text-sm tracking-wider text-white">
                  OBS Master HUD Output
                </h2>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Tap any pad to switch ON AIR / OFF
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeMasterScene ? (
                  <button
                    type="button"
                    onClick={handleHideAllOverlays}
                    className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-700 hover:border-rose-500/70 text-[11px] font-broadcast font-bold uppercase tracking-wider text-zinc-300 hover:text-rose-300 flex items-center gap-1.5 transition-colors touch-manipulation active:scale-[0.97]"
                    title="Hide all HUD overlays on OBS (transparent)"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    Hide All
                  </button>
                ) : (
                  <span className="text-[10px] font-mono text-zinc-500 uppercase">
                    All Off
                  </span>
                )}
              </div>
            </div>

            {/* Tactile 2-column OBS Scene Pads (5th tile full-width) */}
            <div className="grid grid-cols-2 gap-2.5">
              {DECK_SCENES.map((scene) => {
                const isOn = activeMasterScene === scene.id;
                return (
                  <div
                    key={scene.id}
                    className={`flex items-stretch rounded-xl border overflow-hidden transition-all min-h-[64px] ${
                      scene.fullWidth ? "col-span-2" : ""
                    } ${
                      isOn
                        ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.25)]"
                        : "bg-[#16161b] border-zinc-800 hover:border-zinc-500 active:bg-[#1e1e26]"
                    }`}
                  >
                    {/* Full Pad Click Target (Name + Status) */}
                    <button
                      type="button"
                      onClick={() => handleSelectMasterScene(scene.id)}
                      className="flex-1 min-w-0 px-3 py-2.5 flex flex-col justify-center gap-1 text-left touch-manipulation select-none active:scale-[0.98] transition-transform"
                      title={
                        isOn
                          ? `Tap to turn ${scene.label} OFF`
                          : `Tap to switch OBS Live to ${scene.label}`
                      }
                    >
                      <span
                        className={`text-[13px] sm:text-sm font-broadcast font-bold uppercase tracking-wider leading-tight whitespace-nowrap ${
                          isOn ? "text-white" : "text-zinc-100"
                        }`}
                      >
                        {scene.label}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isOn
                              ? "bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.95)]"
                              : "bg-zinc-600"
                          }`}
                        />
                        <span
                          className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                            isOn ? "text-emerald-300" : "text-zinc-500"
                          }`}
                        >
                          {scene.num} • {isOn ? "ON AIR" : "OFF"}
                        </span>
                      </div>
                    </button>

                    {/* Dedicated Thumb-Sized Replay HUD Entrance Button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectMasterScene(scene.id, true);
                      }}
                      className={`w-11 sm:w-12 flex items-center justify-center border-l transition-colors shrink-0 touch-manipulation active:scale-[0.95] ${
                        isOn
                          ? "border-emerald-500/40 text-emerald-300 hover:text-white hover:bg-emerald-500/20"
                          : "border-zinc-800 text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                      }`}
                      title={`Replay ${scene.label} entrance animation`}
                      aria-label={`Replay ${scene.label} entrance animation`}
                    >
                      <Sparkles className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Compact Single Master Link Copy Strip */}
            <div className="flex items-center gap-1.5 p-1.5 pl-2.5 rounded-xl bg-[#09090b] border border-zinc-800/90">
              <code className="flex-1 min-w-0 font-mono text-[11px] text-zinc-300 truncate">
                {masterOverlayUrl}
              </code>
              <button
                type="button"
                onClick={copyMasterUrl}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0 transition-all touch-manipulation ${
                  copiedMaster
                    ? "bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500 text-emerald-300"
                    : "bg-white hover:bg-zinc-200 text-zinc-950"
                }`}
                title="Copy OBS Master Browser Source URL"
              >
                {copiedMaster ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
              <a
                href={masterOverlayPath}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
                title="Open Master OBS Output in new tab"
                aria-label="Open Master OBS Output in new tab"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </section>

          {/* 2. IN-GAME BROADCAST BANNERS (TIMEOUT • ACE • ROUND WIN) */}
          <section className="bg-[#111114] border border-zinc-800 rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-broadcast font-bold uppercase text-sm tracking-wider text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-zinc-400 shrink-0" />
                  In-Game Broadcast Banners
                </h2>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Timeout (60s) • ACE (5.5s) • Round Win (4.8s)
                </p>
              </div>

              <button
                type="button"
                onClick={handleResetTimeouts}
                className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-[11px] font-semibold text-zinc-300 hover:text-white flex items-center gap-1 shrink-0 transition-colors touch-manipulation active:scale-[0.97]"
                title="Reset both teams to 2/2 Tactical Timeouts"
              >
                <RotateCcw className="w-3 h-3" />
                Reset TO
              </button>
            </div>

            {!isInGameLiveOn && (
              <div className="px-3 py-2 rounded-xl bg-[#0c0c0f] border border-zinc-800 flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span>
                  Available on <strong className="text-zinc-200">In-Game Live</strong> only. Switch scene above to trigger banners.
                </span>
                <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-mono uppercase text-zinc-400 shrink-0">
                  Locked
                </span>
              </div>
            )}

            {/* Active On-Air Banner Dismiss Bar */}
            {liveBanner && (
              <div className="p-2.5 rounded-xl bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500/80 flex items-center justify-between gap-2 shadow-[0_0_16px_rgba(16,185,129,0.2)]">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                  <span className="font-broadcast font-bold uppercase text-xs tracking-wider text-white truncate">
                    ON AIR:{" "}
                    {liveBanner.type === "timeout"
                      ? "TACTICAL TIMEOUT"
                      : liveBanner.type === "ace"
                        ? "ACE BANNER"
                        : "ROUND WIN"}{" "}
                    • {liveBanner.team === "left" ? leftTag : rightTag}
                  </span>
                  {liveBannerRemainingSec !== null && (
                    <span className="font-mono text-xs font-bold text-emerald-300 shrink-0">
                      {liveBannerRemainingSec}s
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleDismissBanner}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/60 hover:bg-rose-500/30 text-rose-200 text-[11px] font-broadcast font-bold uppercase tracking-wider flex items-center gap-1 shrink-0 transition-colors touch-manipulation"
                >
                  <X className="w-3.5 h-3.5" />
                  Dismiss
                </button>
              </div>
            )}

            {/* A. Tactical Timeout (2x / Team) */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-0.5">
                <span className="flex items-center gap-1.5">
                  <Timer className="w-3.5 h-3.5 text-zinc-400" />
                  Tactical Timeout (2× / Team)
                </span>
                <span className="font-mono text-zinc-500">60S</span>
              </div>

              {(["left", "right"] as const).map((side) => {
                const tag = side === "left" ? leftTag : rightTag;
                const accent =
                  side === "left" ? theme.teamLeftBar : theme.teamRightBar;
                const rem = side === "left" ? leftTimeouts : rightTimeouts;
                const isLiveTo =
                  liveBanner?.type === "timeout" && liveBanner.team === side;

                return (
                  <div key={side} className="flex items-stretch gap-2">
                    <button
                      type="button"
                      onClick={() => handleCallTimeout(side)}
                      disabled={!isInGameLiveOn || (!isLiveTo && rem <= 0)}
                      className={`flex-1 min-w-0 min-h-[50px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 transition-all touch-manipulation select-none active:scale-[0.98] ${
                        isLiveTo
                          ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-white shadow-[0_0_16px_rgba(16,185,129,0.22)]"
                          : !isInGameLiveOn || rem <= 0
                            ? "bg-[#0c0c0f] border-zinc-800/70 text-zinc-600 cursor-not-allowed opacity-55"
                            : "bg-[#16161b] border-zinc-800 hover:border-zinc-500 text-zinc-100"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2 h-6 rounded-full shrink-0"
                          style={{ backgroundColor: accent }}
                        />
                        <div className="flex flex-col text-left min-w-0">
                          <span className="font-broadcast font-bold uppercase text-[13px] tracking-wider leading-tight truncate">
                            TIMEOUT • {tag}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {isLiveTo
                              ? `ACTIVE • ${liveBannerRemainingSec ?? 0}s (Tap to stop)`
                              : rem > 0
                                ? "Tap to call 60s timeout"
                                : "No timeouts remaining"}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {[0, 1].map((idx) => (
                          <span
                            key={idx}
                            className={`w-2.5 h-2.5 rounded-full transition-colors ${
                              idx < rem
                                ? "bg-white shadow-[0_0_6px_rgba(255,255,255,0.5)]"
                                : "bg-zinc-700"
                            }`}
                          />
                        ))}
                        <span className="font-mono text-xs font-semibold text-zinc-300 ml-0.5">
                          {rem}/2
                        </span>
                      </div>
                    </button>

                    {/* Thumb-sized - / + Timeout Remaining Adjusters */}
                    <div className="flex items-stretch rounded-xl border border-zinc-800 bg-[#16161b] overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => handleAdjustTimeouts(side, -1)}
                        disabled={rem <= 0}
                        className="w-10 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 transition-colors touch-manipulation"
                        aria-label={`Decrease ${tag} timeouts`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjustTimeouts(side, 1)}
                        disabled={rem >= 2}
                        className="w-10 flex items-center justify-center border-l border-zinc-800 text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-30 transition-colors touch-manipulation"
                        aria-label={`Increase ${tag} timeouts`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* B. ACE Overlay Banner (5.5s) */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-0.5">
                <span className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                  ACE Overlay Banner
                </span>
                <span className="font-mono text-zinc-500">5.5S</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {(["left", "right"] as const).map((side) => {
                  const tag = side === "left" ? leftTag : rightTag;
                  const teamSide =
                    side === "left"
                      ? (leftTeam?.side ?? "ATK")
                      : (rightTeam?.side ?? "DEF");
                  const accent =
                    side === "left" ? theme.teamLeftBar : theme.teamRightBar;
                  const isLiveAce =
                    liveBanner?.type === "ace" && liveBanner.team === side;

                  return (
                    <button
                      key={side}
                      type="button"
                      disabled={!isInGameLiveOn}
                      onClick={() => handleTriggerCelebration("ace", side)}
                      className={`min-h-[54px] px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 transition-all touch-manipulation select-none active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed ${
                        isLiveAce
                          ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-white shadow-[0_0_16px_rgba(16,185,129,0.22)]"
                          : "bg-[#16161b] border-zinc-800 hover:border-zinc-500 text-zinc-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-6 rounded-full shrink-0"
                          style={{ backgroundColor: accent }}
                        />
                        <div className="flex flex-col text-left min-w-0">
                          <span className="font-broadcast font-bold uppercase text-[13px] tracking-wider leading-tight truncate">
                            ACE • {tag}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {isLiveAce
                              ? `ON AIR ${liveBannerRemainingSec ?? 0}s`
                              : teamSide}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* C. Round Win Banner (+1 Score + Auto TAB OCR Win Type) */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-0.5">
                <span className="flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-zinc-300" />
                  Round Win (+1 Pt • Auto OCR)
                </span>
                <span className="font-mono text-zinc-500">4.8S</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {(["left", "right"] as const).map((side) => {
                  const tag = side === "left" ? leftTag : rightTag;
                  const teamSide =
                    side === "left"
                      ? (leftTeam?.side ?? "ATK")
                      : (rightTeam?.side ?? "DEF");
                  const accent =
                    side === "left" ? theme.teamLeftBar : theme.teamRightBar;
                  const isLiveWin =
                    liveBanner?.type === "round-win" &&
                    liveBanner.team === side;

                  return (
                    <button
                      key={side}
                      type="button"
                      disabled={!isInGameLiveOn}
                      onClick={() =>
                        handleTriggerCelebration("round-win", side)
                      }
                      className={`min-h-[54px] px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 transition-all touch-manipulation select-none active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed ${
                        isLiveWin
                          ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-white shadow-[0_0_16px_rgba(16,185,129,0.22)]"
                          : "bg-[#16161b] border-zinc-800 hover:border-zinc-500 text-zinc-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-6 rounded-full shrink-0"
                          style={{ backgroundColor: accent }}
                        />
                        <div className="flex flex-col text-left min-w-0">
                          <span className="font-broadcast font-bold uppercase text-[13px] tracking-wider leading-tight truncate">
                            WIN • {tag}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {isLiveWin
                              ? `ON AIR ${liveBannerRemainingSec ?? 0}s`
                              : teamSide}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* ============================================================
            3. LIVE OBS MONITOR (ALWAYS AT BOTTOM — STRICTLY MIRRORS ACTIVE MASTER SCENE)
           ============================================================ */}
        <section className="bg-[#111114] border border-zinc-800 rounded-2xl overflow-hidden shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
          <div className="px-3.5 sm:px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2 bg-[#141418]">
            <div className="flex items-center gap-2 min-w-0">
              <Monitor className="w-4 h-4 text-zinc-300 shrink-0" />
              <span className="font-broadcast font-bold uppercase text-xs sm:text-sm tracking-wider text-white whitespace-nowrap">
                Live OBS Monitor
              </span>
            </div>

            {activeSceneMeta ? (
              <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500/80 text-[10px] font-mono font-semibold text-emerald-300 uppercase flex items-center gap-1.5 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                ON AIR: {activeSceneMeta.label}
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-mono font-semibold text-zinc-400 uppercase flex items-center gap-1.5 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-600" />
                OBS OFF
              </span>
            )}
          </div>

          {state ? (
            <div className="relative">
              {activeMasterScene === "map-veto" ? (
                <div className="w-full aspect-video bg-[#09090b]">
                  <OverlayScaleWrapper width={1920} height={1080} align="center">
                    <MapVetoOverlay
                      state={{
                        ...state,
                        overlayVisibility: {
                          ...state.overlayVisibility,
                          mapVeto: true,
                        },
                      }}
                      mapsById={mapsById}
                      isPreview={true}
                    />
                  </OverlayScaleWrapper>
                </div>
              ) : activeMasterScene === "agent-pick" ? (
                <div className="w-full aspect-video bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:16px_16px]">
                  <OverlayScaleWrapper width={1920} height={1080} align="center">
                    <AgentPickOverlay
                      state={{
                        ...state,
                        overlayVisibility: {
                          ...state.overlayVisibility,
                          agentPick: true,
                        },
                      }}
                      agentsById={agentsById}
                      mapsById={mapsById}
                      cropBar={false}
                      isPreview={true}
                    />
                  </OverlayScaleWrapper>
                </div>
              ) : activeMasterScene === "in-game-buy" ||
                activeMasterScene === "in-game-live" ? (
                <div className="w-full aspect-video bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:16px_16px] relative">
                  <OverlayScaleWrapper width={1920} height={1080} align="center">
                    <InGameOverlay
                      state={{
                        ...state,
                        inGame: {
                          ...state.inGame,
                          phase:
                            activeMasterScene === "in-game-buy"
                              ? "buy"
                              : state.inGame.phase === "spike"
                                ? "spike"
                                : "combat",
                          showTabOverview: activeMasterScene === "in-game-buy",
                        },
                        overlayVisibility: {
                          ...state.overlayVisibility,
                          inGame: true,
                        },
                      }}
                      agentsById={agentsById}
                      mapsById={mapsById}
                      weaponsById={weaponsById}
                      isPreview={true}
                    />
                  </OverlayScaleWrapper>
                </div>
              ) : activeMasterScene === "after-match" ? (
                <div className="w-full aspect-video bg-[#09090b]">
                  <OverlayScaleWrapper width={1920} height={1080} align="center">
                    <AfterMatchOverlay
                      state={{
                        ...state,
                        overlayVisibility: {
                          ...state.overlayVisibility,
                          afterMatch: true,
                        },
                      }}
                      agentsById={agentsById}
                      mapsById={mapsById}
                      isPreview={true}
                    />
                  </OverlayScaleWrapper>
                </div>
              ) : (
                <div className="w-full aspect-video bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:16px_16px] flex flex-col items-center justify-center gap-1.5 text-center p-4">
                  <EyeOff className="w-5 h-5 text-zinc-500" />
                  <span className="font-broadcast font-bold uppercase tracking-[0.16em] text-xs text-zinc-300">
                    OBS Output is OFF (Transparent)
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    Tap any scene pad in OBS Master HUD Output above
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="aspect-video flex items-center justify-center text-xs text-zinc-500">
              Connecting to live OBS stream...
            </div>
          )}

          <div className="px-3.5 sm:px-4 py-2 border-t border-zinc-800 bg-[#0c0c0f] flex items-center justify-between text-[11px] text-zinc-400">
            <span>OBS Master Canvas Preview</span>
            <span className="font-mono text-zinc-200">1920 × 1080</span>
          </div>
        </section>
      </main>
    </div>
  );
}
