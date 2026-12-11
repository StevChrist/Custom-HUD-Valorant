"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeftRight,
  Bomb,
  BookOpen,
  Check,
  Copy,
  Crosshair,
  EyeOff,
  ExternalLink,
  KeyRound,
  LogOut,
  Map as MapIcon,
  Minus,
  Monitor,
  Plus,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import type {
  BestOfFormat,
  InGamePhase,
  OverlayState,
  TeamState,
} from "@/types/overlay";
import { getActivePlayers, getSeriesTargetWins } from "@/lib/stats";
import { getLiveRemainingSeconds } from "@/lib/timer";
import {
  canIncrementTeamScore,
  getMatchScoreStatus,
  shouldSwapSidesForScoreChange,
} from "@/lib/valorant-rules";
import { resizeMapVetoForBestOf, syncMapVetoToState } from "@/lib/map-veto";
import {
  buildExclusiveVisibility,
  getActiveOverlaySource,
  type OverlaySourceKey,
} from "@/lib/overlay-visibility";
import { DEFAULT_OVERLAY_VISIBILITY } from "@/lib/defaults";
import { useOverlayStream } from "@/hooks/useOverlayStream";
import { MapVetoOverlay } from "@/components/overlay/MapVetoOverlay";
import { AgentPickOverlay } from "@/components/overlay/AgentPickOverlay";
import { InGameOverlay } from "@/components/overlay/InGameOverlay";
import { AfterMatchOverlay } from "@/components/overlay/AfterMatchOverlay";
import { OverlayScaleWrapper } from "@/components/overlay/OverlayScaleWrapper";
import { TeamLogoDisplay } from "@/components/overlay/BroadcastLogos";
import { SetupEditor } from "./SetupEditor";
import { MapVetoEditor } from "./MapVetoEditor";
import { AgentPickEditor } from "./AgentPickEditor";
import { InGameEditor } from "./InGameEditor";
import { AfterMatchEditor } from "./AfterMatchEditor";
import { SettingsEditor, type SettingsModalId } from "./SettingsEditor";

type TabId =
  | "setup"
  | "map-veto"
  | "agent-pick"
  | "in-game"
  | "after-match"
  | "settings";

type MasterSceneId =
  | "map-veto"
  | "agent-pick"
  | "in-game-buy"
  | "in-game-live"
  | "after-match";

const NAV_TABS = [
  { id: "setup" as const, num: "1", label: "Setup", icon: Users },
  { id: "map-veto" as const, num: "2", label: "Map Veto", icon: MapIcon },
  { id: "agent-pick" as const, num: "3", label: "Draft Pick", icon: Shield },
  { id: "in-game" as const, num: "4", label: "In-Game Live", icon: Crosshair },
  { id: "after-match" as const, num: "5", label: "After Match", icon: Trophy },
  { id: "settings" as const, num: "6", label: "Settings", icon: Settings },
] as const;

const MASTER_SCENES: {
  id: MasterSceneId;
  visKey: OverlaySourceKey;
  tabTarget: TabId;
  num: string;
  label: string;
  shortLabel: string;
  fullWidth?: boolean;
}[] = [
  {
    id: "map-veto",
    visKey: "mapVeto",
    tabTarget: "map-veto",
    num: "1",
    label: "Map Veto",
    shortLabel: "Veto",
  },
  {
    id: "agent-pick",
    visKey: "agentPick",
    tabTarget: "agent-pick",
    num: "2",
    label: "Agent Pick",
    shortLabel: "Pick",
  },
  {
    id: "in-game-buy",
    visKey: "inGame",
    tabTarget: "in-game",
    num: "3",
    label: "In-Game Buy",
    shortLabel: "Buy",
  },
  {
    id: "in-game-live",
    visKey: "inGame",
    tabTarget: "in-game",
    num: "4",
    label: "In-Game Live",
    shortLabel: "Live",
  },
  {
    id: "after-match",
    visKey: "afterMatch",
    tabTarget: "after-match",
    num: "5",
    label: "After Match",
    shortLabel: "After",
    fullWidth: true,
  },
];

export function ControlPanel() {
  const router = useRouter();
  const {
    state,
    catalog,
    agentsById,
    mapsById,
    weaponsById,
    connected,
    obsClients,
    error,
    refreshCatalog,
  } = useOverlayStream();

  const [activeTab, setActiveTab] = useState<TabId>("setup");
  const [requestedSettingsModal, setRequestedSettingsModal] = useState<{
    modal: SettingsModalId;
    seq: number;
  } | null>(null);
  const [afterMatchDraft, setAfterMatchDraft] = useState<OverlayState | null>(
    null
  );
  const [origin, setOrigin] = useState("http://localhost:3080");
  const [copiedMaster, setCopiedMaster] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [username, setUsername] = useState<string>("admin");
  const [loggingOut, setLoggingOut] = useState(false);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { username?: string } | null) => {
        if (data?.username) setUsername(data.username);
      })
      .catch(() => {
        // Handled by proxy auth gate
      });
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 2500);
    return () => clearInterval(t);
  }, []);

  // Fast tournament keyboard shortcuts: press 1-6 (when not typing in an input)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "1") setActiveTab("setup");
      else if (e.key === "2") setActiveTab("map-veto");
      else if (e.key === "3") setActiveTab("agent-pick");
      else if (e.key === "4") setActiveTab("in-game");
      else if (e.key === "5") setActiveTab("after-match");
      else if (e.key === "6") setActiveTab("settings");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openSettingsModal = useCallback((modal: SettingsModalId) => {
    setActiveTab("settings");
    setRequestedSettingsModal({ modal, seq: Date.now() });
  }, []);

  const commitState = useCallback(
    async (next: OverlayState) => {
      try {
        const res = await fetch("/api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(next),
        });
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          const msg = `Save failed (HTTP ${res.status})`;
          setSaveError(msg);
          fetch("/api/logs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              category: "ERROR",
              action: "Control Panel Save Failed",
              details: msg,
            }),
          }).catch(() => {});
          return;
        }
        setSaveError(null);
      } catch (err) {
        console.error("[ControlPanel] Failed to push overlay state:", err);
        const msg = err instanceof Error ? err.message : "Network error saving state";
        setSaveError(msg);
        fetch("/api/logs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category: "ERROR",
            action: "Control Panel Save Network Error",
            details: msg,
          }),
        }).catch(() => {});
      }
    },
    [router]
  );

  const handleResetDemo = useCallback(async () => {
    await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset-demo" }),
    });
  }, []);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const masterOverlayPath = "/overlay/live";
  const masterOverlayUrl = `${origin}${masterOverlayPath}`;

  const copyMasterUrl = async () => {
    try {
      await navigator.clipboard.writeText(masterOverlayUrl);
      setCopiedMaster(true);
      setTimeout(() => setCopiedMaster(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  // Top Bar Score Override (true VCT rules: first to 13, Win by 2 in Overtime + auto Halftime/OT side swap!)
  const handleBumpScore = (teamKey: "leftTeam" | "rightTeam", delta: number) => {
    if (!state) return;
    const side: "left" | "right" = teamKey === "leftTeam" ? "left" : "right";
    if (
      delta > 0 &&
      !canIncrementTeamScore(
        side,
        state.leftTeam.matchScore,
        state.rightTeam.matchScore
      )
    ) {
      return;
    }

    const team = state[teamKey];
    const nextScore = Math.max(0, team.matchScore + delta);
    if (nextScore === team.matchScore) return;

    const nextLeft =
      teamKey === "leftTeam" ? nextScore : state.leftTeam.matchScore;
    const nextRight =
      teamKey === "rightTeam" ? nextScore : state.rightTeam.matchScore;
    const swapSides = shouldSwapSidesForScoreChange(
      state.leftTeam.matchScore,
      state.rightTeam.matchScore,
      nextLeft,
      nextRight
    );

    let nextHistory = [...state.inGame.roundHistory].sort(
      (a, b) => a.roundNumber - b.roundNumber
    );

    if (delta > 0) {
      const prevTotal = state.leftTeam.matchScore + state.rightTeam.matchScore;
      if (nextHistory.length > prevTotal) {
        const trimmed: typeof nextHistory = [];
        let lKeep = state.leftTeam.matchScore;
        let rKeep = state.rightTeam.matchScore;
        for (const item of nextHistory) {
          if (item.winner === "left" && lKeep > 0) {
            trimmed.push(item);
            lKeep -= 1;
          } else if (item.winner === "right" && rKeep > 0) {
            trimmed.push(item);
            rKeep -= 1;
          }
        }
        nextHistory = trimmed.map((item, idx) => ({
          ...item,
          roundNumber: idx + 1,
        }));
      }

      const curLeftWins = nextHistory.filter((h) => h.winner === "left").length;
      const curRightWins = nextHistory.filter(
        (h) => h.winner === "right"
      ).length;
      const missingLeft = Math.max(
        0,
        (teamKey === "leftTeam" ? nextLeft - 1 : nextLeft) - curLeftWins
      );
      const missingRight = Math.max(
        0,
        (teamKey === "rightTeam" ? nextRight - 1 : nextRight) - curRightWins
      );
      let nextRoundIdx =
        nextHistory.reduce((mx, h) => Math.max(mx, h.roundNumber), 0) + 1;

      for (let i = 0; i < missingLeft; i += 1) {
        nextHistory.push({
          roundNumber: nextRoundIdx++,
          winner: "left",
          winType: "elim",
          pendingOcrWinType: true,
        });
      }
      for (let i = 0; i < missingRight; i += 1) {
        nextHistory.push({
          roundNumber: nextRoundIdx++,
          winner: "right",
          winType: "elim",
          pendingOcrWinType: true,
        });
      }
      nextHistory.push({
        roundNumber: nextRoundIdx,
        winner: side,
        winType: "elim",
        pendingOcrWinType: true,
      });
    } else {
      let removeIdx = -1;
      for (let i = nextHistory.length - 1; i >= 0; i -= 1) {
        if (nextHistory[i].winner === side) {
          removeIdx = i;
          break;
        }
      }
      if (removeIdx !== -1) {
        nextHistory = nextHistory
          .filter((_, idx) => idx !== removeIdx)
          .map((item, idx) => ({ ...item, roundNumber: idx + 1 }));
      }
    }

    commitState({
      ...state,
      leftTeam: {
        ...state.leftTeam,
        side: swapSides
          ? state.leftTeam.side === "ATK"
            ? "DEF"
            : "ATK"
          : state.leftTeam.side,
        matchScore: nextLeft,
      },
      rightTeam: {
        ...state.rightTeam,
        side: swapSides
          ? state.rightTeam.side === "ATK"
            ? "DEF"
            : "ATK"
          : state.rightTeam.side,
        matchScore: nextRight,
      },
      inGame: {
        ...state.inGame,
        roundNumber: Math.max(1, nextLeft + nextRight + 1),
        roundHistory: nextHistory,
        ...(delta > 0
          ? {
              lastManualWinAt: Date.now(),
              lastManualWinTotal: nextLeft + nextRight,
            }
          : {}),
      },
    });
  };

  const handleSwapSides = () => {
    if (!state) return;
    commitState({
      ...state,
      leftTeam: {
        ...state.leftTeam,
        side: state.leftTeam.side === "ATK" ? "DEF" : "ATK",
      },
      rightTeam: {
        ...state.rightTeam,
        side: state.rightTeam.side === "ATK" ? "DEF" : "ATK",
      },
    });
  };

  const handleBestOfChange = (bo: BestOfFormat) => {
    if (!state) return;
    const maxWins = getSeriesTargetWins(bo);
    const resizedVeto = resizeMapVetoForBestOf(state.mapVeto, bo);
    const withBo: OverlayState = {
      ...state,
      bestOf: bo,
      leftTeam: {
        ...state.leftTeam,
        seriesScore: Math.min(state.leftTeam.seriesScore, maxWins),
      },
      rightTeam: {
        ...state.rightTeam,
        seriesScore: Math.min(state.rightTeam.seriesScore, maxWins),
      },
    };
    const synced = syncMapVetoToState(
      withBo,
      resizedVeto,
      catalog?.maps ?? [],
      { applySides: false }
    );
    commitState(synced);
  };

  const handleQuickTeamSize = (size: number) => {
    if (!state) return;
    const apply = (t: TeamState): TeamState => ({
      ...t,
      players: t.players.map((p, i) => ({ ...p, active: i < size })),
    });
    commitState({
      ...state,
      leftTeam: apply(state.leftTeam),
      rightTeam: apply(state.rightTeam),
    });
  };

  /**
   * 2-Click Spike Toggle (Manual Fallback When OCR Misses):
   * - 1st click: snapshots current live phase & exact remaining clock, starts Spike countdown (default 45s).
   * - 2nd click (accidental press): cancels Spike and restores exact previous phase & clock!
   */
  const handleToggleSpike = () => {
    if (!state) return;
    const now = Date.now();
    const { inGame } = state;
    const combatDur = inGame.combatDurationSeconds ?? 100;
    const spikeDur = inGame.spikeDurationSeconds ?? 45;

    if (inGame.phase === "spike") {
      const snap = inGame.preSpikeSnapshot;
      const restorePhase: InGamePhase =
        snap?.phase && snap.phase !== "spike" ? snap.phase : "combat";
      const restoreDur = snap?.durationSeconds ?? combatDur;
      const restoreRem = snap?.remainingSeconds ?? combatDur;
      const restoreRunning = snap?.running ?? true;
      const restoreFmt = snap?.displayFormat ?? "mmss";

      commitState({
        ...state,
        inGame: {
          ...inGame,
          phase: restorePhase,
          showTabOverview: restorePhase === "buy",
          preSpikeSnapshot: null,
          roundTimer: {
            ...inGame.roundTimer,
            durationSeconds: restoreDur,
            remainingSeconds: restoreRem,
            running: restoreRunning,
            startedAt: restoreRunning ? now : null,
            displayFormat: restoreFmt,
          },
        },
      });
      return;
    }

    const liveRemaining = Math.max(
      0,
      Math.round(getLiveRemainingSeconds(inGame.roundTimer, now))
    );
    commitState({
      ...state,
      inGame: {
        ...inGame,
        phase: "spike",
        showTabOverview: false,
        preSpikeSnapshot: {
          phase: inGame.phase,
          durationSeconds: inGame.roundTimer.durationSeconds,
          remainingSeconds: liveRemaining,
          running: inGame.roundTimer.running,
          displayFormat: inGame.roundTimer.displayFormat,
        },
        roundTimer: {
          ...inGame.roundTimer,
          durationSeconds: spikeDur,
          remainingSeconds: spikeDur,
          running: true,
          startedAt: now,
          displayFormat: "seconds",
        },
      },
    });
  };

  const activeSource = getActiveOverlaySource(state?.overlayVisibility);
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

  /**
   * OBS-Style Full-Tile Exclusive Scene Switcher (5 Scenes: Veto, Pick, Buy, Live, After):
   * - Clicking an OFF scene turns it ON AIR (and automatically turns all others OFF).
   * - Switching directly between In-Game Buy <-> In-Game Live keeps the Top Bar solid and
   *   triggers the smooth Buy <-> Live directional exit/entrance transition!
   * - Clicking the currently ON AIR scene turns OBS output OFF (transparent canvas).
   * - Clicking Replay FX (forceReplay=true) forces that scene ON AIR and replays its full intro!
   */
  const handleSelectMasterScene = (
    sceneId: MasterSceneId,
    forceReplay = false
  ) => {
    if (!state) return;
    const vis = state.overlayVisibility ?? DEFAULT_OVERLAY_VISIBILITY;
    const isAlreadyActive = activeMasterScene === sceneId;
    const turnOn = forceReplay ? true : !isAlreadyActive;

    const sceneMeta = MASTER_SCENES.find((s) => s.id === sceneId);
    if (turnOn && sceneMeta) {
      setActiveTab(sceneMeta.tabTarget);
    }

    // Turning the active scene OFF -> hide all OBS overlays & clear any active In-Game Live banner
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

    // Switching In-Game Buy or In-Game Live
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
          preSpikeSnapshot: targetPhase === "buy" ? null : state.inGame.preSpikeSnapshot,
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
        // Keep inGameSeq stable when smoothly swapping Buy <-> Live so Top Bar doesn't re-drop;
        // bump inGameSeq when switching from another scene OR clicking Replay FX!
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

  const activeSceneMeta = MASTER_SCENES.find((s) => s.id === activeMasterScene);

  const previewState =
    activeMasterScene === "after-match" && afterMatchDraft
      ? afterMatchDraft
      : state;

  const currentTeamSize = state
    ? Math.max(
        getActivePlayers(state.leftTeam).length,
        getActivePlayers(state.rightTeam).length
      )
    : 5;

  const isVisionOnline =
    Boolean(state?.inGame.visionConnectedAt) &&
    nowTs - (state?.inGame.visionConnectedAt ?? 0) < 12000;

  // 3-State Minimalist Status Dot:
  // - Red: disconnected from VPS or error occurred (logged in Settings -> Activity Log)
  // - Green: connected to VPS AND actively connected to OBS Browser Source or Vision OCR
  // - Gray: connected to VPS, standby / idle (OBS & OCR not connected yet)
  const activeErrorMsg = error || saveError;
  const statusDotMode: "error" | "active" | "idle" =
    !connected || Boolean(activeErrorMsg)
      ? "error"
      : obsClients > 0 || isVisionOnline
        ? "active"
        : "idle";
  const statusDotTitle =
    statusDotMode === "error"
      ? `Error: ${activeErrorMsg || "Disconnected from server"} — Click to open Activity Log`
      : statusDotMode === "active"
        ? `Connected: VPS + ${[
            obsClients > 0 ? `OBS (${obsClients})` : null,
            isVisionOnline ? "Vision OCR" : null,
          ]
            .filter(Boolean)
            .join(" & ")}`
        : "Standby: Connected to VPS (OBS & OCR idle)";

  const canIncLeft = state
    ? canIncrementTeamScore(
        "left",
        state.leftTeam.matchScore,
        state.rightTeam.matchScore
      )
    : false;
  const canIncRight = state
    ? canIncrementTeamScore(
        "right",
        state.leftTeam.matchScore,
        state.rightTeam.matchScore
      )
    : false;
  const scoreStatus = state
    ? getMatchScoreStatus(
        state.leftTeam.matchScore,
        state.rightTeam.matchScore
      )
    : null;

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col overflow-x-hidden">
      {/* ============================================================
          1. MINIMALIST STICKY STUDIO HEADER (6-PAGE NAVIGATION)
         ============================================================ */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-[#0c0c0f]/95 backdrop-blur-md">
        <div className="max-w-[1680px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <h1 className="font-broadcast font-bold text-sm sm:text-lg uppercase tracking-[0.08em] text-white leading-none whitespace-nowrap">
              CUSTOM <span className="text-zinc-400">HUD</span>
            </h1>

            <button
              type="button"
              onClick={() => openSettingsModal("activity")}
              className="p-1.5 rounded-full hover:bg-white/[0.06] transition-colors flex items-center justify-center shrink-0"
              title={statusDotTitle}
              aria-label={statusDotTitle}
              data-status-dot={statusDotMode}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full transition-all ${
                  statusDotMode === "error"
                    ? "bg-rose-500 animate-pulse shadow-[0_0_10px_rgba(244,63,94,0.9)]"
                    : statusDotMode === "active"
                      ? "bg-emerald-400 animate-pulse shadow-[0_0_10px_rgba(52,211,153,0.9)]"
                      : "bg-zinc-500"
                }`}
              />
            </button>
          </div>

          {/* Desktop 6-Page Workflow Tabs (Unified Pure White Active Pill — Zero Rainbow!) */}
          <nav
            aria-label="Tournament Navigation"
            className="hidden xl:flex items-center gap-0.5 bg-[#111114] border border-zinc-800 rounded-xl p-1"
          >
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] 2xl:text-xs font-broadcast font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    isActive
                      ? "bg-white text-zinc-950 shadow-sm"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
                  }`}
                  title={`Shortcut: press ${tab.num}`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>
                    {tab.num}. {tab.label}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Right Utilities */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              href="/hud"
              className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#141418] border border-zinc-800 hover:border-zinc-500 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors"
              title="Open Mobile & Tablet HUD Stream Deck (/hud)"
            >
              <Smartphone className="w-3.5 h-3.5 text-zinc-300" />
              <span className="hidden sm:inline">HUD Deck</span>
            </Link>

            <a
              href="https://github.com/StevChrist/Custom-HUD-Valorant"
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 rounded-lg bg-[#141418] border border-zinc-800 hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center justify-center transition-colors"
              title="Open GitHub Repository"
              aria-label="Open GitHub Repository"
            >
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                className="w-4 h-4"
                aria-hidden="true"
              >
                <path d="M12 0.297C5.37 0.297 0 5.67 0 12.297c0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
              </svg>
            </a>

            <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-zinc-400 px-1.5">
              <KeyRound className="w-3.5 h-3.5 text-zinc-400" />
              <span className="font-mono uppercase">{username}</span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#161214] border border-rose-500/35 hover:border-rose-400 text-xs font-semibold text-rose-300 hover:text-white flex items-center gap-1.5 transition-colors"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile & Tablet Responsive 6-Tab Bar */}
      <div className="xl:hidden border-b border-zinc-800/80 bg-[#0c0c0f] px-3 py-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-max">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={`mob-${tab.id}`}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-broadcast font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all ${
                  isActive
                    ? "bg-white text-zinc-950"
                    : "bg-[#141418] text-zinc-400 border border-zinc-800 hover:text-white"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>
                  {tab.num}. {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ============================================================
          2. PERSISTENT QUICK MATCH BAR (SINGLE SOURCE OF TRUTH)
         ============================================================ */}
      {state && (
        <section
          aria-label="Quick Match Controls"
          className="border-b border-zinc-800/80 bg-[#0d0d11]"
        >
          <div className="max-w-[1680px] mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-center xl:grid xl:grid-cols-[1fr_auto_1fr] xl:items-center gap-2.5">
            {/* LEFT WING: Format (BO1/3/5 + 1v1-5v5) */}
            <div className="order-2 xl:order-1 flex items-center gap-2 xl:justify-start">
              <div className="flex items-center gap-0.5 bg-[#09090b] border border-zinc-800 rounded-lg p-0.5">
                {([1, 3, 5] as BestOfFormat[]).map((bo) => (
                  <button
                    key={bo}
                    type="button"
                    onClick={() => handleBestOfChange(bo)}
                    className={`px-2 py-1 rounded text-[11px] font-broadcast font-bold transition-colors ${
                      state.bestOf === bo
                        ? "bg-white text-zinc-950"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    BO{bo}
                  </button>
                ))}
              </div>

              <select
                value={currentTeamSize}
                onChange={(e) => handleQuickTeamSize(Number(e.target.value))}
                className="bg-[#09090b] border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] font-broadcast font-bold text-zinc-200 focus:outline-none focus:border-zinc-400"
                title="Roster Format (1v1 to 5v5)"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}v{n}
                  </option>
                ))}
              </select>
            </div>

            {/* DEAD CENTER: Team Scoreboard Strip with Logos & Live ATK/DEF */}
            <div className="order-1 xl:order-2 w-full xl:w-auto flex flex-wrap items-center justify-center gap-2">
              {/* Left Team Score Pill */}
              <div className="flex items-center gap-1.5 sm:gap-2 bg-[#111114] border border-zinc-800 rounded-xl px-2 sm:px-2.5 py-1.5 min-w-0 flex-1 sm:flex-initial">
                <span
                  className="w-1.5 h-5 rounded-full shrink-0"
                  style={{ backgroundColor: state.theme.teamLeftBar }}
                />
                <div className="shrink-0 flex items-center justify-center">
                  <TeamLogoDisplay
                    logoUrl={state.leftTeam.logoUrl}
                    teamName={state.leftTeam.name}
                    accentColor={state.theme.teamLeftBar}
                    sizeClass="w-5 h-5 sm:w-6 sm:h-6"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("setup")}
                  className="font-broadcast font-bold uppercase text-xs sm:text-sm text-white hover:text-zinc-300 truncate max-w-[72px] sm:max-w-[116px] text-left transition-colors"
                  title="Edit team name, logo & roster in 1. Setup"
                >
                  {state.leftTeam.name}
                </button>
                <span
                  className={`hidden sm:inline-flex text-[10px] font-broadcast font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                    state.leftTeam.side === "ATK"
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-blue-500/15 text-blue-300"
                  }`}
                >
                  {state.leftTeam.side}
                </span>
                <div className="flex items-center gap-0.5 sm:gap-1 ml-auto sm:ml-1 pl-1.5 sm:pl-2 border-l border-zinc-800">
                  <button
                    type="button"
                    onClick={() => handleBumpScore("leftTeam", -1)}
                    disabled={state.leftTeam.matchScore <= 0}
                    className="p-1 text-zinc-400 hover:text-white disabled:opacity-30 transition-colors"
                    title={`Decrease ${state.leftTeam.name} score`}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-numeral font-extrabold text-base sm:text-lg text-white min-w-[22px] text-center tabular-nums">
                    {state.leftTeam.matchScore}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleBumpScore("leftTeam", 1)}
                    disabled={!canIncLeft}
                    className="p-1 text-blue-400 hover:text-blue-200 disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                    title={
                      canIncLeft
                        ? `Manual override: +1 for ${state.leftTeam.name}`
                        : "Match finalized (first to 13, or win by 2 in Overtime)"
                    }
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Center Swap ATK/DEF + Match Point / OT / Final Status */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleSwapSides}
                  className="px-2 sm:px-2.5 py-2 rounded-xl bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-xs font-broadcast font-bold uppercase text-zinc-200 hover:text-white flex items-center gap-1 transition-colors"
                  title="Swap ATK / DEF sides (auto-swaps at halftime & OT)"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Swap</span>
                </button>

                {scoreStatus && (
                  <span
                    className={`hidden sm:inline-flex px-2 py-1 rounded-lg text-[10px] font-broadcast font-bold uppercase tracking-wider border whitespace-nowrap ${
                      scoreStatus.tone === "final"
                        ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500/70 text-emerald-300"
                        : scoreStatus.tone === "overtime"
                          ? "bg-amber-950/60 border-amber-500/60 text-amber-300"
                          : "bg-rose-950/60 border-rose-500/60 text-rose-300"
                    }`}
                  >
                    {scoreStatus.label}
                  </span>
                )}
              </div>

              {/* Right Team Score Pill */}
              <div className="flex items-center gap-1.5 sm:gap-2 bg-[#111114] border border-zinc-800 rounded-xl px-2 sm:px-2.5 py-1.5 min-w-0 flex-1 sm:flex-initial">
                <div className="flex items-center gap-0.5 sm:gap-1 mr-auto sm:mr-1 pr-1.5 sm:pr-2 border-r border-zinc-800">
                  <button
                    type="button"
                    onClick={() => handleBumpScore("rightTeam", -1)}
                    disabled={state.rightTeam.matchScore <= 0}
                    className="p-1 text-zinc-400 hover:text-white disabled:opacity-30 transition-colors"
                    title={`Decrease ${state.rightTeam.name} score`}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-numeral font-extrabold text-base sm:text-lg text-white min-w-[22px] text-center tabular-nums">
                    {state.rightTeam.matchScore}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleBumpScore("rightTeam", 1)}
                    disabled={!canIncRight}
                    className="p-1 text-rose-400 hover:text-rose-200 disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                    title={
                      canIncRight
                        ? `Manual override: +1 for ${state.rightTeam.name}`
                        : "Match finalized (first to 13, or win by 2 in Overtime)"
                    }
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <span
                  className={`hidden sm:inline-flex text-[10px] font-broadcast font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                    state.rightTeam.side === "ATK"
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-blue-500/15 text-blue-300"
                  }`}
                >
                  {state.rightTeam.side}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab("setup")}
                  className="font-broadcast font-bold uppercase text-xs sm:text-sm text-white hover:text-zinc-300 truncate max-w-[72px] sm:max-w-[116px] text-right transition-colors"
                  title="Edit team name, logo & roster in 1. Setup"
                >
                  {state.rightTeam.name}
                </button>
                <div className="shrink-0 flex items-center justify-center">
                  <TeamLogoDisplay
                    logoUrl={state.rightTeam.logoUrl}
                    teamName={state.rightTeam.name}
                    accentColor={state.theme.teamRightBar}
                    sizeClass="w-5 h-5 sm:w-6 sm:h-6"
                  />
                </div>
                <span
                  className="w-1.5 h-5 rounded-full shrink-0"
                  style={{ backgroundColor: state.theme.teamRightBar }}
                />
              </div>
            </div>

            {/* RIGHT WING: Manual Spike Failsafe Toggle (2nd click cancels & restores previous clock) */}
            <div className="order-3 flex items-center gap-1 xl:justify-end">
              <button
                type="button"
                onClick={handleToggleSpike}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-broadcast font-bold uppercase flex items-center gap-1.5 transition-colors border ${
                  state.inGame.phase === "spike"
                    ? "bg-rose-600 border-rose-400 text-white shadow-[0_0_16px_rgba(225,29,72,0.45)]"
                    : "bg-[#161214] border-rose-500/35 text-rose-300 hover:border-rose-400 hover:text-white"
                }`}
                title={
                  state.inGame.phase === "spike"
                    ? "Spike Planted — Click again to cancel & restore previous round clock"
                    : `Manual Spike Plant (${state.inGame.spikeDurationSeconds ?? 45}s) — Auto-OCR primary, click twice to cancel`
                }
              >
                <Bomb className="w-3.5 h-3.5" />
                <span>
                  {state.inGame.phase === "spike" ? "Spike • Cancel" : "Spike"}
                </span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ============================================================
          3. RESPONSIVE WORKSPACE: ACTIVE PAGE + LOCKED STICKY OBS MONITOR
         ============================================================ */}
      <main className="flex-1 max-w-[1680px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-5">
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-950/60 border border-rose-500/60 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_480px]">
          {/* LEFT PANE: Active Workflow Page */}
          <div className="min-w-0 flex flex-col gap-4">
            {!state || !catalog ? (
              <div className="py-20 text-center text-zinc-400 text-sm bg-[#111114] border border-zinc-800 rounded-xl">
                Loading overlay state & Valorant catalog...
              </div>
            ) : (
              <>
                {activeTab === "setup" && (
                  <SetupEditor state={state} onCommit={commitState} />
                )}

                {activeTab === "map-veto" && (
                  <MapVetoEditor
                    state={state}
                    maps={catalog.maps}
                    onCommit={commitState}
                  />
                )}

                {activeTab === "agent-pick" && (
                  <AgentPickEditor
                    state={state}
                    agents={catalog.agents}
                    maps={catalog.maps}
                    agentsById={agentsById}
                    onCommit={commitState}
                  />
                )}

                {activeTab === "in-game" && (
                  <InGameEditor
                    state={state}
                    agentsById={agentsById}
                    weapons={catalog.weapons}
                    onCommit={commitState}
                  />
                )}

                {activeTab === "after-match" && (
                  <AfterMatchEditor
                    liveState={state}
                    agents={catalog.agents}
                    maps={catalog.maps}
                    agentsById={agentsById}
                    onCommit={commitState}
                    onDraftChange={setAfterMatchDraft}
                    onNavigateTab={(t) => {
                      if (t === "history") {
                        openSettingsModal("history");
                        return;
                      }
                      setActiveTab(t);
                    }}
                  />
                )}

                {activeTab === "settings" && (
                  <SettingsEditor
                    state={state}
                    agentsById={agentsById}
                    serverOrigin={origin}
                    isVisionOnline={isVisionOnline}
                    requestedModal={requestedSettingsModal}
                    onCommit={commitState}
                    onSyncCatalog={refreshCatalog}
                    onResetDemo={handleResetDemo}
                    onRolledBackMatch={() => {}}
                  />
                )}
              </>
            )}
          </div>

          {/* RIGHT PANE: PERMANENTLY LOCKED STICKY LIVE OBS MONITOR + SINGLE MASTER LINK + OCR STATUS */}
          <aside className="xl:sticky xl:top-[72px] flex flex-col gap-4 min-w-0">
            {/* 1. Live OBS Monitor — Mirrors Active OBS Master HUD Output Strictly */}
            <div className="bg-[#111114] border border-zinc-800 rounded-xl overflow-hidden shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
              <div className="px-3.5 py-2.5 border-b border-zinc-800 flex items-center justify-between gap-2 bg-[#141418]">
                <div className="flex items-center gap-2 min-w-0">
                  <Monitor className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span className="font-broadcast font-bold uppercase text-xs tracking-wider text-white whitespace-nowrap">
                    Live OBS Monitor
                  </span>
                </div>

                {activeSceneMeta ? (
                  <span className="px-2 py-0.5 rounded-full bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500/80 text-[10px] font-mono font-semibold text-emerald-300 uppercase flex items-center gap-1.5 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    ON AIR: {activeSceneMeta.label}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[10px] font-mono font-semibold text-zinc-400 uppercase flex items-center gap-1.5 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-zinc-600" />
                    OBS OFF
                  </span>
                )}
              </div>

              {previewState ? (
                <div className="relative">
                  {activeMasterScene === "map-veto" ? (
                    <div className="w-full aspect-video bg-[#09090b]">
                      <OverlayScaleWrapper
                        width={1920}
                        height={1080}
                        align="center"
                      >
                        <MapVetoOverlay
                          state={{
                            ...previewState,
                            overlayVisibility: {
                              ...previewState.overlayVisibility,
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
                      <OverlayScaleWrapper
                        width={1920}
                        height={1080}
                        align="center"
                      >
                        <AgentPickOverlay
                          state={{
                            ...previewState,
                            overlayVisibility: {
                              ...previewState.overlayVisibility,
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
                      <OverlayScaleWrapper
                        width={1920}
                        height={1080}
                        align="center"
                      >
                        <InGameOverlay
                          state={{
                            ...previewState,
                            inGame: {
                              ...previewState.inGame,
                              phase:
                                activeMasterScene === "in-game-buy"
                                  ? "buy"
                                  : previewState.inGame.phase === "spike"
                                    ? "spike"
                                    : "combat",
                              showTabOverview:
                                activeMasterScene === "in-game-buy",
                            },
                            overlayVisibility: {
                              ...previewState.overlayVisibility,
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
                      <OverlayScaleWrapper
                        width={1920}
                        height={1080}
                        align="center"
                      >
                        <AfterMatchOverlay
                          state={{
                            ...previewState,
                            overlayVisibility: {
                              ...previewState.overlayVisibility,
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
                        Select a scene in OBS Master HUD Output below
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="aspect-video flex items-center justify-center text-xs text-zinc-500">
                  Waiting for overlay stream...
                </div>
              )}

              <div className="px-3.5 py-2 border-t border-zinc-800 bg-[#0c0c0f] flex items-center justify-between text-[11px] text-zinc-400">
                <span>OBS Canvas</span>
                <span className="font-mono text-zinc-200">1920 × 1080</span>
              </div>
            </div>

            {/* 2. SINGLE MASTER OBS OUTPUT LINK + OBS-STYLE FULL-TILE SCENE DECK (5 SCENES!) */}
            <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
                    OBS Master HUD Output
                  </span>
                  <div className="text-[10px] text-zinc-500 mt-0.5">
                    Click any scene pad to switch ON AIR / OFF — 1 link in OBS
                  </div>
                </div>
                <span className="text-[10px] font-mono text-emerald-400 uppercase shrink-0">
                  1 Link • No Login
                </span>
              </div>

              {/* Single Consolidated URL Box */}
              <div className="flex items-center gap-1.5 p-1.5 pl-2.5 rounded-lg bg-[#09090b] border border-zinc-800">
                <code className="flex-1 min-w-0 font-mono text-[11px] text-zinc-200 truncate">
                  {masterOverlayUrl}
                </code>

                <button
                  type="button"
                  onClick={copyMasterUrl}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 shrink-0 transition-all ${
                    copiedMaster
                      ? "bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.22)]"
                      : "bg-white hover:bg-zinc-200 text-zinc-950"
                  }`}
                  title="Copy single Master OBS Browser Source URL"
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
                  className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors shrink-0"
                  title="Open Master OBS Output in new tab"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {/* OBS-Style Full-Tile Exclusive Scene Deck (Buy & Live Split + Always-Ready Replay FX!) */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500 font-semibold px-0.5">
                  <span>OBS Scene Deck (Exclusive)</span>
                  {activeMasterScene && (
                    <button
                      type="button"
                      onClick={handleHideAllOverlays}
                      className="text-zinc-400 hover:text-rose-300 flex items-center gap-1 transition-colors"
                      title="Hide all HUD overlays on OBS (transparent)"
                    >
                      <EyeOff className="w-3 h-3" />
                      Hide All
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {MASTER_SCENES.map((scene) => {
                    const isOn = activeMasterScene === scene.id;
                    return (
                      <div
                        key={scene.id}
                        className={`flex items-stretch rounded-xl border overflow-hidden transition-all ${
                          scene.fullWidth ? "sm:col-span-2" : ""
                        } ${
                          isOn
                            ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 shadow-[0_0_16px_rgba(16,185,129,0.22)]"
                            : "bg-[#16161b] border-zinc-800 hover:border-zinc-500 hover:bg-[#1c1c23]"
                        }`}
                      >
                        {/* Entire Scene Name + Status Pad toggles ON AIR / OFF just like OBS Scenes! */}
                        <button
                          type="button"
                          onClick={() => handleSelectMasterScene(scene.id)}
                          className="flex-1 min-w-0 px-3 py-2 flex flex-col justify-center gap-0.5 text-left transition-colors"
                          title={
                            isOn
                              ? `Click to turn ${scene.label} OFF (transparent canvas)`
                              : `Click to switch OBS Master Output to ${scene.label}`
                          }
                        >
                          <span
                            className={`text-[12px] font-broadcast font-bold uppercase tracking-wider leading-tight whitespace-nowrap ${
                              isOn ? "text-white" : "text-zinc-200"
                            }`}
                          >
                            {scene.num}. {scene.label}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isOn
                                  ? "bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                                  : "bg-zinc-600"
                              }`}
                            />
                            <span
                              className={`text-[10px] font-broadcast font-bold uppercase tracking-wider ${
                                isOn ? "text-emerald-300" : "text-zinc-500"
                              }`}
                            >
                              {isOn ? "ON AIR" : "OFF"}
                            </span>
                          </div>
                        </button>

                        {/* Always-Accessible Replay HUD Entrance Animation Button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectMasterScene(scene.id, true);
                          }}
                          className={`px-2.5 flex items-center justify-center border-l transition-colors shrink-0 ${
                            isOn
                              ? "border-emerald-500/40 text-emerald-300 hover:text-white hover:bg-emerald-500/20"
                              : "border-zinc-800 text-zinc-500 hover:text-white hover:bg-white/[0.06]"
                          }`}
                          title={`Replay ${scene.label} entrance animation`}
                          aria-label={`Replay ${scene.label} entrance animation`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 3. 3-in-1 Vision OCR Engine Live Status */}
            <div
              className={`rounded-xl p-3.5 border flex items-start justify-between gap-2.5 text-xs ${
                isVisionOnline
                  ? "bg-gradient-to-b from-[#063321] to-[#042115] border-2 border-emerald-500 text-emerald-200 shadow-[0_0_20px_rgba(16,185,129,0.22)]"
                  : "bg-[#111114] border-zinc-800 text-zinc-400"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Activity
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    isVisionOnline
                      ? "text-emerald-400 animate-pulse"
                      : "text-zinc-500"
                  }`}
                />
                <div className="min-w-0">
                  <div className="font-broadcast font-bold uppercase tracking-wider text-white">
                    {isVisionOnline
                      ? "3-in-1 Auto OCR Active"
                      : "3-in-1 Auto OCR Standby"}
                  </div>
                  <p className="text-[11px] mt-0.5 leading-snug opacity-85 break-words">
                    {isVisionOnline
                      ? state?.inGame.visionStatusNote ||
                        state?.inGame.visionSource
                      : "Connect Vision OCR via OBS WebSocket to auto-sync Picks, Live Score, TAB & Killfeed."}
                  </p>
                </div>
              </div>

              {!isVisionOnline && (
                <button
                  type="button"
                  onClick={() => openSettingsModal("ocr-guide")}
                  className="px-2 py-1 rounded-md bg-[#16161b] border border-zinc-700 hover:border-zinc-400 text-[10px] font-broadcast font-bold uppercase tracking-wider text-zinc-200 hover:text-white flex items-center gap-1 shrink-0 transition-colors"
                  title="Open How To Install & Use OCR Guide"
                >
                  <BookOpen className="w-3 h-3" />
                  Guide
                </button>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
