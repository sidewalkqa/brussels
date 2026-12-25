const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "..", "..", "pages", "stats-data.js")).href);

const CROSSINGS = {
  crossing_nodes_found: 120,
  no_eligible_road: 15,
  on_excluded_way: 5,
  crossing_continuous: 8,
  connected_pedestrian_only: 2,
  crossing_connected: 80,
  crossing_fully_mapped: 45,
};

const rates = list => list.map(({ labelKey, pct }) => [labelKey.split(".")[2], pct]);

test("excluded crossings leave both the counts and the rates", async () => {
  const { crossingCounts, indicators } = await load();
  const s = { missing_crossings: CROSSINGS };
  assert.deepEqual(crossingCounts(s), { analysed: 100, connected: 80, expected: 90, tagged: 45 });
  assert.deepEqual(rates(indicators(s)), [["crossingsConnected", 80], ["crossingsTagged", 50]]);
});

test("a missing count hides its rate, a count of zero gives 0 %", async () => {
  const { indicators } = await load();
  const without = { ...CROSSINGS };
  delete without.crossing_connected;
  assert.deepEqual(rates(indicators({ missing_crossings: without })), [["crossingsTagged", 50]]);
  assert.deepEqual(rates(indicators({ missing_crossings: { ...CROSSINGS, crossing_connected: 0 } }))[0], ["crossingsConnected", 0]);
  assert.deepEqual(indicators({}), []);
});

test("a share is bounded and empty without a total", async () => {
  const { share } = await load();
  assert.equal(share(1, 0), null);
  assert.equal(share(0, 4), 0);
  assert.equal(share(5, 4), 100);
});

test("defect counts keep zero and missing apart", async () => {
  const { defectCounts } = await load();
  const counts = defectCounts({ sidewalk_gaps: { one_side_gap: 0 } });
  assert.equal(counts["sidewalk-gaps"], 0);
  assert.equal(counts["tactile-paving-issues"], undefined);
});
