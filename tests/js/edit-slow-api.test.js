const test = require("node:test");
const assert = require("node:assert/strict");
const { editor, nodeElements, press, settle, wayElement } = require("./editor.js");
const { loadEdit: load } = require("./helpers.js");

const API = "https://api.test";
const SECOND = 1000;

async function slowEditor(options = {}) {
  const [{ installApiChain, classifyApiCall }, { limitConcurrency }] = await Promise.all(["api-meter.js", "api-queue.js"].map(load));
  const sent = [];
  const waits = [];
  const target = {
    fetch: (url, init = {}) => new Promise((resolve, reject) => {
      const path = url.slice(API.length + "/api/0.6/".length);
      const call = { path, reply: body => resolve(new Response(JSON.stringify(body))), stream: body => resolve(new Response(body)) };
      if (init.signal) init.signal.addEventListener("abort", () => reject(init.signal.reason));
      sent.push(call);
    }),
  };
  installApiChain(target, {
    apiUrl: API,
    meter: { wrap: impl => impl, noteWaiting: n => waits.push(n) },
    limit: (impl, chain) => limitConcurrency(impl, {
      ...chain,
      max: 1,
      urgent: (url, method) => !["map", "wayFull"].includes(classifyApiCall(url, method)),
      silenceMs: (_, method) => method === "GET" ? 45 * SECOND : 0,
    }),
  });
  const get = async (path, init) => (await target.fetch(`${API}/api/0.6/${path}`, init)).json();
  const s = await editor({
    ...options,
    detail: { readAt: 0 },
    osm: {
      getFeature: (type, id, full, init) => get(`${type}/${id}${full ? "/full" : ""}`, init),
      getFeatures: (type, ids, init) => get(`${type}s?ids=${ids}`, init),
      getMapData: (bbox, init) => get(`map?bbox=${bbox}`, init),
    },
  });
  const answer = async (body) => {
    sent.at(-1).reply(body);
    await settle();
  };
  const select = async (id) => {
    s.ctx.selectWay(id);
    await settle();
  };
  return { ...s, sent, waits, answer, select, paths: () => sent.map(call => call.path) };
}

const street = id => [...nodeElements(), wayElement(id)];

test("going back and forth between two streets asks for each one once at most", async () => {
  const s = await slowEditor();
  for (const id of [7, 8, 7, 8, 7]) await s.select(id);
  assert.deepEqual(s.paths(), ["way/7/full"]);
  assert.equal(Math.max(...s.waits), 1);
  assert.equal(s.waits.at(-1), 0);
  await s.answer(street(7));
  assert.deepEqual([s.ctx.state.detail.kind, s.ctx.state.detail.way.id], ["way", 7]);
  assert.deepEqual(s.paths(), ["way/7/full"]);
});

test("the last street chosen comes right after the reading in progress, which is kept", async () => {
  const s = await slowEditor();
  for (const id of [7, 8, 9, 10]) await s.select(id);
  await s.answer(street(7));
  assert.deepEqual(s.paths(), ["way/7/full", "way/10/full"]);
  await s.answer(street(10));
  assert.equal(s.ctx.state.detail.way.id, 10);
  await s.select(7);
  assert.deepEqual([s.ctx.state.detail.way.id, s.sent.length], [7, 2]);
});

test("a street given up before it was asked for costs nothing", async () => {
  const s = await slowEditor();
  await s.select(7);
  await s.select(8);
  s.ctx.deselect();
  await s.answer(street(7));
  assert.deepEqual([s.paths(), s.ctx.state.detail.kind], [["way/7/full"], "none"]);
});

test("preparing goes before the streets opened meanwhile, and does not lose the one waiting", async () => {
  const s = await slowEditor();
  s.add();
  await s.select(8);
  await press(s.queueEl, { editAction: "plan" });
  await s.select(9);
  await s.answer(street(8));
  assert.equal(s.paths().at(-1), "ways?ids=7");
  await s.answer([wayElement(7)]);
  assert.equal(s.paths().at(-1), "nodes?ids=1,2");
  await s.answer(nodeElements());
  assert.equal(s.ctx.state.plan.groups.length, 1);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(s.paths().at(-1), "way/9/full");
  await s.answer(street(9));
  assert.equal(s.ctx.state.detail.way.id, 9);
  assert.equal(s.sent.length, 4);
});

test("a street read before the end of a sending is not kept for later", async () => {
  const s = await slowEditor();
  await s.select(7);
  s.ctx.forgetReadings();
  await s.answer(street(7));
  assert.equal(s.ctx.state.detail.way.id, 7);
  s.ctx.deselect();
  await s.select(7);
  assert.equal(s.sent.length, 2);
});

test("the surroundings of a street left behind no longer delay the next one", async () => {
  const s = await slowEditor({ context: true });
  await s.select(7);
  s.ctx.osm.getMapData("0,0,1,1");
  await s.answer(street(7));
  assert.equal(s.waits.at(-1), 1);
  await s.select(8);
  assert.equal(s.waits.at(-1), 1);
  await s.answer([]);
  assert.deepEqual(s.paths(), ["way/7/full", "map?bbox=0,0,1,1", "way/8/full"]);
});

test("a silent server is given up after 45 seconds, and the street can be asked for again", async (t) => {
  const s = await slowEditor();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pause = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
  s.ctx.selectWay(7);
  await pause();
  t.mock.timers.tick(44 * SECOND);
  await pause();
  assert.equal(s.ctx.state.detail.kind, "loading");
  t.mock.timers.tick(SECOND);
  await pause();
  assert.deepEqual(s.ctx.state.detail, { kind: "error", wayId: 7, message: "edit.error.timeout" });
  t.mock.timers.reset();
  await press(s.detail, { editAction: "retry-way" });
  assert.deepEqual(s.paths(), ["way/7/full", "way/7/full"]);
  await s.answer(street(7));
  assert.equal(s.ctx.state.detail.kind, "way");
});

test("a slow answer that keeps arriving is not cut, and writing has no time limit", async (t) => {
  const { ApiTimeoutError, limitConcurrency } = await load("api-queue.js");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pause = () => new Promise(resolve => setImmediate(resolve));
  let feed;
  const body = new ReadableStream({ start(controller) { feed = controller; } });
  const signals = [];
  const fetchSlow = limitConcurrency((_, init = {}) => {
    signals.push(init.signal);
    return init.method === "PUT" ? new Promise(() => {}) : Promise.resolve(new Response(body));
  }, { silenceMs: (_, method) => method === "GET" ? 45 * SECOND : 0 });
  const reading = fetchSlow("https://api.test/x");
  await pause();
  for (const part of ["a", "b", "c"]) {
    t.mock.timers.tick(40 * SECOND);
    feed.enqueue(new TextEncoder().encode(part));
    await pause();
  }
  feed.close();
  assert.equal(await (await reading).text(), "abc");
  fetchSlow("https://api.test/y", { method: "PUT" });
  await pause();
  assert.equal(signals.at(-1), undefined);
  assert.equal(new ApiTimeoutError().name, "ApiTimeoutError");
});
