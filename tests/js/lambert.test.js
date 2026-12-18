const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "..", "..", "map", "lambert.js")).href);

test("WGS84 points land on the same Lambert 72 coordinates as PROJ", async () => {
  const { wgs84ToLambert72 } = await load();
  const cases = [
    [[4.3667, 50.8383], [149855.452, 169765.141]],
    [[4.25, 50.78], [141624.981, 163286.49]],
    [[4.48, 50.91], [157824.098, 177747.098]],
  ];
  for (const [[lon, lat], [x, y]] of cases) {
    const [gx, gy] = wgs84ToLambert72(lon, lat);
    assert.ok(Math.abs(gx - x) < 0.01, `x ${gx} vs ${x}`);
    assert.ok(Math.abs(gy - y) < 0.01, `y ${gy} vs ${y}`);
  }
});

test("a Web Mercator tile becomes a Lambert 72 bbox around the same place", async () => {
  const { tileBboxLambert72, wgs84ToLambert72, mercatorToWgs84 } = await load();
  const [minX, minY, maxX, maxY] = tileBboxLambert72(17, 67126, 44053);
  assert.ok(minX < maxX && minY < maxY);
  assert.ok(maxX - minX > 190 && maxX - minX < 200);
  const world = 2 * Math.PI * 6378137;
  const res = world / 2 ** 17;
  const [cx, cy] = wgs84ToLambert72(...mercatorToWgs84(-world / 2 + 67126.5 * res, world / 2 - 44053.5 * res));
  assert.ok(cx > minX && cx < maxX && cy > minY && cy < maxY);
});

test("the protocol URL turns into a Lambert 72 GetMap request", async () => {
  const { lambertWmsRequestUrl, tileBboxLambert72, LAMBERT_WMS_PROTOCOL } = await load();
  const url = new URL(lambertWmsRequestUrl(`${LAMBERT_WMS_PROTOCOL}://example.org/wms?LAYERS=Ortho&CRS=EPSG%3A31370&TILE=17/67126/44053`));
  assert.equal(url.protocol, "https:");
  assert.equal(url.host, "example.org");
  assert.equal(url.searchParams.get("TILE"), null);
  assert.equal(url.searchParams.get("CRS"), "EPSG:31370");
  assert.deepEqual(url.searchParams.get("BBOX").split(",").map(Number), tileBboxLambert72(17, 67126, 44053).map(v => Number(v.toFixed(3))));
});
