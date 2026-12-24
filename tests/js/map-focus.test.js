const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "..", "..", "map", "focus.js")).href);

function filters() {
  const updates = [];
  const entry = (name, values) => ({
    items: values.map(value => ({ value })),
    active: new Set(values),
    update: () => updates.push(name),
  });
  return {
    updates,
    byLayer: {
      "missing-crossings": entry("missing-crossings", ["missing_way", "missing_tag", "wrong_tag"]),
      "kerb-issues": { ...entry("kerb-issues", ["kerb_missing", "kerb_untagged"]), active: new Set() },
    },
  };
}

function fakeMap() {
  const visibility = {};
  return { visibility, setLayoutProperty: (id, property, value) => { visibility[id] = [property, value]; } };
}

test("a layer and a type are read from the address", async () => {
  const { parseLayerFocus } = await load();
  assert.deepEqual(parseLayerFocus("?layer=missing-crossings:wrong_tag", filters().byLayer), { layerId: "missing-crossings", types: ["wrong_tag"] });
  assert.deepEqual(parseLayerFocus("?layer=missing-crossings:wrong_tag,missing_way", filters().byLayer).types, ["missing_way", "wrong_tag"]);
  assert.deepEqual(parseLayerFocus("?layer=missing-crossings%3Awrong_tag&x=1", filters().byLayer).types, ["wrong_tag"]);
  assert.deepEqual(parseLayerFocus("?layer=sidewalk-gaps", filters().byLayer), { layerId: "sidewalk-gaps", types: [] });
});

test("without a known type the whole layer is shown", async () => {
  const { parseLayerFocus } = await load();
  for (const search of ["?layer=kerb-issues", "?layer=kerb-issues:", "?layer=kerb-issues:nope"]) {
    assert.deepEqual(parseLayerFocus(search, filters().byLayer).types, ["kerb_missing", "kerb_untagged"], search);
  }
});

test("an absent or unknown layer changes nothing", async () => {
  const { applyLayerFocus, parseLayerFocus } = await load();
  for (const search of ["", "?layer=", "?review-zoom=18", "?layer=flow-ped", "?layer=background", "?layer=__proto__", "?layer=constructor:x"]) {
    assert.equal(parseLayerFocus(search, filters().byLayer), null, search);
  }
  const map = fakeMap();
  applyLayerFocus(map, null, filters().byLayer);
  assert.deepEqual(map.visibility, {});
});

test("the start zoom is raised to the zoom where the layer appears, never lowered", async () => {
  const { focusZoom } = await load();
  const layers = [{ id: "kerb-issues", minzoom: 13 }, { id: "low", minzoom: 9 }, { id: "bare" }];
  assert.equal(focusZoom({ layerId: "kerb-issues" }, layers, 12), 13);
  assert.equal(focusZoom({ layerId: "low" }, layers, 12), 12);
  assert.equal(focusZoom({ layerId: "bare" }, layers, 12), 12);
  assert.equal(focusZoom({ layerId: "missing" }, layers, 12), 12);
  assert.equal(focusZoom(null, layers, 12), 12);
});

test("focusing shows the layer with its types only and hides the flows", async () => {
  const { UNFOCUSED_LAYERS, applyLayerFocus } = await load();
  const map = fakeMap();
  const { byLayer, updates } = filters();
  applyLayerFocus(map, { layerId: "missing-crossings", types: ["missing_tag"] }, byLayer);
  assert.deepEqual([...byLayer["missing-crossings"].active], ["missing_tag"]);
  assert.deepEqual(updates, ["missing-crossings"]);
  assert.deepEqual(map.visibility["missing-crossings"], ["visibility", "visible"]);
  for (const id of UNFOCUSED_LAYERS) assert.deepEqual(map.visibility[id], ["visibility", "none"]);
});

test("focusing a layer without types leaves the filters alone", async () => {
  const { applyLayerFocus } = await load();
  const map = fakeMap();
  const { byLayer, updates } = filters();
  applyLayerFocus(map, { layerId: "sidewalk-gaps", types: [] }, byLayer);
  assert.deepEqual(updates, []);
  assert.deepEqual(map.visibility["sidewalk-gaps"], ["visibility", "visible"]);
});
