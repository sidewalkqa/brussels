const test = require("node:test");
const assert = require("node:assert/strict");
const { parseHTML } = require("linkedom");
const { i18nFor } = require("./dictionaries.js");
const { loadEdit: load } = require("./helpers.js");

const { document } = parseHTML(`<!doctype html><html lang="fr"><body>
  <script type="application/json" id="i18n-dict">${JSON.stringify({
    "edit.error.pausedRate": "pause jusque vers {{time}}",
    "edit.error.network": "réseau",
  })}</script></body></html>`);
globalThis.document = document;

const BRUSSELS = [4.43, 50.846];
const M = 1 / 111320;

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
};

test("a zoom 16 tile is about 386 m wide in Brussels and contains the point it was computed from", async () => {
  const { tileOf, tileBox } = await load("context.js");
  const { x, y } = tileOf(BRUSSELS[0], BRUSSELS[1], 16);
  const [w, s, e, n] = tileBox(x, y, 16);
  assert.ok(w <= BRUSSELS[0] && BRUSSELS[0] < e);
  assert.ok(s <= BRUSSELS[1] && BRUSSELS[1] < n);
  const widthM = (e - w) / M * Math.cos((BRUSSELS[1] * Math.PI) / 180);
  const heightM = (n - s) / M;
  assert.ok(Math.abs(widthM - 386) < 5, widthM);
  assert.ok(Math.abs(heightM - 386) < 5, heightM);
  assert.ok((e - w) * (n - s) < 0.00002);
  assert.deepEqual(tileOf(-180, 85.06, 1), { x: 0, y: 0 });
  assert.deepEqual(tileOf(180, -85.06, 1), { x: 1, y: 1 });
});

test("a short street in the middle of a tile needs that tile only", async () => {
  const { tileOf, tileBox, tilesAlong } = await load("context.js");
  const { x, y } = tileOf(BRUSSELS[0], BRUSSELS[1], 16);
  const [w, s, e, n] = tileBox(x, y, 16);
  const mid = [(w + e) / 2, (s + n) / 2];
  const tiles = tilesAlong([[mid[0] - 0.0005, mid[1]], [mid[0] + 0.0005, mid[1]]], { zoom: 16, marginM: 20 });
  assert.deepEqual(tiles.map(t => t.id), [`16/${x}/${y}`]);
  assert.deepEqual(tiles[0].box, [w, s, e, n]);
});

test("the margin pulls in the neighbouring tile when the street runs close to its edge", async () => {
  const { tileOf, tileBox, tilesAlong } = await load("context.js");
  const { x, y } = tileOf(BRUSSELS[0], BRUSSELS[1], 16);
  const [, s, e] = tileBox(x, y, 16);
  const near = e - 10 * M / Math.cos((BRUSSELS[1] * Math.PI) / 180);
  const line = [[near, s + 0.001], [near, s + 0.0012]];
  assert.deepEqual(tilesAlong(line, { zoom: 16, marginM: 20 }).map(t => t.id), [`16/${x}/${y}`, `16/${x + 1}/${y}`]);
  assert.deepEqual(tilesAlong(line, { zoom: 16, marginM: 5 }).map(t => t.id), [`16/${x}/${y}`]);
});

test("a long diagonal street is cut into the tiles along it, not the whole box around it", async () => {
  const { tilesAlong } = await load("context.js");
  const line = [BRUSSELS, [BRUSSELS[0] + 0.03, BRUSSELS[1] + 0.02]];
  const tiles = tilesAlong(line, { zoom: 16, marginM: 20 });
  const xs = new Set(tiles.map(t => t.id.split("/")[1]));
  const ys = new Set(tiles.map(t => t.id.split("/")[2]));
  assert.ok(tiles.length < xs.size * ys.size / 2, `${tiles.length} of ${xs.size * ys.size}`);
  assert.ok(tiles.length >= Math.max(xs.size, ys.size));
  assert.equal(new Set(tiles.map(t => t.id)).size, tiles.length);
  const first = tiles[0].box;
  assert.ok(first[0] <= BRUSSELS[0] && BRUSSELS[0] < first[2]);
});

test("missing or broken coordinates give no tile", async () => {
  const { tilesAlong } = await load("context.js");
  assert.deepEqual(tilesAlong([], { zoom: 16, marginM: 20 }), []);
  assert.deepEqual(tilesAlong(null, { zoom: 16, marginM: 20 }), []);
  assert.equal(tilesAlong([[NaN, 1], null, BRUSSELS], { zoom: 16, marginM: 0 }).length, 1);
});

test("a tile is asked with its bounding box rounded like the other map calls", async () => {
  const { tileQuery } = await load("context.js");
  assert.equal(tileQuery({ box: [4.1, 50.2, 4.3, 50.4] }), "4.1000000,50.2000000,4.3000000,50.4000000");
});

test("walking and cycling ways and roads are kept from a map answer", async () => {
  const { contextFromMapData, CONTEXT_HIGHWAYS } = await load("context.js");
  assert.deepEqual([...CONTEXT_HIGHWAYS], ["footway", "pedestrian", "path", "steps", "cycleway"]);
  const nodes = [1, 2, 3].map(id => ({ type: "node", id, lon: 4 + id / 1000, lat: 50 }));
  const out = contextFromMapData([
    ...nodes,
    { type: "way", id: 10, nodes: [1, 2], tags: { highway: "footway", footway: "sidewalk" } },
    { type: "way", id: 11, nodes: [2, 3], tags: { highway: "cycleway" } },
    { type: "way", id: 12, nodes: [1, 3], tags: { highway: "residential", oneway: "yes" } },
    { type: "way", id: 18, nodes: [1, 3], tags: { highway: "primary", oneway: "-1" } },
    { type: "way", id: 19, nodes: [1, 3], tags: { highway: "construction" } },
    { type: "way", id: 13, nodes: [1, 9], tags: { highway: "path" } },
    { type: "way", id: 14, nodes: [1, 2], tags: { highway: "steps" }, visible: false },
    { type: "way", id: 15, nodes: [1, 2, 3] },
    { type: "way", id: 16, tags: { highway: "pedestrian" } },
    { type: "way", id: 17, nodes: [1, 2, 9, 3], tags: { highway: "pedestrian", area: "yes" } },
  ]);
  assert.deepEqual([...out.keys()], [10, 11, 12, 18, 17]);
  assert.deepEqual([...out.values()].map(({ properties: { road, oneway } }) => [road, oneway]), [[false, 0], [false, 0], [true, 1], [true, -1], [false, 0]]);
  assert.deepEqual(out.get(10).properties, { osm_id: 10, highway: "footway", footway: "sidewalk", road: false, oneway: 0, tags: JSON.stringify({ highway: "footway", footway: "sidewalk" }) });
  assert.deepEqual(out.get(11).properties.footway, "");
  assert.equal(out.get(17).geometry.coordinates.length, 3);
  assert.deepEqual([...contextFromMapData(null).keys()], []);
  assert.deepEqual([...contextFromMapData(nodes.concat({ type: "way", id: 10, nodes: [1, 2], tags: { highway: "footway" } }), ["path"]).keys()], []);
});

test("a tile read less than five minutes ago is reused, an older one is read again", async () => {
  const { createContextCache } = await load("context.js");
  let clock = 0;
  const cache = createContextCache({ reuseMs: 100, now: () => clock });
  const tiles = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(cache.missing(tiles), tiles);
  cache.put("a", new Map());
  assert.equal(cache.fresh("a"), true);
  assert.deepEqual(cache.missing(tiles).map(t => t.id), ["b"]);
  clock = 100;
  assert.equal(cache.fresh("a"), false);
  assert.equal(cache.size(), 0);
  assert.deepEqual(cache.missing(tiles).map(t => t.id), ["a", "b"]);
});

test("ways seen in two tiles are drawn once, with their longest geometry, and stale tiles drop out", async () => {
  const { createContextCache } = await load("context.js");
  let clock = 0;
  const cache = createContextCache({ reuseMs: 100, now: () => clock, max: 2 });
  const f = (id, n) => [id, { id, geometry: { type: "LineString", coordinates: Array.from({ length: n }, (_, i) => [i, 0]) }, properties: { osm_id: id } }];
  cache.put("a", new Map([f(1, 2), f(2, 2)]));
  clock = 50;
  cache.put("b", new Map([f(1, 3)]));
  const both = cache.features();
  assert.equal(both.type, "FeatureCollection");
  assert.deepEqual(both.features.map(x => [x.id, x.geometry.coordinates.length]).sort(), [[1, 3], [2, 2]]);
  clock = 120;
  assert.deepEqual(cache.features().features.map(x => x.id), [1]);
  cache.put("c", new Map());
  cache.put("d", new Map());
  assert.equal(cache.size(), 2);
  assert.equal(cache.fresh("b"), false);
  cache.clear();
  assert.equal(cache.size(), 0);
});

test("the surroundings are read by default on zoom 16 tiles with a 20 m margin, kept five minutes", async () => {
  const { SETTINGS, resolveEnv } = await load("env.js");
  assert.equal(SETTINGS.contextEnabled, true);
  assert.equal(SETTINGS.contextTileZoom, 16);
  assert.equal(SETTINGS.contextMarginM, 20);
  assert.equal(SETTINGS.contextReuseMs, 5 * 60 * 1000);
  const { CONTEXT_HIGHWAYS, CONTEXT_ROADS } = await load("context.js");
  assert.deepEqual(SETTINGS.contextHighways, [...CONTEXT_HIGHWAYS, ...CONTEXT_ROADS]);
  assert.equal(resolveEnv("prod", "https://x/index.html").contextTileZoom, 16);
});

test("the choice stays locked while the surroundings load, then says what is drawn", async () => {
  const { detailView } = await load("views/detail.js");
  const { editLock } = await load("lock.js");
  const base = { kind: "way", editable: true, seenWhole: true, way: { id: 5, version: 1, tags: {} }, choice: { mode: "both", both: "", left: "", right: "" } };
  assert.equal(editLock({ ...base, context: { done: false, loaded: 1, total: 3 } }), "context");
  assert.equal(editLock({ ...base, seenWhole: false, context: { done: false, loaded: 1, total: 3 } }), "hidden");
  assert.equal(editLock({ ...base, review: { zoom: 18.7, percent: 10, done: false }, context: { done: false, loaded: 0, total: 1 } }), "detail");
  assert.equal(editLock({ ...base, context: { done: true, loaded: 3, total: 3 } }), null);
  assert.equal(editLock(base), null);
  for (const lang of ["fr", "en", "nl"]) {
    const warnings = [];
    const i18n = i18nFor(lang, warnings);
    const loading = String(detailView({ ...base, context: { done: false, loaded: 1, total: 3 } }, i18n, "https://x", { autoQueue: true }));
    assert.match(loading, /1\/3/);
    assert.match(loading, /data-value="separate"[^>]*disabled/);
    const failed = String(detailView({ ...base, context: { done: false, loaded: 0, total: 2, error: "boom" } }, i18n, "https://x", { autoQueue: true }));
    assert.match(failed, /boom/);
    assert.match(failed, /data-edit-action="context-retry"/);
    const paused = String(detailView({ ...base, context: { done: false, loaded: 0, total: 2, paused: "until 12:30" } }, i18n, "https://x", { autoQueue: true }));
    assert.match(paused, /until 12:30/);
    assert.doesNotMatch(paused, /context-retry/);
    const done = String(detailView({ ...base, context: { done: true, loaded: 2, total: 2 } }, i18n, "https://x", { autoQueue: true }));
    assert.match(done, /class="edit-help edit-context"/);
    assert.doesNotMatch(done, /data-value="separate"[^>]*disabled/);
    assert.doesNotMatch(String(detailView(base, i18n, "https://x", { autoQueue: true })), /edit-context/);
    assert.deepEqual(warnings, []);
  }
});

function harness({ settings = {}, answers = null } = {}) {
  const calls = [];
  const drawn = [];
  let renders = 0;
  const timers = [];
  let clock = 1000;
  const pending = [];
  const osm = {
    getMapData(query) {
      calls.push(query);
      if (answers) return answers(query, calls.length);
      return new Promise((resolve, reject) => pending.push({ query, resolve, reject }));
    },
  };
  const ctx = {
    env: { contextEnabled: true, contextTileZoom: 16, contextMarginM: 20, contextReuseMs: 60000, contextHighways: ["footway"], ...settings },
    osm,
    active: true,
    state: { detail: { kind: "none" } },
    map: { getSource: id => (id === "edit-context" ? { setData: data => drawn.push(data) } : null) },
    renderDetail: () => { renders += 1; },
  };
  return {
    ctx,
    calls,
    drawn,
    pending,
    timers,
    renders: () => renders,
    now: () => clock,
    tick: ms => { clock += ms; },
    later: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  };
}

async function installed(h) {
  const { installContextLoader } = await load("app/context-loader.js");
  installContextLoader(h.ctx, { now: h.now, later: h.later });
  return h.ctx;
}

const footwayAnswer = () => Promise.resolve([
  { type: "node", id: 1, lon: 4.43, lat: 50.846 },
  { type: "node", id: 2, lon: 4.431, lat: 50.846 },
  { type: "way", id: 50, nodes: [1, 2], tags: { highway: "footway", footway: "sidewalk" } },
]);

function select(ctx, coords, extra = {}) {
  ctx.state.detail = { kind: "way", editable: true, way: { id: 7 }, coords, ...extra };
}

const LONG = [BRUSSELS, [BRUSSELS[0] + 0.012, BRUSSELS[1]]];

test("the tiles of a street are read one after the other, then drawn and the choice unlocked", async () => {
  const h = harness();
  const ctx = await installed(h);
  select(ctx, LONG);
  const done = ctx.loadContext();
  assert.equal(ctx.state.detail.context.done, false);
  assert.equal(ctx.state.detail.context.loaded, 0);
  const total = ctx.state.detail.context.total;
  assert.ok(total >= 3, total);
  for (let i = 0; i < total; i += 1) {
    await settle();
    assert.equal(h.pending.length, 1, `tile ${i} alone in flight`);
    h.pending.shift().resolve(await footwayAnswer());
  }
  await done;
  assert.deepEqual(ctx.state.detail.context, { done: true, loaded: total, total });
  assert.equal(h.calls.length, total);
  assert.deepEqual(h.drawn.at(-1).features.map(f => f.id), [50]);
  select(ctx, LONG);
  await ctx.loadContext();
  assert.equal(h.calls.length, total);
  assert.deepEqual(ctx.state.detail.context, { done: true, loaded: total, total });
});

test("a paused API leaves the choice locked and tries again when the pause ends", async () => {
  let paused = true;
  const h = harness({
    answers: () => {
      if (!paused) return footwayAnswer();
      const err = new Error("paused");
      err.name = "ApiPausedError";
      err.reason = "rate";
      err.until = 1000 + 30000;
      return Promise.reject(err);
    },
  });
  const ctx = await installed(h);
  select(ctx, [BRUSSELS, [BRUSSELS[0] + 0.0005, BRUSSELS[1]]]);
  await ctx.loadContext();
  assert.match(ctx.state.detail.context.paused, /pause jusque vers/);
  assert.equal(ctx.state.detail.context.done, false);
  assert.equal(h.timers.length, 1);
  assert.equal(h.timers[0].ms, 30250);
  paused = false;
  const before = h.renders();
  h.timers[0].fn();
  await settle();
  assert.equal(ctx.state.detail.context.done, true);
  assert.ok(h.renders() > before);
});

test("a pause that ends after the street was left does not read anything", async () => {
  const err = Object.assign(new Error("paused"), { name: "ApiPausedError", reason: "rate", until: 500 });
  const h = harness({ answers: () => Promise.reject(err) });
  const ctx = await installed(h);
  select(ctx, [BRUSSELS, [BRUSSELS[0] + 0.0005, BRUSSELS[1]]]);
  await ctx.loadContext();
  assert.equal(h.timers[0].ms, 250);
  ctx.state.detail = { kind: "none" };
  h.timers[0].fn();
  await settle();
  assert.equal(h.calls.length, 1);
});

test("a failed tile offers to read again and the retry finishes the job", async () => {
  let fail = true;
  const h = harness({ answers: () => (fail ? Promise.reject(new TypeError("Failed to fetch")) : footwayAnswer()) });
  const ctx = await installed(h);
  select(ctx, [BRUSSELS, [BRUSSELS[0] + 0.0005, BRUSSELS[1]]]);
  await ctx.loadContext();
  assert.equal(ctx.state.detail.context.error, "réseau");
  fail = false;
  const before = h.renders();
  await ctx.loadContext({ render: true });
  assert.equal(ctx.state.detail.context.done, true);
  assert.ok(h.renders() >= before + 2);
});

test("leaving the street stops reading its remaining tiles", async () => {
  const h = harness();
  const ctx = await installed(h);
  select(ctx, LONG);
  const run = ctx.loadContext();
  await settle();
  ctx.state.detail = { kind: "none" };
  h.pending.shift().resolve([]);
  await run;
  assert.equal(h.calls.length, 1);
});

test("a new street started while a tile is in flight waits for it instead of asking twice", async () => {
  const h = harness();
  const ctx = await installed(h);
  const line = [BRUSSELS, [BRUSSELS[0] + 0.0005, BRUSSELS[1]]];
  select(ctx, line);
  const first = ctx.loadContext();
  await settle();
  select(ctx, line, { way: { id: 8 } });
  const second = ctx.loadContext();
  await settle();
  assert.equal(h.calls.length, 1);
  h.pending.shift().resolve(await footwayAnswer());
  await Promise.all([first, second]);
  assert.equal(h.calls.length, 1);
  assert.equal(ctx.state.detail.context.done, true);
  assert.equal(ctx.state.detail.way.id, 8);
});

test("an error on a street already left is not shown on the new one", async () => {
  const h = harness();
  const ctx = await installed(h);
  select(ctx, [BRUSSELS, [BRUSSELS[0] + 0.0005, BRUSSELS[1]]]);
  const first = ctx.loadContext();
  await settle();
  select(ctx, [[BRUSSELS[0] + 0.05, BRUSSELS[1]], [BRUSSELS[0] + 0.0505, BRUSSELS[1]]], { way: { id: 9 } });
  const second = ctx.loadContext();
  await settle();
  h.pending.shift().reject(new TypeError("Failed to fetch"));
  await first;
  assert.equal(ctx.state.detail.context.error, undefined);
  h.pending.shift().resolve([]);
  await second;
  assert.equal(ctx.state.detail.context.done, true);
});

test("nothing is read when the setting is off or the street is not editable", async () => {
  const off = harness({ settings: { contextEnabled: false } });
  const ctxOff = await installed(off);
  select(ctxOff, LONG);
  await ctxOff.loadContext();
  assert.equal(ctxOff.state.detail.context, undefined);
  const h = harness();
  const ctx = await installed(h);
  select(ctx, LONG, { editable: false });
  await ctx.loadContext();
  ctx.state.detail = { kind: "loading" };
  await ctx.loadContext();
  assert.equal(h.calls.length, 0);
});

test("leaving the edit mode empties the drawn surroundings, and nothing breaks without a map", async () => {
  const h = harness({ answers: footwayAnswer });
  const ctx = await installed(h);
  select(ctx, [BRUSSELS, [BRUSSELS[0] + 0.0005, BRUSSELS[1]]]);
  await ctx.loadContext();
  assert.equal(h.drawn.at(-1).features.length, 1);
  ctx.active = false;
  ctx.stopContext();
  assert.equal(h.drawn.at(-1).features.length, 0);
  ctx.active = true;
  ctx.redrawContext();
  assert.equal(h.drawn.at(-1).features.length, 1);
  ctx.map = null;
  ctx.redrawContext();
});

test("hovering a drawn way lists its tags in order, and broken tags show nothing", async () => {
  const { contextTags, contextTagsView } = await load("views/context.js");
  const out = String(contextTagsView({ osm_id: 50, tags: JSON.stringify({ surface: "paving_stones", highway: "footway", footway: "sidewalk" }) }));
  assert.match(out, /w50/);
  const keys = [...out.matchAll(/class="label">([^<]+)</g)].map(m => m[1]);
  assert.deepEqual(keys, ["footway", "highway", "surface"]);
  assert.match(out, /paving_stones/);
  assert.match(String(contextTagsView({ osm_id: 51, tags: JSON.stringify({ name: "<b>x</b>" }) })), /&lt;b&gt;x&lt;\/b&gt;/);
  assert.deepEqual(contextTags({ tags: "{" }), {});
  assert.deepEqual(contextTags({ tags: "[1]" }), {});
  assert.deepEqual(contextTags({ tags: "null" }), {});
  assert.deepEqual(contextTags(null), {});
  assert.match(String(contextTagsView({ osm_id: "x" })), /—/);
  assert.match(String(contextTagsView(null)), /—/);
});

function fakeMap() {
  const handlers = {};
  return {
    handlers,
    on(event, layer, fn) { handlers[`${event}:${layer}`] = fn; },
  };
}

function fakePopup() {
  const log = [];
  let open = false;
  return {
    log,
    setHTML(h) { log.push(["html", h]); return this; },
    setLngLat(p) { log.push(["at", p]); return this; },
    isOpen: () => open,
    addTo() { open = true; log.push(["add"]); return this; },
    remove() { open = false; log.push(["remove"]); return this; },
  };
}

test("the tags of a drawn way follow the mouse in edit mode and go away when it leaves", async () => {
  const { installContextHover } = await load("app/context-hover.js");
  const map = fakeMap();
  const popup = fakePopup();
  const ctx = { active: true };
  installContextHover(ctx, map, { createPopup: () => popup });
  const move = map.handlers["mousemove:edit-context,edit-context-roads"];
  const feature = { properties: { osm_id: 50, tags: JSON.stringify({ highway: "footway" }) } };
  move({ features: [feature], lngLat: [4, 50] });
  move({ features: [feature], lngLat: [4.1, 50] });
  assert.equal(popup.log.filter(([k]) => k === "html").length, 1);
  assert.equal(popup.log.filter(([k]) => k === "add").length, 1);
  assert.deepEqual(popup.log.filter(([k]) => k === "at").map(([, p]) => p), [[4, 50], [4.1, 50]]);
  map.handlers["mouseleave:edit-context,edit-context-roads"]();
  assert.equal(popup.isOpen(), false);
  move({ features: [feature], lngLat: [4, 50] });
  assert.equal(popup.log.filter(([k]) => k === "html").length, 2);
  ctx.active = false;
  move({ features: [feature], lngLat: [4, 50] });
  assert.equal(popup.isOpen(), false);
  ctx.active = true;
  move({ features: [], lngLat: [4, 50] });
  assert.equal(popup.isOpen(), false);
  ctx.hideContextTags();
  assert.equal(popup.isOpen(), false);
});

test("a hovered road shows its direction and its sidewalk tags, or that it has none", async () => {
  const { contextTagsView } = await load("views/context.js");
  const rows = tags => [...String(contextTagsView({ osm_id: 5, road: true, tags: JSON.stringify(tags) })).matchAll(/class="label">([^<]*)<\/span><span class="value">([^<]*)</g)].map(m => m.slice(1));
  assert.deepEqual(rows({ surface: "asphalt", oneway: "yes", "sidewalk:right": "separate", "sidewalk:left": "no", highway: "primary", name: "A" }), [
    ["highway", "primary"], ["name", "A"], ["oneway", "yes"], ["sidewalk:left", "no"], ["sidewalk:right", "separate"],
  ]);
  assert.deepEqual(rows({ highway: "primary", maxspeed: "50" }), [["highway", "primary"], ["sidewalk", "—"]]);
});

test("leaving the edit mode also closes the tags of a hovered way", async () => {
  const h = harness();
  const ctx = await installed(h);
  let closed = 0;
  ctx.hideContextTags = () => { closed += 1; };
  ctx.stopContext();
  assert.equal(closed, 1);
});
