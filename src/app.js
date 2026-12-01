import {
  DEFAULT_CONFIG,
  formatClock,
  formatWorkDuration,
  getAttendanceImpact,
  getAttendanceMonthSummary,
  getBreakSecondsForDate,
  getDayProgress,
  getGoalDeadlinePlan,
  getGoalProgress,
  getMaximumManualIdleMinutes,
  getMonthStats,
  getNetIncomeSummary,
  getRates,
  isEmployedOn,
  isJoinDate,
  isWorkday,
  parseDateOnly,
  validateConfig
} from "./calculations.js?v=23";
import { getHolidayInfo, getScheduleMeta } from "./holiday-calendar.js?v=23";
import { DEFAULT_CATEGORIES, LEDGER_COLORS, getBookSummary, getLedgerSummary, groupTransactionsByDate } from "./ledger.js?v=23";
import { clearAttachments, deleteAttachment, getAttachment, saveAttachment } from "./attachment-store.js?v=23";

const STORAGE_KEY = "salary-grid-state-v1";
const defaultItemCreatedAt = Date.now();
const DEFAULT_ITEMS = [
  { id: "coffee", name: "一杯咖啡", price: 15, dailyContribution: 5, createdAt: defaultItemCreatedAt },
  { id: "lunch", name: "一顿午饭", price: 35, dailyContribution: 10, createdAt: defaultItemCreatedAt },
  { id: "movie", name: "一张电影票", price: 55, dailyContribution: 10, createdAt: defaultItemCreatedAt },
  { id: "concert", name: "一场演出", price: 680, dailyContribution: 30, createdAt: defaultItemCreatedAt },
  { id: "shoes", name: "一双球鞋", price: 899, dailyContribution: 40, createdAt: defaultItemCreatedAt }
];

const initialState = {
  config: { ...DEFAULT_CONFIG },
  items: DEFAULT_ITEMS,
  expenses: [],
  books: [],
  transactions: [],
  customCategories: { expense: [], income: [] },
  breakSessions: [],
  attendanceRecords: [],
  activeBreakStartedAt: null,
  privacyMode: false,
  selectedEquivalentId: "coffee"
};

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || typeof saved !== "object") return structuredClone(initialState);
    const config = { ...DEFAULT_CONFIG, ...saved.config };
    delete config.workDays;
    const rawItems = Array.isArray(saved.items) ? saved.items : [...DEFAULT_ITEMS];
    const items = rawItems.map((item) => {
      const price = Math.max(0, Number(item.price) || 0);
      const createdAt = Number(item.createdAt) || Date.now();
      const legacyPlanStart = new Date(createdAt);
      legacyPlanStart.setHours(0, 0, 0, 0);
      const hasDeadline = item.planMode === "date" && parseDateOnly(item.targetDate);
      const savedDaily = Number(item.dailyContribution);
      return {
        ...item,
        price,
        planMode: hasDeadline ? "date" : "amount",
        targetDate: hasDeadline ? item.targetDate : "",
        dailyContribution: savedDaily > 0 || (hasDeadline && savedDaily === 0) ? savedDaily : Math.min(price || 1, 20),
        baseAllocated: Math.min(price, Math.max(0, Number(item.baseAllocated) || 0)),
        planStartedAt: Number(item.planStartedAt) || legacyPlanStart.getTime(),
        createdAt
      };
    });
    return {
      ...structuredClone(initialState),
      ...saved,
      config,
      items,
      expenses: Array.isArray(saved.expenses) ? saved.expenses.map((item) => ({
        ...item,
        dailyMode: item.frequency === "daily" && item.dailyMode === "calendar-day" ? "calendar-day" : "workday"
      })) : [],
      books: Array.isArray(saved.books) ? saved.books : [],
      transactions: Array.isArray(saved.transactions) ? saved.transactions : [],
      customCategories: {
        expense: Array.isArray(saved.customCategories?.expense) ? saved.customCategories.expense : [],
        income: Array.isArray(saved.customCategories?.income) ? saved.customCategories.income : []
      },
      breakSessions: Array.isArray(saved.breakSessions) ? saved.breakSessions : [],
      attendanceRecords: Array.isArray(saved.attendanceRecords) ? saved.attendanceRecords.map((record) => ({
        id: record?.id || `attendance-${record?.date}`,
        date: parseDateOnly(record?.date) ? record.date : "",
        leaveEnabled: Boolean(record?.leaveEnabled),
        leaveHours: Math.max(0, Number(record?.leaveHours) || 0),
        overtimeEnabled: Boolean(record?.overtimeEnabled),
        overtimeHours: Math.max(0, Number(record?.overtimeHours) || 0),
        idleEnabled: Boolean(record?.idleEnabled),
        idleManualMinutes: Math.max(0, Number(record?.idleManualMinutes) || 0),
        note: String(record?.note || ""),
        createdAt: Number(record?.createdAt) || Date.now(),
        updatedAt: Number(record?.updatedAt) || Number(record?.createdAt) || Date.now()
      })).filter((record) => record.date) : []
    };
  } catch {
    return structuredClone(initialState);
  }
}

let state = loadState();
let calendarCursor = new Date();
calendarCursor.setDate(1);
let activeView = "today";
let toastTimer;
let editingItemId = null;
let editingExpenseId = null;
let activeBookId = null;
let editingBookId = null;
let editingTransactionId = null;
let editingAttendanceDate = null;
let pendingAttachmentIds = [];
let originalAttachmentIds = [];
let newAttachmentIds = new Set();
let transactionSaved = false;
let attachmentUrls = [];

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const yuan = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", minimumFractionDigits: 2 });
const monthName = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long" });
const fullDate = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long" });
const goalDate = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
const goalMonth = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long" });

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function money(value, digits = 2) {
  if (state.privacyMode) return "¥ ••••";
  if (digits === 0) return `¥${Math.round(value).toLocaleString("zh-CN")}`;
  return yuan.format(Number(value) || 0).replace("CN¥", "¥");
}

function notify(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function currentBreakData(now = Date.now()) {
  const rates = getRates(state.config);
  const sessions = state.breakSessions.filter((session) => {
    const date = new Date(session.startedAt);
    const current = new Date(now);
    return date.getFullYear() === current.getFullYear() && date.getMonth() === current.getMonth();
  });
  let seconds = sessions.reduce((sum, session) => sum + session.durationSeconds, 0);
  let earned = sessions.reduce((sum, session) => sum + session.earned, 0);
  if (state.activeBreakStartedAt) {
    const activeSeconds = Math.max(0, (now - state.activeBreakStartedAt) / 1000);
    seconds += activeSeconds;
    earned += activeSeconds * rates.perSecond;
  }
  return { count: sessions.length + (state.activeBreakStartedAt ? 1 : 0), seconds, earned };
}

function updateLive(now = new Date()) {
  const rates = getRates(state.config);
  const day = getDayProgress(now, state.config);
  const month = getMonthStats(now, state.config, now);
  const breakData = currentBreakData(now.getTime());
  const net = getNetIncomeSummary(state.expenses, state.config, now);
  const selected = state.items.find((item) => item.id === state.selectedEquivalentId) || state.items[0] || null;
  const statusClass = day.status === "working" ? "" : day.status === "done" ? "done" : "paused";

  $("#dateEyebrow").textContent = fullDate.format(now).toUpperCase();
  $("#workStatus").className = `status-label ${statusClass}`;
  $("#workStatus").innerHTML = `<i></i> ${day.label}`;
  $("#shiftLabel").textContent = `${state.config.startTime}—${state.config.endTime}`;
  $("#countdownLabel").textContent = day.status === "done" ? "今天的工作已完成" : day.status === "rest" ? "今天是休息日" : day.status === "before" ? "距离今天上班" : "距离今天下班";
  const nowSeconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const startParts = state.config.startTime.split(":").map(Number);
  const startSeconds = startParts[0] * 3600 + startParts[1] * 60;
  $("#countdown").textContent = day.status === "before" ? formatClock(startSeconds - nowSeconds) : formatClock(day.remainingSeconds);
  $("#progressLabel").textContent = `今日进度 ${Math.round(day.progress * 100)}%`;
  $("#progressBar").style.width = `${day.progress * 100}%`;
  $("#todayEarned").textContent = money(day.earned);
  $("#hourlyRate").textContent = `${money(rates.hourly)} / 小时`;
  $("#secondRate").textContent = `${state.privacyMode ? "¥ ••••" : `¥${rates.perSecond.toFixed(4)}`} / 秒`;
  $("#equivalentValue").textContent = selected ? `${Math.floor(day.earned / selected.price)} ${selected.name.replace(/^一/, "")}` : "暂无项目";
  $("#equivalentPrice").textContent = selected ? `每份按 ${money(selected.price)} 计算` : "前往换算页添加一个项目";
  $("#breakDisplay").textContent = state.activeBreakStartedAt ? formatClock((now.getTime() - state.activeBreakStartedAt) / 1000) : `本月 ${breakData.count} 次`;
  $("#breakSummary").textContent = `累计 ${formatClock(breakData.seconds).slice(0, 5)} · ${money(breakData.earned)}`;
  $("#monthEarned").textContent = money(month.actual, 0);
  $("#completedDays").textContent = `${Math.floor(month.completedEquivalent)} 天`;
  $("#paydayValue").textContent = `每月 ${state.config.payday} 日`;
  $("#dailyRate").textContent = money(rates.daily);
  $("#profileHourly").textContent = money(rates.hourly);
  $("#profileBreakEarned").textContent = money(breakData.earned);
  $("#profileBreakTime").textContent = `累计 ${Math.round(breakData.seconds / 60)} 分钟`;
  $("#dailyNetIncome").textContent = `${money(net.dailyNet)} / 工作日`;
  $("#dailyDeductions").textContent = `每日分摊支出 ${money(net.deductionsPerWorkday)}`;
  $("#currentNetIncome").textContent = `当前累计纯收入 ${money(net.earnedNetToday)}`;
  $("#monthlyNetIncome").textContent = money(net.monthlyNet);
  $("#dailyExpenseTotal").textContent = money(net.dailyExpenses);
  $("#monthlyExpenseTotal").textContent = money(net.monthlyExpenses);
  $("#expenseDailyNet").textContent = money(net.dailyNet);
  $("#miniStatus").textContent = day.label;
  $("#miniEarned").textContent = money(day.earned);
  $("#miniCountdown").textContent = formatClock(day.remainingSeconds);
  $("#miniProgressText").textContent = `${Math.round(day.progress * 100)}%`;
  $("#miniProgressBar").style.width = `${day.progress * 100}%`;

  if (activeView === "convert") updateConverter(day.earned, rates);
  if (activeView === "calendar" && now.getSeconds() === 0) renderCalendar(now);
}

function setView(view) {
  activeView = view;
  $$(".view").forEach((element) => element.classList.toggle("active", element.id === `${view}View`));
  $$(".nav-item[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  const titles = {
    today: "今天这班，走到这里",
    calendar: "回看每一个工作日",
    convert: "衡量时间，也安排生活目标",
    ledger: "记录真实发生的每一笔",
    profile: "管理你的计薪方式"
  };
  $("#pageTitle").textContent = titles[view];
  if (view === "calendar") renderCalendar();
  if (view === "convert") renderItems();
  if (view === "convert") renderExpenses();
  if (view === "ledger") renderLedger();
  if (view === "profile") renderSettingsSummary();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function getCategories(type) {
  return [...DEFAULT_CATEGORIES[type], ...state.customCategories[type]];
}

function renderLedger() {
  if (activeBookId && !state.books.some((book) => book.id === activeBookId)) activeBookId = null;
  $("#ledgerHome").hidden = Boolean(activeBookId);
  $("#bookDetail").hidden = !activeBookId;
  if (activeBookId) return renderBookDetail();

  const summary = getLedgerSummary(state.books, state.transactions);
  $("#ledgerTotalIncome").textContent = money(summary.income);
  $("#ledgerTotalExpense").textContent = money(summary.expense);
  $("#ledgerTotalBalance").textContent = money(summary.balance);
  $("#ledgerCount").textContent = `${state.books.length} 本账本`;
  $("#bookGrid").innerHTML = state.books.length ? state.books.map((book) => {
    const bookSummary = getBookSummary(book, state.transactions);
    return `<button class="book-card" data-book-id="${book.id}" style="--book-color:${book.color || LEDGER_COLORS[0]}">
      <span class="book-card-mark">${escapeHtml(book.name.slice(0, 1))}</span>
      <span class="book-card-copy"><strong>${escapeHtml(book.name)}</strong><small>${escapeHtml(book.purpose)}</small></span>
      <span class="book-card-totals"><span>收入 ${money(bookSummary.income)}</span><span>支出 ${money(bookSummary.expense)}</span></span>
      <span class="book-card-balance">结余 <strong>${money(bookSummary.balance)}</strong></span>
    </button>`;
  }).join("") : `<div class="ledger-empty"><span class="empty-ledger-mark">＋</span><strong>建立你的第一本账</strong><p>可以按日常生活、旅行、家庭或任何用途分别记录。</p><button id="emptyAddBookBtn" class="primary-button compact">新建账本</button></div>`;
  $$(".book-card").forEach((button) => button.addEventListener("click", () => openBook(button.dataset.bookId)));
  $("#emptyAddBookBtn")?.addEventListener("click", () => openBookDialog());
}

function openBook(bookId) {
  activeBookId = bookId;
  renderLedger();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderBookDetail() {
  const book = state.books.find((item) => item.id === activeBookId);
  if (!book) return;
  const summary = getBookSummary(book, state.transactions);
  $("#bookDetailMark").textContent = book.name.slice(0, 1);
  $("#bookDetailMark").style.background = book.color || LEDGER_COLORS[0];
  $("#bookDetailPurpose").textContent = book.purpose;
  $("#bookDetailName").textContent = book.name;
  $("#bookIncome").textContent = money(summary.income);
  $("#bookExpense").textContent = money(summary.expense);
  $("#bookBalance").textContent = money(summary.balance);
  const transactions = state.transactions.filter((item) => item.bookId === book.id);
  const groups = groupTransactionsByDate(transactions);
  $("#transactionList").innerHTML = groups.length ? groups.map((group) => `
    <section class="transaction-day">
      <div class="transaction-day-head"><strong>${formatLedgerDate(group.date)}</strong><span>收入 ${money(group.income)} · 支出 ${money(group.expense)}</span></div>
      ${group.items.map((item) => `<button class="transaction-row" data-transaction-id="${item.id}">
        <span class="transaction-category">${escapeHtml(item.category.slice(0, 1))}</span>
        <span class="transaction-copy"><strong>${escapeHtml(item.category)}</strong><small>${escapeHtml(item.note || formatLedgerTime(item.occurredAt))}</small></span>
        ${item.attachmentIds?.length ? `<span class="transaction-attachment" title="有 ${item.attachmentIds.length} 张图片">▧ ${item.attachmentIds.length}</span>` : ""}
        <strong class="transaction-amount ${item.type}">${item.type === "expense" ? "−" : "+"}${money(item.amount)}</strong>
      </button>`).join("")}
    </section>`).join("") : `<div class="transaction-empty"><strong>这本账还没有流水</strong><p>从一笔真实发生的收入或支出开始。</p><button class="primary-button compact" data-add-transaction>＋ 记一笔</button></div>`;
  $$(".transaction-row").forEach((button) => button.addEventListener("click", () => openTransactionDialog(button.dataset.transactionId)));
  $("[data-add-transaction]")?.addEventListener("click", () => openTransactionDialog());
}

function formatLedgerDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "short" }).format(new Date(year, month - 1, day));
}

function formatLedgerTime(dateString) {
  return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(dateString));
}

function localDateTimeValue(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function localDateValue(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function unsupportedScheduleYears(startDate, endDate) {
  const years = [];
  for (let year = startDate.getFullYear(); year <= endDate.getFullYear(); year += 1) {
    if (!getScheduleMeta(year).supported) years.push(year);
  }
  return years;
}

function openBookDialog(id = null) {
  editingBookId = id;
  const book = state.books.find((item) => item.id === id);
  const form = $("#bookForm");
  form.reset();
  $("#bookDialogTitle").textContent = book ? "编辑账本" : "新建账本";
  $("#saveBookBtn").textContent = book ? "保存修改" : "保存账本";
  $("#deleteBookBtn").hidden = !book;
  $("#bookError").textContent = "";
  $("#bookColorOptions").innerHTML = LEDGER_COLORS.map((color, index) => `<label title="标记色 ${index + 1}"><input type="radio" name="color" value="${color}" ${color === (book?.color || LEDGER_COLORS[0]) ? "checked" : ""} /><span style="background:${color}"></span></label>`).join("");
  if (book) {
    form.elements.name.value = book.name;
    form.elements.purpose.value = book.purpose;
    form.elements.initialBalance.value = book.initialBalance;
    form.elements.includeInTotals.checked = book.includeInTotals !== false;
  }
  $("#bookDialog").showModal();
}

function saveBook(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") return $("#bookDialog").close();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const existing = state.books.find((book) => book.id === editingBookId);
  const book = {
    id: existing?.id || `book-${Date.now()}`,
    name: data.name.trim(),
    purpose: data.purpose.trim(),
    initialBalance: Number(data.initialBalance),
    color: data.color || LEDGER_COLORS[0],
    includeInTotals: data.includeInTotals === "on",
    createdAt: existing?.createdAt || Date.now()
  };
  if (!book.name || !book.purpose || !Number.isFinite(book.initialBalance)) {
    $("#bookError").textContent = "请完整填写账本名称、用途和初始余额。";
    return;
  }
  if (existing) state.books = state.books.map((item) => item.id === existing.id ? book : item);
  else state.books.push(book);
  activeBookId = book.id;
  editingBookId = null;
  saveState();
  $("#bookDialog").close();
  renderLedger();
  notify(existing ? "账本已更新" : "账本已创建");
}

async function deleteBook() {
  const book = state.books.find((item) => item.id === editingBookId);
  if (!book || !confirm(`确定删除“${book.name}”及其中全部流水吗？此操作无法撤销。`)) return;
  const removed = state.transactions.filter((item) => item.bookId === book.id);
  await Promise.all(removed.flatMap((item) => item.attachmentIds || []).map((id) => deleteAttachment(id).catch(() => {})));
  state.books = state.books.filter((item) => item.id !== book.id);
  state.transactions = state.transactions.filter((item) => item.bookId !== book.id);
  activeBookId = null;
  editingBookId = null;
  saveState();
  $("#bookDialog").close();
  renderLedger();
  notify("账本及流水已删除");
}

function updateCategoryOptions() {
  const type = $("#transactionForm").elements.type.value;
  const current = $("#transactionCategory").value;
  $("#transactionCategory").innerHTML = `${getCategories(type).map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join("")}<option value="__custom__">＋ 自定义分类</option>`;
  if (getCategories(type).includes(current)) $("#transactionCategory").value = current;
  toggleCustomCategoryField();
}

function toggleCustomCategoryField() {
  const custom = $("#transactionCategory").value === "__custom__";
  $("#customCategoryField").hidden = !custom;
  $("#transactionForm").elements.customCategory.required = custom;
}

async function openTransactionDialog(id = null) {
  editingTransactionId = id;
  const transaction = state.transactions.find((item) => item.id === id);
  const form = $("#transactionForm");
  form.reset();
  transactionSaved = false;
  newAttachmentIds = new Set();
  originalAttachmentIds = [...(transaction?.attachmentIds || [])];
  pendingAttachmentIds = [...originalAttachmentIds];
  $("#transactionDialogTitle").textContent = transaction ? "编辑流水" : "记一笔";
  $("#saveTransactionBtn").textContent = transaction ? "保存修改" : "保存记录";
  $("#deleteTransactionBtn").hidden = !transaction;
  $("#transactionError").textContent = "";
  form.elements.occurredAt.value = transaction?.occurredAt || localDateTimeValue();
  if (transaction) {
    form.elements.type.value = transaction.type;
    form.elements.amount.value = transaction.amount;
    form.elements.note.value = transaction.note || "";
  }
  updateCategoryOptions();
  if (transaction) form.elements.category.value = transaction.category;
  toggleCustomCategoryField();
  await renderAttachmentPreviews();
  $("#transactionDialog").showModal();
}

async function renderAttachmentPreviews() {
  attachmentUrls.forEach((url) => URL.revokeObjectURL(url));
  attachmentUrls = [];
  const records = await Promise.all(pendingAttachmentIds.map((id) => getAttachment(id).catch(() => null)));
  $("#imagePreviewList").innerHTML = records.map((record, index) => {
    if (!record) return "";
    const url = URL.createObjectURL(record.blob);
    attachmentUrls.push(url);
    return `<div class="image-preview"><img src="${url}" alt="附件 ${index + 1}" /><button type="button" data-remove-image="${record.id}" aria-label="移除图片">×</button></div>`;
  }).join("");
  $$("[data-remove-image]").forEach((button) => button.addEventListener("click", () => removePendingAttachment(button.dataset.removeImage)));
}

async function addTransactionImages(event) {
  const files = [...event.target.files];
  const available = Math.max(0, 3 - pendingAttachmentIds.length);
  if (files.length > available) notify(`最多添加 3 张图片，本次只处理 ${available} 张`);
  for (const file of files.slice(0, available)) {
    try {
      const id = await saveAttachment(file);
      pendingAttachmentIds.push(id);
      newAttachmentIds.add(id);
    } catch (error) {
      notify(error.message || "图片添加失败");
    }
  }
  event.target.value = "";
  await renderAttachmentPreviews();
}

async function removePendingAttachment(id) {
  pendingAttachmentIds = pendingAttachmentIds.filter((item) => item !== id);
  if (newAttachmentIds.has(id)) {
    await deleteAttachment(id).catch(() => {});
    newAttachmentIds.delete(id);
  }
  await renderAttachmentPreviews();
}

async function cleanupStagedImages() {
  if (transactionSaved) return;
  await Promise.all([...newAttachmentIds].map((id) => deleteAttachment(id).catch(() => {})));
  newAttachmentIds.clear();
}

async function saveTransaction(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") {
    await cleanupStagedImages();
    return $("#transactionDialog").close();
  }
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const existing = state.transactions.find((item) => item.id === editingTransactionId);
  const category = data.category === "__custom__" ? data.customCategory.trim() : data.category;
  const transaction = {
    id: existing?.id || `transaction-${Date.now()}`,
    bookId: activeBookId,
    type: data.type === "income" ? "income" : "expense",
    amount: Number(data.amount),
    category,
    occurredAt: data.occurredAt,
    note: data.note.trim(),
    attachmentIds: [...pendingAttachmentIds],
    createdAt: existing?.createdAt || Date.now()
  };
  if (!transaction.bookId || !transaction.category || !transaction.occurredAt || !(transaction.amount > 0)) {
    $("#transactionError").textContent = "请填写有效金额、分类和发生时间。";
    return;
  }
  if (data.category === "__custom__" && !state.customCategories[transaction.type].includes(category)) {
    state.customCategories[transaction.type].push(category);
  }
  if (existing) state.transactions = state.transactions.map((item) => item.id === existing.id ? transaction : item);
  else state.transactions.push(transaction);
  const removedIds = originalAttachmentIds.filter((id) => !pendingAttachmentIds.includes(id));
  await Promise.all(removedIds.map((id) => deleteAttachment(id).catch(() => {})));
  transactionSaved = true;
  newAttachmentIds.clear();
  editingTransactionId = null;
  saveState();
  $("#transactionDialog").close();
  renderLedger();
  notify(existing ? "流水已更新" : "流水已记录");
}

async function deleteTransaction() {
  const transaction = state.transactions.find((item) => item.id === editingTransactionId);
  if (!transaction || !confirm("确定删除这笔流水吗？")) return;
  await Promise.all((transaction.attachmentIds || []).map((id) => deleteAttachment(id).catch(() => {})));
  state.transactions = state.transactions.filter((item) => item.id !== transaction.id);
  transactionSaved = true;
  editingTransactionId = null;
  saveState();
  $("#transactionDialog").close();
  renderLedger();
  notify("流水已删除");
}

function getAttendanceRecord(dateKey) {
  return state.attendanceRecords.find((record) => record.date === dateKey) || null;
}

function formatAttendanceHours(hours, standardHours = 8) {
  const value = Math.max(0, Number(hours) || 0);
  if (!value) return "0 小时";
  const days = standardHours > 0 ? Math.floor((value + 0.001) / standardHours) : 0;
  const remainder = standardHours > 0 ? value - days * standardHours : value;
  const hourText = Number.isInteger(remainder) ? remainder.toFixed(0) : remainder.toFixed(1);
  if (days && remainder > 0.01) return `${days} 天 ${hourText} 小时`;
  if (days) return `${days} 天`;
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1)} 小时`;
}

function formatAttendanceMinutes(minutes) {
  return formatWorkDuration(Math.max(0, Number(minutes) || 0) * 60);
}

function formatCompactMinutes(minutes) {
  const value = Math.max(0, Math.round(Number(minutes) || 0));
  if (value < 60) return `${value}m`;
  const hours = Math.floor(value / 60);
  const remainder = value % 60;
  return remainder ? `${hours}h${remainder}m` : `${hours}h`;
}

function isFutureCalendarDate(date, now = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()) > new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function attendanceDateContext(date) {
  const holiday = getHolidayInfo(date);
  if (!isEmployedOn(date, state.config)) return { status: "尚未入职", detail: "入职日期之前", canLeave: false };
  if (!isWorkday(date)) {
    const status = holiday?.type === "holiday" ? `${holiday.name}假期` : "休息日";
    return { status, detail: status, canLeave: false };
  }
  const makeup = holiday?.type === "makeup-workday";
  const status = makeup ? "调休补班" : "法定工作日";
  return { status, detail: `${status} · ${state.config.startTime}—${state.config.endTime}`, canLeave: true };
}

function dayDescriptor(date, now, rates, record = null, syncedIdleSeconds = 0) {
  const sameDay = date.toDateString() === now.toDateString();
  const joinDay = isJoinDate(date, state.config);
  const holiday = getHolidayInfo(date);
  const makeup = holiday?.type === "makeup-workday";
  const impact = getAttendanceImpact(record, state.config, date, syncedIdleSeconds);
  const planned = isFutureCalendarDate(date, now);
  const decorate = (descriptor) => {
    const hasAttendance = impact.leaveHours > 0 || impact.overtimeHours > 0 || impact.idleMinutes > 0;
    return {
      ...descriptor,
      impact,
      className: `${descriptor.className}${hasAttendance ? " has-attendance" : ""}${hasAttendance && planned ? " planned-attendance" : ""}`
    };
  };
  if (!isEmployedOn(date, state.config)) return decorate({ state: "未入职", value: "—", className: "not-employed", earned: 0 });
  if (!isWorkday(date)) {
    const stateLabel = joinDay ? "入职/假期" : holiday?.name || "休息日";
    return decorate({ state: stateLabel, value: joinDay ? "入职" : "休", className: `${holiday ? "holiday" : "weekend"}${joinDay ? " join" : ""}`, earned: 0 });
  }
  if (sameDay) {
    const progress = getDayProgress(now, state.config);
    return decorate({ state: joinDay ? "入职日" : makeup ? "调休补班" : "今天", value: money(progress.earned, 0), className: `today${makeup ? " makeup" : ""}${joinDay ? " join" : ""}`, earned: progress.earned });
  }
  if (date < now) return decorate({ state: joinDay ? "入职日" : makeup ? "调休补班" : "已完成", value: money(rates.daily, 0), className: `complete${makeup ? " makeup" : ""}${joinDay ? " join" : ""}`, earned: rates.daily });
  return decorate({ state: joinDay ? "入职日" : makeup ? "调休补班" : "待开始", value: joinDay ? "入职" : makeup ? money(rates.daily, 0) : "·", className: `future${makeup ? " makeup" : ""}${joinDay ? " join" : ""}`, earned: 0 });
}

function renderCalendar(now = new Date()) {
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  const firstDayIndex = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rates = getRates(state.config, calendarCursor);
  const stats = getMonthStats(calendarCursor, state.config, now);
  const attendance = getAttendanceMonthSummary(state.attendanceRecords, calendarCursor, state.config, now, state.breakSessions);
  const scheduleMeta = getScheduleMeta(year);
  $("#calendarTitle").textContent = monthName.format(calendarCursor);
  $("#calendarExpected").textContent = money(stats.expected, 0);
  $("#calendarActual").textContent = money(stats.actual, 0);
  $("#calendarProgress").textContent = `${Math.round(stats.progress * 100)}%`;
  $("#attendanceLeaveTotal").textContent = formatAttendanceHours(attendance.leaveHours, rates.workSeconds / 3600);
  $("#attendanceOvertimeTotal").textContent = formatAttendanceHours(attendance.overtimeHours, rates.workSeconds / 3600);
  $("#attendanceIdleTotal").textContent = formatAttendanceMinutes(attendance.idleMinutes);
  $("#attendanceRecordedDays").textContent = `${attendance.recordCount} 天`;
  $("#attendancePlanCount").textContent = attendance.futureCount
    ? `未来计划 ${attendance.futureCount} 天`
    : attendance.recordCount ? `已记录 ${attendance.recordCount} 天` : "尚未记录";
  $("#calendarRuleText").textContent = scheduleMeta.supported
    ? `${year} 年已按国务院法定节假日及调休补班安排计算。`
    : `${year} 年尚未内置官方安排，暂按周一至周五计算。`;
  $("#calendarRuleLink").hidden = !scheduleMeta.supported;
  if (scheduleMeta.source) $("#calendarRuleLink").href = scheduleMeta.source;

  const cells = [];
  for (let index = 0; index < firstDayIndex; index += 1) cells.push('<div class="calendar-day empty" aria-hidden="true"></div>');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    const dateKey = localDateValue(date);
    const record = getAttendanceRecord(dateKey);
    const syncedIdleSeconds = getBreakSecondsForDate(state.breakSessions, date);
    const descriptor = dayDescriptor(date, now, rates, record, syncedIdleSeconds);
    const badges = [
      descriptor.impact.leaveHours > 0 ? `<em class="leave">假 ${Number(descriptor.impact.leaveHours.toFixed(1))}h</em>` : "",
      descriptor.impact.overtimeHours > 0 ? `<em class="overtime">加 ${Number(descriptor.impact.overtimeHours.toFixed(1))}h</em>` : "",
      descriptor.impact.idleMinutes > 0 ? `<em class="idle">留 ${formatCompactMinutes(descriptor.impact.idleMinutes)}</em>` : ""
    ].join("");
    cells.push(`<button class="calendar-day ${descriptor.className}" data-date="${dateKey}" data-state="${descriptor.state}" data-earned="${descriptor.earned}" aria-label="${day}日，${descriptor.state}"><span class="day-top"><span class="day-number">${String(day).padStart(2, "0")}</span><span class="day-adjustments">${badges}</span></span><span class="day-value">${descriptor.value}</span><span class="day-state">${descriptor.state}</span></button>`);
  }
  while (cells.length % 7) cells.push('<div class="calendar-day empty" aria-hidden="true"></div>');
  $("#calendarGrid").innerHTML = cells.join("");
  $$(".calendar-day[data-date]").forEach((button) => button.addEventListener("click", () => showDayDetail(button)));
}

function showDayDetail(button) {
  $$(".calendar-day").forEach((cell) => cell.classList.remove("selected"));
  button.classList.add("selected");
  const [year, month, day] = button.dataset.date.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const record = getAttendanceRecord(button.dataset.date);
  const impact = getAttendanceImpact(record, state.config, date, getBreakSecondsForDate(state.breakSessions, date));
  const label = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long" }).format(date);
  const parts = [`${label} · ${button.dataset.state}`, `基础估算 ${money(Number(button.dataset.earned))}`];
  if (impact.leaveHours) parts.push(`请假 ${formatAttendanceHours(impact.leaveHours)}`);
  if (impact.overtimeHours) parts.push(`加班 ${formatAttendanceHours(impact.overtimeHours)}`);
  if (impact.idleMinutes) parts.push(`工间留白 ${formatAttendanceMinutes(impact.idleMinutes)}`);
  if (isFutureCalendarDate(date)) parts.push("未来计划");
  $("#dayDetail").textContent = parts.join(" · ");
  if (!isEmployedOn(date, state.config)) {
    notify("入职日期之前不能记录个人考勤");
    return;
  }
  openAttendanceDialog(button.dataset.date);
}

function attendanceDraftFromForm() {
  const form = $("#attendanceForm");
  const date = parseDateOnly(editingAttendanceDate);
  const rates = getRates(state.config, date || new Date());
  const standardHours = rates.workSeconds / 3600;
  const durationMode = form.elements.leaveDurationMode.value;
  const leaveHours = durationMode === "full"
    ? standardHours
    : durationMode === "half" ? standardHours / 2 : Number(form.elements.leaveHours.value);
  const existing = getAttendanceRecord(editingAttendanceDate);
  return {
    id: existing?.id || `attendance-${editingAttendanceDate}`,
    date: editingAttendanceDate,
    leaveEnabled: Boolean(form.elements.leaveEnabled.checked),
    leaveHours,
    overtimeEnabled: Boolean(form.elements.overtimeEnabled.checked),
    overtimeHours: Number(form.elements.overtimeHours.value),
    idleEnabled: Boolean(form.elements.idleEnabled.checked),
    idleManualMinutes: Number(form.elements.idleManualMinutes.value),
    note: form.elements.note.value.trim(),
    createdAt: existing?.createdAt || Date.now(),
    updatedAt: Date.now()
  };
}

function updateAttendancePreview() {
  if (!editingAttendanceDate) return;
  const form = $("#attendanceForm");
  const date = parseDateOnly(editingAttendanceDate);
  const draft = attendanceDraftFromForm();
  const syncedIdleSeconds = getBreakSecondsForDate(state.breakSessions, date);
  const impact = getAttendanceImpact(draft, state.config, date, syncedIdleSeconds);
  const details = [];
  if (impact.leaveHours) details.push(`请假 ${formatAttendanceHours(impact.leaveHours)}`);
  if (impact.overtimeHours) details.push(`加班 ${formatAttendanceHours(impact.overtimeHours)}`);
  if (impact.idleMinutes) details.push(`工间留白 ${formatAttendanceMinutes(impact.idleMinutes)}`);
  $("#attendanceRecordSummary").textContent = details.length ? details.join(" · ") : "未选择请假、加班或工间留白";
  $("#idleSyncedTime").textContent = formatAttendanceMinutes(impact.syncedIdleMinutes);
  $("#idleTotalTime").textContent = formatAttendanceMinutes(impact.idleMinutes);
  $("#leaveFields").hidden = !form.elements.leaveEnabled.checked;
  $("#leaveCustomField").hidden = !form.elements.leaveEnabled.checked || form.elements.leaveDurationMode.value !== "custom";
  $("#overtimeFields").hidden = !form.elements.overtimeEnabled.checked;
  $("#idleFields").hidden = !form.elements.idleEnabled.checked;
}

function openAttendanceDialog(dateKey) {
  const date = parseDateOnly(dateKey);
  if (!date || !isEmployedOn(date, state.config)) return;
  editingAttendanceDate = dateKey;
  const form = $("#attendanceForm");
  const record = getAttendanceRecord(dateKey);
  const rates = getRates(state.config, date);
  const standardHours = rates.workSeconds / 3600;
  const context = attendanceDateContext(date);
  const syncedIdleSeconds = getBreakSecondsForDate(state.breakSessions, date);
  const hasSyncedIdle = syncedIdleSeconds > 0;
  const maximumManualIdleMinutes = getMaximumManualIdleMinutes(state.config, date, syncedIdleSeconds);
  form.reset();
  $("#attendanceDialogTitle").textContent = goalDate.format(date);
  $("#attendanceOfficialState").textContent = context.detail;
  $("#attendanceBaseStatus").textContent = context.status;
  $("#attendanceStandardHours").textContent = `${Number(standardHours.toFixed(1))} 小时`;
  const future = isFutureCalendarDate(date);
  $("#attendanceRecordKind").textContent = future ? "未来计划" : record || hasSyncedIdle ? "已有记录" : "实际记录";
  $("#attendanceFutureNote").hidden = !future;
  $("#leaveUnavailable").hidden = context.canLeave;
  form.elements.leaveEnabled.disabled = !context.canLeave;
  form.elements.leaveEnabled.checked = Boolean(record?.leaveEnabled && context.canLeave);
  const savedLeaveHours = Math.max(0, Number(record?.leaveHours) || standardHours);
  form.elements.leaveDurationMode.value = Math.abs(savedLeaveHours - standardHours) < 0.01
    ? "full" : Math.abs(savedLeaveHours - standardHours / 2) < 0.01 ? "half" : "custom";
  form.elements.leaveHours.max = String(standardHours);
  form.elements.leaveHours.value = String(Math.min(standardHours, savedLeaveHours || 1));
  form.elements.overtimeEnabled.checked = Boolean(record?.overtimeEnabled);
  form.elements.overtimeHours.value = String(Math.max(0.5, Number(record?.overtimeHours) || 1));
  $("#idleUnavailable").hidden = context.canLeave;
  form.elements.idleEnabled.disabled = !context.canLeave || hasSyncedIdle;
  form.elements.idleEnabled.checked = Boolean(context.canLeave && (hasSyncedIdle || record?.idleEnabled));
  form.elements.idleManualMinutes.max = String(maximumManualIdleMinutes);
  form.elements.idleManualMinutes.value = String(Math.min(maximumManualIdleMinutes, Math.max(0, Number(record?.idleManualMinutes) || 0)));
  $("#idleManualLimit").textContent = `最多可补录 ${maximumManualIdleMinutes} 分钟，留白合计需小于 ${Number(standardHours.toFixed(1))} 小时`;
  $("#idleToggleLabel").textContent = hasSyncedIdle ? "片刻已同步" : "启用工间留白";
  form.elements.note.value = record?.note || "";
  $("#deleteAttendanceBtn").hidden = !record;
  $("#attendanceError").textContent = "";
  updateAttendancePreview();
  $("#attendanceDialog").showModal();
}

function saveAttendance(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const draft = attendanceDraftFromForm();
  const date = parseDateOnly(draft.date);
  const standardHours = getRates(state.config, date).workSeconds / 3600;
  const maximumManualIdleMinutes = getMaximumManualIdleMinutes(state.config, date, getBreakSecondsForDate(state.breakSessions, date));
  const error = $("#attendanceError");
  error.textContent = "";
  if (!draft.leaveEnabled && !draft.overtimeEnabled && !draft.idleEnabled) {
    error.textContent = "请至少开启请假、加班或工间留白；如需清空已有记录，请使用删除记录。";
    return;
  }
  if (draft.leaveEnabled && (!(draft.leaveHours > 0) || draft.leaveHours > standardHours)) {
    error.textContent = `请假时长应大于 0 且不超过 ${standardHours} 小时。`;
    return;
  }
  if (draft.overtimeEnabled && (!(draft.overtimeHours > 0) || draft.overtimeHours > 24)) {
    error.textContent = "加班时长应大于 0 且不超过 24 小时。";
    return;
  }
  if (draft.idleEnabled && (!Number.isInteger(draft.idleManualMinutes) || draft.idleManualMinutes < 0 || draft.idleManualMinutes > maximumManualIdleMinutes)) {
    error.textContent = `补录时长必须小于当天标准工时；当前最多可补录 ${maximumManualIdleMinutes} 分钟。`;
    return;
  }
  const existing = getAttendanceRecord(draft.date);
  state.attendanceRecords = existing
    ? state.attendanceRecords.map((record) => record.date === draft.date ? draft : record)
    : [...state.attendanceRecords, draft];
  saveState();
  $("#attendanceDialog").close();
  editingAttendanceDate = null;
  renderCalendar();
  notify(existing ? "考勤记录已更新" : isFutureCalendarDate(date) ? "考勤计划已保存" : "考勤记录已保存");
}

function deleteAttendance() {
  if (!editingAttendanceDate || !confirm("确定删除这一天的个人考勤记录吗？已同步的片刻计时不会被删除。")) return;
  state.attendanceRecords = state.attendanceRecords.filter((record) => record.date !== editingAttendanceDate);
  saveState();
  $("#attendanceDialog").close();
  editingAttendanceDate = null;
  renderCalendar();
  notify("考勤记录已删除");
}

function closeAttendanceDialog() {
  $("#attendanceDialog").close();
  editingAttendanceDate = null;
}

function updateConverter(todayEarned = getDayProgress(new Date(), state.config).earned, rates = getRates(state.config)) {
  const price = Math.max(0, Number($("#quickPrice").value) || 0);
  $("#quickDuration").textContent = formatWorkDuration(price / rates.perSecond);
  $("#quickExplanation").textContent = `按 ${money(rates.hourly)} / 小时计算`;
  $$(".item-card").forEach((card) => {
    const item = state.items.find((entry) => entry.id === card.dataset.id);
    if (!item) return;
    const now = new Date();
    const goal = getGoalProgress(item, state.config, now);
    const isDeadlinePlan = item.planMode === "date" && parseDateOnly(item.targetDate);
    const deadline = isDeadlinePlan ? getGoalDeadlinePlan(item, state.config, item.targetDate, now) : null;
    const deadlineDate = isDeadlinePlan ? parseDateOnly(item.targetDate) : null;
    card.querySelector(".item-time").textContent = `价格相当于 ${formatWorkDuration(item.price / rates.perSecond)} 工作时间`;
    card.querySelector(".item-plan-mode").textContent = isDeadlinePlan ? "按目标日期" : "按投入金额";
    card.querySelector(".item-daily").textContent = isDeadlinePlan
      ? `每个工作日需投入 ${money(deadline?.possible ? deadline.requiredDaily : item.dailyContribution)}`
      : `每个工作日投入 ${money(item.dailyContribution)}`;
    card.querySelector(".item-progress-value").textContent = `${money(goal.allocated)} / ${money(item.price)}`;
    card.querySelector(".goal-progress-bar").style.width = `${goal.progress * 100}%`;
    if (isDeadlinePlan && goal.remaining) {
      card.querySelector(".item-remaining").textContent = deadline?.possible ? `还需 ${deadline.remainingWorkdays} 个工作日` : "目标日期已过";
      card.querySelector(".item-goal-date").textContent = `计划 ${goalDate.format(deadlineDate)} 前买到`;
      card.querySelector(".item-monthly").textContent = deadline?.possible
        ? `本月建议 ${money(deadline.currentMonthAmount)} · 月均 ${money(deadline.averageMonthly)}`
        : "请编辑并调整目标日期";
      card.querySelector(".item-monthly").hidden = false;
    } else {
      card.querySelector(".item-remaining").textContent = goal.remaining ? `还需 ${goal.remainingWorkdays} 个工作日` : "目标已达成";
      card.querySelector(".item-goal-date").textContent = goal.remaining && goal.targetDate ? `预计 ${goalDate.format(goal.targetDate)} 可以买到` : "已经攒够，可以安排购买";
      card.querySelector(".item-monthly").hidden = true;
    }
  });
}

function renderItems() {
  if (!state.items.length) {
    $("#itemsGrid").innerHTML = '<div class="items-empty"><span>还没有想买目标</span><button id="emptyAddItemBtn" class="primary-button compact">＋ 添加目标</button></div>';
    $("#emptyAddItemBtn").addEventListener("click", () => openItemDialog());
    return;
  }
  $("#itemsGrid").innerHTML = state.items.map((item) => `
    <article class="item-card" data-id="${item.id}">
      <div class="item-actions"><button class="edit-item" title="编辑项目">编辑</button><button class="delete-item" title="删除项目" aria-label="删除项目">×</button></div>
      <h3>${escapeHtml(item.name)}</h3>
      <div class="item-meta"><span class="item-price">目标 ${money(item.price)}</span><span class="item-plan-mode"></span></div>
      <div class="item-progress-head"><span class="item-daily"></span><span class="item-progress-value"></span></div>
      <div class="goal-progress-track"><div class="goal-progress-bar"></div></div>
      <strong class="item-remaining"></strong>
      <span class="item-goal-date"></span>
      <span class="item-monthly" hidden></span>
      <span class="item-time"></span>
    </article>`).join("");
  $$(".delete-item").forEach((button) => button.addEventListener("click", () => deleteItem(button.closest(".item-card").dataset.id)));
  $$(".edit-item").forEach((button) => button.addEventListener("click", () => openItemDialog(button.closest(".item-card").dataset.id)));
  updateConverter();
}

function escapeHtml(value) {
  const node = document.createElement("div");
  node.textContent = value;
  return node.innerHTML;
}

function deleteItem(id) {
  state.items = state.items.filter((item) => item.id !== id);
  if (state.selectedEquivalentId === id) state.selectedEquivalentId = state.items[0]?.id || null;
  saveState();
  renderItems();
  notify("项目已删除");
}

function renderExpenses() {
  const net = getNetIncomeSummary(state.expenses, state.config, new Date());
  $("#dailyExpenseTotal").textContent = money(net.dailyExpenses);
  $("#monthlyExpenseTotal").textContent = money(net.monthlyExpenses);
  $("#expenseDailyNet").textContent = money(net.dailyNet);
  for (const frequency of ["daily", "monthly"]) {
    const list = state.expenses.filter((item) => item.frequency === frequency);
    const container = frequency === "daily" ? $("#dailyExpenseList") : $("#monthlyExpenseList");
    container.innerHTML = list.length ? list.map((item) => `
      <div class="expense-row" data-id="${item.id}">
        <span class="expense-row-name"><span>${escapeHtml(item.name)}</span>${frequency === "daily" ? `<small>${item.dailyMode === "calendar-day" ? "每一天" : "法定工作日"}</small>` : ""}</span>
        <strong class="expense-row-amount">${money(item.amount)}</strong>
        <span class="expense-row-actions"><button class="edit-expense" title="编辑消费">编辑</button><button class="delete-expense" title="删除消费" aria-label="删除消费">×</button></span>
      </div>`).join("") : `<div class="expense-empty">还没有${frequency === "daily" ? "每日" : "每月"}消费</div>`;
  }
  $$(".edit-expense").forEach((button) => button.addEventListener("click", () => openExpenseDialog(button.closest(".expense-row").dataset.id)));
  $$(".delete-expense").forEach((button) => button.addEventListener("click", () => deleteExpense(button.closest(".expense-row").dataset.id)));
}

function openExpenseDialog(id = null, frequency = "daily") {
  editingExpenseId = id;
  const expense = state.expenses.find((item) => item.id === id);
  const form = $("#expenseForm");
  form.reset();
  $("#expenseDialogTitle").textContent = expense ? "编辑消费" : "记录消费";
  $("#saveExpenseBtn").textContent = expense ? "保存修改" : "保存消费";
  form.elements.frequency.value = expense?.frequency || frequency;
  form.elements.dailyMode.value = expense?.dailyMode || "workday";
  toggleDailyModeField();
  if (expense) {
    form.elements.name.value = expense.name;
    form.elements.amount.value = expense.amount;
  }
  $("#expenseDialog").showModal();
}

function toggleDailyModeField() {
  const daily = $("#expenseForm").elements.frequency.value === "daily";
  $("#dailyModeField").hidden = !daily;
}

function saveExpense(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") {
    editingExpenseId = null;
    return $("#expenseDialog").close();
  }
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const existing = state.expenses.find((item) => item.id === editingExpenseId);
  const expense = {
    id: existing?.id || `expense-${Date.now()}`,
    name: data.name.trim(),
    amount: Number(data.amount),
    frequency: data.frequency,
    dailyMode: data.frequency === "daily" && data.dailyMode === "calendar-day" ? "calendar-day" : "workday",
    createdAt: existing?.createdAt || Date.now()
  };
  if (existing) state.expenses = state.expenses.map((item) => item.id === existing.id ? expense : item);
  else state.expenses.push(expense);
  editingExpenseId = null;
  saveState();
  $("#expenseDialog").close();
  renderExpenses();
  updateLive();
  notify(existing ? "消费项目已更新" : "消费项目已添加");
}

function deleteExpense(id) {
  state.expenses = state.expenses.filter((item) => item.id !== id);
  saveState();
  renderExpenses();
  updateLive();
  notify("消费项目已删除");
}

function openItemDialog(id = null) {
  editingItemId = id;
  const item = state.items.find((entry) => entry.id === id);
  const form = $("#itemForm");
  form.reset();
  form.elements.targetDate.min = localDateValue();
  $("#itemDialogTitle").textContent = item ? "编辑想买项目" : "新增想买项目";
  $("#saveItemBtn").textContent = item ? "保存修改" : "保存项目";
  $("#itemFormError").textContent = "";
  if (item) {
    form.elements.name.value = item.name;
    form.elements.price.value = item.price;
    form.elements.dailyContribution.value = item.dailyContribution;
    form.elements.planMode.value = item.planMode === "date" ? "date" : "amount";
    form.elements.targetDate.value = item.targetDate || "";
  }
  toggleGoalPlanFields();
  $("#itemDialog").showModal();
}

function toggleGoalPlanFields() {
  const form = $("#itemForm");
  const isDeadlinePlan = form.elements.planMode.value === "date";
  $("#goalAmountField").hidden = isDeadlinePlan;
  $("#goalDateField").hidden = !isDeadlinePlan;
  form.elements.dailyContribution.required = !isDeadlinePlan;
  form.elements.targetDate.required = isDeadlinePlan;
  $("#itemFormError").textContent = "";
  updateGoalPlanPreview();
}

function updateGoalPlanPreview() {
  const form = $("#itemForm");
  const preview = $("#goalPlanPreview");
  if (form.elements.planMode.value !== "date") {
    preview.hidden = true;
    return;
  }

  const price = Number(form.elements.price.value);
  const targetDateValue = form.elements.targetDate.value;
  const targetDate = parseDateOnly(targetDateValue);
  if (!(price > 0) || !targetDate) {
    preview.hidden = true;
    return;
  }

  const now = new Date();
  const existing = state.items.find((item) => item.id === editingItemId);
  const allocated = existing ? getGoalProgress(existing, state.config, now).allocated : 0;
  const draft = {
    price,
    dailyContribution: 0,
    baseAllocated: Math.min(price, allocated),
    planStartedAt: now.getTime(),
    createdAt: existing?.createdAt || now.getTime()
  };
  const plan = getGoalDeadlinePlan(draft, state.config, targetDateValue, now);
  preview.hidden = false;

  if (!plan.possible) {
    $("#goalRequiredDaily").textContent = "—";
    $("#goalCurrentMonth").textContent = "—";
    $("#goalAverageMonth").textContent = "—";
    $("#goalPlanResult").textContent = targetDate < new Date(now.getFullYear(), now.getMonth(), now.getDate())
      ? "目标日期已经过去，请选择今天或之后的日期。"
      : "这个日期前没有可用工作时间，请把目标日期向后调整。";
    $("#goalMonthlySchedule").innerHTML = "";
    $("#goalPlanNote").textContent = "";
    return;
  }

  $("#goalRequiredDaily").textContent = money(plan.requiredDaily);
  $("#goalCurrentMonth").textContent = money(plan.currentMonthAmount);
  $("#goalAverageMonth").textContent = money(plan.averageMonthly);
  $("#goalPlanResult").textContent = plan.remaining
    ? `剩余 ${money(plan.remaining)}，共安排 ${plan.remainingWorkdays} 个法定工作日。`
    : "当前累计金额已经达到目标。";
  $("#goalMonthlySchedule").innerHTML = plan.monthlySchedule.map((entry) => {
    const [year, month] = entry.month.split("-").map(Number);
    return `<div><span>${goalMonth.format(new Date(year, month - 1, 1))}</span><strong>${money(entry.amount)}</strong></div>`;
  }).join("");

  const notes = [];
  if (plan.remaining && plan.contributionDate && plan.contributionDate < targetDate) {
    notes.push(`目标日非有效工作日时，将在 ${goalDate.format(plan.contributionDate)} 前完成投入。`);
  }
  const unsupportedYears = unsupportedScheduleYears(now, targetDate);
  if (unsupportedYears.length) notes.push(`${unsupportedYears.join("、")} 年法定安排尚未内置，暂按周一至周五估算。`);
  else notes.push("已按国家法定节假日及调休补班安排计算。");
  $("#goalPlanNote").textContent = notes.join(" ");
}

function renderSettingsSummary() {
  const config = state.config;
  const rates = getRates(config, new Date());
  const entries = [
    ["月薪", money(config.salary)], ["入职日期", config.joinDate], ["本月法定工作日", `${rates.workDays} 天（含调休）`], ["工作时间", `${config.startTime}—${config.endTime}`],
    ["午休时间", `${config.breakStart}—${config.breakEnd}`], ["发薪日", `每月 ${config.payday} 日`], ["显示口径", config.displayBasis]
  ];
  $("#settingsSummary").innerHTML = entries.map(([term, value]) => `<div><dt>${term}</dt><dd>${escapeHtml(value)}</dd></div>`).join("");
}

function openSettings() {
  const form = $("#settingsForm");
  Object.entries(state.config).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value; });
  $("#settingsError").textContent = "";
  $("#settingsDialog").showModal();
}

function saveSettings(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") return $("#settingsDialog").close();
  const form = event.currentTarget;
  const next = Object.fromEntries(new FormData(form));
  next.salary = Number(next.salary);
  next.payday = Number(next.payday);
  const error = validateConfig(next);
  if (error) return void ($("#settingsError").textContent = error);
  state.config = next;
  saveState();
  $("#settingsDialog").close();
  updateLive();
  renderSettingsSummary();
  renderCalendar();
  renderItems();
  renderExpenses();
  notify("工作参数已更新");
}

function saveItem(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") {
    editingItemId = null;
    return $("#itemDialog").close();
  }
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const existing = state.items.find((item) => item.id === editingItemId);
  const now = new Date();
  const price = Number(data.price);
  const planMode = data.planMode === "date" ? "date" : "amount";
  const targetDate = planMode === "date" ? data.targetDate : "";
  const inputDaily = Number(data.dailyContribution);
  const error = $("#itemFormError");

  if (!data.name.trim() || !(price > 0)) {
    error.textContent = "请填写名称和有效的目标价格。";
    return;
  }
  if (planMode === "amount" && !(inputDaily > 0)) {
    error.textContent = "每个工作日投入金额必须大于 0。";
    return;
  }
  if (planMode === "date" && !parseDateOnly(targetDate)) {
    error.textContent = "请选择有效的目标日期。";
    return;
  }

  const planChanged = !existing
    || price !== Number(existing.price)
    || planMode !== (existing.planMode === "date" ? "date" : "amount")
    || (planMode === "amount" && inputDaily !== Number(existing.dailyContribution))
    || (planMode === "date" && targetDate !== existing.targetDate);
  const previousAllocated = existing ? getGoalProgress(existing, state.config, now).allocated : 0;
  const baseAllocated = planChanged ? Math.min(price, previousAllocated) : Math.min(price, Math.max(0, Number(existing?.baseAllocated) || 0));
  const planStartedAt = planChanged ? now.getTime() : Number(existing?.planStartedAt) || now.getTime();

  let dailyContribution = planMode === "amount" ? inputDaily : Number(existing?.dailyContribution) || 0;
  if (planMode === "date" && planChanged) {
    const plan = getGoalDeadlinePlan({
      price,
      dailyContribution: 0,
      baseAllocated,
      planStartedAt,
      createdAt: existing?.createdAt || now.getTime()
    }, state.config, targetDate, now);
    if (!plan.possible) {
      error.textContent = parseDateOnly(targetDate) < new Date(now.getFullYear(), now.getMonth(), now.getDate())
        ? "目标日期不能早于今天。"
        : "该日期前没有可用工作时间，请选择更晚的日期。";
      return;
    }
    dailyContribution = plan.requiredDaily;
  }

  const item = {
    id: existing?.id || `custom-${Date.now()}`,
    name: data.name.trim(),
    price,
    planMode,
    targetDate,
    dailyContribution,
    baseAllocated,
    planStartedAt,
    createdAt: existing?.createdAt || Date.now()
  };
  if (existing) state.items = state.items.map((entry) => entry.id === existing.id ? item : entry);
  else state.items.push(item);
  if (!state.selectedEquivalentId) state.selectedEquivalentId = item.id;
  saveState();
  editingItemId = null;
  event.currentTarget.reset();
  error.textContent = "";
  $("#itemDialog").close();
  renderItems();
  notify(existing ? "想买项目已更新" : "想买项目已添加");
}

function togglePaidBreak() {
  if (!state.activeBreakStartedAt) {
    state.activeBreakStartedAt = Date.now();
    $("#breakBtn").textContent = "结束并结算";
    $("#breakBtn").classList.add("running");
    notify("工间计时已开始");
  } else {
    const endedAt = Date.now();
    const durationSeconds = Math.max(1, Math.round((endedAt - state.activeBreakStartedAt) / 1000));
    state.breakSessions.push({ id: `break-${endedAt}`, startedAt: state.activeBreakStartedAt, endedAt, durationSeconds, earned: durationSeconds * getRates(state.config).perSecond });
    state.activeBreakStartedAt = null;
    $("#breakBtn").textContent = "开始计时";
    $("#breakBtn").classList.remove("running");
    notify(`已结算 ${formatWorkDuration(durationSeconds)}`);
  }
  saveState();
  renderCalendar();
  updateLive();
}

function togglePrivacy() {
  state.privacyMode = !state.privacyMode;
  saveState();
  $("#privacyBtn").classList.toggle("on", state.privacyMode);
  updateLive();
  renderCalendar();
  renderItems();
  renderExpenses();
  renderLedger();
  renderSettingsSummary();
  notify(state.privacyMode ? "金额已隐藏" : "金额已显示");
}

function renderBossCalendar() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const firstDayIndex = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  $("#bossTitle").textContent = monthName.format(now);
  const cells = [];
  for (let i = 0; i < firstDayIndex; i += 1) cells.push('<div class="boss-day empty"></div>');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const today = day === now.getDate() ? " today" : "";
    cells.push(`<div class="boss-day${today}">${String(day).padStart(2, "0")}</div>`);
  }
  $("#bossGrid").innerHTML = cells.join("");
}

function toggleBossMode(force) {
  const entering = force ?? $("#bossScreen").hidden;
  $("#bossScreen").hidden = !entering;
  $("#app").hidden = entering;
  if (entering) renderBossCalendar();
}

function openMini() {
  const popup = window.open(new URL("../?mini=1", import.meta.url), "salary-grid-mini", "popup=yes,width=420,height=260,resizable=yes");
  if (!popup) notify("浏览器阻止了弹窗，请允许后重试");
}

function init() {
  const miniMode = new URLSearchParams(location.search).get("mini") === "1";
  if (miniMode) {
    $("#app").hidden = true;
    $("#miniScreen").hidden = false;
    document.title = "薪格 · 时间账本";
  }

  $$("[data-view]").forEach((button) => button.addEventListener("click", () => {
    if (button.dataset.view === "ledger") activeBookId = null;
    setView(button.dataset.view);
  }));
  $$("[data-view-link]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.viewLink)));
  $("#settingsBtn").addEventListener("click", openSettings);
  $("#editSettingsBtn").addEventListener("click", openSettings);
  $("#settingsForm").addEventListener("submit", saveSettings);
  $("#itemForm").addEventListener("submit", saveItem);
  $$("#itemForm [name=planMode]").forEach((input) => input.addEventListener("change", toggleGoalPlanFields));
  $("#itemForm [name=price]").addEventListener("input", updateGoalPlanPreview);
  $("#itemForm [name=targetDate]").addEventListener("input", updateGoalPlanPreview);
  $("#expenseForm").addEventListener("submit", saveExpense);
  $("#bookForm").addEventListener("submit", saveBook);
  $("#transactionForm").addEventListener("submit", saveTransaction);
  $("#attendanceForm").addEventListener("submit", saveAttendance);
  $("#attendanceForm").addEventListener("input", updateAttendancePreview);
  $("#attendanceForm").addEventListener("change", updateAttendancePreview);
  $("#closeAttendanceBtn").addEventListener("click", closeAttendanceDialog);
  $("#cancelAttendanceBtn").addEventListener("click", closeAttendanceDialog);
  $("#deleteAttendanceBtn").addEventListener("click", deleteAttendance);
  $("#attendanceDialog").addEventListener("close", () => { editingAttendanceDate = null; });
  $$("#transactionForm [name=type]").forEach((input) => input.addEventListener("change", updateCategoryOptions));
  $("#transactionCategory").addEventListener("change", toggleCustomCategoryField);
  $("#transactionImages").addEventListener("change", addTransactionImages);
  $("#transactionDialog").addEventListener("close", cleanupStagedImages);
  $("#expenseForm [name=frequency]").addEventListener("change", toggleDailyModeField);
  $("#addItemBtn").addEventListener("click", () => openItemDialog());
  $("#addExpenseBtn").addEventListener("click", () => openExpenseDialog());
  $("#addBookBtn").addEventListener("click", () => openBookDialog());
  $("#backToBooksBtn").addEventListener("click", () => { activeBookId = null; renderLedger(); });
  $("#editBookBtn").addEventListener("click", () => openBookDialog(activeBookId));
  $("#addTransactionBtn").addEventListener("click", () => openTransactionDialog());
  $("#deleteBookBtn").addEventListener("click", deleteBook);
  $("#deleteTransactionBtn").addEventListener("click", deleteTransaction);
  $$("[data-expense-type]").forEach((button) => button.addEventListener("click", () => openExpenseDialog(null, button.dataset.expenseType)));
  $("#quickPrice").addEventListener("input", () => updateConverter());
  $("#breakBtn").addEventListener("click", togglePaidBreak);
  $("#privacyBtn").addEventListener("click", togglePrivacy);
  $("#bossBtn").addEventListener("click", () => toggleBossMode(true));
  $("#exitBossBtn").addEventListener("click", () => toggleBossMode(false));
  $("#miniBtn").addEventListener("click", openMini);
  $("#closeMiniBtn").addEventListener("click", () => { if (window.opener) window.close(); else location.href = new URL("../", import.meta.url).href; });
  $("#prevMonth").addEventListener("click", () => { calendarCursor.setMonth(calendarCursor.getMonth() - 1); renderCalendar(); });
  $("#nextMonth").addEventListener("click", () => { calendarCursor.setMonth(calendarCursor.getMonth() + 1); renderCalendar(); });
  $("#currentMonth").addEventListener("click", () => { calendarCursor = new Date(); calendarCursor.setDate(1); renderCalendar(); });
  $("#clearDataBtn").addEventListener("click", async () => {
    if (!confirm("确定清除全部本地设置、账本流水、想买项目、消费清单、个人考勤和离席记录吗？此操作无法撤销。")) return;
    localStorage.removeItem(STORAGE_KEY);
    await clearAttachments().catch(() => {});
    state = structuredClone(initialState);
    activeBookId = null;
    saveState();
    renderItems();
    renderExpenses();
    renderLedger();
    renderSettingsSummary();
    renderCalendar();
    updateLive();
    notify("本地数据已清除");
  });
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "h") {
      event.preventDefault();
      toggleBossMode();
    }
  });

  if (state.activeBreakStartedAt) {
    $("#breakBtn").textContent = "结束并结算";
    $("#breakBtn").classList.add("running");
  }
  $("#privacyBtn").classList.toggle("on", state.privacyMode);
  renderItems();
  renderExpenses();
  renderLedger();
  renderSettingsSummary();
  renderCalendar();
  updateLive();
  setInterval(() => updateLive(new Date()), 1000);

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadingForUpdate = false;
    if (hadController) {
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (reloadingForUpdate) return;
        reloadingForUpdate = true;
        location.reload();
      });
    }
    navigator.serviceWorker.register(new URL("../sw.js", import.meta.url), { updateViaCache: "none" })
      .then((registration) => registration.update())
      .catch(() => {});
  }
}

init();
