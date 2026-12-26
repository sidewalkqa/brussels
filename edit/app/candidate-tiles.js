import { i18n } from "../../map/i18n.js";
import { parseCandidateIndex } from "../candidates.js";
import { parseDataTimestamp } from "../handled.js";

const TILES_WAIT_MS = 5000;

export function createCandidateTiles(ctx, { fetchText }) {
  let dataAt = null;
  let candidateIndex = null;

  function features() {
    const layer = ctx.map.getLayer("sidewalk-roads");
    if (!layer || !layer.source) return [];
    try {
      return ctx.map.querySourceFeatures(layer.source, layer.sourceLayer ? { sourceLayer: layer.sourceLayer } : {});
    } catch {
      return [];
    }
  }

  function settled() {
    const map = ctx.map;
    if (map.areTilesLoaded()) return Promise.resolve();
    return new Promise((resolve) => {
      const timeout = setTimeout(resolve, TILES_WAIT_MS);
      map.once("idle", () => {
        clearTimeout(timeout);
        resolve();
      });
    });
  }

  function pruneHandled() {
    dataAt ??= fetchText(i18n.dataUrl("state.txt"))
      .then(parseDataTimestamp, () => null)
      .then(at => ctx.handled.prune(at));
    return dataAt;
  }

  async function index() {
    candidateIndex ??= fetchText(i18n.dataUrl("edit_candidates.json")).then(parseCandidateIndex, () => []);
    const [ways] = await Promise.all([candidateIndex, pruneHandled()]);
    return ways;
  }

  return { features, index, ready: () => Promise.all([settled(), pruneHandled()]) };
}
