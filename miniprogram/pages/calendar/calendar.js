const { getHolidayInfo, getScheduleMeta } = require("../../utils/holiday-calendar");
const { getState } = require("../../utils/store");
const { getRates, getDayProgress, getMonthStats, isWorkday, isEmployedOn } = require("../../utils/calculations");
const { money } = require("../../utils/format");

Page({
  data:{year:0,month:0,title:"",weekdays:["一","二","三","四","五","六","日"],cells:[],expected:"",actual:"",progress:0,detail:"选择日期查看状态",rule:""},
  onLoad(){const now=new Date();this.cursor=new Date(now.getFullYear(),now.getMonth(),1);this.render();},
  onShow(){if(this.cursor)this.render();},
  render(){const state=getState(),now=new Date(),year=this.cursor.getFullYear(),month=this.cursor.getMonth(),rates=getRates(state.config,this.cursor),stats=getMonthStats(this.cursor,state.config,now),first=(new Date(year,month,1).getDay()+6)%7,total=new Date(year,month+1,0).getDate(),cells=[];for(let i=0;i<first;i+=1)cells.push({empty:true,key:`e${i}`});for(let day=1;day<=total;day+=1){const date=new Date(year,month,day),same=date.toDateString()===now.toDateString(),holiday=getHolidayInfo(date);let status="待开始",value="·",kind="future",earned=0;if(!isEmployedOn(date,state.config)){status="未入职";value="—";kind="muted-day";}else if(!isWorkday(date)){status=holiday?"法定假日":"休息日";value="休";kind=holiday?"holiday":"weekend";}else if(same){const p=getDayProgress(now,state.config);status="今天";value=money(p.earned,state.privacyMode);earned=p.earned;kind="today";}else if(date<now){status=holiday&&holiday.type==="makeup-workday"?"调休补班":"已完成";value=money(rates.daily,state.privacyMode);earned=rates.daily;kind="complete";}else if(holiday&&holiday.type==="makeup-workday"){status="调休补班";kind="makeup";}cells.push({key:`d${day}`,day,status,value,kind,earned,date:`${year}-${month+1}-${day}`});}const meta=getScheduleMeta(year);this.setData({year,month:month+1,title:`${year}年${month+1}月`,cells,expected:money(stats.expected,state.privacyMode),actual:money(stats.actual,state.privacyMode),progress:Math.round(stats.progress*100),rule:meta.supported?"已按国家法定节假日及调休补班安排计算":"该年份未内置官方安排，暂按周一至周五计算",source:meta.source});},
  prev(){this.cursor.setMonth(this.cursor.getMonth()-1);this.render();}, next(){this.cursor.setMonth(this.cursor.getMonth()+1);this.render();}, current(){const d=new Date();this.cursor=new Date(d.getFullYear(),d.getMonth(),1);this.render();},
  selectDay(e){const item=this.data.cells[e.currentTarget.dataset.index];if(!item||item.empty)return;this.setData({detail:`${item.date} · ${item.status} · 估算收入 ${money(item.earned,getState().privacyMode)}`});},
  copySource(){if(!this.data.source)return;wx.setClipboardData({data:this.data.source});}
});
