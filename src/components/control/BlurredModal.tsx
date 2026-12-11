"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";

interface BlurredModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
}

/**
 * Reusable centered pop-up modal with blurred dark backdrop (never full-page).
 * Responsive across Desktop, iPad, and Phone; closes via ESC, backdrop click, or X button.
 */
export function BlurredModal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  headerActions,
  maxWidthClass = "max-w-4xl",
  children,
}: BlurredModalProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-md animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[86vh] flex flex-col rounded-2xl bg-[#111114] border border-zinc-800 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Modal Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-800 bg-[#0d0d10] flex items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            {icon && <div className="shrink-0 mt-0.5 sm:mt-0">{icon}</div>}
            <div className="min-w-0">
              <h3 className="font-broadcast font-bold uppercase text-sm sm:text-base tracking-wider text-white truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors"
              aria-label={`Close ${title}`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}
