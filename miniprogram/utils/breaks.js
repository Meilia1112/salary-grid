const { money, pad } = require("./format");
const { formatClock } = require("./calculations");

function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}
function dateKey(date) {
  return `${monthKey(date)}-${pad(date.getDate())}`;
}
function timeLabel(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
function timestampLabel(value) {
  const date = new Date(value);
  return `${dateKey(date)} ${timeLabel(date)}`;
}

// Amounts are the values saved at settlement, never recalculated from today's salary.
function getBreakHistory(sessions, month = monthKey(), privacy = false) {
  const rows = (sessions || []).filter(row => row && Number.isFinite(Number(row.startedAt)))
    .filter(row => monthKey(new Date(Number(row.startedAt))) === month)
    .slice().sort((a, b) => Number(b.startedAt) - Number(a.startedAt));
  let seconds = 0, earned = 0;
  const groups = [];
  rows.forEach((row, index) => {
    const start = new Date(Number(row.startedAt));
    const duration = Math.max(0, Number(row.durationSeconds) || 0);
    const amount = Number.isFinite(Number(row.earned)) ? Number(row.earned) : 0;
    const end = new Date(Number(row.endedAt) || start.getTime() + duration * 1000);
    const date = dateKey(start);
    const endText = dateKey(end) === date ? timeLabel(end) : timestampLabel(end.getTime());
    let group = groups[groups.length - 1];
    if (!group || group.date !== date) {
      group = { date, dateText: `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日`, items: [] };
      groups.push(group);
    }
    group.items.push({
      id: row.id || `break-${row.startedAt}-${index}`,
      timeText: `${timeLabel(start)} — ${endText}`,
      durationText: formatClock(duration), amountText: money(amount, privacy)
    });
    seconds += duration;
    earned += amount;
  });
  return { groups, count: rows.length, seconds, earned, durationText: formatClock(seconds), amountText: money(earned, privacy) };
}

function getActiveBreak(state, now = Date.now(), perSecond = 0) {
  const startedAt = Number(state.activeBreakStartedAt);
  const active = Number.isFinite(startedAt) && startedAt > 0;
  const seconds = active ? Math.max(0, Math.floor((Number(now) - startedAt) / 1000)) : 0;
  return {
    active, seconds, durationText: formatClock(seconds),
    startedText: active ? timestampLabel(startedAt) : "",
    amountText: money(seconds * perSecond, state.privacyMode)
  };
}

module.exports = { monthKey, getBreakHistory, getActiveBreak };
