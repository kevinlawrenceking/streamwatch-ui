import { render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HeadlineCard } from "@/components/HeadlineCard";
import { fromBoard } from "@/lib/server/headlines";
import type { HeadlineItem } from "@/lib/types";

// Stage B GREEN display: numeric heat beside the band for a scored row; an unscored row
// never claims a band ("Heat Low"); "Unscored" and "Needs Verification" are preserved.

const board = fromBoard([
  // unscored v2 row: the API defaults a missing heat_band to "blue"
  { rank: 1, headline: "Unscored v2", heat_score: null, heat_band: "blue", timecode_start: "00:01:36", origin: "podcast_v2", evidence_status: "available", needs_verification: true },
  // Stage B scored v2 rows (RED / ORANGE / below ORANGE -> band NULL -> "blue")
  { rank: 2, headline: "Scored red", heat_score: 0.1843, heat_band: "red", origin: "podcast_v2", needs_verification: true, fact_statement: "Guest says the tour was cancelled." },
  { rank: 3, headline: "Scored orange", heat_score: 0.1299, heat_band: "orange", origin: "podcast_v2", needs_verification: true },
  { rank: 4, headline: "Scored low", heat_score: 0, heat_band: "blue", origin: "podcast_v2", needs_verification: true },
]);

function card(item: HeadlineItem) {
  const { container } = render(<HeadlineCard item={item} index={0} onCopy={() => {}} />);
  return within(container.querySelector("article") as HTMLElement);
}

describe("Stage B heat display", () => {
  it("carries the numeric heat from the board, null when unscored", () => {
    expect(board.map((h) => [h.scored, h.heatScore])).toEqual([
      [false, null], [true, 0.1843], [true, 0.1299], [true, 0],
    ]);
  });

  it("never labels an unscored headline Heat Low", () => {
    const c = card(board[0]);
    expect(c.queryByTestId("heat")).toBeNull();
    expect(c.queryByText(/Heat/)).toBeNull();
    expect(c.getByTestId("unscored")).toHaveTextContent("Unscored");
    expect(c.getByText("Needs Verification")).toBeInTheDocument();
    expect(c.getByText("1").className).toContain("sw-band--none");
  });

  it.each([
    [1, "Heat High · 0.184", "red"],
    [2, "Heat Medium · 0.130", "orange"],
    [3, "Heat Low · 0.000", "blue"],
  ])("shows band and numeric heat for scored row %i", (i, text, band) => {
    const c = card(board[i]);
    expect(c.getByTestId("heat")).toHaveTextContent(text);
    expect(c.getByTestId("heat").className).toContain(`sw-band--${band}`);
    expect(c.queryByTestId("unscored")).toBeNull();
    expect(c.getByText("Needs Verification")).toBeInTheDocument();
  });

  it("keeps the band-only pill for sources with no numeric heat", () => {
    const c = card({ key: "k", rank: 1, headline: "Legacy", timecode: null, heatBand: "red", signals: [], needsVerification: false, factStatement: null, quote: null, status: null, speaker: null, sensitivity: null });
    expect(c.getByTestId("heat")).toHaveTextContent(/^Heat High$/);
  });
});
