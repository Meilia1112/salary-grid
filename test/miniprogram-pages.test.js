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
  require(path);
  definition.data = structuredClone(definition.data);
  definition.setData = function setData(patch) {
    Object.entries(patch).forEach(([key, value]) => setPath(this.data, key, value));
  };
  return definition;
}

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
});
