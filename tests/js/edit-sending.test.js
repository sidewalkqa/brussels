const test = require("node:test");
const assert = require("node:assert/strict");
const { LEAVING, editor, nodeElements, press, settle, wayElement } = require("./editor.js");
const { loadEdit: load } = require("./helpers.js");

const wayOf = (id, tags) => ({ ...wayElement(id, tags), nodes: [1, 2] });

async function sendingEditor() {
  const { makeIntent } = await load("intent.js");
  let finish;
  const sent = [];
  const s = await editor({
    osm: {
      uploadChangeset: (tags, diff) => {
        sent.push({ tags, ways: diff.modify.map(({ id, tags: { "sidewalk:both": value } }) => [id, value]) });
        return new Promise((resolve, reject) => { finish = { resolve: () => resolve({ 900: {} }), reject }; });
      },
    },
  });
  s.live.ways = [7, 8, 9].map(id => wayOf(id));
  const put = (id, value) => s.ctx.queue.put(makeIntent({ way: wayOf(id), left: value, right: value, bbox: [4.35, 50.85, 4.351, 50.85], lengthM: 70, coords: nodeElements().map(n => [n.lon, n.lat]) }));
  const show = (id) => {
    const queued = s.ctx.queue.get(id);
    s.ctx.state.detail = { ...s.ctx.state.detail, way: wayOf(id), queued, choice: { mode: "both", both: queued ? queued.set["sidewalk:both"] : "", left: "", right: "" } };
    s.ctx.renderDetail();
  };
  const start = async () => {
    await press(s.queueEl, { editAction: "plan" });
    await press(s.queueEl, { editAction: "send" });
  };
  const end = async (how = "resolve", error) => {
    finish[how](error);
    await settle();
  };
  const queued = () => s.ctx.queue.list().map(i => [i.wayId, i.set["sidewalk:both"]]);
  return { ...s, sent, put, show, start, end, queued, banner: s.ctx.el.sending };
}

test("a street being sent cannot be changed, removed or undone until the end", async () => {
  const s = await sendingEditor();
  s.put(7, "yes");
  s.show(7);
  await s.start();
  for (const dataset of [
    { editAction: "choose", side: "both", value: "no" }, { editAction: "mode", mode: "sides" }, { editAction: "unqueue" }, { editAction: "skip" },
  ]) await press(s.detail, dataset);
  await press(s.queueEl, { editAction: "dequeue", wayId: "7" });
  await press(s.queueEl, { editAction: "undo" });
  assert.deepEqual(s.queued(), [[7, "yes"]]);
  assert.equal(s.queueEl.querySelectorAll('[data-edit-action="dequeue"][data-way-id="7"]').length, 0);
  assert.ok(s.queueEl.querySelector('[data-edit-sending="7"]'));
  assert.equal(s.detail.querySelectorAll("[data-edit-action=choose]:not([disabled])").length, 0);
  await s.end();
  assert.deepEqual([s.sent[0].ways, s.queued()], [[[7, "yes"]], []]);
});

test("another street can be prepared meanwhile, and waits for the next sending", async () => {
  const s = await sendingEditor();
  s.put(7, "yes");
  await s.start();
  s.show(8);
  await press(s.detail, { editAction: "choose", side: "both", value: "no" });
  assert.deepEqual(s.queued(), [[7, "yes"], [8, "no"]]);
  await press(s.queueEl, { editAction: "dequeue", wayId: "8" });
  s.put(9, "separate");
  await press(s.queueEl, { editAction: "undo" });
  assert.deepEqual(s.queued(), [[7, "yes"]]);
  s.put(9, "separate");
  await s.end();
  assert.deepEqual([s.sent.length, s.queued()], [1, [[9, "separate"]]]);
});

test("a street queued while preparing is not slipped into that sending", async () => {
  const s = await sendingEditor();
  s.put(7, "yes");
  const planning = press(s.queueEl, { editAction: "plan" });
  s.put(8, "no");
  await planning;
  await press(s.queueEl, { editAction: "send" });
  assert.deepEqual(s.sent.map(({ ways }) => ways), [[[7, "yes"]]]);
  await s.end();
  assert.deepEqual(s.queued(), [[8, "no"]]);
});

test("a choice changed while preparing asks for a new preparation", async () => {
  const s = await sendingEditor();
  s.put(7, "yes");
  const planning = press(s.queueEl, { editAction: "plan" });
  s.put(7, "no");
  await planning;
  assert.deepEqual([s.ctx.state.plan, s.ctx.state.result.error], [null, "edit.plan.outdated"]);
  await s.start();
  assert.deepEqual(s.sent[0].ways, [[7, "no"]]);
});

test("the form is frozen while sending, not while preparing", async () => {
  const s = await sendingEditor();
  s.put(7, "yes");
  const type = (value) => {
    const input = s.queueEl.querySelector('[name="cs-remark"]');
    input.value = value;
    input.dispatchEvent(new input.ownerDocument.defaultView.Event("input", { bubbles: true }));
  };
  await press(s.queueEl, { editAction: "plan" });
  type("before");
  await press(s.queueEl, { editAction: "send" });
  assert.ok(s.queueEl.querySelector("fieldset.edit-upload[disabled]"));
  type("after");
  assert.equal(s.ctx.state.form.remark, "before");
  await s.end("reject", Object.assign(new Error("no"), { cause: 500 }));
  assert.equal(s.queueEl.querySelector("fieldset.edit-upload[disabled]"), null);
});

test("the banner follows the calls that really leave, and goes away at the end", async () => {
  const s = await sendingEditor();
  const step = () => s.banner.querySelector("[data-sending-step]")?.dataset.sendingStep;
  s.put(7, "yes");
  assert.equal(s.banner.hidden, true);
  await s.start();
  assert.deepEqual([s.banner.hidden, step()], [false, "check"]);
  const seen = ["changesetCreate", "map", "wayFull", "upload", "changesetClose"].map((kind) => {
    s.ctx.noteApiCall(kind);
    return step();
  });
  assert.deepEqual(seen, ["create", "create", "create", "upload", "close"]);
  await s.end();
  assert.equal(s.banner.hidden, true);
  s.ctx.noteApiCall("upload");
  assert.equal(s.banner.hidden, true);
});

test("closing the tab is held back only while sending, after a failure included", async () => {
  LEAVING.length = 0;
  const s = await sendingEditor();
  s.put(7, "yes");
  await press(s.queueEl, { editAction: "plan" });
  assert.equal(LEAVING.length, 0);
  await press(s.queueEl, { editAction: "send" });
  assert.deepEqual(LEAVING.map(([event]) => event), ["beforeunload"]);
  let held = 0;
  LEAVING[0][1]({ preventDefault: () => { held += 1; } });
  assert.equal(held, 1);
  await s.end("reject", Object.assign(new Error("no"), { cause: 500 }));
  assert.deepEqual([LEAVING.length, s.ctx.state.sending, s.queued()], [0, null, [[7, "yes"]]]);
});
