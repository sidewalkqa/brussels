import { i18n } from "../../shared/i18n.js";
import { boxesTouch, parseCandidateIndex } from "../candidates.js";
import { tileBox } from "../context.js";
import { parseDataTimestamp } from "../handled.js";

const LAYER = "sidewalk-roads";
const PROGRESS_EVENTS = ["sourcedata", "idle"];

export function createCandidateTiles(ctx, { fetchText }) {
  const failedTiles = new Map();
  let watchedMap = null;
  let dataAt = null;
  let candidateIndex = null;

  const source = () => ctx.map.getLayer(LAYER)?.source;

  function watchFailures() {
    const map = ctx.map;
    if (watchedMap === map) return;
    watchedMap = map;
    map.on("error", ({ error, sourceId, tile }) => {
      console.error(error);
      if (tile && sourceId === source()) failedTiles.set(tile.tileID.key, tile.tileID.canonical);
    });
    map.on("sourcedata", ({ sourceId, tile }) => {
      if (tile && sourceId === source()) failedTiles.delete(tile.tileID.key);
    });
  }

  function features() {
    const layer = ctx.map.getLayer(LAYER);
    if (!layer?.source) return [];
    return ctx.map.querySourceFeatures(layer.source, layer.sourceLayer ? { sourceLayer: layer.sourceLayer } : {});
  }

  function isLoaded() {
    const id = source();
    return Boolean(id && ctx.map.isSourceLoaded(id));
  }

  function loaded(maxWaitMs = null) {
    watchFailures();
    if (isLoaded()) return Promise.resolve(true);
    const map = ctx.map;
    return new Promise((resolve) => {
      let timeout = null;
      const finish = (done) => {
        clearTimeout(timeout);
        PROGRESS_EVENTS.forEach(event => map.off(event, check));
        resolve(done);
      };
      const check = () => { if (isLoaded()) finish(true); };
      PROGRESS_EVENTS.forEach(event => map.on(event, check));
      if (maxWaitMs !== null) timeout = setTimeout(() => finish(false), maxWaitMs);
    });
  }

  function failedIn(box) {
    const { maxzoom = Infinity } = ctx.map.getSource(source()) || {};
    const zoom = Math.min(Math.floor(ctx.map.getZoom()), maxzoom);
    return [...failedTiles.values()].some(({ x, y, z }) => z === zoom && boxesTouch(tileBox(x, y, z), box));
  }

  function pruneHandled() {
    dataAt ??= fetchText(i18n.dataUrl("state.txt"))
      .then(parseDataTimestamp, () => null)
      .then(at => ctx.handled.prune(at));
    return dataAt;
  }

  async function readIndex() {
    candidateIndex ??= fetchText(i18n.dataUrl("edit_candidates.json")).then(parseCandidateIndex, () => []);
    const ways = await candidateIndex;
    if (!ways.length) candidateIndex = null;
    return ways;
  }

  async function index() {
    const [ways] = await Promise.all([readIndex(), pruneHandled()]);
    return ways;
  }

  return { features, loaded, failedIn, index, pruneHandled };
}
