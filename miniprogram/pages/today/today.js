const { getDayProgress, getMonthStats, getNetIncomeSummary, getRates, formatClock } = require("../../utils/calculations");
const { getState, saveState } = require("../../utils/store");
const { money } = require("../../utils/format");
const { monthKey, getBreakHistory, getActiveBreak } = require("../../utils/breaks");

Page({
  data: { status:"", countdownLabel:"距离今天下班", countdown:"00:00:00", progress:0, earned:"¥0.00", hourly:"¥0.00", second:"¥0.0000", shift:"", monthEarned:"¥0.00", completedDays:0, dailyNet:"¥0.00", monthlyNet:"¥0.00", deductions:"¥0.00", breakText:"开始计时", activeBreak:{active:false},breakCount:0,breakDuration:"00:00:00",breakAmount:"¥0.00", privacy:false },
  onShow() { clearInterval(this.timer); this.refresh(); this.timer=setInterval(()=>this.refresh(),1000); },
  onHide() { clearInterval(this.timer); },
  onUnload() { clearInterval(this.timer); },
  refresh() {
    const state=getState(), now=new Date(), day=getDayProgress(now,state.config), rates=getRates(state.config,now), month=getMonthStats(now,state.config,now), net=getNetIncomeSummary(state.expenses,state.config,now), breakData=getBreakHistory(state.breakSessions,monthKey(now),state.privacyMode);
    this.setData({ breakCount:breakData.count, breakDuration:breakData.durationText, breakAmount:breakData.amountText, activeBreak:getActiveBreak(state,now.getTime(),rates.perSecond) });
    this.setData({ status:day.label, countdownLabel:day.status==="done"?"今天的工作已完成":day.status==="rest"?"今天是休息日":day.status==="before"?"距离今天上班":"距离今天下班", countdown:formatClock(day.remainingSeconds), progress:Math.round(day.progress*100), earned:money(day.earned,state.privacyMode), hourly:money(rates.hourly,state.privacyMode), second:state.privacyMode?"¥ ••••":`¥${rates.perSecond.toFixed(4)}`, shift:`${state.config.startTime}—${state.config.endTime}`, monthEarned:money(month.actual,state.privacyMode), completedDays:Math.floor(month.completedEquivalent), dailyNet:money(net.dailyNet,state.privacyMode), monthlyNet:money(net.monthlyNet,state.privacyMode), deductions:money(net.deductionsPerWorkday,state.privacyMode), breakText:state.activeBreakStartedAt?"结束并结算":"开始计时", privacy:state.privacyMode });
  },
  toggleBreak() { const state=getState(); if(state.activeBreakStartedAt){ const endedAt=Date.now(),durationSeconds=Math.max(1,Math.round((endedAt-state.activeBreakStartedAt)/1000)); state.breakSessions.push({id:`break-${endedAt}`,startedAt:state.activeBreakStartedAt,endedAt,durationSeconds,earned:durationSeconds*getRates(state.config).perSecond}); state.activeBreakStartedAt=null; wx.showToast({title:"已保存记录",icon:"success"}); } else { state.activeBreakStartedAt=Date.now(); wx.showToast({title:"计时已开始",icon:"none"}); } saveState(state); this.refresh(); },
  goConvert() { wx.switchTab({url:"/pages/convert/convert"}); },
  goBreakHistory() { wx.navigateTo({url:"/pages/break-history/break-history"}); }
});
