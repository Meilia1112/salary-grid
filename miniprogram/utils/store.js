const { DEFAULT_CONFIG } = require("./calculations");
const KEY = "salary-grid-mini-state-v1";
const defaultItems = [
  { id:"coffee", name:"一杯咖啡", price:15, dailyContribution:5, createdAt:Date.now() },
  { id:"lunch", name:"一顿午饭", price:35, dailyContribution:10, createdAt:Date.now() },
  { id:"movie", name:"一张电影票", price:55, dailyContribution:10, createdAt:Date.now() }
];
function initialState() { return { config:Object.assign({},DEFAULT_CONFIG), items:defaultItems, expenses:[], books:[], transactions:[], customCategories:{expense:[],income:[]}, breakSessions:[], activeBreakStartedAt:null, privacyMode:false }; }
function ensureState() { const saved=wx.getStorageSync(KEY); if(!saved || typeof saved!=="object") { const next=initialState(); wx.setStorageSync(KEY,next); return next; } const next=Object.assign(initialState(),saved); next.config=Object.assign({},DEFAULT_CONFIG,saved.config||{}); next.customCategories=Object.assign({expense:[],income:[]},saved.customCategories||{}); ["items","expenses","books","transactions","breakSessions"].forEach(key=>{ if(!Array.isArray(next[key])) next[key]=[]; }); return next; }
function getState() { return ensureState(); }
function saveState(state) { wx.setStorageSync(KEY,state); return state; }
function clearState() { const next=initialState(); wx.setStorageSync(KEY,next); return next; }
module.exports = { KEY, getState, saveState, clearState };
