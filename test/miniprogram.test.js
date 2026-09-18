import test from "node:test";
import assert from "node:assert/strict";
import miniCalculations from "../miniprogram/utils/calculations.js";
import miniLedger from "../miniprogram/utils/ledger.js";

const config = {
  ...miniCalculations.DEFAULT_CONFIG,
  salary: 10000,
  joinDate: "2026-01-01",
  startTime: "09:00",
  endTime: "18:00",
  breakStart: "12:00",
  breakEnd: "13:00"
};

test("mini program salary logic pauses during lunch", () => {
  const result = miniCalculations.getDayProgress(new Date(2026, 8, 18, 12, 30, 0), config);
  assert.equal(result.status, "break");
  assert.equal(result.progress, 3 / 8);
});

test("mini program ledger calculates opening balance and cash flow", () => {
  const book = { id: "daily", initialBalance: 100 };
  const rows = [
    { bookId: "daily", type: "income", amount: 500 },
    { bookId: "daily", type: "expense", amount: 80 }
  ];
  assert.deepEqual(miniLedger.getBookSummary(book, rows), { income: 500, expense: 80, balance: 520, count: 2 });
});
