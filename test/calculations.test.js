import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CONFIG,
  countWorkdaysInMonth,
  formatClock,
  formatWorkDuration,
  getDayProgress,
  getGoalProgress,
  getMonthStats,
  getNetIncomeSummary,
  getRates,
  isWorkday,
  validateConfig
} from "../src/calculations.js";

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
