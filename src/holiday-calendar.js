const schedules = {
  2025: {
    source: "https://www.gov.cn/gongbao/2024/issue_11726/material/gwygb202433.pdf",
    holidays: {
      "2025-01-01": "元旦",
      "2025-01-28": "春节", "2025-01-29": "春节", "2025-01-30": "春节", "2025-01-31": "春节",
      "2025-02-01": "春节", "2025-02-02": "春节", "2025-02-03": "春节", "2025-02-04": "春节",
      "2025-04-04": "清明节", "2025-04-05": "清明节", "2025-04-06": "清明节",
      "2025-05-01": "劳动节", "2025-05-02": "劳动节", "2025-05-03": "劳动节", "2025-05-04": "劳动节", "2025-05-05": "劳动节",
      "2025-05-31": "端午节", "2025-06-01": "端午节", "2025-06-02": "端午节",
      "2025-10-01": "国庆节/中秋节", "2025-10-02": "国庆节/中秋节", "2025-10-03": "国庆节/中秋节", "2025-10-04": "国庆节/中秋节",
      "2025-10-05": "国庆节/中秋节", "2025-10-06": "国庆节/中秋节", "2025-10-07": "国庆节/中秋节", "2025-10-08": "国庆节/中秋节"
    },
    workdays: {
      "2025-01-26": "春节补班", "2025-02-08": "春节补班", "2025-04-27": "劳动节补班",
      "2025-09-28": "国庆节补班", "2025-10-11": "国庆节补班"
    }
  },
  2026: {
    source: "https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm",
    holidays: {
      "2026-01-01": "元旦", "2026-01-02": "元旦", "2026-01-03": "元旦",
      "2026-02-15": "春节", "2026-02-16": "春节", "2026-02-17": "春节", "2026-02-18": "春节", "2026-02-19": "春节",
      "2026-02-20": "春节", "2026-02-21": "春节", "2026-02-22": "春节", "2026-02-23": "春节",
      "2026-04-04": "清明节", "2026-04-05": "清明节", "2026-04-06": "清明节",
      "2026-05-01": "劳动节", "2026-05-02": "劳动节", "2026-05-03": "劳动节", "2026-05-04": "劳动节", "2026-05-05": "劳动节",
      "2026-06-19": "端午节", "2026-06-20": "端午节", "2026-06-21": "端午节",
      "2026-09-25": "中秋节", "2026-09-26": "中秋节", "2026-09-27": "中秋节",
      "2026-10-01": "国庆节", "2026-10-02": "国庆节", "2026-10-03": "国庆节", "2026-10-04": "国庆节",
      "2026-10-05": "国庆节", "2026-10-06": "国庆节", "2026-10-07": "国庆节"
    },
    workdays: {
      "2026-01-04": "元旦补班", "2026-02-14": "春节补班", "2026-02-28": "春节补班",
      "2026-05-09": "劳动节补班", "2026-09-20": "国庆节补班", "2026-10-10": "国庆节补班"
    }
  }
};

export function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getHolidayInfo(date) {
  const schedule = schedules[date.getFullYear()];
  if (!schedule) return null;
  const key = dateKey(date);
  if (schedule.holidays[key]) return { type: "holiday", name: schedule.holidays[key] };
  if (schedule.workdays[key]) return { type: "makeup-workday", name: schedule.workdays[key] };
  return null;
}

export function getScheduleMeta(year) {
  const schedule = schedules[year];
  return schedule ? { supported: true, source: schedule.source, year } : { supported: false, source: null, year };
}

export const supportedHolidayYears = Object.freeze(Object.keys(schedules).map(Number));
