// Port of the Flutter daily log StatusChip: raw pipeline value, uppercased,
// outlined in a color derived from the value. No remapping of meanings.

import { statusSlug, type ArrivedStatus } from "@/lib/status";

export function statusTone(status: string): "error" | "success" | "neutral" | "warning" {
  const s = status.toLowerCase();
  if (s.includes("fail") || s.includes("error")) return "error";
  if (["ready", "completed", "complete", "done", "sent", "generated", "approved"].includes(s)) return "success";
  if (s === "pending" || s === "queued" || s === "new") return "neutral";
  return "warning";
}

export function StatusChip({ status }: { status: string | null }) {
  if (!status) return <span className="sw-missing" aria-label="not set">—</span>;
  return <span className={`sw-chip sw-chip--${statusTone(status)}`}>{status.replaceAll("_", " ").toUpperCase()}</span>;
}

/** The single derived Daily Log status, with the signals behind it as a tooltip. */
export function DerivedStatusChip({ status, reason }: { status: ArrivedStatus; reason: string }) {
  return (
    <span className={`sw-status sw-status--${statusSlug(status)}`} title={reason} data-testid="derived-status">
      {status}
    </span>
  );
}
