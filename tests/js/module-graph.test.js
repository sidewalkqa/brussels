const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..", "..");
const FOLDERS = ["shared", "map", "edit", "pages"];
const IMPORT = /^\s*(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm;

const modules = FOLDERS.flatMap(folder => fs.readdirSync(path.join(ROOT, folder), { recursive: true })
  .filter(name => name.endsWith(".js"))
  .map(name => path.posix.join(folder, name.split(path.sep).join("/"))));

const importsOf = name => [...fs.readFileSync(path.join(ROOT, name), "utf8").matchAll(IMPORT)]
  .map(([, from, bare]) => path.posix.join(path.posix.dirname(name), from ?? bare));

function findCycle(graph) {
  const done = new Set();
  const visit = (name, trail) => {
    if (trail.includes(name)) return [...trail.slice(trail.indexOf(name)), name];
    if (done.has(name)) return null;
    for (const next of graph.get(name) || []) {
      const cycle = visit(next, [...trail, name]);
      if (cycle) return cycle;
    }
    done.add(name);
    return null;
  };
  for (const name of graph.keys()) {
    const cycle = visit(name, []);
    if (cycle) return cycle;
  }
  return null;
}

test("a cycle is found wherever it starts", () => {
  assert.deepEqual(findCycle(new Map([["a", ["b"]], ["b", ["c"]], ["c", ["b"]]])), ["b", "c", "b"]);
  assert.equal(findCycle(new Map([["a", ["b", "c"]], ["b", ["c"]], ["c", []]])), null);
});

test("every import names an existing module and no import is circular", () => {
  const graph = new Map(modules.map(name => [name, importsOf(name)]));
  for (const [name, targets] of graph) {
    for (const target of targets) assert.ok(graph.has(target), `${name} imports ${target}`);
  }
  assert.ok([...graph.values()].flat().length > modules.length);
  assert.equal(findCycle(graph), null);
});
