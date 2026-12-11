"use client";

import React, { useState } from "react";
import {
  Megaphone,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import type {
  InGameHudState,
  OverlayState,
  SponsorSlide,
  TeamState,
} from "@/types/overlay";
import {
  deriveTeamTag,
  getActivePlayers,
  getSeriesTargetWins,
} from "@/lib/stats";
import { SyncedTextInput } from "./SyncedTextInput";

interface SetupEditorProps {
  state: OverlayState;
  onCommit: (next: OverlayState) => void;
}

function CompactLogoControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (url: string | null) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: form });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Upload failed");
      }
      onChange(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3">
        <label
          className="w-12 h-12 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 flex items-center justify-center p-1.5 shrink-0 cursor-pointer overflow-hidden transition-colors"
          title={`Upload ${label}`}
        >
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={value}
              alt={label}
              className="max-w-full max-h-full object-contain"
            />
          ) : (
            <Upload className="w-4 h-4 text-zinc-400" />
          )}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
            onChange={handleFile}
            disabled={uploading}
            className="hidden"
          />
        </label>

        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16161b] border border-zinc-700 hover:border-zinc-400 text-[11px] font-semibold text-zinc-200 hover:text-white cursor-pointer transition-colors">
              <Upload className="w-3 h-3" />
              {uploading ? "Uploading..." : "Upload Logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
                onChange={handleFile}
                disabled={uploading}
                className="hidden"
              />
            </label>
            {value && (
              <button
                type="button"
                onClick={() => onChange(null)}
                className="p-1 text-zinc-500 hover:text-rose-400 transition-colors"
                title="Remove logo"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <input
            type="text"
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value.trim() || null)}
            placeholder="Or paste logo URL (https://...)"
            className="w-full px-2.5 py-1 rounded-md bg-[#0c0c0f] border border-zinc-800 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
          />
        </div>
      </div>
      {error && <span className="text-[11px] text-rose-400">{error}</span>}
    </div>
  );
}

export function SetupEditor({ state, onCommit }: SetupEditorProps) {
  const { inGame, bestOf, theme } = state;
  const targetWins = getSeriesTargetWins(bestOf);
  const [uploadingSponsorId, setUploadingSponsorId] = useState<string | null>(
    null
  );

  const updateTeam = (
    teamKey: "leftTeam" | "rightTeam",
    updater: (team: TeamState) => TeamState
  ) => {
    onCommit({
      ...state,
      [teamKey]: updater(state[teamKey]),
    });
  };

  const updateInGame = (updater: (curr: InGameHudState) => InGameHudState) => {
    onCommit({
      ...state,
      inGame: updater(state.inGame),
    });
  };

  const updateSponsor = (id: string, patch: Partial<SponsorSlide>) => {
    updateInGame((curr) => ({
      ...curr,
      sponsors: curr.sponsors.map((s) =>
        s.id === id ? { ...s, ...patch } : s
      ),
    }));
  };

  const handleAddSponsor = () => {
    updateInGame((curr) => ({
      ...curr,
      sponsors: [
        ...curr.sponsors,
        {
          id: `sp-${Date.now()}`,
          label: "NEW SPONSOR",
          sublabel: "OFFICIAL PARTNER",
          logoUrl: null,
          kind: "sponsor",
        },
      ],
    }));
  };

  const handleRemoveSponsor = (id: string) => {
    updateInGame((curr) => ({
      ...curr,
      sponsors:
        curr.sponsors.length > 1
          ? curr.sponsors.filter((s) => s.id !== id)
          : curr.sponsors,
    }));
  };

  const handleUploadSponsorLogo = async (
    id: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSponsorId(id);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: form });
      const data = (await res.json()) as { url?: string };
      if (res.ok && data.url) {
        updateSponsor(id, { logoUrl: data.url });
      }
    } finally {
      setUploadingSponsorId(null);
      e.target.value = "";
    }
  };

  const parseIntSafe = (val: string, max = 30) => {
    const n = parseInt(val, 10);
    return Number.isNaN(n) ? 0 : Math.max(0, Math.min(max, n));
  };

  const renderTeamSetupCard = (
    teamKey: "leftTeam" | "rightTeam",
    title: string,
    accentHex: string
  ) => {
    const team = state[teamKey];
    const activePlayers = getActivePlayers(team);

    return (
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col gap-4">
        {/* Card Header + Team Name + Short Tag (Max 5 chars for In-Game Top Bar!) */}
        <div className="flex flex-wrap items-end justify-between gap-2.5 pb-3 border-b border-zinc-800/80">
          <div className="flex-1 min-w-[160px]">
            <label className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-zinc-400 font-semibold mb-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: accentHex }}
              />
              {title}
            </label>
            <div className="flex items-center bg-[#0c0c0f] border border-zinc-800 focus-within:border-zinc-400 rounded-lg px-3 py-2 transition-colors">
              <Pencil className="w-3.5 h-3.5 text-zinc-500 mr-2 shrink-0" />
              <SyncedTextInput
                value={team.name}
                onCommit={(val) =>
                  updateTeam(teamKey, (t) => ({ ...t, name: val }))
                }
                placeholder="Enter Team Name..."
                ariaLabel={title}
                className="w-full bg-transparent text-base font-broadcast font-bold uppercase text-white placeholder:text-zinc-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="w-[100px] shrink-0">
            <label className="block text-[10px] uppercase tracking-[0.14em] text-zinc-400 font-semibold mb-1.5">
              HUD Tag (≤5)
            </label>
            <input
              type="text"
              maxLength={5}
              value={team.shortTag ?? ""}
              onChange={(e) => {
                const cleaned = e.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, "")
                  .slice(0, 5);
                updateTeam(teamKey, (t) => ({
                  ...t,
                  shortTag: cleaned || undefined,
                }));
              }}
              placeholder={deriveTeamTag(team.name)}
              title="Optional short tag (max 5 letters) shown in In-Game Top Bar. Leave blank for auto-abbreviation."
              className="w-full bg-[#0c0c0f] border border-zinc-800 focus:border-zinc-400 rounded-lg px-2.5 py-2 text-center text-sm font-broadcast font-bold uppercase tracking-wider text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
          </div>

          {/* Series Map Wins (only for BO3 / BO5) */}
          {bestOf > 1 && (
            <div className="flex items-center gap-1.5 bg-[#0c0c0f] px-3 py-2 rounded-lg border border-zinc-800">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 mr-1">
                Series
              </span>
              {Array.from({ length: targetWins }).map((_, idx) => {
                const winVal = idx + 1;
                const active = team.seriesScore >= winVal;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      updateTeam(teamKey, (t) => ({
                        ...t,
                        seriesScore:
                          t.seriesScore === winVal ? winVal - 1 : winVal,
                      }))
                    }
                    className={`w-4 h-4 rounded-full transition-all ${
                      active
                        ? "bg-white shadow-[0_0_8px_rgba(255,255,255,0.45)]"
                        : "bg-zinc-700 hover:bg-zinc-500"
                    }`}
                    title={`Set series score to ${
                      team.seriesScore === winVal ? winVal - 1 : winVal
                    }`}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Team Logo Uploader */}
        <div>
          <span className="block text-[11px] uppercase tracking-[0.14em] text-zinc-400 font-semibold mb-2">
            Team Logo (PNG / SVG)
          </span>
          <CompactLogoControl
            label={`${team.name} Logo`}
            value={team.logoUrl}
            onChange={(url) =>
              updateTeam(teamKey, (t) => ({ ...t, logoUrl: url }))
            }
          />
        </div>

        {/* Player Names Roster */}
        <div className="pt-2 border-t border-zinc-800/80">
          <div className="flex items-center justify-between mb-2">
            <span className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-zinc-400 font-semibold">
              <Users className="w-3.5 h-3.5 text-zinc-400" />
              Player Roster ({activePlayers.length} Active)
            </span>
            <span className="text-[10px] text-zinc-500">
              Auto-synced by OCR on TAB
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
            {activePlayers.map((player, idx) => (
              <div
                key={player.id}
                className="flex items-center gap-2 bg-[#0c0c0f] border border-zinc-800 focus-within:border-zinc-400 rounded-lg px-2.5 py-1.5 transition-colors"
              >
                <span className="text-[11px] font-numeral font-bold text-zinc-500 w-5 shrink-0">
                  P{idx + 1}
                </span>
                <SyncedTextInput
                  value={player.name}
                  onCommit={(val) =>
                    updateTeam(teamKey, (t) => ({
                      ...t,
                      players: t.players.map((p) =>
                        p.id === player.id ? { ...p, name: val } : p
                      ),
                    }))
                  }
                  placeholder={`Player ${idx + 1}`}
                  ariaLabel={`${title} Player ${idx + 1}`}
                  className="w-full bg-transparent text-sm font-broadcast font-bold uppercase text-white placeholder:text-zinc-600 focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Teams, Logos & Player Names */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {renderTeamSetupCard("leftTeam", "Left Team", theme.teamLeftBar)}
        {renderTeamSetupCard("rightTeam", "Right Team", theme.teamRightBar)}
      </div>

      {/* 2. Tournament Branding & Top-Right Sponsor Logos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Tournament Title & Main Organizer Logo */}
        <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col gap-3.5">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-zinc-300" />
            <h3 className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
              Tournament Identity
            </h3>
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-[0.14em] text-zinc-400 font-semibold mb-1.5">
              Event Title (After Match Header)
            </label>
            <SyncedTextInput
              value={inGame.eventTitle}
              onCommit={(val) =>
                updateInGame((curr) => ({ ...curr, eventTitle: val }))
              }
              placeholder="CHAMPIONSHIP SERIES"
              className="w-full px-3 py-2 rounded-lg bg-[#0c0c0f] border border-zinc-800 text-sm font-broadcast font-bold uppercase text-white focus:outline-none focus:border-zinc-400"
            />
          </div>

          <div>
            <span className="block text-[11px] uppercase tracking-[0.14em] text-zinc-400 font-semibold mb-2">
              Tournament / Organizer Logo
            </span>
            <CompactLogoControl
              label="Tournament Logo"
              value={theme.tournamentLogoUrl}
              onChange={(url) =>
                onCommit({
                  ...state,
                  theme: { ...state.theme, tournamentLogoUrl: url },
                })
              }
            />
          </div>
        </div>

        {/* Top-Right Rotating Sponsor & Event Logos */}
        <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-zinc-300" />
              <h3 className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
                Top-Right Sponsor Rotation (Logo Only)
              </h3>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 bg-[#0c0c0f] border border-zinc-800 rounded px-2 py-1 text-[11px]">
                <span className="text-zinc-400">Every</span>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={inGame.sponsorRotateSeconds}
                  onChange={(e) =>
                    updateInGame((curr) => ({
                      ...curr,
                      sponsorRotateSeconds: Math.max(
                        2,
                        parseIntSafe(e.target.value, 30)
                      ),
                    }))
                  }
                  className="w-8 bg-transparent text-center font-numeral font-bold text-white focus:outline-none"
                />
                <span className="text-zinc-400">s</span>
              </div>

              <button
                type="button"
                onClick={handleAddSponsor}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2 max-h-[240px] overflow-y-auto pr-1">
            {inGame.sponsors.map((slide, sIdx) => (
              <div
                key={slide.id}
                className="p-2 rounded-lg bg-[#0c0c0f] border border-zinc-800/90 flex flex-wrap sm:flex-nowrap items-center gap-2"
              >
                <label
                  className="w-11 h-9 rounded bg-[#16161b] border border-zinc-800 hover:border-zinc-500 flex items-center justify-center shrink-0 cursor-pointer overflow-hidden p-1 transition-colors"
                  title="Upload transparent PNG/SVG logo"
                >
                  {slide.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={slide.logoUrl}
                      alt={slide.label}
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-zinc-400" />
                  )}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => handleUploadSponsorLogo(slide.id, e)}
                    disabled={uploadingSponsorId === slide.id}
                    className="hidden"
                  />
                </label>

                <div className="flex-1 min-w-[120px]">
                  <SyncedTextInput
                    value={slide.label}
                    onCommit={(val) => updateSponsor(slide.id, { label: val })}
                    placeholder={`Sponsor label #${sIdx + 1}`}
                    className="w-full px-2 py-1 rounded bg-[#16161b] border border-zinc-800 text-xs font-broadcast font-bold uppercase text-white focus:outline-none focus:border-zinc-400"
                  />
                </div>

                <select
                  value={slide.kind}
                  onChange={(e) =>
                    updateSponsor(slide.id, {
                      kind: e.target.value as "event" | "sponsor",
                    })
                  }
                  className="bg-[#16161b] border border-zinc-800 rounded px-1.5 py-1 text-[10px] uppercase text-zinc-300 focus:outline-none focus:border-zinc-400"
                >
                  <option value="event">Event</option>
                  <option value="sponsor">Sponsor</option>
                </select>

                {inGame.sponsors.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveSponsor(slide.id)}
                    className="p-1 text-zinc-500 hover:text-rose-400 transition-colors"
                    title="Delete sponsor slide"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
