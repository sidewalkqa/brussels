const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

function loadESLint() {
  try {
    return require("eslint").ESLint;
  } catch {
    return null;
  }
}

const ESLint = loadESLint();

const ROOT = path.join(__dirname, "..", "..");
const lint = ESLint && new ESLint({ cwd: ROOT });

async function rules(code, file = "map/main.js") {
  const [result] = await lint.lintText(code, { filePath: path.join(ROOT, file) });
  return result.messages.map(m => m.ruleId);
}

const options = { skip: ESLint ? false : "eslint is not installed: run npm ci" };

const HTML = 'import { html } from "../shared/html.js";\n';

test("markup must go through the html tag", options, async () => {
  for (const code of [
    'document.body.innerHTML = "<b>x</b>";',
    "document.body.innerHTML = `<b>${location.hash}</b>`;",
    "document.body.innerHTML += location.hash;",
    "document.body.outerHTML = location.hash;",
    'document.body.insertAdjacentHTML("beforeend", location.hash);',
    'document.write("x");',
  ]) {
    assert.deepEqual(await rules(code), ["no-restricted-syntax"], code);
  }
});

test("the html tag and empty strings are accepted", options, async () => {
  for (const code of [
    "document.body.innerHTML = html`<b>${location.hash}</b>`;",
    "document.body.innerHTML += html`<b>${location.hash}</b>`;",
    'document.body.innerHTML = "";',
    'document.body.insertAdjacentHTML("beforeend", html`<i>${location.hash}</i>`);',
  ]) {
    assert.deepEqual(await rules(code.includes("html`") ? HTML + code : code), [], code);
  }
});

test("only the libraries are globals, everything else is imported", options, async () => {
  assert.deepEqual(await rules("maplibregl.addProtocol('pmtiles', new pmtiles.Protocol().tile);", "map/main.js"), []);
  for (const file of ["map/main.js", "edit/main.js", "pages/stats.js"]) {
    assert.deepEqual(await rules("html`<b></b>`;\nI18N.fromDocument();", file), ["no-undef", "no-undef"], file);
  }
  assert.deepEqual(await rules("Chart.defaults.color = '#000';", "pages/charts.js"), []);
  assert.deepEqual(await rules("Chart.defaults.color = '#000';", "map/main.js"), ["no-undef"]);
  assert.deepEqual(await rules("Chart.defaults.color = '#000';", "pages/stats.js"), ["no-undef"]);
  assert.deepEqual(await rules("i18n.t('x');"), ["no-undef"]);
  assert.deepEqual(await rules("notDefinedAnywhere();"), ["no-undef"]);
});

test("edit logic and views never import a view", options, async () => {
  const view = 'import { detailView } from "./views/detail.js";\ndetailView();';
  assert.deepEqual(await rules(view, "edit/lock.js"), ["no-restricted-imports"]);
  assert.deepEqual(await rules(view, "edit/main.js"), []);
  assert.deepEqual(await rules('import { navView } from "./nav.js";\nnavView();', "edit/views/detail.js"), ["no-restricted-imports"]);
  assert.deepEqual(await rules('import { editLock } from "../lock.js";\neditLock();', "edit/views/detail.js"), []);
});

test("edit/app only takes view functions from the views", options, async () => {
  assert.deepEqual(await rules('import { detailView } from "../views/detail.js";\ndetailView();', "edit/app/selection.js"), []);
  assert.deepEqual(await rules('import { editLock } from "../views/detail.js";\neditLock();', "edit/app/selection.js"), ["no-restricted-imports"]);
});

test("each folder only imports the other folders it is allowed to", options, async () => {
  const from = (target, file) => rules(`import { x } from "${target}";\nx();`, file);
  const allowed = [
    ["../shared/html.js", "map/main.js"], ["../shared/html.js", "edit/lock.js"], ["../../shared/html.js", "edit/views/detail.js"],
    ["../shared/i18n.js", "pages/stats.js"], ["../map/quality-layers.js", "pages/stats.js"],
    ["../map/store.js", "edit/main.js"], ["../../map/api.js", "edit/app/dock.js"], ["../../map/store.js", "edit/app/choice.js"], ["./translator.js", "shared/i18n.js"],
  ];
  const refused = [
    ["../edit/lock.js", "map/main.js"], ["../pages/charts.js", "map/main.js"], ["../edit/lock.js", "pages/stats.js"],
    ["../map/store.js", "pages/stats.js"], ["../map/layers.js", "edit/lock.js"], ["../../map/layers.js", "edit/app/choice.js"],
    ["../../map/layers.js", "edit/views/detail.js"], ["../../pages/charts.js", "edit/app/choice.js"], ["../map/store.js", "shared/i18n.js"],
  ];
  for (const [target, file] of allowed) assert.deepEqual(await from(target, file), [], `${file} ${target}`);
  for (const [target, file] of refused) assert.deepEqual(await from(target, file), ["no-restricted-imports"], `${file} ${target}`);
});

test("only the entry points touch the objects kept for the tests", options, async () => {
  for (const name of ["BPNMap", "BPNEdit"]) {
    assert.deepEqual(await rules(`window.${name}.x();`, "edit/app/dock.js"), ["no-restricted-properties"]);
    assert.deepEqual(await rules(`window.${name}.x();`, "map/popup-layers.js"), ["no-restricted-properties"]);
  }
  assert.deepEqual(await rules("window.BPNMap = {};", "map/main.js"), []);
  assert.deepEqual(await rules("window.BPNEdit = {};", "edit/main.js"), []);
});
