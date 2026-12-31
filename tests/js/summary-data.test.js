const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { dictionary, LANGUAGES } = require("./dictionaries.js");

globalThis.document = {
  documentElement: { lang: "en", dataset: { locale: LANGUAGES.languages.en.locale, timeZone: LANGUAGES.timeZone } },
  getElementById: () => ({ textContent: JSON.stringify(dictionary("en")) }),
};

const load = name => import(pathToFileURL(path.join(__dirname, "..", "..", "pages", name)).href);

const month = index => new Date(Date.UTC(2024, index, 1)).toISOString().slice(0, 10);
const snapshots = values => values.map((sidewalk_documented_pct, index) => ({ date: month(index), type: "monthly", sidewalk_documented_pct }));
const steps = rises => rises.reduce((values, rise) => [...values, values.at(-1) + rise], [10]);
const repeat = (value, times) => Array(times).fill(value);

const defects = (counts, rules = 1) => ({
  rules,
  missing_crossings: { missing_crossing_way: counts.ways },
  tactile_paving_issues: { kerb_untagged_points: counts.untagged },
});
const verdicts = ({ rows }) => Object.fromEntries(rows.map(({ target, key, verdict }) => [target ?? key, verdict]));

test("the trend compares the last monthly snapshot with the one six months earlier", async () => {
  const { sidewalkTrend } = await load("summary-data.js");
  const history = snapshots(steps(repeat(1, 6)));
  const daily = { date: "2024-07-20", type: "daily", sidewalk_documented_pct: 90 };
  assert.deepEqual(sidewalkTrend([...history, daily]), { from: 10, to: 16, rise: 6, record: null });
  assert.equal(sidewalkTrend(history.slice(1)), null);
  assert.equal(sidewalkTrend([]), null);
});

test("a rise is a record only against six earlier rises and after six slower months", async () => {
  const { sidewalkTrend } = await load("summary-data.js");
  const record = rises => sidewalkTrend(snapshots(steps(rises))).record;
  assert.deepEqual(record([...repeat(1, 12), ...repeat(2, 6)]), { since: null });
  assert.deepEqual(record([...repeat(2, 6), ...repeat(1, 6), ...repeat(2, 6)]), { since: month(6) });
  assert.equal(record(repeat(1, 18)), null);
  assert.equal(record(repeat(-1, 18)), null);
  assert.equal(record(repeat(2, 8)), null);
});

test("more documentation and fewer issues are progress, the opposite a setback", async () => {
  const { monthlyChanges } = await load("summary-data.js");
  const entry = (date, documented, ways, km) => ({ date, sidewalk_documented_pct: documented, ped_km: km, defects: defects({ ways }) });
  const better = monthlyChanges([entry("2026-11-01", 47, 40, 100), entry("2026-12-01", 48, 20, 110)]);
  assert.deepEqual(verdicts(better), { sidewalk_documented_pct: "progress", "missing-crossings:missing_way": "progress", ped_km: "neutral" });
  const worse = monthlyChanges([entry("2026-11-01", 48, 20, 110), entry("2026-12-01", 47, 40, 100)]);
  assert.deepEqual(verdicts(worse), { sidewalk_documented_pct: "setback", "missing-crossings:missing_way": "setback", ped_km: "neutral" });
});

test("more kerbs without tactile_paving is no setback when kerbs were added", async () => {
  const { monthlyChanges } = await load("summary-data.js");
  const entry = (date, kerb_nodes, untagged) => ({ date, kerb_nodes, defects: defects({ untagged }) });
  const verdict = (...entries) => verdicts(monthlyChanges(entries))["kerb-issues:kerb_untagged"];
  assert.equal(verdict(entry("2026-11-01", 100, 5), entry("2026-12-01", 120, 8)), "neutral");
  assert.equal(verdict(entry("2026-11-01", 100, 5), entry("2026-12-01", 100, 8)), "setback");
  assert.equal(verdict(entry("2026-11-01", 100, 8), entry("2026-12-01", 120, 5)), "progress");
});

test("issues counted with other rules are not compared, a count of zero is", async () => {
  const { monthlyChanges } = await load("summary-data.js");
  const entry = (date, ways, rules) => ({ date, ped_km: 100, defects: defects({ ways }, rules) });
  assert.deepEqual(Object.keys(verdicts(monthlyChanges([entry("2026-11-01", 4, 1), entry("2026-12-01", 2, 2)]))), ["ped_km"]);
  const cleared = monthlyChanges([entry("2026-11-01", 4, 1), entry("2026-12-01", 0, 1)]);
  assert.equal(cleared.rows.find(({ target }) => target === "missing-crossings:missing_way").after, 0);
  assert.equal(monthlyChanges([entry("2026-12-01", 4, 1)]), null);
});

test("the statistics summary leaves out what the data does not say", async () => {
  const { statsSummary, evolutionSummary } = await load("summary.js");
  const stats = { sidewalk_roads: { documentation: { documented: 0, total: 40, documented_pct: 0 } } };
  const text = String(statsSummary(stats, []).markup);
  assert.match(text, /<strong>0\.0%<\/strong>/);
  assert.doesNotMatch(text, /undefined|null|NaN|\{\{/);
  assert.equal(statsSummary({}, []), null);
  assert.equal(evolutionSummary([]), null);
});
