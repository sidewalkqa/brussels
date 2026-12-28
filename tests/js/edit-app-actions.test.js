const test = require("node:test");
const assert = require("node:assert/strict");
const { editor, nodeElements, press, wayElement } = require("./editor.js");

test("the detail buttons queue a choice, take it back and switch between one and two sides", async () => {
  const { ctx, called, detail } = await editor();
  await press(detail, { editAction: "choose", side: "both", value: "separate" });
  assert.deepEqual(ctx.queue.list().map(i => i.set), [{ "sidewalk:both": "separate" }]);
  assert.equal(ctx.state.detail.queued.wayId, 7);
  assert.equal(called("recordChoice").length, 1);
  assert.equal(called("selectNext").length, 1);

  await press(detail, { editAction: "choose", side: "both", value: "separate" });
  assert.equal(ctx.queue.size(), 1);
  assert.equal(called("recordChoice").length, 1);
  assert.equal(called("selectNext").length, 2);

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
  const { currentBasemapId } = await import("../../map/basemaps.js");
  const { store } = await import("../../map/store.js");
  const styles = [];
  store.map = { getSource: () => ({}), setStyle: style => styles.push(style) };
  for (const editAction of ["basemap", "review-next", "context-retry", "skip", "next", "unknown"]) await press(detail, { editAction });
  store.map = null;
  assert.equal(currentBasemapId(), "urbis-ortho");
  assert.equal(styles.length, 1);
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
