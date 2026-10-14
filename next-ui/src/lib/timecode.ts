/**
 * Transcript offset in milliseconds -> "M:SS" or "H:MM:SS", matching the
 * server's headline-board approx_start_time format. Returns null for
 * missing, negative or non-finite input.
 */
export function formatOffsetMs(ms: number | null | undefined): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
