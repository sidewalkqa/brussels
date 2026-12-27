const { parseHTML } = require("linkedom");
const { html } = require("../../html.js");
const I18N = require("../../i18n.js");
const { loadEdit: load, memoryStorage } = require("./helpers.js");

const BASEMAPS = [];
const LEAVING = [];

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
    <div id="sending" hidden></div><span id="pending"></span><div id="queue"></div><div id="detail"></div>
  </body></html>`);
  globalThis.document = document;
  globalThis.I18N = I18N;
  globalThis.html = html;
  globalThis.fetch = async () => ({ ok: false });
  globalThis.window = {
    location: { origin: "https://example.test", pathname: "/" },
    addEventListener: (event, fn) => LEAVING.push([event, fn]),
    removeEventListener: (event, fn) => LEAVING.splice(LEAVING.findIndex(([name, known]) => name === event && known === fn) >>> 0, 1),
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

async function editor({ osm = {}, context = false, loggedIn = true, allowed = true, env: settings = {}, detail = {} } = {}) {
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
    el: { auth: byId("auth"), pending: byId("pending"), sending: byId("sending"), queue: byId("queue"), detail: byId("detail") },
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
  for (const name of ["dropWaitingContext", "showSideLines", "redrawSelection", "clearPendingKeys", "replayPendingKeys", "showSelection", "renderNav", "setDockOpen", "markVisited", "startReview",
    "noteReview", "loadContext", "loadAroundSelection", "syncQueuedState", "forgetCandidates", "recordChoice", "refreshAuth", "scheduleCandidates", "goToUnseenPart", "skipSelected"]) {
    ctx[name] = spy(name);
  }
  if (context) (await load("app/context-loader.js")).installContextLoader(ctx);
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

module.exports = { BASEMAPS, LEAVING, editor, nodeElements, press, settle, wayElement };
