const { getState, saveState, clearState } = require("../../utils/store");
const { getRates, validateConfig } = require("../../utils/calculations");
const { money } = require("../../utils/format");
const { setTabBarHidden } = require("../../utils/ui");

function removeFile(path){if(path&&path.indexOf(wx.env.USER_DATA_PATH)===0)wx.getFileSystemManager().unlink({filePath:path,fail:()=>{}});}

Page({
  data:{daily:"",hourly:"",breakEarned:"",breakMinutes:0,config:{},workdays:0,privacy:false,showSettings:false,settingsForm:{}},
  onShow(){this.render();},
  onUnload(){setTabBarHidden(false);},
  render(){if(!this.data.showSettings)setTabBarHidden(false);const state=getState(),rates=getRates(state.config),now=new Date(),sessions=state.breakSessions.filter(item=>{const d=new Date(item.startedAt);return d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth();}),seconds=sessions.reduce((s,x)=>s+Number(x.durationSeconds||0),0),earned=sessions.reduce((s,x)=>s+Number(x.earned||0),0);this.setData({daily:money(rates.daily,state.privacyMode),hourly:money(rates.hourly,state.privacyMode),breakEarned:money(earned,state.privacyMode),breakMinutes:Math.round(seconds/60),salaryText:money(state.config.salary,state.privacyMode),config:state.config,workdays:rates.workDays,privacy:state.privacyMode});},
  togglePrivacy(e){const state=getState();state.privacyMode=e.detail.value;saveState(state);this.render();},
  openSettings(){setTabBarHidden(true);this.setData({showSettings:true,settingsForm:Object.assign({},getState().config)});},closeSettings(){setTabBarHidden(false);this.setData({showSettings:false});},
  salaryInput(e){this.setData({"settingsForm.salary":e.detail.value});},joinChange(e){this.setData({"settingsForm.joinDate":e.detail.value});},startChange(e){this.setData({"settingsForm.startTime":e.detail.value});},endChange(e){this.setData({"settingsForm.endTime":e.detail.value});},breakStartChange(e){this.setData({"settingsForm.breakStart":e.detail.value});},breakEndChange(e){this.setData({"settingsForm.breakEnd":e.detail.value});},paydayInput(e){this.setData({"settingsForm.payday":e.detail.value});},basisInput(e){this.setData({"settingsForm.displayBasis":e.detail.value});},
  saveSettings(){const next=Object.assign({},this.data.settingsForm,{salary:Number(this.data.settingsForm.salary),payday:Number(this.data.settingsForm.payday)}),error=validateConfig(next);if(error)return wx.showToast({title:error,icon:"none",duration:2600});const state=getState();state.config=next;saveState(state);this.setData({showSettings:false});this.render();wx.showToast({title:"参数已更新"});},
  clearData(){wx.showModal({title:"清除本地数据",content:"将清除工作设置、账本流水、图片、目标和消费计划，此操作无法撤销。",confirmColor:"#c92643",success:r=>{if(!r.confirm)return;const state=getState();state.transactions.forEach(item=>(item.imagePaths||[]).forEach(removeFile));clearState();this.render();wx.showToast({title:"已清除",icon:"success"});}});}
});
