import { formatFull } from "./pacific";
import type { DailyLogCoverage } from "./types";

export interface CoverageNote {
  /** "complete" when every episode the query could match was checked. */
  level: "complete" | "partial";
  lines: string[];
}

/**
 * Plain statement of which episodes were checked for the selected day. The
 * API cannot filter by discovery time, so the log never implies more coverage
 * than the scan had.
 */
export function describeCoverage(c: DailyLogCoverage): CoverageNote {
  const ceiling = c.publishedCeiling ? new Date(c.publishedCeiling) : null;
  const plural = (n: number) => (n === 1 ? "episode" : "episodes");
  const lines: string[] = [];

  if (c.exhausted) {
    lines.push(
      ceiling
        ? `Coverage: all ${c.total} ${plural(c.total)} with a feed publish time before ${formatFull(ceiling)} were checked.`
        : `Coverage: all ${c.total} ${plural(c.total)} were checked.`,
    );
  } else {
    const floor = c.publishedFloor ? ` back to a feed publish time of ${formatFull(new Date(c.publishedFloor))}` : "";
    const scope = ceiling ? ` published before ${formatFull(ceiling)}` : "";
    lines.push(
      `Coverage incomplete: checked the ${c.scanned} most recently published of ${c.total} ${plural(c.total)}${scope}${floor} ` +
        `(limit ${c.pageLimit} pages). An episode published earlier but discovered on this day will not appear; ` +
        "the API cannot filter by discovery time.",
    );
  }
  if (ceiling) {
    lines.push("Episodes with no feed publish time, or one later than that bound, were not checked.");
  }
  return { level: c.exhausted && !ceiling ? "complete" : "partial", lines };
}
