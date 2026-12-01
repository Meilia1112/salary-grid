import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CONFIG,
  countWorkdaysInMonth,
  formatClock,
  formatWorkDuration,
  getAttendanceImpact,
  getAttendanceMonthSummary,
  getBreakSecondsForDate,
  getDayProgress,
  getGoalDeadlinePlan,
  getGoalProgress,
  getMaximumManualIdleMinutes,
  getMonthStats,
  getNetIncomeSummary,
  getRates,
  isWorkday,
  validateConfig
} from "../src/calculations.js";
import { getHolidayInfo, getScheduleMeta, supportedHolidayYears } from "../src/holiday-calendar.js";

const config = { ...DEFAULT_CONFIG, joinDate: "2020-01-01" };

test("calculates rates after excluding lunch break", () => {
  const rates = getRates({ ...config, salary: 22000 }, new Date(2026, 8, 1));
  assert.equal(rates.daily, 1000);
  assert.equal(rates.workDays, 22);
  assert.equal(rates.workSeconds, 8 * 3600);
  assert.equal(rates.hourly, 125);
});

test("pauses earnings during lunch", () => {
  const beforeLunch = getDayProgress(new Date(2026, 8, 17, 12, 0, 0), config);
  const duringLunch = getDayProgress(new Date(2026, 8, 17, 12, 45, 0), config);
  assert.equal(beforeLunch.workedSeconds, duringLunch.workedSeconds);
  assert.equal(duringLunch.status, "break");
});

test("caps earnings after work", () => {
  const result = getDayProgress(new Date(2026, 8, 17, 21, 0, 0), config);
  assert.equal(result.progress, 1);
  assert.equal(result.earned, getRates(config, new Date(2026, 8, 17)).daily);
  assert.equal(result.remainingSeconds, 0);
});

test("weekends do not earn", () => {
  const result = getDayProgress(new Date(2026, 8, 19, 11, 0, 0), config);
  assert.equal(result.status, "rest");
  assert.equal(result.earned, 0);
});

test("validates ordered shift times", () => {
  assert.equal(validateConfig(config), "");
  assert.match(validateConfig({ ...config, breakEnd: "19:00" }), /时间顺序/);
});

test("derives workdays from each calendar month", () => {
  assert.equal(countWorkdaysInMonth(new Date(2026, 8, 1)), 22);
  assert.equal(countWorkdaysInMonth(new Date(2026, 1, 1)), 16);
  assert.equal(countWorkdaysInMonth(new Date(2025, 0, 1)), 19);
});

test("uses statutory holidays and weekend makeup workdays", () => {
  assert.equal(isWorkday(new Date(2026, 0, 1)), false);
  assert.equal(isWorkday(new Date(2026, 0, 4)), true);
  assert.equal(isWorkday(new Date(2026, 1, 16)), false);
  assert.equal(isWorkday(new Date(2026, 1, 28)), true);
  const holiday = getDayProgress(new Date(2026, 8, 25, 11, 0, 0), config);
  assert.equal(holiday.status, "holiday");
  assert.match(holiday.label, /中秋节/);
});

test("uses the official 2027 holiday and makeup-workday schedule", () => {
  assert.equal(getScheduleMeta(2027).supported, true);
  assert.match(getScheduleMeta(2027).source, /content_7085101/);
  assert.deepEqual(supportedHolidayYears, [2025, 2026, 2027]);
  assert.deepEqual(getHolidayInfo(new Date(2027, 0, 1)), { type: "holiday", name: "元旦" });
  assert.deepEqual(getHolidayInfo(new Date(2027, 1, 5)), { type: "holiday", name: "春节" });
  assert.deepEqual(getHolidayInfo(new Date(2027, 5, 9)), { type: "holiday", name: "端午节" });
  assert.deepEqual(getHolidayInfo(new Date(2027, 8, 15)), { type: "holiday", name: "中秋节" });
  assert.equal(isWorkday(new Date(2027, 0, 31)), true);
  assert.equal(isWorkday(new Date(2027, 1, 14)), true);
  assert.equal(isWorkday(new Date(2027, 4, 8)), true);
  assert.equal(isWorkday(new Date(2027, 8, 26)), true);
  assert.equal(isWorkday(new Date(2027, 9, 9)), true);
  assert.equal(countWorkdaysInMonth(new Date(2027, 1, 1)), 15);
});

test("does not count salary before the employment date", () => {
  const joined = { ...config, salary: 22000, joinDate: "2026-09-14" };
  const before = getDayProgress(new Date(2026, 8, 11, 18, 0, 0), joined);
  const month = getMonthStats(new Date(2026, 8, 1), joined, new Date(2026, 8, 30, 18, 0, 0));
  assert.equal(before.status, "not-employed");
  assert.equal(before.earned, 0);
  assert.equal(month.eligibleWorkdays, 13);
  assert.equal(month.expected, 13000);
});

test("projects a wish-list goal from its daily contribution", () => {
  const item = { price: 500, dailyContribution: 50, createdAt: new Date(2026, 8, 14).getTime() };
  const goal = getGoalProgress(item, config, new Date(2026, 8, 17, 18, 0, 0));
  assert.equal(goal.allocated, 200);
  assert.equal(goal.remainingWorkdays, 6);
  assert.equal(goal.targetDate.toDateString(), new Date(2026, 8, 24).toDateString());
});

test("calculates daily and monthly contributions for a target date", () => {
  const now = new Date(2026, 8, 17, 18, 0, 0);
  const item = {
    price: 300,
    dailyContribution: 0,
    baseAllocated: 0,
    planStartedAt: now.getTime(),
    createdAt: now.getTime()
  };
  const plan = getGoalDeadlinePlan(item, config, "2026-09-24", now);
  assert.equal(plan.possible, true);
  assert.equal(plan.remainingWorkdays, 6);
  assert.equal(plan.requiredDaily, 50);
  assert.equal(plan.currentMonthAmount, 300);
  assert.equal(plan.averageMonthly, 300);
  assert.equal(plan.monthlySchedule.reduce((sum, entry) => sum + entry.amount, 0), 300);
});

test("finishes a deadline plan on the last workday before a rest-day target", () => {
  const now = new Date(2026, 8, 17, 18, 0, 0);
  const item = {
    price: 100,
    dailyContribution: 0,
    baseAllocated: 0,
    planStartedAt: now.getTime(),
    createdAt: now.getTime()
  };
  const plan = getGoalDeadlinePlan(item, config, "2026-09-19", now);
  assert.equal(plan.possible, true);
  assert.equal(plan.remainingWorkdays, 1);
  assert.equal(plan.requiredDaily, 100);
  assert.equal(plan.contributionDate.toDateString(), new Date(2026, 8, 18).toDateString());
});

test("preserves accumulated money when a goal plan restarts", () => {
  const startedAt = new Date(2026, 8, 18, 9, 0, 0);
  const item = {
    price: 500,
    dailyContribution: 25,
    baseAllocated: 200,
    planStartedAt: startedAt.getTime(),
    createdAt: new Date(2026, 8, 14).getTime()
  };
  const goal = getGoalProgress(item, config, startedAt);
  assert.equal(goal.allocated, 200);
  assert.equal(goal.remaining, 300);
});

test("deducts daily and monthly expenses from net income", () => {
  const salaryConfig = { ...config, salary: 22000 };
  const expenses = [
    { amount: 100, frequency: "daily" },
    { amount: 2200, frequency: "monthly" }
  ];
  const net = getNetIncomeSummary(expenses, salaryConfig, new Date(2026, 8, 17, 18, 0, 0));
  assert.equal(net.dailyExpenses, 100);
  assert.equal(net.monthlyExpenses, 2200);
  assert.equal(net.deductionsPerWorkday, 200);
  assert.equal(net.dailyNet, 800);
  assert.equal(net.monthlyNet, 17600);
  assert.equal(net.earnedNetToday, 800);
});

test("prorates net income from the employment date in the first month", () => {
  const joined = { ...config, salary: 22000, joinDate: "2026-09-14" };
  const expenses = [
    { amount: 100, frequency: "daily" },
    { amount: 1300, frequency: "monthly" }
  ];
  const net = getNetIncomeSummary(expenses, joined, new Date(2026, 8, 17, 18, 0, 0));
  assert.equal(net.expenseWorkdays, 13);
  assert.equal(net.monthlySharePerWorkday, 100);
  assert.equal(net.dailyNet, 800);
  assert.equal(net.monthlyNet, 10400);
});

test("deducts everyday expenses on calendar days and commute on workdays", () => {
  const salaryConfig = { ...config, salary: 22000 };
  const expenses = [
    { amount: 100, frequency: "daily", dailyMode: "workday" },
    { amount: 50, frequency: "daily", dailyMode: "calendar-day" },
    { amount: 2200, frequency: "monthly" }
  ];
  const net = getNetIncomeSummary(expenses, salaryConfig, new Date(2026, 8, 17, 18, 0, 0));
  assert.equal(net.expenseWorkdays, 22);
  assert.equal(net.expenseCalendarDays, 30);
  assert.equal(net.workdayDailyExpenses, 100);
  assert.equal(net.calendarDailyExpenses, 50);
  assert.equal(net.monthlyNet, 16100);
  assert.equal(Math.round(net.dailyNet * 100), 73182);
});

test("formats durations", () => {
  assert.equal(formatClock(3661), "01:01:01");
  assert.equal(formatWorkDuration(3661), "1 小时 2 分钟");
});

test("records leave hours only on employed workdays", () => {
  const workday = getAttendanceImpact({
    date: "2026-09-15",
    leaveEnabled: true,
    leaveHours: 4
  }, config);
  const holiday = getAttendanceImpact({
    date: "2026-09-25",
    leaveEnabled: true,
    leaveHours: 8
  }, config);
  assert.equal(workday.leaveHours, 4);
  assert.equal(holiday.leaveHours, 0);
});

test("records overtime hours on a statutory holiday", () => {
  const result = getAttendanceImpact({
    date: "2026-09-25",
    overtimeEnabled: true,
    overtimeHours: 3
  }, config);
  assert.equal(result.overtimeHours, 3);
});

test("separates future attendance plans in the monthly summary", () => {
  const records = [
    { date: "2026-09-15", leaveEnabled: true, leaveHours: 4 },
    { date: "2026-09-19", overtimeEnabled: true, overtimeHours: 2 },
    { date: "2026-09-30", overtimeEnabled: true, overtimeHours: 3 }
  ];
  const summary = getAttendanceMonthSummary(records, new Date(2026, 8, 1), config, new Date(2026, 8, 20, 12, 0, 0));
  assert.equal(summary.leaveHours, 4);
  assert.equal(summary.overtimeHours, 5);
  assert.equal(summary.futureCount, 1);
  assert.equal(summary.plannedOvertimeHours, 3);
  assert.equal(summary.recordCount, 3);
});

test("combines synced break sessions with manually supplemented idle time", () => {
  const first = new Date(2026, 8, 15, 10, 0, 0).getTime();
  const second = new Date(2026, 8, 15, 15, 0, 0).getTime();
  const sessions = [
    { startedAt: first, durationSeconds: 10 * 60 },
    { startedAt: second, durationSeconds: 15 * 60 }
  ];
  const syncedSeconds = getBreakSecondsForDate(sessions, "2026-09-15");
  const record = { date: "2026-09-15", idleEnabled: true, idleManualMinutes: 30 };
  const impact = getAttendanceImpact(record, config, record.date, syncedSeconds);
  const syncedOnly = getAttendanceMonthSummary([], new Date(2026, 8, 1), config, new Date(2026, 8, 20), sessions);
  const summary = getAttendanceMonthSummary([record], new Date(2026, 8, 1), config, new Date(2026, 8, 20), sessions);
  const restDay = getAttendanceImpact({ date: "2026-09-19", idleEnabled: true, idleManualMinutes: 30 }, config, "2026-09-19", 600);
  assert.equal(syncedSeconds, 25 * 60);
  assert.equal(impact.syncedIdleMinutes, 25);
  assert.equal(impact.manualIdleMinutes, 30);
  assert.equal(impact.idleMinutes, 55);
  assert.equal(syncedOnly.idleMinutes, 25);
  assert.equal(summary.idleMinutes, 55);
  assert.equal(summary.recordCount, 1);
  assert.equal(restDay.idleMinutes, 0);
});

test("keeps manually supplemented idle time below one standard workday", () => {
  assert.equal(getMaximumManualIdleMinutes(config, "2026-09-15"), 479);
  assert.equal(getMaximumManualIdleMinutes(config, "2026-09-15", 25 * 60), 454);

  const fullDayAttempt = getAttendanceImpact({
    date: "2026-09-15",
    idleEnabled: true,
    idleManualMinutes: 480
  }, config);
  const syncedAttempt = getAttendanceImpact({
    date: "2026-09-15",
    idleEnabled: true,
    idleManualMinutes: 480
  }, config, "2026-09-15", 25 * 60);

  assert.equal(fullDayAttempt.manualIdleMinutes, 479);
  assert.equal(fullDayAttempt.idleMinutes, 479);
  assert.equal(syncedAttempt.manualIdleMinutes, 454);
  assert.equal(syncedAttempt.idleMinutes, 479);
});
