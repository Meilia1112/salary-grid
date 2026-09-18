export const LEDGER_COLORS = ["#3155ff", "#00a7a0", "#ff4d5f", "#ffd84d", "#17151f"];

export const DEFAULT_CATEGORIES = {
  expense: ["餐饮", "通勤", "购物", "居住", "娱乐", "医疗", "学习", "其他"],
  income: ["工资", "奖金", "兼职", "报销", "理财", "礼金", "其他"]
};

export function getBookSummary(book, transactions = []) {
  const rows = transactions.filter((item) => item.bookId === book.id);
  const income = rows.reduce((sum, item) => sum + (item.type === "income" ? Number(item.amount) || 0 : 0), 0);
  const expense = rows.reduce((sum, item) => sum + (item.type === "expense" ? Number(item.amount) || 0 : 0), 0);
  return {
    income,
    expense,
    balance: (Number(book.initialBalance) || 0) + income - expense,
    count: rows.length
  };
}

export function getLedgerSummary(books = [], transactions = []) {
  return books.filter((book) => book.includeInTotals !== false).reduce((total, book) => {
    const summary = getBookSummary(book, transactions);
    total.income += summary.income;
    total.expense += summary.expense;
    total.balance += summary.balance;
    total.count += summary.count;
    return total;
  }, { income: 0, expense: 0, balance: 0, count: 0 });
}

export function groupTransactionsByDate(transactions = []) {
  const groups = new Map();
  [...transactions]
    .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt))
    .forEach((item) => {
      const date = String(item.occurredAt).slice(0, 10);
      if (!groups.has(date)) groups.set(date, []);
      groups.get(date).push(item);
    });
  return [...groups.entries()].map(([date, items]) => ({
    date,
    items,
    income: items.reduce((sum, item) => sum + (item.type === "income" ? Number(item.amount) || 0 : 0), 0),
    expense: items.reduce((sum, item) => sum + (item.type === "expense" ? Number(item.amount) || 0 : 0), 0)
  }));
}
