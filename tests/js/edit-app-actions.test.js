const test = require("node:test");
const assert = require("node:assert/strict");
const { parseHTML } = require("linkedom");
const { html } = require("../../html.js");
const I18N = require("../../i18n.js");
const { loadEdit: load, memoryStorage } = require("./helpers.js");

const BASEMAPS = [];

function completeDom(el) {
  let proto = Object.getPrototypeOf(el);
  while (!Object.hasOwn(proto, "innerHTML")) proto = Object.getPrototypeOf(proto);
  const { get, set } = Object.getOwnPropertyDescriptor(proto, "innerHTML");
  proto.scrollIntoView = () => {};
  Object.defineProperty(el, "innerHTML", { get, set(value) { set.call(this, String(value)); } });
}

function freshDom() {
  const { document } = parseHTML(`<!doctype html><html lang="fr"><body>
    <div id="auth"><button id="login" data-edit-action="login"></button></div>
    <span id="pending"></span><div id="queue"></div><div id="detail"></div>
  </body></html>`);
  globalThis.document = document;
  globalThis.I18N = I18N;
  globalThis.html = html;
  globalThis.fetch = async () => ({ ok: false });
  globalThis.window = {
    location: { origin: "https://example.test", pathname: "/" },
    BPNMap: { setBasemap: id => BASEMAPS.push(id) },
  };
  document.querySelectorAll("div").forEach(completeDom);
  return document;
}

freshDom();

const COORDS = [[4.35, 50.85], [4.351, 50.85]];
const wayElement = (id = 7, tags = { highway: "residential", name: "Rue Test" }) => ({ type: "way", id, version: 3, visible: true, nodes: [1, 2], tags });
const nodeElements = () => COORDS.map(([lon, lat], i) => ({ type: "node", id: i + 1, version: 1, visible: true, lon, lat }));

const settle = async () => {
  for (let i = 0; i < 12; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
};

const press = async (el, dataset) => {
  const button = el.ownerDocument.createElement("button");
  Object.assign(button.dataset, dataset);
  el.appendChild(button);
  button.dispatchEvent(new el.ownerDocument.defaultView.Event("click", { bubbles: true, cancelable: true }));
  await settle();
};

async function editor({ osm = {}, loggedIn = true, allowed = true, env: settings = {}, detail = {} } = {}) {
  const document = freshDom();
  const [{ resolveEnv }, { createQueue }, { makeIntent, choiceFromIntent }, { installSelection }, { installUpload }] = await Promise.all(
    ["env.js", "queue.js", "intent.js", "app/selection.js", "app/upload.js"].map(load));
  const calls = [];
  const spy = (name, value) => (...args) => { calls.push([name, ...args]); return value; };
  const env = { ...resolveEnv("dev", "https://example.test/"), ...settings };
  const storage = memoryStorage({ "bpn.authEnv": env.name });
  const byId = id => document.getElementById(id);
  const way = wayElement();
  const live = { ways: [way], nodes: nodeElements() };
  const read = (type, ids) => (type === "way" ? live.ways : live.nodes).filter(f => [].concat(ids).includes(f.id));
  const ctx = {
    env,
    storage,
    active: true,
    map: null,
    osm: {
      isLoggedIn: () => loggedIn,
      logout: spy("osm.logout"),
      getFeature: async (type, id, full) => full ? [...live.nodes, ...read(type, id)] : read(type, id),
      getFeatures: async (type, ids) => read(type, ids),
      getUser: async () => ({ changesets: { count: 41 } }),
      uploadChangeset: async (tags, diff) => { calls.push(["uploadChangeset", tags, diff.modify.map(w => [w.id, w.tags])]); return { 900: {} }; },
      listChangesets: async () => { calls.push(["listChangesets"]); return []; },
      closeChangeset: spy("closeChangeset"),
      ...osm,
    },
    queue: createQueue({ storage, env: env.name }),
    skipped: { has: () => false, remove: spy("skipped.remove") },
    handled: { add: spy("handled.add") },
    reviews: { seenWhole: () => true, seenDetail: () => true },
    liveFeatures: new Map(),
    state: {
      user: { uid: 5, changesetsCount: 40 }, plan: null, result: null, busy: false,
      form: { remark: "", sources: ["survey"], sourceOther: "", useHashtags: false, hashtags: "", review: false },
      detail: {
        kind: "way", way, coords: COORDS, bbox: [4.35, 50.85, 4.351, 50.85], lengthM: 70, editable: true, queued: null,
        choice: choiceFromIntent(null), readAt: Date.now(), seenWhole: true, fitting: false, visible: true, ...detail,
      },
    },
    el: { auth: byId("auth"), pending: byId("pending"), queue: byId("queue"), detail: byId("detail") },
    writeAllowed: () => allowed,
    qualityNow: () => ({ basemapOk: true, tooFast: false, paceLeftMs: 0, lookMode: "warn", lookHasty: false }),
    reviewState: () => null,
    frameWay: () => "visible",
    wholeWayVisible: () => true,
    bringWholeWayIntoView: spy("bringWholeWayIntoView", "moving"),
    applyView: (view) => { calls.push(["applyView", view]); ctx.state.detail = { ...ctx.state.detail, fitting: view === "moving" }; },
    selectNext: spy("selectNext", false),
    revokeNotice: () => "notice",
  };
  for (const name of ["showSideLines", "redrawSelection", "clearPendingKeys", "replayPendingKeys", "showSelection", "renderNav", "setDockOpen", "markVisited", "startReview",
    "noteReview", "loadContext", "loadAroundSelection", "syncQueuedState", "forgetCandidates", "recordChoice", "refreshAuth", "scheduleCandidates", "goToUnseenPart", "skipSelected"]) {
    ctx[name] = spy(name);
  }
  installSelection(ctx);
  installUpload(ctx);
  const add = () => {
    const intent = makeIntent({ way, left: "yes", right: "yes", bbox: ctx.state.detail.bbox, lengthM: 70, coords: COORDS });
    ctx.queue.put(intent);
    return intent;
  };
  const called = name => calls.filter(c => c[0] === name).map(c => c.slice(1));
  return { ctx, add, calls, called, live, detail: ctx.el.detail, queueEl: ctx.el.queue };
}

test("the detail buttons queue a choice, take it back and switch between one and two sides", async () => {
  const { ctx, called, detail } = await editor();
  await press(detail, { editAction: "choose", side: "both", value: "separate" });
  assert.deepEqual(ctx.queue.list().map(i => i.set), [{ "sidewalk:both": "separate" }]);
  assert.equal(ctx.state.detail.queued.wayId, 7);
  assert.equal(called("recordChoice").length, 1);
  assert.equal(called("selectNext").length, 1);

  await press(detail, { editAction: "unqueue" });
  assert.equal(ctx.queue.size(), 0);
  assert.equal(ctx.state.detail.queued, null);
  assert.deepEqual(ctx.state.detail.choice, { mode: "both", both: "", left: "", right: "" });

  await press(detail, { editAction: "mode", mode: "sides" });
  assert.equal(ctx.state.detail.choice.mode, "sides");
  await press(detail, { editAction: "choose", side: "left", value: "yes" });
  assert.equal(ctx.queue.size(), 0);
  await press(detail, { editAction: "choose", side: "right", value: "no" });
  assert.deepEqual(ctx.queue.list().map(i => i.set), [{ "sidewalk:left": "yes", "sidewalk:right": "no" }]);
});

test("a street still to be looked at accepts no choice", async () => {
  const blocked = await editor({ detail: { seenWhole: false } });
  await press(blocked.detail, { editAction: "choose", side: "both", value: "yes" });
  await press(blocked.detail, { editAction: "mode", mode: "sides" });
  await press(blocked.detail, { editAction: "queue" });
  assert.equal(blocked.ctx.queue.size(), 0);
  assert.equal(blocked.ctx.state.detail.choice.mode, "both");
});

test("without automatic queueing the choice waits for the button", async () => {
  const { ctx, detail } = await editor({ env: { autoQueue: false } });
  await press(detail, { editAction: "choose", side: "both", value: "no" });
  assert.equal(ctx.queue.size(), 0);
  await press(detail, { editAction: "queue" });
  assert.deepEqual(ctx.queue.list().map(i => i.set), [{ "sidewalk:both": "no" }]);
});

test("the other detail buttons reach the map, the review and the navigation", async () => {
  const { ctx, called, detail } = await editor();
  BASEMAPS.length = 0;
  for (const editAction of ["basemap", "review-next", "context-retry", "skip", "next", "unknown"]) await press(detail, { editAction });
  assert.deepEqual(BASEMAPS, ["urbis-ortho"]);
  assert.deepEqual([called("goToUnseenPart"), called("loadContext"), called("skipSelected")], [[[]], [[{ render: true }]], [[]]]);
  assert.equal(called("selectNext").length, 1);
  await press(detail, { editAction: "fit" });
  assert.equal(called("bringWholeWayIntoView")[0][1], true);
  assert.deepEqual(called("applyView"), [["moving"]]);
  assert.equal(ctx.state.detail.userFit, true);
});

test("the queue buttons remove, undo, open a street and lead to the login", async () => {
  const { ctx, add, called, queueEl } = await editor();
  ctx.state.detail = { ...ctx.state.detail, queued: add() };
  ctx.state.plan = { groups: [], dropped: [] };
  await press(queueEl, { editAction: "dequeue", wayId: "7" });
  assert.equal(ctx.queue.size(), 0);
  assert.deepEqual([ctx.state.plan, ctx.state.detail.queued], [null, null]);
  add();
  await press(queueEl, { editAction: "undo" });
  assert.equal(ctx.queue.size(), 0);

  ctx.state.detail = { kind: "none" };
  await press(queueEl, { editAction: "open-queued", wayId: "abc" });
  assert.equal(ctx.state.detail.kind, "none");
  await press(queueEl, { editAction: "open-queued", wayId: "7" });
  assert.equal(ctx.state.detail.way.id, 7);

  let focused = 0;
  globalThis.document.getElementById("login").focus = () => { focused += 1; };
  await press(queueEl, { editAction: "goto-login" });
  assert.equal(focused, 1);
  assert.ok(called("syncQueuedState").length >= 2);
});

test("a prepared street is sent with its tags, then leaves the queue and the map", async () => {
  const { ctx, add, called, queueEl } = await editor();
  add();
  await press(queueEl, { editAction: "plan" });
  assert.equal(ctx.state.plan.groups.length, 1);
  await press(queueEl, { editAction: "send" });
  const [[tags, ways]] = called("uploadChangeset");
  assert.deepEqual([tags.source, tags.changesets_count], ["survey", "41"]);
  assert.deepEqual(ways, [[7, { highway: "residential", name: "Rue Test", "sidewalk:both": "yes" }]]);
  assert.equal(ctx.queue.size(), 0);
  assert.deepEqual([ctx.state.plan, ctx.state.busy, ctx.state.result.failed], [null, false, null]);
  assert.deepEqual([called("handled.add"), called("forgetCandidates"), called("scheduleCandidates")], [[[[7]]], [[[7]]], [[{ reuse: false }]]]);
  assert.equal(called("listChangesets").length, 0);
});

test("nothing is sent without a session, a permission, a source or valid lengths", async () => {
  const cases = [
    [{ loggedIn: false }, () => {}, null],
    [{ allowed: false }, () => {}, "edit.upload.notAllowed"],
    [{}, (form) => { form.sources = []; }, "edit.upload.sourceRequired"],
    [{}, (form) => { form.sourceOther = "x".repeat(300); }, /./],
  ];
  for (const [options, change, message] of cases) {
    const { ctx, add, called, queueEl } = await editor(options);
    add();
    await press(queueEl, { editAction: "plan" });
    change(ctx.state.form);
    await press(queueEl, { editAction: "send" });
    assert.equal(called("uploadChangeset").length, 0);
    assert.equal(ctx.queue.size(), 1);
    if (message) assert.match(ctx.state.result.error, new RegExp(message));
    else assert.deepEqual([ctx.state.plan, called("refreshAuth")], [null, [["edit.upload.loginFirst"]]]);
  }
});

test("a street fixed between the check and the sending stops the sending", async () => {
  const { ctx, add, called, live, queueEl } = await editor();
  add();
  await press(queueEl, { editAction: "plan" });
  live.ways = [wayElement(7, { highway: "residential", sidewalk: "both" })];
  await press(queueEl, { editAction: "send" });
  assert.equal(called("uploadChangeset").length, 0);
  assert.equal(ctx.state.result.error, "edit.plan.changed");
  assert.equal(ctx.queue.size(), 0);
  assert.deepEqual(called("handled.add")[0], [[7]]);
});

test("a refused sending keeps the queue, closes leftovers, and ends a revoked session", async () => {
  for (const [cause, closes, logouts] of [[500, 1, 0], [401, 0, 1]]) {
    const { ctx, add, called, queueEl } = await editor({ osm: { uploadChangeset: async () => { throw Object.assign(new Error("refused"), { cause }); } } });
    add();
    await press(queueEl, { editAction: "plan" });
    await press(queueEl, { editAction: "send" });
    assert.equal(ctx.queue.size(), 1);
    assert.equal(ctx.state.result.failed.status, cause);
    assert.deepEqual([called("listChangesets").length, called("osm.logout").length], [closes, logouts]);
    assert.deepEqual([ctx.state.plan, ctx.state.busy], [null, false]);
  }
});

test("a network failure while checking is shown and leaves the queue as it was", async () => {
  const offline = async () => { throw new TypeError("Failed to fetch"); };
  const { ctx, add, queueEl } = await editor({ osm: { getFeature: offline, getFeatures: offline } });
  add();
  await press(queueEl, { editAction: "plan" });
  assert.deepEqual([ctx.queue.size(), ctx.state.plan, ctx.state.busy], [1, null, false]);
  assert.match(ctx.state.result.error, /edit\.result\.failed/);
});

test("a deleted street is closed for good, another reading error is only shown", async () => {
  for (const [cause, kind] of [[410, "gone"], [500, "error"]]) {
    const { ctx, called } = await editor({ osm: { getFeature: async () => { throw Object.assign(new Error("no"), { cause }); } }, detail: { readAt: 0 } });
    await ctx.selectWay(7);
    assert.equal(ctx.state.detail.kind, kind);
    assert.equal(called("handled.add").length, kind === "gone" ? 1 : 0);
  }
});

test("a street read a moment ago is not read again, unless a fresh reading is asked for", async () => {
  let reads = 0;
  const { ctx } = await editor({ osm: { getFeature: async () => { reads += 1; return [...nodeElements(), wayElement(7), wayElement(8)]; } }, detail: { readAt: 0 } });
  await ctx.selectWay(7);
  await ctx.selectWay(8);
  await ctx.selectWay(7);
  assert.equal(reads, 2);
  await ctx.selectWay(7, { fresh: true });
  assert.equal(reads, 3);
  ctx.forgetReadings();
  await ctx.selectWay(8);
  assert.equal(reads, 4);
});
