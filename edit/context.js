import { boxString } from "./candidates.js";

export const CONTEXT_HIGHWAYS = Object.freeze(["footway", "pedestrian", "path", "steps", "cycleway"]);
export const CONTEXT_ROADS = Object.freeze([
  "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link",
  "unclassified", "residential", "living_street", "service", "busway",
]);

const EARTH_M_PER_DEG = 111320;

export function tileOf(lon, lat, zoom) {
  const n = 2 ** zoom;
  const rad = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return { x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) };
}

function tileLat(y, n) {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
}

export function tileBox(x, y, zoom) {
  const n = 2 ** zoom;
  return [(x / n) * 360 - 180, tileLat(y + 1, n), ((x + 1) / n) * 360 - 180, tileLat(y, n)];
}

function stepsAlong(a, b, stepM) {
  const dx = (b[0] - a[0]) * EARTH_M_PER_DEG * Math.cos((a[1] * Math.PI) / 180);
  const dy = (b[1] - a[1]) * EARTH_M_PER_DEG;
  return Math.max(1, Math.ceil(Math.hypot(dx, dy) / stepM));
}

export function tilesAlong(coords, { zoom, marginM, stepM = 25 }) {
  const out = new Map();
  const add = ([lon, lat]) => {
    const dLat = marginM / EARTH_M_PER_DEG;
    const dLon = marginM / (EARTH_M_PER_DEG * Math.cos((lat * Math.PI) / 180));
    const low = tileOf(lon - dLon, lat - dLat, zoom);
    const high = tileOf(lon + dLon, lat + dLat, zoom);
    for (let x = low.x; x <= high.x; x += 1) {
      for (let y = high.y; y <= low.y; y += 1) {
        const id = `${zoom}/${x}/${y}`;
        if (!out.has(id)) out.set(id, { id, box: tileBox(x, y, zoom) });
      }
    }
  };
  const points = (coords || []).filter(c => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]));
  points.forEach((point, i) => {
    add(point);
    const next = points[i + 1];
    if (!next) return;
    const steps = stepsAlong(point, next, stepM);
    for (let k = 1; k < steps; k += 1) add([point[0] + ((next[0] - point[0]) * k) / steps, point[1] + ((next[1] - point[1]) * k) / steps]);
  });
  return [...out.values()];
}

export function tileQuery(tile) {
  return boxString(tile.box);
}

function onewayOf(tags) {
  if (tags.oneway === "-1" || tags.oneway === "reverse") return -1;
  if (tags.oneway === "no") return 0;
  return ["yes", "true", "1"].includes(tags.oneway) || tags.junction === "roundabout" || tags.highway === "motorway" ? 1 : 0;
}

export function contextFromMapData(elements, highways = [...CONTEXT_HIGHWAYS, ...CONTEXT_ROADS]) {
  const wanted = new Set(highways);
  const coords = new Map();
  for (const e of elements || []) {
    if (e.type === "node") coords.set(e.id, [e.lon, e.lat]);
  }
  const out = new Map();
  for (const e of elements || []) {
    if (e.type !== "way" || e.visible === false) continue;
    const tags = e.tags || {};
    if (!wanted.has(tags.highway)) continue;
    const line = (e.nodes || []).map(id => coords.get(id)).filter(Boolean);
    if (line.length < 2) continue;
    const road = CONTEXT_ROADS.includes(tags.highway);
    out.set(e.id, {
      type: "Feature",
      id: e.id,
      geometry: { type: "LineString", coordinates: line },
      properties: { osm_id: e.id, highway: tags.highway, footway: tags.footway || "", road, oneway: road ? onewayOf(tags) : 0, tags: JSON.stringify(tags) },
    });
  }
  return out;
}

export function createContextCache({ reuseMs, now = () => Date.now(), max = 64 }) {
  const tiles = new Map();

  function fresh(id) {
    const entry = tiles.get(id);
    if (!entry) return false;
    if (now() - entry.at < reuseMs) return true;
    tiles.delete(id);
    return false;
  }

  function put(id, features) {
    tiles.delete(id);
    tiles.set(id, { at: now(), features });
    while (tiles.size > max) tiles.delete(tiles.keys().next().value);
  }

  function missing(list) {
    return list.filter(tile => !fresh(tile.id));
  }

  function features() {
    const out = new Map();
    for (const id of [...tiles.keys()]) {
      if (!fresh(id)) continue;
      for (const [wayId, f] of tiles.get(id).features) {
        const known = out.get(wayId);
        if (!known || f.geometry.coordinates.length > known.geometry.coordinates.length) out.set(wayId, f);
      }
    }
    return { type: "FeatureCollection", features: [...out.values()] };
  }

  return { fresh, put, missing, features, clear: () => tiles.clear(), size: () => tiles.size };
}
