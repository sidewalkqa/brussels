const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { LANGUAGES, dictionary } = require("./dictionaries.js");

const load = () => import(pathToFileURL(path.join(__dirname, "..", "..", "map", "quality-layers.js")).href);

const targets = ({ id, types }) => types ? types.map(({ value }) => `${id}:${value}`) : [id];

test("every layer, type and defect is complete and unique", async () => {
  const { DEFECT_GROUPS, QUALITY_LAYERS } = await load();
  const ids = QUALITY_LAYERS.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  for (const layer of QUALITY_LAYERS) {
    for (const { color } of [layer, ...(layer.types || [])]) assert.match(color, /^#[0-9a-f]{6}$/, layer.id);
    assert.equal(Boolean(layer.types), Boolean(layer.property), layer.id);
    assert.equal(new Set(targets(layer)).size, targets(layer).length, layer.id);
  }
  const keys = [
    ...QUALITY_LAYERS.flatMap(layer => [layer.labelKey, ...(layer.types || []).map(({ labelKey }) => labelKey)]),
    ...DEFECT_GROUPS.flatMap(({ titleKey, defects }) => [titleKey, ...defects.flatMap(({ labelKey, hintKey }) => [labelKey, hintKey])]),
  ].filter(Boolean);
  for (const lang of Object.keys(LANGUAGES.languages)) {
    const known = dictionary(lang);
    assert.deepEqual(keys.filter(key => !(key in known)), [], lang);
  }
});

test("every quality layer except the sidewalk tags has its line on the statistics page", async () => {
  const { DEFECT_GROUPS, QUALITY_LAYERS } = await load();
  const listed = DEFECT_GROUPS.flatMap(({ defects }) => defects.map(({ target }) => target));
  const expected = QUALITY_LAYERS.filter(({ id }) => id !== "sidewalk-roads").flatMap(targets);
  assert.deepEqual([...listed].sort(), expected.sort());
});

test("a colour comes from the layer or from the type", async () => {
  const { colorExpression, qualityLayer, targetColor } = await load();
  assert.equal(targetColor("sidewalk-gaps"), qualityLayer("sidewalk-gaps").color);
  const [first, second] = qualityLayer("kerb-issues").types;
  assert.equal(targetColor("kerb-issues:kerb_untagged"), second.color);
  assert.equal(colorExpression("sidewalk-gaps"), qualityLayer("sidewalk-gaps").color);
  assert.deepEqual(colorExpression("kerb-issues"), [
    "match", ["get", "type"], first.value, first.color, second.value, second.color, qualityLayer("kerb-issues").color,
  ]);
});

test("an unknown layer or type fails loudly", async () => {
  const { colorExpression, targetColor } = await load();
  assert.throws(() => targetColor("nope"), /unknown quality layer: nope/);
  assert.throws(() => colorExpression("nope"), /unknown quality layer: nope/);
  assert.throws(() => targetColor("kerb-issues:nope"), /unknown type: kerb-issues:nope/);
  assert.throws(() => targetColor("sidewalk-gaps:nope"), /unknown type: sidewalk-gaps:nope/);
});
