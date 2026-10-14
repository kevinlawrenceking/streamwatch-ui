import { describe, expect, it } from "vitest";

import { formatAgo, formatClock, formatClockSeconds } from "@/lib/pacific";
import { guestNames, toRow } from "@/lib/server/dailyLog";
import { fromBoard } from "@/lib/server/headlines";
import { deriveStatus, headlineCountDisplay, summarize, type HeadlineCount } from "@/lib/status";
import type { DailyLogRow } from "@/lib/types";

const base: DailyLogRow = {
  id: "e1",
  podcastId: "p1",
  podcastName: "Backstage Hour",
  title: "After the finale",
  description: null,
  arrivedAt: "2026-10-08T18:13:12.000Z",
  arrivalFromCreatedAt: false,
  publishedAt: null,
  processingStatus: "detected",
  transcriptStatus: "pending",
  headlineStatus: "pending",
  notificationStatus: null,
  source: "rss",
  platformType: "audio",
  youtubeVideoId: null,
  platformEpisodeUrl: null,
  guestNames: [],
};

const known = (count: number): HeadlineCount => ({ state: "known", count, source: "headline-board" });

describe("deriveStatus", () => {
  it("is Headlines Found only when a headline endpoint returned headlines, regardless of editorial pending", () => {
    expect(deriveStatus(base, known(3)).status).toBe("Headlines Found");
    expect(deriveStatus(base, known(3)).reason).toMatch(/3 generated headlines returned by headline-board\. Usability is not verified/);
    expect(deriveStatus({ ...base, headlineStatus: "approved", processingStatus: "completed" }, known(0)).status).not.toBe("Headlines Found");
  });

  it("labels a positive count provisionally, because the API exposes no candidate validity", () => {
    // Board items as returned for invalid-verdict rows after WO-293: headline text
    // present, needs_verification true, and no verdict field in the JSON.
    const invalidOnly = fromBoard([
      { rank: 1, headline: "Invalid-verdict candidate one", needs_verification: true },
      { rank: 2, headline: "Invalid-verdict candidate two", needs_verification: true },
    ]);
    expect(invalidOnly).toHaveLength(2);
    const d = deriveStatus(base, known(invalidOnly.length));
    expect(d.status).toBe("Headlines Found");
    expect(d.status).not.toMatch(/ready|usable|valid|approved/i);
    expect(d.reason).toMatch(/Usability is not verified/);
  });

  it("keeps every returned nonblank headline, valid unapproved and flagged alike (no needs_verification filter)", () => {
    const mixed = fromBoard([
      { rank: 1, headline: "Valid but unapproved", needs_verification: true },
      { rank: 2, headline: "Approved and verified", needs_verification: false },
      { rank: 3, headline: "   " },
      { rank: 4, headline: "Flagged candidate", needs_verification: true },
    ]);
    expect(mixed.map((h) => h.headline)).toEqual(["Valid but unapproved", "Approved and verified", "Flagged candidate"]);
    expect(mixed.map((h) => h.needsVerification)).toEqual([true, false, true]);
    expect(deriveStatus(base, known(mixed.length)).status).toBe("Headlines Found");
    expect(fromBoard([])).toEqual([]);
    expect(deriveStatus(base, known(0)).status).toBe("Detected");
  });

  it("never treats headline_status=pending as proof of zero, nor an unknown count as Headlines Found", () => {
    for (const count of [undefined, { state: "loading" } as const, { state: "error", message: "HTTP error 500" } as const]) {
      const d = deriveStatus(base, count);
      expect(d.status).toBe("Detected");
      expect(d.reason).not.toMatch(/returned no generated headlines/);
    }
    expect(deriveStatus(base, { state: "error", message: "HTTP error 500" }).reason).toMatch(/availability is unknown/);
  });

  it("reports Failed from any failed pipeline status unless usable headlines exist", () => {
    expect(deriveStatus({ ...base, processingStatus: "failed" }, known(0)).status).toBe("Failed");
    expect(deriveStatus({ ...base, transcriptStatus: "error" }, undefined).status).toBe("Failed");
    expect(deriveStatus({ ...base, headlineStatus: "failed" }, known(0)).reason).toMatch(/Headline generation: failed/);
    expect(deriveStatus({ ...base, processingStatus: "failed" }, known(2)).status).toBe("Headlines Found");
  });

  it("reports Processing only for in-progress pipeline values", () => {
    for (const processingStatus of ["transcribed", "transcript_ready", "reviewed", "clip_requested"]) {
      expect(deriveStatus({ ...base, processingStatus }, known(0)).status).toBe("Processing");
    }
    expect(deriveStatus({ ...base, headlineStatus: "generating" }, undefined).status).toBe("Processing");
    expect(deriveStatus({ ...base, transcriptStatus: "transcribing" }, undefined).status).toBe("Processing");
    // "pending" is also the not-started default, so it is not activity.
    expect(deriveStatus({ ...base, transcriptStatus: "pending" }, undefined).status).toBe("Detected");
    expect(deriveStatus({ ...base, processingStatus: "completed" }, known(0)).status).toBe("Detected");
    expect(deriveStatus({ ...base, processingStatus: null }, undefined).reason).toMatch(/No processing status reported/);
  });
});

describe("headlineCountDisplay", () => {
  it("shows a known count, including zero, and never shows unknown as zero", () => {
    expect(headlineCountDisplay(known(0))).toMatchObject({ text: "0", known: true });
    expect(headlineCountDisplay(known(7))).toMatchObject({ text: "7", known: true });
    expect(headlineCountDisplay({ state: "loading" })).toMatchObject({ text: "…", known: false });
    expect(headlineCountDisplay(undefined)).toMatchObject({ known: false });
    expect(headlineCountDisplay({ state: "error", message: "Forbidden" })).toMatchObject({ text: "—", title: "Unknown: Forbidden", known: false });
  });
});

describe("summarize", () => {
  it("counts With Headlines from evidence and reports unknown rows separately", () => {
    const rows = [base, { ...base, id: "e2" }, { ...base, id: "e3", processingStatus: "failed" }, { ...base, id: "e4", processingStatus: "transcribed" }];
    const counts = new Map<string, HeadlineCount>([
      ["e1", known(4)],
      ["e2", { state: "error", message: "HTTP error 500" }],
      ["e3", known(0)],
    ]);
    expect(summarize(rows, counts)).toEqual({
      arrived: 4,
      withHeadlines: 1,
      unknown: 2,
      byStatus: { "Headlines Found": 1, Processing: 1, Detected: 1, Failed: 1 },
    });
  });
});

describe("guest names", () => {
  it("accepts only an array of names, trimmed and de-duplicated", () => {
    expect(guestNames([" Dana Reyes ", "dana reyes", "Sam Ortiz", "", 7, null])).toEqual(["Dana Reyes", "Sam Ortiz"]);
    expect(guestNames("Dana Reyes")).toEqual([]);
    expect(guestNames({ names: ["Dana Reyes"] })).toEqual([]);
    expect(guestNames(undefined)).toEqual([]);
  });

  it("maps guest_names onto the row and never derives people from the title", () => {
    const e = { id: "e1", podcast_id: "p1", title: "Chris Brown Blasts Diamond", created_at: "2026-10-08T12:00:00Z", discovered_at: "2026-10-08T12:00:00Z" };
    expect(toRow(e, new Map()).guestNames).toEqual([]);
    expect(toRow({ ...e, guest_names: ["Chris Brown"] }, new Map()).guestNames).toEqual(["Chris Brown"]);
  });
});

describe("table time formatting", () => {
  it("formats Pacific 12-hour clock times and relative age", () => {
    expect(formatClock(new Date("2026-10-08T21:03:09Z"))).toBe("2:03 PM");
    expect(formatClock(new Date("2026-10-08T07:05:00Z"))).toBe("12:05 AM");
    expect(formatClock(new Date("2026-10-08T19:00:00Z"))).toBe("12:00 PM");
    expect(formatClockSeconds(new Date("2026-10-08T21:00:30Z"))).toBe("2:00:30 PM");
    const now = new Date("2026-10-08T22:22:00Z");
    expect(formatAgo(new Date("2026-10-08T21:00:00Z"), now)).toBe("1h 22m ago");
    expect(formatAgo(new Date("2026-10-08T22:21:40Z"), now)).toBe("just now");
    expect(formatAgo(new Date("2026-10-06T21:00:00Z"), now)).toBe("2d 1h ago");
  });
});
