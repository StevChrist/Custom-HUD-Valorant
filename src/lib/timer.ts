import type { PickTimerState, TimerDisplayFormat } from "@/types/overlay";

/**
 * Computes exact live remaining seconds (floating point) from timestamped PickTimerState.
 */
export function getLiveRemainingSeconds(
  timer: PickTimerState,
  nowMs = Date.now()
): number {
  if (!timer.running || timer.startedAt === null) {
    return Math.max(0, timer.remainingSeconds);
  }
  const elapsedSec = Math.max(0, (nowMs - timer.startedAt) / 1000);
  return Math.max(0, timer.remainingSeconds - elapsedSec);
}

/**
 * Formats seconds for Valorant broadcast display.
 * - "seconds": integer ceiling seconds (e.g. "80", "09", "00")
 * - "mmss": MM:SS format (e.g. "01:20", "00:09")
 */
export function formatBroadcastTimer(
  remainingSeconds: number,
  format: TimerDisplayFormat
): string {
  const whole = Math.max(0, Math.ceil(remainingSeconds));
  if (format === "mmss") {
    const mins = Math.floor(whole / 60);
    const secs = whole % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return whole < 10 ? `0${whole}` : String(whole);
}
