import { createSharedReads } from "../shared-reads.js";

const MAX_READINGS = 200;

export function createWayReader(ctx) {
  const { env, osm } = ctx;
  const readings = new Map();
  const shared = createSharedReads();
  const isFresh = at => Date.now() - at < env.wayReuseMs;

  function keep(id, reading) {
    readings.delete(id);
    readings.set(id, reading);
    if (readings.size > MAX_READINGS) readings.delete(readings.keys().next().value);
  }

  async function read(id) {
    const known = readings.get(id);
    if (known && isFresh(known.at)) return known;
    return shared.read(id, async (ticket) => {
      const reading = { elements: await osm.getFeature("way", id, true, { ticket }), at: Date.now() };
      if (!ticket.outdated) keep(id, reading);
      return reading;
    });
  }

  function clear() {
    readings.clear();
    shared.forgetSent();
  }

  return { read, isFresh, clear, forget: id => readings.delete(id), dropWaiting: wanted => shared.dropWaiting(id => id === wanted) };
}

export function wayWithCoords(elements, id) {
  const way = elements.find(f => f.type === "way" && f.id === id);
  const nodes = new Map(elements.filter(f => f.type === "node").map(n => [n.id, [n.lon, n.lat]]));
  const coords = way.nodes.map(n => nodes.get(n));
  if (coords.some(c => !c)) throw new Error("incomplete way");
  return { way, coords };
}
