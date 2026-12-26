export const LAMBERT_WMS_PROTOCOL = "lambert-wms";

const ARCSEC = Math.PI / 648000;
const WGS84 = { a: 6378137, f: 1 / 298.257223563 };
const INTL = { a: 6378388, f: 1 / 297 };
const TO_WGS84 = {
  tx: -106.8686, ty: 52.2978, tz: -103.7239,
  rx: 0.3366 * ARCSEC, ry: -0.457 * ARCSEC, rz: 1.8422 * ARCSEC, s: -1.2747e-6,
};
const LCC = {
  lat1: 51.16666723333333 * Math.PI / 180,
  lat2: 49.8333339 * Math.PI / 180,
  lon0: 4.367486666666666 * Math.PI / 180,
  x0: 150000.013,
  y0: 5400088.438,
};
const MERCATOR_R = 6378137;
const WORLD = 2 * Math.PI * MERCATOR_R;

const e2 = ell => ell.f * (2 - ell.f);

function toGeocentric(lon, lat, ell) {
  const es = e2(ell);
  const n = ell.a / Math.sqrt(1 - es * Math.sin(lat) ** 2);
  return [n * Math.cos(lat) * Math.cos(lon), n * Math.cos(lat) * Math.sin(lon), n * (1 - es) * Math.sin(lat)];
}

function fromGeocentric([x, y, z], ell) {
  const es = e2(ell);
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - es));
  for (let i = 0; i < 6; i++) {
    const n = ell.a / Math.sqrt(1 - es * Math.sin(lat) ** 2);
    lat = Math.atan2(z + es * n * Math.sin(lat), p);
  }
  return [Math.atan2(y, x), lat];
}

function wgs84ToBd72([x, y, z]) {
  const { tx, ty, tz, rx, ry, rz, s } = TO_WGS84;
  const dx = x - tx, dy = y - ty, dz = z - tz;
  const k = 1 / (1 + s);
  return [
    k * (dx + rz * dy - ry * dz),
    k * (-rz * dx + dy + rx * dz),
    k * (ry * dx - rx * dy + dz),
  ];
}

const ECC = Math.sqrt(e2(INTL));
const mFactor = lat => Math.cos(lat) / Math.sqrt(1 - ECC ** 2 * Math.sin(lat) ** 2);
const tFactor = lat => Math.tan(Math.PI / 4 - lat / 2) / ((1 - ECC * Math.sin(lat)) / (1 + ECC * Math.sin(lat))) ** (ECC / 2);
const N = (Math.log(mFactor(LCC.lat1)) - Math.log(mFactor(LCC.lat2))) / (Math.log(tFactor(LCC.lat1)) - Math.log(tFactor(LCC.lat2)));
const AF = INTL.a * mFactor(LCC.lat1) / (N * tFactor(LCC.lat1) ** N);

export function wgs84ToLambert72(lonDeg, latDeg) {
  const geo = wgs84ToBd72(toGeocentric(lonDeg * Math.PI / 180, latDeg * Math.PI / 180, WGS84));
  const [lon, lat] = fromGeocentric(geo, INTL);
  const rho = AF * tFactor(lat) ** N;
  const theta = N * (lon - LCC.lon0);
  return [LCC.x0 + rho * Math.sin(theta), LCC.y0 - rho * Math.cos(theta)];
}

export function mercatorToWgs84(x, y) {
  return [x / MERCATOR_R * 180 / Math.PI, (2 * Math.atan(Math.exp(y / MERCATOR_R)) - Math.PI / 2) * 180 / Math.PI];
}

export function tileBboxLambert72(z, x, y) {
  const res = WORLD / 2 ** z;
  const minX = -WORLD / 2 + x * res, maxX = minX + res;
  const maxY = WORLD / 2 - y * res, minY = maxY - res;
  const corners = [[minX, minY], [minX, maxY], [maxX, minY], [maxX, maxY]]
    .map(([mx, my]) => wgs84ToLambert72(...mercatorToWgs84(mx, my)));
  const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function lambertWmsRequestUrl(protocolUrl) {
  const url = new URL(protocolUrl.replace(`${LAMBERT_WMS_PROTOCOL}://`, "https://"));
  const [z, x, y] = (url.searchParams.get("TILE") || "").split("/").map(Number);
  url.searchParams.delete("TILE");
  url.searchParams.set("BBOX", tileBboxLambert72(z, x, y).map(v => v.toFixed(3)).join(","));
  return url.href;
}

export async function lambertWmsTile(params, abortController) {
  const res = await fetch(lambertWmsRequestUrl(params.url), { signal: abortController.signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { data: await res.arrayBuffer() };
}
