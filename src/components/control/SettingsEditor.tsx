"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BookOpen,
  Database,
  History,
  Layers,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  ActivityLogEntry,
  InGameHudState,
  LoginLogEntry,
  MatchRecord,
  OverlayState,
  ThemeConfig,
  ValorantAgent,
} from "@/types/overlay";
import { DEFAULT_THEME } from "@/lib/defaults";
import { BlurredModal } from "./BlurredModal";
import { MatchHistoryPage } from "./MatchHistoryPage";
import { OcrInstallGuide } from "./OcrInstallGuide";

export type SettingsModalId = "activity" | "login" | "history" | "ocr-guide";

interface SettingsEditorProps {
  state: OverlayState;
  agentsById: Map<string, ValorantAgent>;
  serverOrigin: string;
  isVisionOnline: boolean;
  requestedModal?: { modal: SettingsModalId; seq: number } | null;
  onCommit: (next: OverlayState) => void;
  onSyncCatalog: () => Promise<void>;
  onResetDemo: () => Promise<void>;
  onRolledBackMatch?: (record: MatchRecord) => void;
}

const TEAM_SWATCHES = [
  { label: "Blue", hex: "#3b82f6" },
  { label: "Red", hex: "#ff4655" },
  { label: "Cyan", hex: "#06b6d4" },
  { label: "Emerald", hex: "#10b981" },
  { label: "Gold", hex: "#f5b82e" },
  { label: "Violet", hex: "#8b5cf6" },
  { label: "Orange", hex: "#f97316" },
  { label: "Pink", hex: "#ec4899" },
] as const;

const THEME_PRESETS: {
  name: string;
  colors: Omit<ThemeConfig, "tournamentLogoUrl">;
}[] = [
  {
    name: "Red & Blue (Default)",
    colors: {
      accentPrimary: DEFAULT_THEME.accentPrimary,
      accentLime: DEFAULT_THEME.accentLime,
      teamLeftBar: DEFAULT_THEME.teamLeftBar,
      teamRightBar: DEFAULT_THEME.teamRightBar,
      headerBgFrom: DEFAULT_THEME.headerBgFrom,
      headerBgTo: DEFAULT_THEME.headerBgTo,
    },
  },
  {
    name: "Emerald Cyber",
    colors: {
      accentPrimary: "#34d399",
      accentLime: "#38bdf8",
      teamLeftBar: "#10b981",
      teamRightBar: "#ff4655",
      headerBgFrom: "#071419",
      headerBgTo: "#040b0e",
    },
  },
  {
    name: "Crimson Masters",
    colors: {
      accentPrimary: "#ff4655",
      accentLime: "#f59e0b",
      teamLeftBar: "#22d3ee",
      teamRightBar: "#ff4655",
      headerBgFrom: "#120c14",
      headerBgTo: "#08060a",
    },
  },
];

const EXTRA_COLOR_FIELDS: {
  key: keyof Omit<
    ThemeConfig,
    "tournamentLogoUrl" | "teamLeftBar" | "teamRightBar"
  >;
  label: string;
  hint: string;
}[] = [
  {
    key: "accentPrimary",
    label: "Primary Accent (Gold)",
    hint: "MVP badge, WIN tag, Timer & highlights",
  },
  {
    key: "accentLime",
    label: "Secondary Accent",
    hint: "Progress bar & HUD micro-details",
  },
  {
    key: "headerBgFrom",
    label: "Panel Gradient Top",
    hint: "Overlay upper background tint",
  },
  {
    key: "headerBgTo",
    label: "Panel Gradient Bottom",
    hint: "Overlay lower background tint",
  },
];

function formatTs(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function summarizeDevice(ua: string | null): string {
  if (!ua) return "Unknown Device";
  const browser = ua.includes("Edg/")
    ? "Edge"
    : ua.includes("Chrome/")
      ? "Chrome"
      : ua.includes("Firefox/")
        ? "Firefox"
        : ua.includes("Safari/")
          ? "Safari"
          : "Browser";
  const os = ua.includes("Windows")
    ? "Windows"
    : ua.includes("iPhone")
      ? "iPhone"
      : ua.includes("iPad")
        ? "iPad"
        : ua.includes("Android")
          ? "Android"
          : ua.includes("Mac OS")
            ? "macOS"
            : ua.includes("Linux")
              ? "Linux"
              : "OS";
  return `${browser} • ${os}`;
}

export function SettingsEditor({
  state,
  agentsById,
  serverOrigin,
  isVisionOnline,
  requestedModal,
  onCommit,
  onSyncCatalog,
  onResetDemo,
  onRolledBackMatch,
}: SettingsEditorProps) {
  const [activeModal, setActiveModal] = useState<SettingsModalId | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [loginLogs, setLoginLogs] = useState<LoginLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");

  useEffect(() => {
    if (requestedModal?.modal) {
      setActiveModal(requestedModal.modal);
    }
  }, [requestedModal]);

  const fetchLogs = useCallback(async (type: "activity" | "login") => {
    setLogsLoading(true);
    try {
      const res = await fetch(`/api/logs?type=${type}&limit=150`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          activityLogs?: ActivityLogEntry[];
          loginLogs?: LoginLogEntry[];
        };
        if (data.activityLogs) setActivityLogs(data.activityLogs);
        if (data.loginLogs) setLoginLogs(data.loginLogs);
      }
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeModal === "activity") {
      fetchLogs("activity");
    } else if (activeModal === "login") {
      fetchLogs("login");
    }
  }, [activeModal, fetchLogs]);

  const handleClearLogs = async (type: "activity" | "login") => {
    setLogsLoading(true);
    try {
      const res = await fetch(`/api/logs?type=${type}`, { method: "DELETE" });
      if (res.ok) {
        const data = (await res.json()) as {
          activityLogs?: ActivityLogEntry[];
          loginLogs?: LoginLogEntry[];
        };
        if (data.activityLogs) setActivityLogs(data.activityLogs);
        if (data.loginLogs) setLoginLogs(data.loginLogs);
      }
    } finally {
      setLogsLoading(false);
    }
  };

  const activityCategories = useMemo(() => {
    const set = new Set<string>();
    for (const row of activityLogs) set.add(row.category);
    return ["ALL", ...Array.from(set)];
  }, [activityLogs]);

  const visibleActivityLogs = useMemo(() => {
    if (categoryFilter === "ALL") return activityLogs;
    return activityLogs.filter((l) => l.category === categoryFilter);
  }, [activityLogs, categoryFilter]);

  const updateTheme = (patch: Partial<ThemeConfig>) => {
    onCommit({
      ...state,
      theme: { ...state.theme, ...patch },
    });
  };

  const updateInGame = (updater: (curr: InGameHudState) => InGameHudState) => {
    onCommit({
      ...state,
      inGame: updater(state.inGame),
    });
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSyncCatalog();
    } finally {
      setSyncing(false);
    }
  };

  const resetDefaultRedBlue = () => {
    updateTheme({
      accentPrimary: DEFAULT_THEME.accentPrimary,
      accentLime: DEFAULT_THEME.accentLime,
      teamLeftBar: DEFAULT_THEME.teamLeftBar,
      teamRightBar: DEFAULT_THEME.teamRightBar,
      headerBgFrom: DEFAULT_THEME.headerBgFrom,
      headerBgTo: DEFAULT_THEME.headerBgTo,
    });
  };

  const MODAL_BUTTONS = [
    {
      id: "activity" as const,
      label: "Activity Log",
      desc: "Operator & system audit trail",
      icon: Activity,
    },
    {
      id: "login" as const,
      label: "Login Activity",
      desc: "Sign-ins, IP & device access",
      icon: ShieldCheck,
    },
    {
      id: "history" as const,
      label: "Match History",
      desc: "Grouped BO3/BO5 & rollback",
      icon: History,
    },
    {
      id: "ocr-guide" as const,
      label: "How To Install & Use OCR",
      desc: "Setup OBS WebSocket & feeder",
      icon: BookOpen,
    },
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Settings Action Launcher (All open as Blurred Pop-Up Modals — never full page!) */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-broadcast font-bold uppercase tracking-wider text-xs text-white">
              Broadcast Tools, Logs & Guides
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Opens in a quick pop-up overlay without leaving your settings workspace.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {MODAL_BUTTONS.map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setActiveModal(btn.id)}
                className="group p-3 rounded-xl bg-[#16161b] border border-zinc-800 hover:border-zinc-500 hover:bg-[#1c1c22] text-left flex items-start gap-2.5 transition-all"
              >
                <Icon className="w-4 h-4 text-zinc-400 group-hover:text-white shrink-0 mt-0.5 transition-colors" />
                <div className="min-w-0">
                  <div className="font-broadcast font-bold uppercase text-xs tracking-wider text-zinc-100 group-hover:text-white leading-tight">
                    {btn.label}
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                    {btn.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Team Accent Colors */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-zinc-300 shrink-0" />
            <div>
              <h3 className="font-broadcast font-bold uppercase tracking-wider text-sm text-white">
                Team Accent Colors
              </h3>
              <p className="text-[11px] text-zinc-400">
                Default is Blue & Red — customize freely for any tournament branding.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={resetDefaultRedBlue}
            className="px-3 py-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Blue & Red
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(
            [
              {
                key: "teamLeftBar" as const,
                title: `Left Team — ${state.leftTeam.name}`,
              },
              {
                key: "teamRightBar" as const,
                title: `Right Team — ${state.rightTeam.name}`,
              },
            ] as const
          ).map(({ key, title }) => (
            <div
              key={key}
              className="p-3.5 rounded-xl bg-[#0c0c0f] border border-zinc-800/90 flex flex-col gap-3"
            >
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={state.theme[key]}
                  onChange={(e) => updateTheme({ [key]: e.target.value })}
                  className="w-11 h-11 rounded-lg cursor-pointer bg-transparent border-0 p-0 shrink-0"
                  aria-label={title}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-broadcast font-bold uppercase text-sm text-white truncate">
                    {title}
                  </div>
                  <input
                    type="text"
                    value={state.theme[key]}
                    onChange={(e) => updateTheme({ [key]: e.target.value })}
                    className="mt-1 w-28 bg-[#16161b] border border-zinc-800 rounded px-2 py-0.5 text-xs font-mono text-zinc-200 focus:outline-none focus:border-zinc-400"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {TEAM_SWATCHES.map((sw) => {
                  const selected =
                    state.theme[key].toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={`${key}-${sw.hex}`}
                      type="button"
                      onClick={() => updateTheme({ [key]: sw.hex })}
                      className={`w-6 h-6 rounded-md border transition-transform ${
                        selected
                          ? "border-white scale-110 ring-2 ring-white/40"
                          : "border-white/20 hover:scale-105"
                      }`}
                      style={{ backgroundColor: sw.hex }}
                      title={sw.label}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Broadcast Theme Presets & Overlay Surface Colors */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-broadcast font-bold uppercase tracking-wider text-xs text-zinc-200">
            Overlay Theme Presets & Surface Colors
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {THEME_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => updateTheme(preset.colors)}
                className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: preset.colors.teamLeftBar }}
                />
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 -ml-1"
                  style={{ backgroundColor: preset.colors.teamRightBar }}
                />
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {EXTRA_COLOR_FIELDS.map(({ key, label, hint }) => (
            <div
              key={key}
              className="flex items-center gap-3 p-3 rounded-lg bg-[#0c0c0f] border border-zinc-800/90"
            >
              <input
                type="color"
                value={state.theme[key]}
                onChange={(e) => updateTheme({ [key]: e.target.value })}
                className="w-9 h-9 rounded cursor-pointer bg-transparent border-0 p-0 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">
                  {label}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">{hint}</div>
              </div>
              <input
                type="text"
                value={state.theme[key]}
                onChange={(e) => updateTheme({ [key]: e.target.value })}
                className="w-20 bg-[#16161b] border border-zinc-800 rounded px-1.5 py-1 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-zinc-400 shrink-0"
              />
            </div>
          ))}
        </div>
      </div>

      {/* 4. HUD Layer Visibility & Automation Rules */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 sm:p-5 flex flex-col gap-3.5">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-zinc-300 shrink-0" />
          <h3 className="font-broadcast font-bold uppercase tracking-wider text-xs text-white">
            In-Game HUD Layers & Automation
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {(
            [
              ["showTopBar", "Top Scoreboard, Sponsors & Series Maps"],
              ["showSidebars", "Left & Right Live Player Sidebars"],
              ["showTabOverview", "Buy Phase / TAB Scoreboard Panel"],
              ["showRoundHistory", "Round History Win Icons Strip"],
              [
                "autoFinalizeMatch",
                "Auto-Archive Match to SQLite DB when Match Ends (13 / Win by 2 OT)",
              ],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#0c0c0f] border border-zinc-800/90 text-zinc-200 cursor-pointer select-none hover:border-zinc-600 transition-colors"
            >
              <input
                type="checkbox"
                checked={state.inGame[key]}
                onChange={(e) =>
                  updateInGame((curr) => ({
                    ...curr,
                    [key]: e.target.checked,
                  }))
                }
                className="accent-white w-4 h-4 shrink-0"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* 5. Valorant Catalog Sync & Demo Reset */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <Database className="w-4 h-4 text-zinc-300 shrink-0" />
          <span>
            Agent, Map & Weapon assets cached locally from{" "}
            <span className="text-zinc-200 font-medium">valorant-api.com</span>.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="px-3 py-1.5 rounded-lg bg-[#16161b] border border-zinc-700 hover:border-zinc-400 text-xs font-semibold text-zinc-100 flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`}
            />
            {syncing ? "Syncing..." : "Sync Agents & Maps"}
          </button>

          <button
            type="button"
            onClick={onResetDemo}
            className="px-3 py-1.5 rounded-lg bg-[#161214] border border-rose-500/40 hover:border-rose-400 hover:bg-rose-500/10 text-xs font-semibold text-rose-300 flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Demo Data
          </button>
        </div>
      </div>

      {/* ============================================================
          BLURRED POP-UP MODALS (NEVER FULL PAGE!)
         ============================================================ */}

      {/* MODAL 1: ACTIVITY LOG */}
      <BlurredModal
        open={activeModal === "activity"}
        onClose={() => setActiveModal(null)}
        title="System & Operator Activity Log"
        subtitle="Tracks score updates, Map Veto changes, Agent picks, round edits, rollbacks, Master OBS switches & settings changes."
        icon={<Activity className="w-4 h-4 text-zinc-200" />}
        maxWidthClass="max-w-4xl"
        headerActions={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => fetchLogs("activity")}
              className="p-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-zinc-300 hover:text-white transition-colors"
              title="Refresh Activity Log"
            >
              <RefreshCw
                className={`w-4 h-4 ${logsLoading ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={() => handleClearLogs("activity")}
              disabled={logsLoading || activityLogs.length === 0}
              className="px-2.5 py-1.5 rounded-lg bg-[#161214] border border-rose-500/35 hover:border-rose-400 disabled:opacity-40 text-xs font-semibold text-rose-300 flex items-center gap-1 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3.5">
          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {activityCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 rounded-md text-[10px] font-broadcast font-bold uppercase tracking-wider border transition-colors ${
                  categoryFilter === cat
                    ? "bg-white border-white text-zinc-950"
                    : "bg-[#16161b] border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {visibleActivityLogs.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500 bg-[#0c0c0f] border border-zinc-800 rounded-xl">
              No operator activities recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto border border-zinc-800 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-[#0c0c0f] text-[10px] uppercase tracking-wider text-zinc-400 border-b border-zinc-800">
                  <tr>
                    <th className="text-left px-3 py-2.5 font-semibold">Time</th>
                    <th className="text-left px-3 py-2.5 font-semibold">
                      Category
                    </th>
                    <th className="text-left px-3 py-2.5 font-semibold">
                      Action
                    </th>
                    <th className="text-left px-3 py-2.5 font-semibold">
                      Actor / IP
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80 bg-[#111114]">
                  {visibleActivityLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-white/[0.02]">
                      <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                        {formatTs(log.createdAt)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`px-1.5 py-0.5 rounded border font-broadcast font-bold text-[10px] uppercase ${
                            log.category === "ERROR"
                              ? "bg-rose-950/70 border-rose-500/60 text-rose-300"
                              : "bg-zinc-800/90 border-zinc-700 text-zinc-200"
                          }`}
                        >
                          {log.category}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="text-zinc-100 font-medium">
                          {log.action}
                        </div>
                        {log.details && (
                          <div className="text-[11px] text-zinc-400">
                            {log.details}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                        <span className="text-zinc-200 uppercase">
                          {log.actor}
                        </span>
                        {log.ip ? ` • ${log.ip}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </BlurredModal>

      {/* MODAL 2: LOGIN ACTIVITY */}
      <BlurredModal
        open={activeModal === "login"}
        onClose={() => setActiveModal(null)}
        title="Login & Access Security Activity"
        subtitle="Records every successful sign-in, failed login attempt, and sign-out with IP address and device info."
        icon={<ShieldCheck className="w-4 h-4 text-zinc-200" />}
        maxWidthClass="max-w-4xl"
        headerActions={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => fetchLogs("login")}
              className="p-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-zinc-300 hover:text-white transition-colors"
              title="Refresh Login Activity"
            >
              <RefreshCw
                className={`w-4 h-4 ${logsLoading ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={() => handleClearLogs("login")}
              disabled={logsLoading || loginLogs.length === 0}
              className="px-2.5 py-1.5 rounded-lg bg-[#161214] border border-rose-500/35 hover:border-rose-400 disabled:opacity-40 text-xs font-semibold text-rose-300 flex items-center gap-1 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </div>
        }
      >
        {loginLogs.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500 bg-[#0c0c0f] border border-zinc-800 rounded-xl">
            No login events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto border border-zinc-800 rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-[#0c0c0f] text-[10px] uppercase tracking-wider text-zinc-400 border-b border-zinc-800">
                <tr>
                  <th className="text-left px-3 py-2.5 font-semibold">Time</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Event</th>
                  <th className="text-left px-3 py-2.5 font-semibold">User</th>
                  <th className="text-left px-3 py-2.5 font-semibold">
                    IP Address
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold">Device</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80 bg-[#111114]">
                {loginLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                      {formatTs(log.createdAt)}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {log.event === "LOGIN_SUCCESS" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500/70 text-emerald-300 font-broadcast font-bold text-[10px] uppercase">
                          <ShieldCheck className="w-3 h-3" />
                          Signed In
                        </span>
                      ) : log.event === "LOGIN_FAILED" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/50 text-rose-300 font-broadcast font-bold text-[10px] uppercase">
                          <ShieldAlert className="w-3 h-3" />
                          Failed Login
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 font-broadcast font-bold text-[10px] uppercase">
                          Signed Out
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-bold text-white uppercase">
                      {log.username}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-zinc-300 whitespace-nowrap">
                      {log.ip || "local"}
                    </td>
                    <td
                      className="px-3 py-2.5 text-zinc-300 max-w-[240px] truncate"
                      title={log.userAgent || ""}
                    >
                      {summarizeDevice(log.userAgent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </BlurredModal>

      {/* MODAL 3: GROUPED MATCH HISTORY & ROLLBACK */}
      <BlurredModal
        open={activeModal === "history"}
        onClose={() => setActiveModal(null)}
        title="Match History & Full Game Rollback"
        subtitle="BO3 & BO5 games grouped by team series. Click Rollback Game to restore Map Veto, Draft Pick, In-Game HUD & After Match."
        icon={<History className="w-4 h-4 text-zinc-200" />}
        maxWidthClass="max-w-5xl"
      >
        <MatchHistoryPage
          liveState={state}
          agentsById={agentsById}
          embeddedInModal={true}
          onRolledBack={(record) => {
            onRolledBackMatch?.(record);
          }}
        />
      </BlurredModal>

      {/* MODAL 4: HOW TO INSTALL & USE OCR */}
      <BlurredModal
        open={activeModal === "ocr-guide"}
        onClose={() => setActiveModal(null)}
        title="How To Install & Use OCR"
        subtitle="Download the pre-configured Vision OCR Kit and connect any Windows PC to this website in minutes."
        icon={<BookOpen className="w-4 h-4 text-zinc-200" />}
        maxWidthClass="max-w-4xl"
      >
        <OcrInstallGuide
          serverOrigin={serverOrigin}
          isVisionOnline={isVisionOnline}
          visionSource={state.inGame.visionSource}
          visionStatusNote={state.inGame.visionStatusNote}
        />
      </BlurredModal>
    </div>
  );
}
