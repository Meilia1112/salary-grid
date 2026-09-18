import {
  DEFAULT_CONFIG,
  formatClock,
  formatWorkDuration,
  getDayProgress,
  getGoalProgress,
  getMonthStats,
  getNetIncomeSummary,
  getRates,
  isEmployedOn,
  isJoinDate,
  isWorkday,
  validateConfig
} from "./calculations.js";
import { getHolidayInfo, getScheduleMeta } from "./holiday-calendar.js";
import { DEFAULT_CATEGORIES, LEDGER_COLORS, getBookSummary, getLedgerSummary, groupTransactionsByDate } from "./ledger.js";
import { clearAttachments, deleteAttachment, getAttachment, saveAttachment } from "./attachment-store.js";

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
    const items = rawItems.map((item) => ({
      ...item,
      dailyContribution: Number(item.dailyContribution) > 0 ? Number(item.dailyContribution) : Math.min(Number(item.price) || 1, 20),
      createdAt: Number(item.createdAt) || Date.now()
    }));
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
      breakSessions: Array.isArray(saved.breakSessions) ? saved.breakSessions : []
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

function dayDescriptor(date, now, rates) {
  const sameDay = date.toDateString() === now.toDateString();
  const joinDay = isJoinDate(date, state.config);
  const holiday = getHolidayInfo(date);
  const makeup = holiday?.type === "makeup-workday";
  if (!isEmployedOn(date, state.config)) return { state: "未入职", value: "—", className: "not-employed", earned: 0 };
  if (!isWorkday(date)) {
    const stateLabel = joinDay ? "入职/假期" : holiday?.name || "休息日";
    return { state: stateLabel, value: joinDay ? "入职" : "休", className: `${holiday ? "holiday" : "weekend"}${joinDay ? " join" : ""}`, earned: 0 };
  }
  if (sameDay) {
    const progress = getDayProgress(now, state.config);
    return { state: joinDay ? "入职日" : makeup ? "调休补班" : "今天", value: money(progress.earned, 0), className: `today${makeup ? " makeup" : ""}${joinDay ? " join" : ""}`, earned: progress.earned };
  }
  if (date < now) return { state: joinDay ? "入职日" : makeup ? "调休补班" : "已完成", value: money(rates.daily, 0), className: `complete${makeup ? " makeup" : ""}${joinDay ? " join" : ""}`, earned: rates.daily };
  return { state: joinDay ? "入职日" : makeup ? "调休补班" : "待开始", value: joinDay ? "入职" : makeup ? money(rates.daily, 0) : "·", className: `future${makeup ? " makeup" : ""}${joinDay ? " join" : ""}`, earned: 0 };
}

function renderCalendar(now = new Date()) {
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  const firstDayIndex = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rates = getRates(state.config, calendarCursor);
  const stats = getMonthStats(calendarCursor, state.config, now);
  const scheduleMeta = getScheduleMeta(year);
  $("#calendarTitle").textContent = monthName.format(calendarCursor);
  $("#calendarExpected").textContent = money(stats.expected, 0);
  $("#calendarActual").textContent = money(stats.actual, 0);
  $("#calendarProgress").textContent = `${Math.round(stats.progress * 100)}%`;
  $("#calendarRuleText").textContent = scheduleMeta.supported
    ? `${year} 年已按国务院法定节假日及调休补班安排计算。`
    : `${year} 年尚未内置官方安排，暂按周一至周五计算。`;
  $("#calendarRuleLink").hidden = !scheduleMeta.supported;
  if (scheduleMeta.source) $("#calendarRuleLink").href = scheduleMeta.source;

  const cells = [];
  for (let index = 0; index < firstDayIndex; index += 1) cells.push('<div class="calendar-day empty" aria-hidden="true"></div>');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    const descriptor = dayDescriptor(date, now, rates);
    cells.push(`<button class="calendar-day ${descriptor.className}" data-date="${year}-${month + 1}-${day}" data-state="${descriptor.state}" data-earned="${descriptor.earned}"><span class="day-number">${String(day).padStart(2, "0")}</span><span class="day-value">${descriptor.value}</span><span class="day-state">${descriptor.state}</span></button>`);
  }
  $("#calendarGrid").innerHTML = cells.join("");
  $$(".calendar-day[data-date]").forEach((button) => button.addEventListener("click", () => showDayDetail(button)));
}

function showDayDetail(button) {
  $$(".calendar-day").forEach((cell) => cell.classList.remove("selected"));
  button.classList.add("selected");
  const [year, month, day] = button.dataset.date.split("-").map(Number);
  const label = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long" }).format(new Date(year, month - 1, day));
  $("#dayDetail").textContent = `${label} · ${button.dataset.state} · 估算收入 ${money(Number(button.dataset.earned))}`;
}

function updateConverter(todayEarned = getDayProgress(new Date(), state.config).earned, rates = getRates(state.config)) {
  const price = Math.max(0, Number($("#quickPrice").value) || 0);
  $("#quickDuration").textContent = formatWorkDuration(price / rates.perSecond);
  $("#quickExplanation").textContent = `按 ${money(rates.hourly)} / 小时计算`;
  $$(".item-card").forEach((card) => {
    const item = state.items.find((entry) => entry.id === card.dataset.id);
    if (!item) return;
    const goal = getGoalProgress(item, state.config, new Date());
    card.querySelector(".item-time").textContent = `价格相当于 ${formatWorkDuration(item.price / rates.perSecond)} 工作时间`;
    card.querySelector(".item-daily").textContent = `每天投入 ${money(item.dailyContribution)}`;
    card.querySelector(".item-progress-value").textContent = `${money(goal.allocated)} / ${money(item.price)}`;
    card.querySelector(".goal-progress-bar").style.width = `${goal.progress * 100}%`;
    card.querySelector(".item-remaining").textContent = goal.remaining ? `还需 ${goal.remainingWorkdays} 个工作日` : "目标已达成";
    card.querySelector(".item-goal-date").textContent = goal.remaining && goal.targetDate ? `预计 ${goalDate.format(goal.targetDate)} 可以买到` : "已经攒够，可以安排购买";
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
      <span class="item-price">目标 ${money(item.price)}</span>
      <div class="item-progress-head"><span class="item-daily"></span><span class="item-progress-value"></span></div>
      <div class="goal-progress-track"><div class="goal-progress-bar"></div></div>
      <strong class="item-remaining"></strong>
      <span class="item-goal-date"></span>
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
  $("#itemDialogTitle").textContent = item ? "编辑想买项目" : "新增想买项目";
  $("#saveItemBtn").textContent = item ? "保存修改" : "保存项目";
  if (item) {
    form.elements.name.value = item.name;
    form.elements.price.value = item.price;
    form.elements.dailyContribution.value = item.dailyContribution;
  }
  $("#itemDialog").showModal();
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
  const item = {
    id: existing?.id || `custom-${Date.now()}`,
    name: data.name.trim(),
    price: Number(data.price),
    dailyContribution: Number(data.dailyContribution),
    createdAt: existing?.createdAt || Date.now()
  };
  if (existing) state.items = state.items.map((entry) => entry.id === existing.id ? item : entry);
  else state.items.push(item);
  if (!state.selectedEquivalentId) state.selectedEquivalentId = item.id;
  saveState();
  editingItemId = null;
  event.currentTarget.reset();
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
  const popup = window.open(`${location.origin}/?mini=1`, "salary-grid-mini", "popup=yes,width=420,height=260,resizable=yes");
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
  $("#expenseForm").addEventListener("submit", saveExpense);
  $("#bookForm").addEventListener("submit", saveBook);
  $("#transactionForm").addEventListener("submit", saveTransaction);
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
  $("#closeMiniBtn").addEventListener("click", () => { if (window.opener) window.close(); else location.href = "/"; });
  $("#prevMonth").addEventListener("click", () => { calendarCursor.setMonth(calendarCursor.getMonth() - 1); renderCalendar(); });
  $("#nextMonth").addEventListener("click", () => { calendarCursor.setMonth(calendarCursor.getMonth() + 1); renderCalendar(); });
  $("#currentMonth").addEventListener("click", () => { calendarCursor = new Date(); calendarCursor.setDate(1); renderCalendar(); });
  $("#clearDataBtn").addEventListener("click", async () => {
    if (!confirm("确定清除全部本地设置、账本流水、想买项目、消费清单和离席记录吗？此操作无法撤销。")) return;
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

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

init();
