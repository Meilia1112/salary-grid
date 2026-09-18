function money(value, privacy) { return privacy ? "¥ ••••" : `¥${Number(value || 0).toFixed(2)}`; }
function pad(value) { return String(value).padStart(2, "0"); }
function dateTimeValue(date) { date = date || new Date(); return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`; }
function dateLabel(value) { const parts=value.slice(0,10).split("-"); const d=new Date(Number(parts[0]),Number(parts[1])-1,Number(parts[2])); return `${Number(parts[1])}月${Number(parts[2])}日周${"日一二三四五六"[d.getDay()]}`; }
function goalDateLabel(date) { return date ? `${date.getFullYear()}年${date.getMonth()+1}月${date.getDate()}日` : ""; }
function uid(prefix) { return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2,8)}`; }
module.exports = { money, pad, dateTimeValue, dateLabel, goalDateLabel, uid };
