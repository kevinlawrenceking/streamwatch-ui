import { describe, expect, it } from "vitest";

import { addDays, dayLabel, dayTzAbbreviation, formatTime, isValidYmd, pacificDayBounds, pacificYmd, tzAbbreviation } from "@/lib/pacific";

const HOUR = 3600 * 1000;

describe("Pacific day boundaries", () => {
  it("maps instants either side of PDT midnight to the right day", () => {
    // 2026-10-09 00:00 PDT = 07:00Z
    expect(pacificYmd(new Date("2026-10-09T06:59:59.999Z"))).toBe("2026-10-08");
    expect(pacificYmd(new Date("2026-10-09T07:00:00.000Z"))).toBe("2026-10-09");
  });

  it("maps instants either side of PST midnight to the right day", () => {
    // 2026-12-01 00:00 PST = 08:00Z
    expect(pacificYmd(new Date("2026-12-01T07:59:59.999Z"))).toBe("2026-11-30");
    expect(pacificYmd(new Date("2026-12-01T08:00:00.000Z"))).toBe("2026-12-01");
  });

  it("returns a 24-hour half-open day on an ordinary date", () => {
    const { start, end } = pacificDayBounds("2026-10-08");
    expect(start.toISOString()).toBe("2026-10-08T07:00:00.000Z");
    expect(end.toISOString()).toBe("2026-10-09T07:00:00.000Z");
  });

  it("returns a 23-hour day when DST starts (2026-03-08)", () => {
    const { start, end } = pacificDayBounds("2026-03-08");
    expect(start.toISOString()).toBe("2026-03-08T08:00:00.000Z");
    expect(end.toISOString()).toBe("2026-03-09T07:00:00.000Z");
    expect(end.getTime() - start.getTime()).toBe(23 * HOUR);
  });

  it("returns a 25-hour day when DST ends (2026-11-01)", () => {
    const { start, end } = pacificDayBounds("2026-11-01");
    expect(start.toISOString()).toBe("2026-11-01T07:00:00.000Z");
    expect(end.toISOString()).toBe("2026-11-02T08:00:00.000Z");
    expect(end.getTime() - start.getTime()).toBe(25 * HOUR);
  });

  it("keeps the repeated 01:xx hour on Nov 1 inside that day", () => {
    // 01:30 PDT (08:30Z) and 01:30 PST (09:30Z) are both Nov 1.
    expect(pacificYmd(new Date("2026-11-01T08:30:00Z"))).toBe("2026-11-01");
    expect(pacificYmd(new Date("2026-11-01T09:30:00Z"))).toBe("2026-11-01");
    expect(tzAbbreviation(new Date("2026-11-01T08:30:00Z"))).toBe("PDT");
    expect(tzAbbreviation(new Date("2026-11-01T09:30:00Z"))).toBe("PST");
  });

  it("crosses month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(pacificYmd(new Date("2027-01-01T07:59:59Z"))).toBe("2026-12-31");
  });

  it("formats Pacific display values", () => {
    expect(formatTime(new Date("2026-10-08T18:13:12Z"))).toBe("11:13:12");
    expect(dayLabel("2026-10-08")).toBe("Thu, Oct 8, 2026");
    expect(dayTzAbbreviation("2026-10-08")).toBe("PDT");
    expect(dayTzAbbreviation("2026-12-08")).toBe("PST");
  });

  it("validates calendar days", () => {
    expect(isValidYmd("2026-02-29")).toBe(false);
    expect(isValidYmd("2028-02-29")).toBe(true);
    expect(isValidYmd("2026-10-9")).toBe(false);
    expect(isValidYmd(null)).toBe(false);
  });
});
