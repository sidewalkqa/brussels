const MAX_READINGS = 200;

export function createWayReader(ctx) {
  const { env, osm } = ctx;
  const readings = new Map();
  const isFresh = at => Date.now() - at < env.wayReuseMs;

  async function read(id, fresh) {
    const known = readings.get(id);
    if (!fresh && known && isFresh(known.at)) return known;
    const reading = { elements: await osm.getFeature("way", id, true), at: Date.now() };
    readings.delete(id);
    readings.set(id, reading);
    if (readings.size > MAX_READINGS) readings.delete(readings.keys().next().value);
    return reading;
  }

  return { read, isFresh, forget: id => readings.delete(id), clear: () => readings.clear() };
}

export function wayWithCoords(elements, id) {
  const way = elements.find(f => f.type === "way" && f.id === id);
  const nodes = new Map(elements.filter(f => f.type === "node").map(n => [n.id, [n.lon, n.lat]]));
  const coords = way.nodes.map(n => nodes.get(n));
  if (coords.some(c => !c)) throw new Error("incomplete way");
  return { way, coords };
}
