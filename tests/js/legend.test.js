const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { parseHTML } = require("linkedom");

const { document } = parseHTML('<!doctype html><html lang="fr"><body><div id="legend-content"></div></body></html>');
globalThis.document = document;

const load = name => import(pathToFileURL(path.join(__dirname, "..", "..", "map", name)).href);
const LAYER = "sidewalk-roads";
const LONG = ["!=", ["get", "short"], true];
const ONLY = ["all", LONG, ["==", ["get", "separate_candidate"], true]];

function fakeMap() {
  const visibility = new Map([[LAYER, "none"]]);
  const filters = new Map();
  return {
    filters,
    getLayer: id => ({ id }),
    getLayoutProperty: (id) => visibility.get(id) ?? "visible",
    setLayoutProperty: (id, _, value) => visibility.set(id, value),
    setFilter: (id, filter) => filters.set(id, filter),
  };
}

async function legend() {
  const [{ store }, { TYPE_FILTERS }, { separateOnly }, { buildLegend }] = await Promise.all(
    ["store.js", "type-filters.js", "separate-only.js", "legend.js"].map(load));
  const map = fakeMap();
  store.map = map;
  const filter = TYPE_FILTERS[LAYER];
  separateOnly.set(false);
  filter.items.forEach(({ value }) => filter.active.add(value));
  const root = document.getElementById("legend-content");
  root.innerHTML = "";
  buildLegend(map);
  const sub = [...root.querySelectorAll(".legend-sub")].at(-1);
  const buttons = [...sub.querySelectorAll(".legend-sub-item")];
  return {
    separateOnly,
    only: buttons.at(-1),
    types: buttons.slice(0, -1),
    parent: sub.previousElementSibling,
    reset: sub.querySelector(".legend-sub-reset"),
    pressed: () => buttons.map(button => button.getAttribute("aria-pressed") === "true"),
    layer: () => [map.getLayoutProperty(LAYER), map.filters.get(LAYER) ?? null],
  };
}

const click = el => el.onclick({ stopPropagation() {} });
const NONE = [false, false, false, false, false];
const ALL = [true, true, true, true, true];

test("the separate candidates are shown alone, then the types come back as they were", async () => {
  const s = await legend();
  click(s.parent);
  click(s.types[0]);
  assert.deepEqual(s.pressed(), [false, true, true, true, true, false]);
  click(s.only);
  assert.deepEqual([s.separateOnly.isOn(), s.pressed(), s.layer()], [true, [...NONE, true], ["visible", ONLY]]);
  click(s.only);
  assert.deepEqual([s.separateOnly.isOn(), s.pressed()], [false, [false, true, true, true, true, false]]);
});

test("asking for the separate candidates shows a hidden layer", async () => {
  const s = await legend();
  assert.deepEqual([s.layer(), s.pressed()], [["none", null], [...NONE, false]]);
  click(s.only);
  assert.deepEqual([s.layer(), s.pressed(), s.parent.getAttribute("aria-pressed")], [["visible", ONLY], [...NONE, true], "true"]);
});

test("choosing a type or every type leaves the separate candidates", async () => {
  const s = await legend();
  click(s.only);
  click(s.types[1]);
  assert.deepEqual([s.separateOnly.isOn(), s.pressed()], [false, [false, true, false, false, false, false]]);
  assert.deepEqual(s.layer(), ["visible", ["all", LONG, ["in", ["get", "sw"], ["literal", ["yes"]]]]]);
  click(s.only);
  click(s.reset);
  assert.deepEqual([s.separateOnly.isOn(), s.pressed(), s.layer()], [false, [...ALL, false], ["visible", LONG]]);
  click(s.reset);
  assert.deepEqual([s.pressed(), s.layer()[0]], [[...NONE, false], "none"]);
});

test("a switch made elsewhere reaches the layer and the legend, without showing a hidden layer", async () => {
  const s = await legend();
  s.separateOnly.set(true);
  assert.deepEqual([s.layer(), s.pressed()], [["none", ONLY], [...NONE, false]]);
  click(s.parent);
  assert.deepEqual([s.layer(), s.pressed()], [["visible", ONLY], [...NONE, true]]);
  s.separateOnly.set(false);
  assert.deepEqual([s.layer(), s.pressed()], [["visible", LONG], [...ALL, false]]);
});
