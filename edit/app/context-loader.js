import { i18n } from "../../shared/i18n.js";
import { EMPTY_COLLECTION } from "../candidates.js";
import { contextFromMapData, createContextCache, tileQuery, tilesAlong } from "../context.js";
import { errorMessage } from "../errors.js";
import { createSharedReads } from "../shared-reads.js";
import { CONTEXT } from "./layers.js";

export function installContextLoader(ctx, { now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms) } = {}) {
  const { env, osm } = ctx;
  const cache = createContextCache({ reuseMs: env.contextReuseMs, now });
  const shared = createSharedReads();
  let run = 0;
  let retryTimer = null;

  function redrawContext() {
    const source = ctx.map && ctx.map.getSource(CONTEXT);
    if (!source) return;
    if (!ctx.active) return source.setData(EMPTY_COLLECTION);
    const { detail } = ctx.state;
    const chosen = detail.kind === "way" ? detail.way.id : null;
    const { type, features } = cache.features();
    source.setData({ type, features: features.filter(({ id }) => id !== chosen) });
  }

  function selectedWay(wayId) {
    const d = ctx.state.detail;
    return d.kind === "way" && d.way.id === wayId ? d : null;
  }

  function setContext(wayId, context, render = true) {
    const d = selectedWay(wayId);
    if (!d) return;
    ctx.state.detail = { ...d, context };
    if (render) ctx.renderDetail();
  }

  function readTile(tile) {
    return shared.read(tile.id, async (ticket) => {
      const elements = await osm.getMapData(tileQuery(tile), { ticket });
      cache.put(tile.id, contextFromMapData(elements, env.contextHighways));
    });
  }

  async function loadContext({ render = false } = {}) {
    const d = ctx.state.detail;
    clearTimeout(retryTimer);
    const mine = ++run;
    if (!env.contextEnabled || d.kind !== "way" || !d.editable) return;
    const wayId = d.way.id;
    const tiles = tilesAlong(d.coords, { zoom: env.contextTileZoom, marginM: env.contextMarginM });
    const todo = cache.missing(tiles);
    const total = tiles.length;
    let loaded = total - todo.length;
    redrawContext();
    setContext(wayId, { done: !todo.length, loaded, total }, render);
    for (const tile of todo) {
      if (mine !== run || !selectedWay(wayId)) return;
      try {
        await readTile(tile);
      } catch (err) {
        if (mine !== run) return;
        const message = errorMessage(err, i18n.t);
        if (err && err.name === "ApiPausedError") {
          const wait = Math.max(0, err.until - now()) + 250;
          retryTimer = later(() => { if (mine === run && selectedWay(wayId)) loadContext({ render: true }); }, wait);
          return setContext(wayId, { done: false, loaded, total, paused: message });
        }
        return setContext(wayId, { done: false, loaded, total, error: message });
      }
      if (mine !== run) return;
      loaded += 1;
      redrawContext();
      setContext(wayId, { done: loaded === total, loaded, total });
    }
  }

  function dropWaitingContext() {
    run += 1;
    shared.dropWaiting();
  }

  function stopContext() {
    dropWaitingContext();
    if (ctx.hideContextTags) ctx.hideContextTags();
    clearTimeout(retryTimer);
    redrawContext();
  }

  Object.assign(ctx, { loadContext, stopContext, dropWaitingContext, redrawContext });
}
