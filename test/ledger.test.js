import test from "node:test";
import assert from "node:assert/strict";
import { getBookSummary, getLedgerSummary, groupTransactionsByDate } from "../src/ledger.js";

const books = [
  { id: "daily", initialBalance: 100, includeInTotals: true },
  { id: "trip", initialBalance: 20, includeInTotals: false }
];
const transactions = [
  { id: "1", bookId: "daily", type: "income", amount: 1000, occurredAt: "2026-09-18T09:00" },
  { id: "2", bookId: "daily", type: "expense", amount: 35, occurredAt: "2026-09-18T12:00" },
  { id: "3", bookId: "trip", type: "expense", amount: 10, occurredAt: "2026-09-17T12:00" }
];

test("summarizes one book including its opening balance", () => {
  assert.deepEqual(getBookSummary(books[0], transactions), { income: 1000, expense: 35, balance: 1065, count: 2 });
});

test("excludes opted-out books from the aggregate", () => {
  assert.deepEqual(getLedgerSummary(books, transactions), { income: 1000, expense: 35, balance: 1065, count: 2 });
});

test("groups newest transactions by day", () => {
  const groups = groupTransactionsByDate(transactions);
  assert.equal(groups[0].date, "2026-09-18");
  assert.equal(groups[0].income, 1000);
  assert.equal(groups[0].expense, 35);
  assert.equal(groups[1].date, "2026-09-17");
});
