import { EMPTY_COLLECTION, boundsBox, boxWithin, countInBox, mergeCandidates } from "../candidates.js";
import { SOURCE } from "./layers.js";

const MAX_LOADED_BOXES = 20;

export function createCandidateStore(ctx, { now }) {
  const { env, queue, skipped, candidateFilter } = ctx;
  const features = new Map();
  let loadedBoxes = [];

  const shown = () => [...features.values()].filter(({ properties: p }) => candidateFilter.accepts(p) || queue.has(p.osm_id));

  function syncQueuedState() {
    const map = ctx.map;
    if (!map || !map.getSource(SOURCE)) return;
    for (const id of features.keys()) map.setFeatureState({ source: SOURCE, id }, { queued: queue.has(id), skipped: skipped.has(id) });
  }

  function redraw() {
    ctx.map?.getSource(SOURCE)?.setData({ type: "FeatureCollection", features: shown() });
  }

  function merge(collection, box) {
    const merged = [...mergeCandidates(features, collection, box)];
    features.clear();
    for (const [id, feature] of merged) features.set(id, feature);
    redraw();
    syncQueuedState();
    loadedBoxes = [{ box, at: now() }, ...loadedBoxes].slice(0, MAX_LOADED_BOXES);
  }

  function add(collection) {
    for (const feature of collection.features) features.set(feature.properties.osm_id, feature);
    redraw();
    syncQueuedState();
  }

  function clear() {
    loadedBoxes = [];
    features.clear();
    ctx.map.getSource(SOURCE)?.setData(EMPTY_COLLECTION);
  }

  function forget(ids) {
    const removed = ids.filter(id => features.delete(id));
    if (removed.length) redraw();
    return removed.length > 0;
  }

  function freshlyLoaded(box) {
    const since = now() - env.candidateReuseMs;
    return loadedBoxes.some(entry => entry.at >= since && boxWithin(box, entry.box));
  }

  const countInView = () => countInBox(shown(), boundsBox(ctx.map.getBounds()));

  return { features, shown, syncQueuedState, redraw, merge, add, clear, forget, freshlyLoaded, countInView };
}
