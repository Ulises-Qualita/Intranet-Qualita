import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compact, dollars, fileSize, greeting, longDate, money, orDash, percent, ratio, relativeTime, safeDiv, shortDate, syncedAt, todayISO } from "@/lib/format";

beforeEach(() => {
  vi.useFakeTimers();
  // 15/10/2026 01:30 en Argentina (todavía 15 en UTC 04:30).
  vi.setSystemTime(new Date("2026-10-15T04:30:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("números", () => {
  it("compact", () => {
    expect(compact(950)).toBe("950");
    expect(compact(1_250)).toBe("1,3K");
    expect(compact(12_400)).toBe("12K");
    expect(compact(2_500_000)).toBe("2,5M");
    expect(compact(-12_400)).toBe("-12K");
  });
  it("compact no muestra 1.000K en el borde del millón", () => {
    expect(compact(999_950)).toBe("1M");
  });
  it("money / dollars / percent / ratio", () => {
    expect(money(1234567)).toBe("$1.234.567");
    expect(money(12.345, 2)).toBe("$12,35");
    expect(dollars(1500)).toBe("U$D 1.500");
    expect(percent(12.34)).toBe("12,3%");
    expect(ratio(3.456)).toBe("3,5x");
  });
  it("fileSize", () => {
    expect(fileSize(null)).toBe("—");
    expect(fileSize(500)).toBe("500 B");
    expect(fileSize(860_000)).toBe("840 KB");
    expect(fileSize(13_000_000)).toBe("12 MB");
    expect(fileSize(5 * 1024 ** 4)).toBe("5.120 GB");
  });
  it("safeDiv / orDash", () => {
    expect(safeDiv(10, 0)).toBeNull();
    expect(safeDiv(10, 4)).toBe(2.5);
    expect(orDash(null, money)).toBe("—");
  });
});

describe("fechas en hora de Argentina", () => {
  it("todayISO usa Argentina, no UTC", () => {
    vi.setSystemTime(new Date("2026-10-16T02:00:00Z")); // 23 h del 15 en AR
    expect(todayISO()).toBe("2026-10-15");
  });
  it("shortDate / longDate", () => {
    expect(shortDate("2026-09-01")).toBe("1 sept");
    expect(longDate("2026-09-01")).toBe("1 de sept de 2026");
  });
  it("syncedAt", () => {
    vi.setSystemTime(new Date("2026-10-15T15:00:00Z"));
    expect(syncedAt("2026-10-15T11:12:00Z")).toBe("hoy a las 08:12 hs");
    expect(syncedAt("2026-10-15T02:40:00Z")).toBe("ayer a las 23:40 hs");
    expect(syncedAt("2026-09-12T11:12:00Z")).toBe("el 12 sept a las 08:12 hs");
  });
  it("relativeTime", () => {
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    expect(relativeTime(ago(10_000))).toBe("recién");
    expect(relativeTime(ago(45 * 60_000))).toBe("hace 45m");
    expect(relativeTime(ago(5 * 3_600_000))).toBe("hace 5h");
    expect(relativeTime(ago(30 * 3_600_000))).toBe("ayer");
    expect(relativeTime(ago(10 * 86_400_000))).toBe("hace 10 días");
  });
  it("greeting según la hora de Argentina", () => {
    vi.setSystemTime(new Date("2026-10-15T11:00:00Z")); // 08 h
    expect(greeting()).toBe("Buen día");
    vi.setSystemTime(new Date("2026-10-15T18:00:00Z")); // 15 h
    expect(greeting()).toBe("Buenas tardes");
    vi.setSystemTime(new Date("2026-10-16T01:00:00Z")); // 22 h
    expect(greeting()).toBe("Buenas noches");
  });
});
