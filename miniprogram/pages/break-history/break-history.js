const { getState } = require("../../utils/store");
const { getRates } = require("../../utils/calculations");
const { monthKey, getBreakHistory, getActiveBreak } = require("../../utils/breaks");

Page({
  data: { month: "", monthText: "", groups: [], count: 0, durationText: "00:00:00", amountText: "¥0.00", activeBreak: { active: false } },
  onLoad() { this.setData({ month: monthKey() }); },
  onShow() { this.refresh(); clearInterval(this.timer); this.timer = setInterval(() => this.refreshActive(), 1000); },
  onHide() { clearInterval(this.timer); },
  onUnload() { clearInterval(this.timer); },
  refresh() {
    const state = getState(), month = this.data.month || monthKey();
    const history = getBreakHistory(state.breakSessions, month, state.privacyMode);
    this.setData({ month, monthText: `${month.slice(0, 4)}年${Number(month.slice(5))}月`, ...history });
    this.refreshActive();
  },
  refreshActive() {
    const state = getState();
    this.setData({ activeBreak: getActiveBreak(state, Date.now(), getRates(state.config).perSecond) });
  },
  changeMonth(e) { this.setData({ month: e.detail.value }); this.refresh(); },
  currentMonth() { this.setData({ month: monthKey() }); this.refresh(); },
  goToday() { wx.switchTab({ url: "/pages/today/today" }); }
});
