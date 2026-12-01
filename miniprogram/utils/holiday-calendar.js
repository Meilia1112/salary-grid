const schedules = {
  2025: {
    source: "https://www.gov.cn/gongbao/2024/issue_11726/material/gwygb202433.pdf",
    holidays: ["01-01","01-28","01-29","01-30","01-31","02-01","02-02","02-03","02-04","04-04","04-05","04-06","05-01","05-02","05-03","05-04","05-05","05-31","06-01","06-02","10-01","10-02","10-03","10-04","10-05","10-06","10-07","10-08"],
    workdays: ["01-26","02-08","04-27","09-28","10-11"]
  },
  2026: {
    source: "https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm",
    holidays: ["01-01","01-02","01-03","02-15","02-16","02-17","02-18","02-19","02-20","02-21","02-22","02-23","04-04","04-05","04-06","05-01","05-02","05-03","05-04","05-05","06-19","06-20","06-21","09-25","09-26","09-27","10-01","10-02","10-03","10-04","10-05","10-06","10-07"],
    workdays: ["01-04","02-14","02-28","05-09","09-20","10-10"]
  },
  2027: {
    source: "https://www.gov.cn/zhengce/content/202611/content_7085101.htm",
    holidays: ["01-01","01-02","01-03","02-05","02-06","02-07","02-08","02-09","02-10","02-11","02-12","02-13","04-03","04-04","04-05","05-01","05-02","05-03","05-04","05-05","06-09","09-15","10-01","10-02","10-03","10-04","10-05","10-06","10-07"],
    workdays: ["01-31","02-14","05-08","09-26","10-09"]
  }
};

function pad(value) { return String(value).padStart(2, "0"); }
function dateKey(date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
function getHolidayInfo(date) {
  const schedule = schedules[date.getFullYear()];
  if (!schedule) return null;
  const short = dateKey(date).slice(5);
  if (schedule.holidays.indexOf(short) >= 0) return { type: "holiday", name: "法定假日" };
  if (schedule.workdays.indexOf(short) >= 0) return { type: "makeup-workday", name: "调休补班" };
  return null;
}
function getScheduleMeta(year) { return schedules[year] ? { supported: true, source: schedules[year].source } : { supported: false, source: "" }; }

module.exports = { dateKey, getHolidayInfo, getScheduleMeta };
