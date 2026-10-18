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

/**
 * Stored "HH:MM:SS" headline timecode (WO-346 Podcast v2 rows) -> the same "M:SS" or
 * "H:MM:SS" display form as the board and the newsroom sheet. Returns null for missing or
 * malformed input; a timecode is never estimated.
 */
export function formatClock(tc: string | null | undefined): string | null {
  if (typeof tc !== "string") return null;
  const m = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(tc.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  const ss = Number(m[3]);
  if (mm > 59 || ss > 59) return null;
  return h > 0 ? `${h}:${m[2]}:${m[3]}` : `${mm}:${m[3]}`;
}
