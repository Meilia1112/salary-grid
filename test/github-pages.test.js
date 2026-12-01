import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("web assets support a GitHub Pages repository subpath", async () => {
  const [html, manifest, app, serviceWorker] = await Promise.all([
    read("index.html"),
    read("manifest.webmanifest"),
    read("src/app.js"),
    read("sw.js")
  ]);
  const parsedManifest = JSON.parse(manifest);

  assert.doesNotMatch(html, /(?:href|src)="\//);
  assert.match(html, /href="\.\/assets\/app-icon\.svg"/);
  assert.equal(parsedManifest.start_url, "./");
  assert.equal(parsedManifest.scope, "./");
  assert.match(parsedManifest.icons[0].src, /^\.\//);
  assert.match(app, /new URL\("\.\.\/sw\.js", import\.meta\.url\)/);
  assert.match(app, /window\.open\(new URL\("\.\.\/\?mini=1", import\.meta\.url\)/);
  assert.match(app, /location\.href = new URL\("\.\.\/", import\.meta\.url\)\.href/);
  assert.doesNotMatch(app, /location\.origin\}\//);
  assert.doesNotMatch(serviceWorker, /^\s*"\//m);
  assert.match(serviceWorker, /new URL\("\.\/index\.html", self\.location\.href\)/);
  assert.match(serviceWorker, /\.map\(\(path\) => new URL\(path, self\.location\.href\)\.href\)/);
});

test("mobile color controls do not inherit full-width form input sizing", async () => {
  const styles = await read("src/styles.css");
  assert.match(styles, /\.form-grid \.color-options input \{[^}]*width: 1px;[^}]*height: 1px;/);
  assert.match(styles, /\.amount-field input \{[^}]*flex: 1;[^}]*min-width: 0;/);
  assert.match(styles, /\.form-grid \.image-picker input \{[^}]*width: 1px;[^}]*height: 1px;/);
});

test("mobile calendar fits all seven weekdays without horizontal scrolling", async () => {
  const styles = await read("src/styles.css");
  assert.doesNotMatch(styles, /\.weekdays, \.calendar-grid \{ min-width: 560px;/);
  assert.match(styles, /\.weekdays, \.calendar-grid \{ width: 100%; min-width: 0; grid-template-columns: repeat\(7, minmax\(0, 1fr\)\); \}/);
  assert.match(styles, /\.calendar-day \{ min-width: 0; min-height: 68px; aspect-ratio: auto;/);
});
