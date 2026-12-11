"use client";

import React, { useEffect, useRef, useState } from "react";

interface SyncedTextInputProps {
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  className?: string;
  debounceMs?: number;
  ariaLabel?: string;
}

/**
 * Controlled text input optimized for SSE real-time apps:
 * prevents cursor jumps during fast typing while still pushing live updates smoothly.
 */
export function SyncedTextInput({
  value,
  onCommit,
  placeholder,
  className = "",
  debounceMs = 140,
  ariaLabel,
}: SyncedTextInputProps) {
  const [localValue, setLocalValue] = useState(value);
  const focusedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestCommittedRef = useRef(value);

  useEffect(() => {
    latestCommittedRef.current = value;
    if (!focusedRef.current) {
      setLocalValue(value);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const flush = (next: string) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (next !== latestCommittedRef.current) {
      latestCommittedRef.current = next;
      onCommit(next);
    }
  };

  return (
    <input
      type="text"
      value={localValue}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onBlur={() => {
        focusedRef.current = false;
        flush(localValue);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          flush(localValue);
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => {
        const next = e.target.value;
        setLocalValue(next);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          flush(next);
        }, debounceMs);
      }}
      className={className}
    />
  );
}
