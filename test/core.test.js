import assert from "node:assert/strict";
import test from "node:test";
import { ago, calendarSpan, daysBetween, decodeCode, distanceBetween, distanceKm, encodeCode, spanText } from "../docs/core.js";

const token = "a1".repeat(32);

test("a code survives the round trip, bare or as a link", () => {
  const code = { host: "abcdefgh.supabase.co", key: "sb_publishable_Ab-9_x", token };
  assert.deepEqual(decodeCode(encodeCode(code)), code);
  assert.deepEqual(decodeCode(` https://me.github.io/General/#${encodeCode(code)}\n`), code);
});

test("other text is not a code", () => {
  for (const text of [null, "", "hello", `evil.example.com~key~${token}`, `x.supabase.co.evil.com~key~${token}`, "abc.supabase.co~key~short"]) {
    assert.equal(decodeCode(text), null, String(text));
  }
});

test("days count calendar days, across leap years and clock changes", () => {
  assert.equal(daysBetween("2024-02-28", "2024-03-01"), 2);
  assert.equal(daysBetween("2026-03-07", "2026-03-09"), 2);
  assert.equal(daysBetween("2026-12-31", "2026-12-31"), 0);
  assert.equal(daysBetween("2026-12-31", "2026-12-30"), -1);
});

test("calendar span reads the way people count", () => {
  const span = (a, b) => spanText(calendarSpan(a, b));
  assert.equal(span("2023-09-14", "2026-12-31"), "3 years, 3 months, 17 days");
  assert.equal(span("2024-02-29", "2025-02-28"), "11 months, 30 days");
  assert.equal(span("2024-01-31", "2024-03-01"), "1 month, 1 day");
  assert.equal(span("2025-12-31", "2026-12-31"), "1 year");
  assert.equal(span("2026-12-31", "2026-12-31"), "0 days");
});

test("span parts always stay in range", () => {
  for (let start = 0; start < 800; start += 7) {
    for (let length = 0; length < 900; length += 11) {
      const day = (n) => new Date(Date.UTC(2023, 0, 1 + n)).toISOString().slice(0, 10);
      const { years, months, days } = calendarSpan(day(start), day(start + length));
      assert.ok(years >= 0 && months >= 0 && months < 12 && days >= 0 && days <= 31, `${day(start)} + ${length}`);
    }
  }
});

test("distance", () => {
  const london = { lat: 51.51, lon: -0.13, miles: false };
  const newYork = { lat: 40.71, lon: -74.01, miles: true };
  assert.ok(Math.abs(distanceKm(london, newYork) - 5570) < 10);
  assert.equal(distanceBetween(newYork, london).unit, "miles");
  assert.ok(Math.abs(distanceBetween(newYork, london).value - 3461) < 8);
  assert.equal(distanceBetween(london, { ...london, lon: -0.14 }).near, true);
  assert.equal(distanceBetween(london, { lat: null, lon: null }), null);
  // Across the date line is a short hop, not a trip around the world.
  assert.ok(distanceKm({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 }) < 112);
});

test("ago", () => {
  const now = 1e12;
  assert.equal(ago(now + 5000, now), "just now");
  assert.equal(ago(now - 5 * 60000, now), "5 min ago");
  assert.equal(ago(now - 3600000, now), "1 hour ago");
  assert.equal(ago(now - 50 * 3600000, now), "2 days ago");
});
