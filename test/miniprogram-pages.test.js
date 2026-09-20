import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const storage = new Map();
globalThis.wx = {
  env: { USER_DATA_PATH: "wxfile://usr" },
  getStorageSync: (key) => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
  getFileSystemManager: () => ({ unlink() {} })
};

function setPath(target, path, value) {
  const keys = path.split(".");
  let cursor = target;
  keys.slice(0, -1).forEach((key) => {
    cursor[key] ||= {};
    cursor = cursor[key];
  });
  cursor[keys.at(-1)] = value;
}

function loadPage(path) {
  let definition;
  globalThis.Page = (page) => { definition = page; };
  delete require.cache[require.resolve(path)];
  require(path);
  definition.data = structuredClone(definition.data);
  definition.setData = function setData(patch) {
    Object.entries(patch).forEach(([key, value]) => setPath(this.data, key, value));
  };
  return definition;
}

test("mini program startup initializes storage and preserves existing records", () => {
  const { KEY, getState, saveState } = require("../miniprogram/utils/store.js");
  storage.clear();
  let app;
  globalThis.App = definition => { app = definition; };
  delete require.cache[require.resolve("../miniprogram/app.js")];
  require("../miniprogram/app.js");
  assert.doesNotThrow(() => app.onLaunch());
  assert.ok(storage.has(KEY));
  const existing = getState();
  existing.config.salary = 8600;
  existing.breakSessions = [{ id: "existing", startedAt: Date.now(), durationSeconds: 75, earned: 1.25 }];
  saveState(existing);
  app.onLaunch();
  assert.deepEqual(storage.get(KEY), existing);
  storage.clear();
});

test("all mini program tabs complete their initial render", () => {
  const today = loadPage("../miniprogram/pages/today/today.js");
  assert.doesNotThrow(() => today.refresh());
  assert.match(today.data.earned, /^¥/);

  const calendar = loadPage("../miniprogram/pages/calendar/calendar.js");
  assert.doesNotThrow(() => calendar.onLoad());
  assert.ok(calendar.data.cells.length >= 28);

  const ledger = loadPage("../miniprogram/pages/ledger/ledger.js");
  assert.doesNotThrow(() => ledger.render());
  assert.equal(ledger.data.mode, "home");

  const convert = loadPage("../miniprogram/pages/convert/convert.js");
  assert.doesNotThrow(() => convert.render());
  assert.ok(convert.data.items.length > 0);

  const profile = loadPage("../miniprogram/pages/profile/profile.js");
  assert.doesNotThrow(() => profile.render());
  assert.match(profile.data.daily, /^¥/);

  const history = loadPage("../miniprogram/pages/break-history/break-history.js");
  history.onLoad();
  assert.doesNotThrow(() => history.refresh());
  assert.equal(history.data.count, 0);
});

test("ending a resumed break saves one record and exposes it through history after reload", (t) => {
  const { getState, saveState } = require("../miniprogram/utils/store.js");
  const startedAt = Date.now();
  let clock = startedAt;
  t.mock.method(Date, "now", () => clock);
  globalThis.wx.showToast = () => {};
  const state = getState();
  state.breakSessions = [];
  state.activeBreakStartedAt = null;
  saveState(state);
  const today = loadPage("../miniprogram/pages/today/today.js");
  today.toggleBreak();
  assert.equal(getState().activeBreakStartedAt, startedAt);
  clock += 75000;
  const reloaded = loadPage("../miniprogram/pages/today/today.js");
  reloaded.toggleBreak();
  const saved = getState();
  assert.equal(saved.activeBreakStartedAt, null);
  assert.equal(saved.breakSessions.length, 1);
  assert.equal(saved.breakSessions[0].durationSeconds, 75);
  assert.equal(saved.breakSessions[0].startedAt, startedAt);
  assert.equal(saved.breakSessions[0].endedAt, clock);
  const settled = saved.breakSessions[0].earned;
  saved.config.salary *= 2;
  saveState(saved);
  const history = loadPage("../miniprogram/pages/break-history/break-history.js");
  history.onLoad();
  history.refresh();
  assert.equal(history.data.count, 1);
  assert.equal(history.data.groups[0].items[0].durationText, "00:01:15");
  assert.equal(history.data.groups[0].items[0].amountText, `¥${settled.toFixed(2)}`);
});
