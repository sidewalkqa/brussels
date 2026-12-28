const test = require("node:test");
const assert = require("node:assert/strict");
const { parseHTML } = require("linkedom");
const { loadEdit: load, memoryStorage } = require("./helpers.js");

const DICT = { "edit.mode.exitText": "{{count}} changes waiting" };

function freshDom() {
  const { document } = parseHTML(`<!doctype html><html lang="fr"><body>
    <script type="application/json" id="i18n-dict">${JSON.stringify(DICT)}</script>
    <div id="header" class="open"></div><button id="header-toggle"></button>
    <div id="legend" class="open"></div><button id="legend-toggle"></button>
    <button id="enter"></button><div id="bar" hidden><button id="exit"></button></div>
    <aside id="dock" hidden><button id="toggle"></button>
      <button data-dock="left"></button><button data-dock="right"></button><button data-dock="bottom"></button><button data-dock="top"></button>
    </aside>
    <dialog id="exit-dialog"><p id="exit-text"></p>
      <button data-exit-choice="stay"></button><button data-exit-choice="keep"></button><button data-exit-choice="discard"></button><span id="nothing"></span>
    </dialog>
  </body></html>`);
  globalThis.document = document;
  globalThis.window = { sessionStorage: memoryStorage() };
  return { document };
}

freshDom();

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
};

const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.Event("click", { bubbles: true, cancelable: true }));

function recorder() {
  const calls = [];
  const fn = name => (...args) => { calls.push([name, ...args]); };
  return { calls, fn, names: () => calls.map(c => c[0]) };
}

function editHereCtx({ editEnabled = true, tileFeatures = null, twins = [], live = [] } = {}) {
  const rec = recorder();
  const ctx = {
    env: { editEnabled, candidates: "live" },
    mapReady: Promise.resolve(),
    map: {
      querySourceFeatures: () => {
        if (!tileFeatures) throw new Error("source not loaded");
        return tileFeatures;
      },
    },
    devDataActive: () => false,
    enterEdit: rec.fn("enterEdit"),
    selectWay: rec.fn("selectWay"),
    showStatus: rec.fn("showStatus"),
    loadCandidates: async (request) => rec.calls.push(["loadCandidates", request]),
    currentRequest: () => "current-view",
    sourceTwins: () => twins,
    liveFeatures: new Map(live.map(f => [f.properties.osm_id, f])),
  };
  return { ctx, rec };
}

function wayButton(document, id) {
  const button = document.createElement("button");
  button.dataset.bpnEditWay = id;
  document.body.appendChild(button);
  return button;
}

test("edit here on a way the tiles do not show falls back to the current view and says nothing matches", async () => {
  const { document } = freshDom();
  const { installEditHere } = await load("app/edit-here.js");
  const { ctx, rec } = editHereCtx();
  installEditHere(ctx);
  click(wayButton(document, "102"));
  await settle();
  assert.deepEqual(rec.calls, [["enterEdit"], ["loadCandidates", "current-view"], ["showStatus", { kind: "noMatch" }]]);
});

test("edit here on a tile way with no live way along it says nothing matches", async () => {
  const { document } = freshDom();
  const { installEditHere } = await load("app/edit-here.js");
  const tile = { geometry: { type: "LineString", coordinates: [[4.4, 50.8], [4.401, 50.8]] } };
  const far = { properties: { osm_id: 9 }, geometry: { type: "LineString", coordinates: [[4.5, 50.9], [4.501, 50.9]] } };
  const { ctx, rec } = editHereCtx({ tileFeatures: [tile], live: [far] });
  installEditHere(ctx);
  click(wayButton(document, "102"));
  await settle();
  const [, request] = rec.calls.find(c => c[0] === "loadCandidates");
  assert.equal(request.around, true);
  assert.equal(request.box.length, 4);
  assert.deepEqual(rec.calls.at(-1), ["showStatus", { kind: "noMatch" }]);
});

test("edit here ignores buttons whose way id is not a positive number", async () => {
  const { document } = freshDom();
  const { installEditHere } = await load("app/edit-here.js");
  const { ctx, rec } = editHereCtx();
  installEditHere(ctx);
  for (const id of ["abc", "0", "-4", ""]) click(wayButton(document, id));
  await settle();
  assert.deepEqual(rec.calls, []);
});

test("edit here does nothing when editing is switched off", async () => {
  const { document } = freshDom();
  const { installEditHere } = await load("app/edit-here.js");
  const { ctx, rec } = editHereCtx({ editEnabled: false });
  installEditHere(ctx);
  click(wayButton(document, "102"));
  await settle();
  assert.deepEqual(rec.calls, []);
});

function editModeCtx({ document, editEnabled = true, queued = 0, detail = { kind: "none" }, view = "visible", map = null } = {}) {
  const rec = recorder();
  const exitDialog = document.getElementById("exit-dialog");
  exitDialog.open = false;
  exitDialog.showModal = () => { exitDialog.open = true; rec.calls.push(["showModal"]); };
  exitDialog.close = () => { exitDialog.open = false; rec.calls.push(["close"]); };
  const ctx = {
    env: { name: "dev", editEnabled, editBasemaps: ["urbis-ortho"], editRequiredLayers: [], editOptionalLayers: [] },
    storage: memoryStorage(),
    queue: { size: () => queued },
    state: { detail, busy: false },
    map,
    el: {
      dock: document.getElementById("dock"),
      dockToggle: document.getElementById("toggle"),
      dockButtons: [...document.querySelectorAll("[data-dock]")],
      editBar: document.getElementById("bar"),
      enterButton: document.getElementById("enter"),
      exitButton: document.getElementById("exit"),
      exitDialog,
      exitText: document.getElementById("exit-text"),
    },
    startQualityTick: rec.fn("startQualityTick"),
    stopQualityTick: rec.fn("stopQualityTick"),
    setEditLayersVisible: rec.fn("setEditLayersVisible"),
    loadCandidates: rec.fn("loadCandidates"),
    stopCandidates: rec.fn("stopCandidates"),
    deselect: rec.fn("deselect"),
    discardQueue: rec.fn("discardQueue"),
    bringWholeWayIntoView: () => view,
    applyView: rec.fn("applyView"),
    renderDetail: rec.fn("renderDetail"),
    updateVisibility: rec.fn("updateVisibility"),
  };
  ctx.el.enterButton.focus = () => {};
  return { ctx, rec };
}

test("a reload in edit mode reopens the editor", async () => {
  const { document } = freshDom();
  globalThis.window.sessionStorage.setItem("bpn.editing.dev", "1");
  const { installEditMode } = await load("app/edit-mode.js");
  const { ctx } = editModeCtx({ document });
  installEditMode(ctx);
  ctx.restoreModeOnLoad();
  assert.equal(ctx.active, true);
  assert.equal(document.body.classList.contains("is-editing"), true);
});

test("a reload outside edit mode leaves the editor closed", async () => {
  const { document } = freshDom();
  const { installEditMode } = await load("app/edit-mode.js");
  const { ctx } = editModeCtx({ document });
  installEditMode(ctx);
  ctx.restoreModeOnLoad();
  assert.equal(ctx.active, false);
  assert.equal(ctx.el.enterButton.hidden, false);
});

test("leaving is ignored while a send is in progress", async () => {
  const { document } = freshDom();
  const { installEditMode } = await load("app/edit-mode.js");
  const { ctx, rec } = editModeCtx({ document, queued: 2 });
  installEditMode(ctx);
  ctx.enterEdit();
  ctx.state.busy = true;
  click(ctx.el.exitButton);
  assert.equal(ctx.active, true);
  assert.equal(rec.names().includes("showModal"), false);
});

test("the exit dialog ignores clicks outside its choices and stay keeps the editor open", async () => {
  const { document } = freshDom();
  const { installEditMode } = await load("app/edit-mode.js");
  const { ctx, rec } = editModeCtx({ document, queued: 2 });
  installEditMode(ctx);
  ctx.enterEdit();
  click(ctx.el.exitButton);
  assert.equal(ctx.el.exitDialog.open, true);
  assert.equal(ctx.el.exitText.textContent, "2 changes waiting");
  click(document.getElementById("nothing"));
  assert.equal(ctx.el.exitDialog.open, true);
  click(document.querySelector('[data-exit-choice="stay"]'));
  assert.equal(ctx.el.exitDialog.open, false);
  assert.equal(ctx.active, true);
  assert.equal(rec.names().includes("discardQueue"), false);
});

test("moving the dock while a way is open refits the way or refreshes what is visible", async () => {
  for (const [view, expected] of [["moving", ["applyView", "renderDetail"]], ["visible", ["updateVisibility"]]]) {
    const { document } = freshDom();
    const { installEditMode } = await load("app/edit-mode.js");
    const { ctx, rec } = editModeCtx({ document, detail: { kind: "way", id: 7 }, view, map: {} });
    installEditMode(ctx);
    rec.calls.length = 0;
    click(document.querySelector('[data-dock="right"]'));
    assert.equal(ctx.el.dock.dataset.position, "right");
    assert.equal(ctx.storage.getItem("bpn.dockPosition"), "right");
    assert.deepEqual(rec.names(), expected);
  }
});

test("an unknown dock position falls back to the default", async () => {
  const { document } = freshDom();
  const { installEditMode } = await load("app/edit-mode.js");
  const { ctx } = editModeCtx({ document });
  installEditMode(ctx);
  click(document.querySelector('[data-dock="top"]'));
  assert.equal(ctx.el.dock.dataset.position, "left");
});

test("folding the dock refits an open way", async () => {
  const { document } = freshDom();
  const { installEditMode } = await load("app/edit-mode.js");
  const { ctx, rec } = editModeCtx({ document, detail: { kind: "way", id: 7 }, view: "visible", map: {} });
  installEditMode(ctx);
  ctx.setDockOpen(true);
  rec.calls.length = 0;
  click(ctx.el.dockToggle);
  assert.equal(ctx.el.dock.classList.contains("closed"), true);
  assert.equal(ctx.el.dockToggle.getAttribute("aria-expanded"), "false");
  assert.deepEqual(rec.names(), ["updateVisibility"]);
});
