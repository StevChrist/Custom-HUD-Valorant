"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Search, Sparkles, X } from "lucide-react";
import type { ValorantAgent } from "@/types/overlay";

interface AgentPickerModalProps {
  open: boolean;
  playerName: string;
  teamName: string;
  currentAgentId: string | null;
  agents: ValorantAgent[];
  usedAgentIds?: Set<string>;
  defaultDirectLock?: boolean;
  onSelect: (agentId: string, lockImmediately: boolean) => void;
  onClear?: () => void;
  onClose: () => void;
}

const ROLES = ["All", "Duelist", "Initiator", "Controller", "Sentinel"] as const;

export function AgentPickerModal({
  open,
  playerName,
  teamName,
  currentAgentId,
  agents,
  usedAgentIds,
  defaultDirectLock = false,
  onSelect,
  onClear,
  onClose,
}: AgentPickerModalProps) {
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("All");
  const [directLock, setDirectLock] = useState(defaultDirectLock);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDirectLock(defaultDirectLock);
  }, [defaultDirectLock]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setRoleFilter("All");
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const filteredAgents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agents.filter((agent) => {
      if (roleFilter !== "All" && agent.roleName !== roleFilter) return false;
      if (q && !agent.displayName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [agents, query, roleFilter]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[86vh] flex flex-col bg-[#111114] border border-zinc-800 rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-zinc-800 bg-[#0d0d10]">
          <div>
            <div className="text-xs uppercase tracking-[0.16em] text-zinc-400 font-broadcast font-semibold">
              {teamName} — Select Agent
            </div>
            <h3 className="text-xl font-broadcast font-bold text-white uppercase tracking-wide">
              {playerName || "Player"}
            </h3>
          </div>

          <div className="flex items-center gap-3">
            {/* Mode Toggle: Hover Pick vs Direct Lock */}
            <div className="flex items-center rounded-lg bg-[#16161b] border border-zinc-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDirectLock(false)}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                  !directLock
                    ? "bg-white text-zinc-950 font-semibold"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Pick (Hover)
              </button>
              <button
                type="button"
                onClick={() => setDirectLock(true)}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors flex items-center gap-1.5 ${
                  directLock
                    ? "bg-gradient-to-b from-[#063321] to-[#042115] text-emerald-300 border border-emerald-500/70"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                Direct Lock
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
              aria-label="Close agent picker"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search & Role Filter Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3 bg-[#0f0f12]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search agent (e.g. Jett, Omen, Clove)..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-[#16161b] border border-zinc-800 rounded-lg text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {ROLES.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-colors ${
                  roleFilter === role
                    ? "bg-white text-zinc-950"
                    : "bg-[#16161b] text-zinc-300 hover:bg-[#1e1e24] border border-zinc-800"
                }`}
              >
                {role}
              </button>
            ))}
          </div>
        </div>

        {/* Agent Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {filteredAgents.length === 0 ? (
            <div className="py-12 text-center text-zinc-400 text-sm">
              No agents found.
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 gap-2.5">
              {filteredAgents.map((agent) => {
                const isSelected = agent.uuid === currentAgentId;
                const isUsedByTeammate =
                  !isSelected && Boolean(usedAgentIds?.has(agent.uuid));

                return (
                  <button
                    key={agent.uuid}
                    type="button"
                    onClick={() => {
                      onSelect(agent.uuid, directLock);
                      onClose();
                    }}
                    className={`group relative flex flex-col items-center rounded-lg overflow-hidden border transition-all text-left ${
                      isSelected
                        ? "border-white ring-2 ring-white/40 bg-[#1a1a20]"
                        : isUsedByTeammate
                          ? "border-zinc-800 bg-[#0c0c0f] opacity-55 hover:opacity-100 hover:border-zinc-500"
                          : "border-zinc-800 bg-[#141418] hover:border-zinc-400 hover:-translate-y-0.5"
                    }`}
                  >
                    <div className="relative w-full aspect-square bg-zinc-900 overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={agent.displayIcon}
                        alt={agent.displayName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                      {agent.roleIcon && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={agent.roleIcon}
                          alt={agent.roleName}
                          className="w-4 h-4 absolute top-1.5 right-1.5 opacity-80 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                        />
                      )}
                      {isUsedByTeammate && (
                        <span className="absolute bottom-1 right-1 px-1 py-0.5 text-[9px] uppercase font-bold bg-black/80 text-amber-300 rounded">
                          Used
                        </span>
                      )}
                    </div>
                    <div className="w-full px-2 py-1.5 text-center">
                      <div className="font-broadcast font-bold text-xs uppercase tracking-wider text-white truncate">
                        {agent.displayName}
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {agent.roleName}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-zinc-800 bg-[#0d0d10] flex items-center justify-between text-xs text-zinc-400">
          <span>
            Click an agent to immediately{" "}
            <strong className="text-white">
              {directLock ? "Lock + Trigger OBS FX" : "Hover Pick on OBS"}
            </strong>
            .
          </span>
          {onClear && currentAgentId && (
            <button
              type="button"
              onClick={() => {
                onClear();
                onClose();
              }}
              className="text-rose-400 hover:text-rose-300 font-medium transition-colors"
            >
              Clear Slot
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
