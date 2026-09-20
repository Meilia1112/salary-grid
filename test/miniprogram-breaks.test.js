import test from "node:test";
import assert from "node:assert/strict";
import breaks from "../miniprogram/utils/breaks.js";

const at = (month, day, hour = 10, minute = 0, second = 0) => new Date(2026, month - 1, day, hour, minute, second).getTime();
test("break history groups and sorts sessions, preserves seconds and settled amounts", () => {
  const rows = [
    { id: "old", startedAt: at(8, 31), durationSeconds: 50, earned: 99 },
    { id: "morning", startedAt: at(9, 18, 9), endedAt: at(9, 18, 9, 1, 5), durationSeconds: 65, earned: 1.25 },
    { id: "afternoon", startedAt: at(9, 18, 15), durationSeconds: 3661, earned: 20.75 },
    { id: "latest", startedAt: at(9, 19), durationSeconds: 3, earned: 0.04 }
  ];
  const history = breaks.getBreakHistory(rows, "2026-09");
  assert.equal(history.count, 3);
  assert.equal(history.durationText, "01:02:09");
  assert.equal(history.amountText, "¥22.04");
  assert.deepEqual(history.groups.map(g => g.date), ["2026-09-19", "2026-09-18"]);
  assert.deepEqual(history.groups[1].items.map(r => r.id), ["afternoon", "morning"]);
  assert.equal(history.groups[1].items[0].timeText, "15:00:00 — 16:01:01");
  assert.equal(history.groups[1].items[1].durationText, "00:01:05");
  assert.deepEqual(rows.map(r => r.id), ["old", "morning", "afternoon", "latest"]);
});

test("overnight breaks keep the complete end date and belong to their starting month", () => {
  const rows = [{ startedAt: at(9, 30, 23, 59), endedAt: at(10, 1, 0, 1), durationSeconds: 120, earned: 2 }];
  assert.equal(breaks.getBreakHistory(rows, "2026-09").groups[0].items[0].timeText, "23:59:00 — 2026-10-01 00:01:00");
  assert.equal(breaks.getBreakHistory(rows, "2026-10").count, 0);
});

test("privacy hides totals, every saved amount and the live amount", () => {
  const rows = [{ startedAt: at(9, 20), durationSeconds: 75, earned: 1.23 }];
  const history = breaks.getBreakHistory(rows, "2026-09", true);
  assert.equal(history.amountText, "¥ ••••");
  assert.equal(history.groups[0].items[0].amountText, "¥ ••••");
  const active = breaks.getActiveBreak({ activeBreakStartedAt: at(9, 20), privacyMode: true }, at(9, 20, 10, 1, 15), 0.01);
  assert.equal(active.durationText, "00:01:15");
  assert.equal(active.amountText, "¥ ••••");
});

test("live breaks resume from timestamps, stay separate from saved totals and clamp clock rollback", () => {
  const state = { activeBreakStartedAt: at(9, 20), breakSessions: [] };
  assert.equal(breaks.getActiveBreak(state, at(9, 20, 10, 5, 9), 0.02).amountText, "¥6.18");
  assert.equal(breaks.getBreakHistory(state.breakSessions, "2026-09").count, 0);
  assert.equal(breaks.getActiveBreak(state, at(9, 20, 9), 0.02).durationText, "00:00:00");
  assert.equal(breaks.getActiveBreak({ activeBreakStartedAt: null }).active, false);
});
