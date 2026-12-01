import { getHolidayInfo } from "./holiday-calendar.js?v=23";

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

function clampNumber(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, Number(value) || 0));
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function timestampDate(value) {
  const numeric = Number(value);
  return new Date(Number.isFinite(numeric) ? numeric : value);
}

export function getBreakSecondsForDate(breakSessions, dateValue) {
  const date = dateValue instanceof Date ? startOfDay(dateValue) : parseDateOnly(dateValue);
  if (!date) return 0;
  const target = dateKey(date);
  return (Array.isArray(breakSessions) ? breakSessions : []).reduce((total, session) => {
    const startedAt = timestampDate(session?.startedAt);
    if (Number.isNaN(startedAt.getTime()) || dateKey(startedAt) !== target) return total;
    return total + Math.max(0, Number(session?.durationSeconds) || 0);
  }, 0);
}

export function getMaximumManualIdleMinutes(config, dateValue, syncedIdleSeconds = 0) {
  const date = dateValue instanceof Date ? startOfDay(dateValue) : parseDateOnly(dateValue);
  if (!date) return 0;
  const maximumMinutes = getRates(config, date).workSeconds / 60;
  const syncedMinutes = clampNumber(Number(syncedIdleSeconds) / 60, 0, maximumMinutes);
  return Math.max(0, Math.ceil(maximumMinutes - syncedMinutes) - 1);
}

export function getAttendanceImpact(record, config, dateValue = record?.date, syncedIdleSeconds = 0) {
  const date = dateValue instanceof Date ? startOfDay(dateValue) : parseDateOnly(dateValue);
  if (!date || !isEmployedOn(date, config)) {
    return { leaveHours: 0, overtimeHours: 0, idleMinutes: 0, syncedIdleMinutes: 0, manualIdleMinutes: 0 };
  }

  const rates = getRates(config, date);
  const standardHours = rates.workSeconds / 3600;
  const workday = isWorkday(date);
  const leaveHours = record?.leaveEnabled && workday
    ? clampNumber(record.leaveHours, 0, standardHours)
    : 0;
  const overtimeHours = record?.overtimeEnabled ? clampNumber(record.overtimeHours, 0, 24) : 0;
  const maximumMinutes = standardHours * 60;
  const syncedIdleMinutes = workday ? clampNumber(Number(syncedIdleSeconds) / 60, 0, maximumMinutes) : 0;
  const manualIdleMinutes = record?.idleEnabled && workday
    ? clampNumber(record.idleManualMinutes, 0, getMaximumManualIdleMinutes(config, date, syncedIdleSeconds))
    : 0;
  return {
    leaveHours,
    overtimeHours,
    idleMinutes: syncedIdleMinutes + manualIdleMinutes,
    syncedIdleMinutes,
    manualIdleMinutes
  };
}

export function getAttendanceMonthSummary(records, date, config, now = new Date(), breakSessions = []) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const today = startOfDay(now);
  const summary = {
    leaveHours: 0,
    overtimeHours: 0,
    idleMinutes: 0,
    plannedLeaveHours: 0,
    plannedOvertimeHours: 0,
    plannedIdleMinutes: 0,
    recordCount: 0,
    futureCount: 0
  };

  const recordsByDate = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    const recordDate = parseDateOnly(record?.date);
    if (!recordDate || recordDate.getFullYear() !== year || recordDate.getMonth() !== month) continue;
    recordsByDate.set(record.date, record);
  }
  const dates = new Set(recordsByDate.keys());
  for (const session of Array.isArray(breakSessions) ? breakSessions : []) {
    const startedAt = timestampDate(session?.startedAt);
    if (Number.isNaN(startedAt.getTime()) || startedAt.getFullYear() !== year || startedAt.getMonth() !== month) continue;
    dates.add(dateKey(startedAt));
  }

  for (const recordDateKey of dates) {
    const recordDate = parseDateOnly(recordDateKey);
    if (!recordDate) continue;
    const impact = getAttendanceImpact(recordsByDate.get(recordDateKey), config, recordDate, getBreakSecondsForDate(breakSessions, recordDate));
    if (!(impact.leaveHours > 0 || impact.overtimeHours > 0 || impact.idleMinutes > 0)) continue;
    summary.recordCount += 1;
    summary.leaveHours += impact.leaveHours;
    summary.overtimeHours += impact.overtimeHours;
    summary.idleMinutes += impact.idleMinutes;
    if (recordDate > today) {
      summary.futureCount += 1;
      summary.plannedLeaveHours += impact.leaveHours;
      summary.plannedOvertimeHours += impact.overtimeHours;
      summary.plannedIdleMinutes += impact.idleMinutes;
    }
  }
  return summary;
}

function nextWorkday(date, config) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  while (!isWorkday(next) || !isEmployedOn(next, config)) next.setDate(next.getDate() + 1);
  return next;
}

function sameDay(left, right) {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function getPlanStart(item, now) {
  const explicit = Number(item.planStartedAt);
  if (Number.isFinite(explicit) && explicit > 0) {
    const planStart = new Date(explicit);
    if (!Number.isNaN(planStart.getTime())) return planStart;
  }
  const created = new Date(Number(item.createdAt) || now.getTime());
  return startOfDay(Number.isNaN(created.getTime()) ? now : created);
}

function getContributionUnits(item, config, now) {
  const planStart = getPlanStart(item, now);
  if (planStart > now) return 0;

  const firstDay = startOfDay(planStart);
  const today = startOfDay(now);
  const joinDate = parseDateOnly(config.joinDate);
  let cursor = joinDate && firstDay < joinDate ? new Date(joinDate) : new Date(firstDay);
  let units = 0;

  while (cursor < today) {
    if (isWorkday(cursor) && isEmployedOn(cursor, config)) {
      units += sameDay(cursor, firstDay) ? Math.max(0, 1 - getDayProgress(planStart, config).progress) : 1;
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  if (cursor.getTime() === today.getTime() && isWorkday(now) && isEmployedOn(now, config)) {
    const startProgress = sameDay(firstDay, today) ? getDayProgress(planStart, config).progress : 0;
    units += Math.max(0, getDayProgress(now, config).progress - startProgress);
  }
  return units;
}

function ceilCents(value) {
  return Math.ceil((Math.max(0, Number(value) || 0) - Number.EPSILON) * 100) / 100;
}

export function getGoalProgress(item, config, now = new Date()) {
  const price = Math.max(0, Number(item.price) || 0);
  const dailyContribution = Math.max(0, Number(item.dailyContribution) || 0);
  const today = startOfDay(now);
  const contributionDays = getContributionUnits(item, config, now);
  const baseAllocated = Math.max(0, Number(item.baseAllocated) || 0);
  const todayProgress = isWorkday(now) && isEmployedOn(now, config) ? getDayProgress(now, config).progress : 0;
  const allocated = Math.min(price, baseAllocated + contributionDays * dailyContribution);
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

export function getGoalDeadlinePlan(item, config, targetDateValue, now = new Date()) {
  const targetDate = parseDateOnly(targetDateValue);
  const today = startOfDay(now);
  const goal = getGoalProgress(item, config, now);
  const remaining = goal.remaining;
  if (!targetDate || targetDate < today) {
    return {
      possible: false,
      targetDate,
      remaining,
      requiredDaily: 0,
      averageMonthly: 0,
      currentMonthAmount: 0,
      remainingWorkdays: 0,
      contributionDate: null,
      monthlySchedule: []
    };
  }

  const monthUnits = new Map();
  let totalUnits = 0;
  let remainingWorkdays = 0;
  let contributionDate = null;
  const cursor = new Date(today);

  while (cursor <= targetDate) {
    if (isWorkday(cursor) && isEmployedOn(cursor, config)) {
      const units = sameDay(cursor, today) ? Math.max(0, 1 - getDayProgress(now, config).progress) : 1;
      if (units > 0) {
        const monthKey = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`;
        monthUnits.set(monthKey, (monthUnits.get(monthKey) || 0) + units);
        totalUnits += units;
        remainingWorkdays += 1;
        contributionDate = new Date(cursor);
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  if (!remaining) {
    return {
      possible: true,
      targetDate,
      remaining,
      requiredDaily: 0,
      averageMonthly: 0,
      currentMonthAmount: 0,
      remainingWorkdays: 0,
      contributionDate: today,
      monthlySchedule: []
    };
  }

  if (!totalUnits) {
    return {
      possible: false,
      targetDate,
      remaining,
      requiredDaily: 0,
      averageMonthly: 0,
      currentMonthAmount: 0,
      remainingWorkdays: 0,
      contributionDate: null,
      monthlySchedule: []
    };
  }

  const requiredDaily = ceilCents(remaining / totalUnits);
  let unallocated = remaining;
  const monthlySchedule = [...monthUnits].map(([month, units]) => {
    const amount = Math.min(unallocated, ceilCents(requiredDaily * units));
    unallocated = Math.max(0, unallocated - amount);
    return { month, units, amount };
  });
  const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const currentMonthAmount = monthlySchedule.find((entry) => entry.month === currentMonth)?.amount || 0;

  return {
    possible: true,
    targetDate,
    remaining,
    requiredDaily,
    averageMonthly: ceilCents(remaining / monthlySchedule.length),
    currentMonthAmount,
    remainingWorkdays,
    contributionDate,
    monthlySchedule
  };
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
