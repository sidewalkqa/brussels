const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "..", "..", "map", "graph-loader.js")).href);

test("the graph is fetched and prepared once, whatever the number of requests", async () => {
  const { createGraphLoader } = await load();
  let fetched = 0;
  let prepared = 0;
  const loader = createGraphLoader({
    fetchGraph: async () => { fetched += 1; return { n: 3 }; },
    prepare: (data) => { prepared += 1; return { data }; },
  });
  assert.equal(fetched, 0);
  const [first, second] = await Promise.all([loader.load(), loader.load()]);
  const third = await loader.load();
  assert.deepEqual(first, { data: { n: 3 } });
  assert.equal(second, first);
  assert.equal(third, first);
  assert.deepEqual([fetched, prepared], [1, 1]);
});

test("a failed load is reported, then tried again on the next request", async () => {
  const { createGraphLoader } = await load();
  const answers = [new Error("HTTP 404"), "graph"];
  const loader = createGraphLoader({
    fetchGraph: async () => {
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return answer;
    },
    prepare: data => data,
  });
  await assert.rejects(loader.load(), /404/);
  assert.equal(await loader.load(), "graph");
});

test("data that cannot be prepared does not count as a loaded graph", async () => {
  const { createGraphLoader } = await load();
  let calls = 0;
  const loader = createGraphLoader({
    fetchGraph: async () => { calls += 1; return calls === 1 ? {} : { n: [] }; },
    prepare: data => data.n.length,
  });
  await assert.rejects(loader.load(), TypeError);
  assert.equal(await loader.load(), 0);
});
