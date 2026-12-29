const test = require("node:test");
const assert = require("node:assert/strict");
const { parseHTML } = require("linkedom");
const { loadEdit: load, memoryStorage } = require("./helpers.js");

const HERE = [4.35, 50.85];
const AWAY = [4.36, 50.85];
const MINUTE = 60 * 1000;

const { document } = parseHTML('<!doctype html><html lang="fr"><body></body></html>');
globalThis.document = document;

const settle = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};

function deferred() {
  const out = {};
  out.promise = new Promise((resolve, reject) => Object.assign(out, { resolve, reject }));
  return out;
}

const lineAt = ([lon, lat]) => [[lon, lat], [lon + 0.0002, lat]];

function mapData(...streets) {
  return streets.flatMap(([id, at, highway = "residential"]) => {
    const line = lineAt(at);
    return [
      ...line.map(([lon, lat], i) => ({ type: "node", id: id * 10 + i, lon, lat })),
      { type: "way", id, version: 1, nodes: [id * 10, id * 10 + 1], tags: { highway } },
    ];
  });
}

const tileStreet = (id, at) => ({
  type: "Feature",
  geometry: { type: "LineString", coordinates: lineAt(at) },
  properties: { osm_id: id, sw: "unknown", highway: "residential" },
});

function fakeMap() {
  const listeners = [];
  let center = HERE;
  let zoom = 18;
  const half = 0.002;
  const map = {
    streets: [],
    loaded: true,
    styleReady: true,
    drawn: [],
    moveTo(at, z = zoom) { center = at; zoom = z; },
    moving: false,
    idle() { map.loaded = true; map.fire("idle"); },
    fire(event, data = {}) { [...listeners].filter(([name]) => name === event).forEach(([, fn]) => fn(data)); },
    on: (event, fn) => { listeners.push([event, fn]); },
    off: (event, fn) => { listeners.splice(listeners.findIndex(([name, known]) => name === event && known === fn), 1); },
    isMoving: () => map.moving,
    isSourceLoaded: () => map.loaded,
    listening: event => listeners.filter(([name]) => name === event).length,
    getLayer: () => (map.styleReady ? { source: "pedestrian", sourceLayer: "sidewalk_roads" } : undefined),
    querySourceFeatures: () => map.streets.filter(f => map.loaded && Math.abs(f.geometry.coordinates[0][0] - center[0]) <= half),
    getSource: () => ({ maxzoom: 14, setData: (data) => { map.drawn = data.features.map(f => f.properties.osm_id).sort(); } }),
    setFeatureState: () => {},
    getCanvas: () => ({ clientWidth: 1000, clientHeight: 800 }),
    getCenter: () => ({ lng: center[0], lat: center[1] }),
    getZoom: () => zoom,
    getBounds: () => ({
      getWest: () => center[0] - half, getEast: () => center[0] + half,
      getSouth: () => center[1] - half, getNorth: () => center[1] + half,
    }),
  };
  return map;
}

async function loader(t, { env: name = "dev", texts = {} } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-26T04:00:00Z") });
  const [{ resolveEnv }, { createQueue }, { createRoadTypes }, { createCandidateFilter }, { createSkipList }, { createHandledList }, { installCandidateLoader }] = await Promise.all(
    ["env.js", "queue.js", "road-types.js", "candidate-filter.js", "skipped.js", "handled.js", "app/candidate-loader.js"].map(load));
  const env = resolveEnv(name, "https://example.test/");
  const storage = memoryStorage();
  const calls = [];
  const fetched = [];
  const statuses = [];
  const selected = [];
  const hints = [];
  const map = fakeMap();
  const roadTypes = createRoadTypes({ storage, env: name });
  const separate = { on: false };
  const ctx = {
    env,
    map,
    active: true,
    osm: {
      getMapData(bbox, { signal }) {
        const call = { ...deferred(), bbox, signal };
        calls.push(call);
        return call.promise;
      },
    },
    queue: createQueue({ storage, env: name }),
    candidateFilter: createCandidateFilter({ roadTypes, separateOnly: { isOn: () => separate.on } }),
    skipped: createSkipList({ storage, env: name }),
    handled: createHandledList({ storage, env: name }),
    state: { detail: { kind: "none" } },
    showStatus: status => statuses.push(status),
    renderNav: () => {},
    showNavHint: hint => hints.push(hint),
    selectWay: id => selected.push(id),
    selectNext: () => false,
  };
  installCandidateLoader(ctx, {
    fetchText: (url) => {
      const file = url.split("/").pop();
      fetched.push(file);
      return texts[file] ? texts[file]() : Promise.resolve("");
    },
  });
  return {
    ctx, map, roadTypes, separate, calls, fetched, statuses, selected, hints,
    shown: () => [...ctx.liveFeatures.keys()].sort(),
    status: () => statuses.at(-1),
    async move(at, zoom) {
      map.moveTo(at, zoom);
      ctx.scheduleCandidates();
      t.mock.timers.tick(300);
      await settle();
    },
    async wait(ms) {
      t.mock.timers.tick(ms);
      await settle();
    },
    async answer(i, ...streets) {
      calls[i].resolve(mapData(...streets));
      await settle();
    },
    async fail(i, error) {
      calls[i].reject(error);
      await settle();
    },
    async leave() {
      ctx.active = false;
      ctx.stopCandidates();
      ctx.state.detail = { kind: "none" };
      await settle();
    },
  };
}

const wayAt = (id, [lon, lat]) => ({ kind: "way", way: { id }, bbox: [lon, lat, lon + 0.0002, lat] });

test("live: an older answer arriving after a newer one changes nothing", async (t) => {
  const s = await loader(t);
  s.ctx.loadCandidates();
  await s.move(AWAY);
  assert.deepEqual(s.calls.map(c => c.signal.aborted), [true, false]);
  await s.answer(1, [2, AWAY]);
  const seen = s.statuses.length;
  await s.answer(0, [1, HERE]);
  assert.deepEqual([s.shown(), s.map.drawn], [[2], [2]]);
  assert.deepEqual(s.status(), { kind: "ready", count: 1 });
  assert.equal(s.statuses.length, seen);
});

test("live: an older request failing late, cancelled or not, does not wipe the newer streets", async (t) => {
  for (const error of [new DOMException("aborted", "AbortError"), new TypeError("Failed to fetch")]) {
    t.mock.timers.reset();
    const s = await loader(t);
    s.ctx.loadCandidates();
    await s.move(AWAY);
    await s.answer(1, [2, AWAY]);
    await s.fail(0, error);
    assert.deepEqual(s.shown(), [2]);
    assert.equal(s.status().kind, "ready");
  }
});

test("live: zooming out during a load cancels it, and its answer brings no street back", async (t) => {
  const s = await loader(t);
  s.ctx.loadCandidates();
  await s.move(HERE, 12);
  assert.equal(s.calls[0].signal.aborted, true);
  await s.answer(0, [1, HERE]);
  assert.deepEqual([s.shown(), s.status().kind], [[], "zoom"]);
});

test("live: going back over streets already loaded keeps the request in flight and uses its answer", async (t) => {
  const s = await loader(t);
  s.ctx.loadCandidates();
  await s.answer(0, [1, HERE]);
  await s.move(AWAY);
  await s.move(HERE);
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].signal.aborted, false);
  await s.answer(1, [2, AWAY]);
  assert.deepEqual(s.shown(), [1, 2]);
  assert.deepEqual(s.status(), { kind: "ready", count: 1 });
});

test("live: leaving the editor cancels the request and the one still scheduled", async (t) => {
  const s = await loader(t);
  s.ctx.loadCandidates();
  s.ctx.scheduleCandidates({ reuse: false });
  const seen = s.statuses.length;
  await s.leave();
  assert.equal(s.calls[0].signal.aborted, true);
  await s.answer(0, [1, HERE]);
  await s.wait(MINUTE);
  assert.deepEqual([s.calls.length, s.shown(), s.statuses.length], [1, [], seen]);
});

test("live: an answer from before a quick exit is not used after coming back", async (t) => {
  const s = await loader(t);
  s.ctx.loadCandidates();
  await s.leave();
  s.ctx.active = true;
  s.ctx.loadCandidates();
  await s.answer(0, [1, HERE]);
  assert.deepEqual([s.shown(), s.status().kind], [[], "loading"]);
  await s.answer(1, [2, HERE]);
  assert.deepEqual(s.shown(), [2]);
});

test("live: selecting another street while loading around the first keeps only the second load", async (t) => {
  const s = await loader(t);
  s.map.moveTo(HERE, 16);
  s.ctx.state.detail = wayAt(7, HERE);
  s.ctx.loadAroundSelection();
  s.ctx.state.detail = wayAt(8, AWAY);
  s.ctx.loadAroundSelection();
  assert.deepEqual(s.calls.map(c => c.signal.aborted), [true, false]);
  await s.answer(1, [2, AWAY]);
  await s.answer(0, [1, HERE]);
  assert.deepEqual(s.shown(), [2]);
});

test("live: a wider search stops when the selection changes or the editor closes", async (t) => {
  for (const [interrupt, hints] of [[async (s) => { s.ctx.state.detail = wayAt(9, AWAY); }, [""]], [s => s.leave(), []]]) {
    t.mock.timers.reset();
    const s = await loader(t);
    let picks = 0;
    s.ctx.selectNext = () => { picks += 1; return true; };
    assert.equal(s.ctx.searchWider(), true);
    await interrupt(s);
    await s.answer(0, [1, HERE]);
    assert.deepEqual([picks, s.hints, s.calls.length, s.ctx.isWidening()], [0, hints, 1, false]);
  }
});

test("live: a wider search started before a quick exit does not select anything after coming back", async (t) => {
  const s = await loader(t);
  let picks = 0;
  s.ctx.selectNext = () => { picks += 1; return true; };
  s.ctx.searchWider();
  await s.leave();
  s.ctx.active = true;
  s.ctx.loadCandidates();
  await s.answer(0, [1, HERE]);
  assert.deepEqual([picks, s.hints], [0, []]);
  assert.equal(s.calls[1].signal.aborted, false);
});

test("tiles: a slow first load gives way to the newer one", async (t) => {
  const s = await loader(t, { env: "prod" });
  s.map.streets = [tileStreet(1, HERE), tileStreet(2, AWAY)];
  s.map.loaded = false;
  s.ctx.loadCandidates();
  await s.move(AWAY);
  s.map.idle();
  await settle();
  assert.deepEqual(s.shown(), [2]);
  assert.equal(s.statuses.filter(({ kind }) => kind === "ready").length, 1);
});

test("tiles: leaving during a load draws nothing, and coming back loads again", async (t) => {
  const s = await loader(t, { env: "prod" });
  s.map.streets = [tileStreet(1, HERE)];
  s.map.loaded = false;
  s.ctx.loadCandidates();
  await settle();
  await s.leave();
  s.map.idle();
  await s.wait(MINUTE);
  assert.deepEqual([s.shown(), s.statuses.map(({ kind }) => kind)], [[], ["loading"]]);
  s.ctx.active = true;
  s.ctx.loadCandidates();
  await settle();
  assert.deepEqual(s.shown(), [1]);
});

test("tiles: a street that arrives after the wait is shown without having to leave the area", async (t) => {
  const s = await loader(t, { env: "prod" });
  s.map.streets = [tileStreet(1, HERE)];
  s.map.loaded = false;
  s.ctx.loadCandidates();
  await settle();
  await s.wait(5000);
  assert.deepEqual(s.shown(), []);
  s.map.idle();
  await s.wait(1000);
  assert.deepEqual([s.shown(), s.status()], [[1], { kind: "ready", count: 1 }]);
});

test("tiles: moving away before the tiles are ready does not mark the area left behind as loaded", async (t) => {
  const s = await loader(t, { env: "prod" });
  s.map.streets = [tileStreet(1, HERE), tileStreet(2, AWAY)];
  s.ctx.loadCandidates();
  await settle();
  s.map.loaded = false;
  await s.move(AWAY);
  await s.move(HERE);
  s.map.idle();
  await settle();
  await s.move(AWAY);
  assert.deepEqual(s.shown(), [1, 2]);
  assert.deepEqual(s.status(), { kind: "ready", count: 1 });
});

const tileAt = (z, x, y) => ({ tileID: { key: `${z}/${x}/${y}`, canonical: { z, x, y } } });
const TILE = tileAt(14, 8389, 5495);
const WIDER_TILE = tileAt(12, 2097, 1373);

function failTile(t, map, sourceId, tile) {
  const logged = t.mock.method(console, "error", () => {});
  map.fire("error", { error: new Error("tile"), sourceId, tile });
  assert.equal(logged.mock.callCount(), 1);
  logged.mock.restore();
}

test("tiles: a failed tile keeps the streets, says so, and the area is loaded again when it comes back", async (t) => {
  const s = await loader(t, { env: "prod" });
  s.map.streets = [tileStreet(1, HERE)];
  s.ctx.loadCandidates();
  await settle();
  await s.wait(6 * MINUTE);
  s.map.streets = [];
  failTile(t, s.map, "pedestrian", TILE);
  s.ctx.loadCandidates();
  await settle();
  assert.deepEqual([s.shown(), s.status().kind], [[1], "error"]);
  await s.move([4.5, 50.95]);
  assert.equal(s.status().kind, "ready");
  s.map.streets = [tileStreet(1, HERE), tileStreet(3, HERE)];
  s.map.fire("sourcedata", { sourceId: "pedestrian", tile: TILE });
  await s.move(HERE);
  assert.deepEqual([s.shown(), s.status()], [[1, 3], { kind: "ready", count: 2 }]);
});

test("tiles: failures of the background map or of another zoom do not concern the streets", async (t) => {
  const s = await loader(t, { env: "prod" });
  s.map.streets = [tileStreet(1, HERE)];
  s.ctx.loadCandidates();
  await settle();
  failTile(t, s.map, "urbis-ortho", TILE);
  failTile(t, s.map, "pedestrian", WIDER_TILE);
  failTile(t, s.map);
  s.ctx.loadCandidates();
  await settle();
  assert.deepEqual([s.shown(), s.status().kind], [[1], "ready"]);
});

test("tiles: loads given up during a move leave no listener behind", async (t) => {
  const s = await loader(t, { env: "prod" });
  s.map.streets = [tileStreet(1, HERE), tileStreet(2, AWAY)];
  s.map.loaded = false;
  s.ctx.loadCandidates();
  await settle();
  for (const at of [AWAY, HERE, AWAY]) await s.move(at);
  s.map.moving = true;
  s.map.idle();
  await settle();
  assert.deepEqual([s.shown(), s.map.listening("idle"), s.map.listening("sourcedata")], [[], 0, 1]);
  s.map.moving = false;
  await s.move(HERE);
  assert.deepEqual(s.shown(), [1]);
});

test("tiles: a style being replaced keeps the streets and loads again once it is back", async (t) => {
  const s = await loader(t, { env: "prod" });
  s.map.streets = [tileStreet(1, HERE)];
  s.ctx.loadCandidates();
  await settle();
  s.map.styleReady = false;
  s.ctx.loadCandidates();
  await settle();
  assert.deepEqual(s.shown(), [1]);
  s.map.streets.push(tileStreet(3, HERE));
  s.map.styleReady = true;
  s.map.idle();
  await s.wait(1000);
  assert.deepEqual(s.shown(), [1, 3]);
});

test("tiles: tiles reloaded while the data date is being read are waited for", async (t) => {
  const state = deferred();
  const s = await loader(t, { env: "prod", texts: { "state.txt": () => state.promise } });
  s.map.streets = [tileStreet(1, HERE)];
  s.ctx.loadCandidates();
  await settle();
  s.map.loaded = false;
  state.resolve("");
  await settle();
  s.map.idle();
  await settle();
  assert.deepEqual(s.shown(), [1]);
});

test("tiles: without the data date the streets are still shown", async (t) => {
  const s = await loader(t, { env: "prod", texts: { "state.txt": () => Promise.reject(new TypeError("Failed to fetch")) } });
  s.map.streets = [tileStreet(1, HERE)];
  s.ctx.loadCandidates();
  await settle();
  assert.deepEqual(s.shown(), [1]);
});

test("tiles: a failed street index is read again at the next search", async (t) => {
  let up = false;
  const index = () => up ? Promise.resolve(JSON.stringify({ ways: [[5, ...AWAY]] })) : Promise.reject(new TypeError("Failed to fetch"));
  const s = await loader(t, { env: "prod", texts: { "edit_candidates.json": index } });
  s.ctx.searchWider();
  await settle();
  assert.deepEqual([s.selected, s.hints.length], [[], 1]);
  up = true;
  s.ctx.searchWider();
  await settle();
  assert.deepEqual(s.selected, [5]);
  await s.ctx.searchWider();
  await settle();
  assert.equal(s.fetched.filter(f => f === "edit_candidates.json").length, 2);
});

test("tiles: a search over the index is dropped by an exit, even after coming back", async (t) => {
  for (const back of [false, true]) {
    t.mock.timers.reset();
    const index = deferred();
    const s = await loader(t, { env: "prod", texts: { "edit_candidates.json": () => index.promise } });
    s.ctx.searchWider();
    await s.leave();
    s.ctx.active = back;
    index.resolve(JSON.stringify({ ways: [[5, ...AWAY]] }));
    await settle();
    assert.deepEqual([s.selected, s.hints], [[], []]);
  }
});

test("live: the chosen road types filter what is shown without another request", async (t) => {
  const s = await loader(t);
  s.ctx.loadCandidates();
  await s.answer(0, [1, HERE], [2, HERE, "tertiary"]);
  const visible = () => s.ctx.shownCandidates().map(f => f.properties.osm_id);
  assert.deepEqual([s.shown(), visible(), s.map.drawn], [[1, 2], [1], [1]]);
  assert.deepEqual(s.status(), { kind: "ready", count: 1 });
  s.roadTypes.choose("tertiary", true);
  s.ctx.refreshCandidates();
  assert.deepEqual([visible(), s.map.drawn, s.status().count], [[1, 2], [1, 2], 2]);
  s.roadTypes.choose("residential", false);
  s.ctx.refreshCandidates();
  assert.deepEqual([visible(), s.map.drawn], [[2], [2]]);
  assert.equal(s.calls.length, 1);
});

test("tiles: the search over the index follows the chosen road types", async (t) => {
  const index = () => Promise.resolve(JSON.stringify({ ways: [[5, ...HERE, "tertiary"], [6, ...AWAY, "unclassified"], [7, 4.5, 50.85]] }));
  const s = await loader(t, { env: "prod", texts: { "edit_candidates.json": index } });
  s.ctx.searchWider();
  await settle();
  s.roadTypes.choose("tertiary", true);
  s.ctx.searchWider();
  await settle();
  assert.deepEqual(s.selected, [6, 5]);
});

test("tiles: only the separate candidates are shown and searched when asked", async (t) => {
  const index = () => Promise.resolve(JSON.stringify({ ways: [[5, ...HERE, "residential"], [6, ...AWAY, "residential", 1]] }));
  const s = await loader(t, { env: "prod", texts: { "edit_candidates.json": index } });
  const candidate = tileStreet(2, HERE);
  candidate.properties.separate_candidate = true;
  s.map.streets = [tileStreet(1, HERE), candidate];
  s.ctx.loadCandidates();
  await settle();
  assert.deepEqual([s.map.drawn, s.status().count], [[1, 2], 2]);
  s.separate.on = true;
  s.ctx.refreshCandidates();
  assert.deepEqual([s.map.drawn, s.status().count], [[2], 1]);
  s.ctx.searchWider();
  await settle();
  assert.deepEqual(s.selected, [6]);
  s.separate.on = false;
  s.ctx.refreshCandidates();
  assert.deepEqual(s.map.drawn, [1, 2]);
});
