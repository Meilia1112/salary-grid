import { getHolidayInfo } from "./holiday-calendar.js";

export const DEFAULT_CONFIG = Object.freeze({
  salary: 10000,
  joinDate: `${new Date().getFullYear()}-01-01`,
  startTime: "09:00",
  endTime: "18:00",
  breakStart: "12:00",
  breakEnd: "13:00",
  payday: 10,
  displayBasis: "税前收入"
});

export function timeToSeconds(value) {
  const [hours, minutes] = String(value).split(":").map(Number);
  return (hours * 60 + minutes) * 60;
}

export function validateConfig(config) {
  const salary = Number(config.salary);
  const payday = Number(config.payday);
  const start = timeToSeconds(config.startTime);
  const end = timeToSeconds(config.endTime);
  const breakStart = timeToSeconds(config.breakStart);
  const breakEnd = timeToSeconds(config.breakEnd);
  const joinDate = parseDateOnly(config.joinDate);

  if (!Number.isFinite(salary) || salary <= 0) return "月薪必须大于 0";
  if (!joinDate) return "请选择有效的入职日期";
  if (joinDate > startOfDay(new Date())) return "入职日期不能晚于今天";
  if (!Number.isInteger(payday) || payday < 1 || payday > 31) return "发薪日应为 1 至 31 的整数";
  if (!(start < breakStart && breakStart < breakEnd && breakEnd < end)) return "时间顺序应为：上班、午休开始、午休结束、下班";
  return "";
}

export function parseDateOnly(value) {
  const parts = String(value || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part))) return null;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  if (date.getFullYear() !== parts[0] || date.getMonth() !== parts[1] - 1 || date.getDate() !== parts[2]) return null;
  return date;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function countWorkdaysInMonth(date) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  let count = 0;
  for (let day = 1; day <= daysInMonth; day += 1) {
    if (isWorkday(new Date(year, month, day))) count += 1;
  }
  return count;
}

export function isEmployedOn(date, config) {
  const joinDate = parseDateOnly(config.joinDate);
  return !joinDate || startOfDay(date) >= joinDate;
}

export function isJoinDate(date, config) {
  const joinDate = parseDateOnly(config.joinDate);
  return Boolean(joinDate && startOfDay(date).getTime() === joinDate.getTime());
}

export function getRates(config, date = new Date()) {
  const start = timeToSeconds(config.startTime);
  const end = timeToSeconds(config.endTime);
  const breakStart = timeToSeconds(config.breakStart);
  const breakEnd = timeToSeconds(config.breakEnd);
  const workSeconds = end - start - (breakEnd - breakStart);
  const workDays = countWorkdaysInMonth(date);
  const daily = Number(config.salary) / workDays;
  const perSecond = daily / workSeconds;
  return {
    daily,
    hourly: perSecond * 3600,
    perMinute: perSecond * 60,
    perSecond,
    workSeconds,
    workDays
  };
}

export function isWorkday(date) {
  const holiday = getHolidayInfo(date);
  if (holiday?.type === "holiday") return false;
  if (holiday?.type === "makeup-workday") return true;
  const day = date.getDay();
  return day !== 0 && day !== 6;
}

export function getDayProgress(date, config) {
  const rates = getRates(config, date);
  if (!isEmployedOn(date, config)) {
    return { status: "not-employed", label: "尚未入职", workedSeconds: 0, progress: 0, remainingSeconds: 0, earned: 0 };
  }
  if (!isWorkday(date)) {
    const holiday = getHolidayInfo(date);
    return { status: holiday ? "holiday" : "rest", label: holiday ? `${holiday.name}假期` : "休息日", workedSeconds: 0, progress: 0, remainingSeconds: 0, earned: 0 };
  }

  const now = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
  const start = timeToSeconds(config.startTime);
  const end = timeToSeconds(config.endTime);
  const breakStart = timeToSeconds(config.breakStart);
  const breakEnd = timeToSeconds(config.breakEnd);
  const calendarInfo = getHolidayInfo(date);
  let workedSeconds = 0;
  let status = "working";
  let label = calendarInfo?.type === "makeup-workday" ? "调休补班计薪中" : "计薪进行中";

  if (now < start) {
    status = "before";
    label = calendarInfo?.type === "makeup-workday" ? "补班尚未开始" : "尚未上班";
  } else if (now < breakStart) {
    workedSeconds = now - start;
  } else if (now < breakEnd) {
    workedSeconds = breakStart - start;
    status = "break";
    label = "午休暂停计价";
  } else if (now < end) {
    workedSeconds = breakStart - start + now - breakEnd;
  } else {
    workedSeconds = rates.workSeconds;
    status = "done";
    label = calendarInfo?.type === "makeup-workday" ? "补班工作完成" : "今日工作完成";
  }

  const remainingSeconds = now >= end ? 0 : Math.max(0, end - now);
  const progress = Math.min(1, Math.max(0, workedSeconds / rates.workSeconds));
  return { status, label, workedSeconds, progress, remainingSeconds, earned: workedSeconds * rates.perSecond };
}

export function getMonthStats(date, config, now = new Date()) {
  const rates = getRates(config, date);
  const year = date.getFullYear();
  const month = date.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  let eligibleWorkdays = 0;
  let completedEquivalent = 0;
  let actual = 0;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const current = new Date(year, month, day);
    if (!isWorkday(current) || !isEmployedOn(current, config)) continue;
    eligibleWorkdays += 1;
    const isPast = current.toDateString() !== now.toDateString() && current < now;
    const isToday = current.toDateString() === now.toDateString();
    if (isPast) {
      actual += rates.daily;
      completedEquivalent += 1;
    } else if (isToday) {
      const today = getDayProgress(now, config);
      actual += today.earned;
      completedEquivalent += today.progress;
    }
  }

  const expected = rates.daily * eligibleWorkdays;
  return {
    expected,
    actual: Math.min(actual, expected),
    progress: expected ? Math.min(1, actual / expected) : 0,
    completedEquivalent,
    weekdays: rates.workDays,
    eligibleWorkdays
  };
}

function nextWorkday(date, config) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  while (!isWorkday(next) || !isEmployedOn(next, config)) next.setDate(next.getDate() + 1);
  return next;
}

export function getGoalProgress(item, config, now = new Date()) {
  const price = Math.max(0, Number(item.price) || 0);
  const dailyContribution = Math.max(0, Number(item.dailyContribution) || 0);
  const created = new Date(Number(item.createdAt) || now.getTime());
  const today = startOfDay(now);
  const joinDate = parseDateOnly(config.joinDate);
  let cursor = startOfDay(created);
  if (joinDate && cursor < joinDate) cursor = joinDate;
  let contributionDays = 0;

  while (cursor < today) {
    if (isWorkday(cursor) && isEmployedOn(cursor, config)) contributionDays += 1;
    cursor.setDate(cursor.getDate() + 1);
  }

  const todayProgress = cursor.getTime() === today.getTime() && isWorkday(now) && isEmployedOn(now, config)
    ? getDayProgress(now, config).progress
    : 0;
  contributionDays += todayProgress;

  const allocated = Math.min(price, contributionDays * dailyContribution);
  const remaining = Math.max(0, price - allocated);
  const progress = price ? allocated / price : 0;
  if (!remaining || !dailyContribution) {
    return { allocated, remaining, progress, contributionDays, remainingWorkdays: 0, targetDate: remaining ? null : today };
  }

  const availableToday = isWorkday(now) && isEmployedOn(now, config)
    ? dailyContribution * Math.max(0, 1 - todayProgress)
    : 0;
  if (remaining <= availableToday) {
    return { allocated, remaining, progress, contributionDays, remainingWorkdays: 1, targetDate: today };
  }

  const amountAfterToday = Math.max(0, remaining - availableToday);
  const remainingWorkdays = Math.ceil(amountAfterToday / dailyContribution) + (availableToday > 0 ? 1 : 0);
  const futureFullDays = Math.ceil(amountAfterToday / dailyContribution);
  let targetDate = today;
  for (let day = 0; day < futureFullDays; day += 1) targetDate = nextWorkday(targetDate, config);
  return { allocated, remaining, progress, contributionDays, remainingWorkdays, targetDate };
}

export function getNetIncomeSummary(expenses, config, date = new Date()) {
  const rates = getRates(config, date);
  const month = getMonthStats(date, config, date);
  const list = Array.isArray(expenses) ? expenses : [];
  const workdayDailyExpenses = list
    .filter((item) => item.frequency === "daily" && item.dailyMode !== "calendar-day")
    .reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0);
  const calendarDailyExpenses = list
    .filter((item) => item.frequency === "daily" && item.dailyMode === "calendar-day")
    .reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0);
  const dailyExpenses = workdayDailyExpenses + calendarDailyExpenses;
  const monthlyExpenses = list
    .filter((item) => item.frequency === "monthly")
    .reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0);
  const expenseWorkdays = month.eligibleWorkdays;
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const joinDate = parseDateOnly(config.joinDate);
  const monthStart = new Date(date.getFullYear(), date.getMonth(), 1);
  const monthEnd = new Date(date.getFullYear(), date.getMonth(), daysInMonth);
  const expenseCalendarDays = !joinDate || joinDate <= monthStart
    ? daysInMonth
    : joinDate > monthEnd ? 0 : daysInMonth - joinDate.getDate() + 1;
  const workdayDivisor = Math.max(1, expenseWorkdays);
  const monthlySharePerWorkday = monthlyExpenses / workdayDivisor;
  const calendarExpensesPerWorkday = calendarDailyExpenses * expenseCalendarDays / workdayDivisor;
  const deductionsPerWorkday = workdayDailyExpenses + calendarExpensesPerWorkday + monthlySharePerWorkday;
  const dailyNet = rates.daily - deductionsPerWorkday;
  const monthlyNet = month.expected
    - workdayDailyExpenses * expenseWorkdays
    - calendarDailyExpenses * expenseCalendarDays
    - monthlyExpenses;
  const day = getDayProgress(date, config);

  return {
    dailyExpenses,
    workdayDailyExpenses,
    calendarDailyExpenses,
    monthlyExpenses,
    expenseWorkdays,
    expenseCalendarDays,
    monthlySharePerWorkday,
    deductionsPerWorkday,
    dailyNet,
    monthlyNet,
    earnedNetToday: day.progress * dailyNet
  };
}

export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

export function formatWorkDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} 小时 ${remainder} 分钟` : `${hours} 小时`;
}
