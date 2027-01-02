import { i18n } from "../../shared/i18n.js";
import { boxString, candidateRequest, candidatesFromMapData, candidatesFromTiles, mergeSourceIds, sourceIds } from "../candidates.js";
import { errorMessage } from "../errors.js";
import { canvasSize, mapCenter } from "../viewport.js";
import { installCandidateSearch } from "./candidate-search.js";
import { createCandidateStore } from "./candidate-store.js";
import { createCandidateTiles } from "./candidate-tiles.js";

const LOAD_DELAY_MS = 300;
const TILES_WAIT_MS = 5000;

export function installCandidateLoader(ctx, { now = () => Date.now(), fetchText = url => fetch(url).then(r => (r.ok ? r.text() : "")) } = {}) {
  const { env, osm, handled } = ctx;
  const store = createCandidateStore(ctx, { now });
  const tiles = env.candidates === "pmtiles" ? createCandidateTiles(ctx, { fetchText }) : null;
  let tilesRun = 0;
  let sourceIndex = new Map();
  let controller = null;
  let inFlight = 0;
  let timer = null;
  let candidatesBlocked = null;

  function showReady() {
    ctx.showStatus({ kind: "ready", count: store.countInView() });
    ctx.renderNav();
  }

  function candidateFocus() {
    const d = ctx.state.detail;
    return d.kind === "way" && d.bbox ? d.bbox : null;
  }

  function currentRequest(focus = candidateFocus()) {
    const map = ctx.map;
    return candidateRequest({ zoom: map.getZoom(), bounds: map.getBounds(), center: mapCenter(map), canvas: canvasSize(map), focus, settings: env });
  }

  function cancelLoading() {
    if (controller) controller.abort();
    controller = null;
  }

  function showBlocked(reason) {
    tilesRun += 1;
    const kept = reason === "zoom" ? store.features.size : 0;
    if (!kept) store.clear();
    ctx.renderNav();
    ctx.showStatus({ kind: reason, minZoom: env.candidateFloorZoom, ...(kept && { kept: store.shown().length }) });
  }

  async function loadFromTiles({ box }) {
    const run = ++tilesRun;
    const outdated = () => run !== tilesRun || !ctx.active || ctx.map.isMoving();
    const found = () => candidatesFromTiles(tiles.features(), { box, exclude: id => handled.has(id) });
    ctx.showStatus({ kind: "loading" });
    await tiles.pruneHandled();
    if (!await tiles.loaded(TILES_WAIT_MS)) {
      if (outdated()) return;
      store.add(found());
      ctx.renderNav();
      await tiles.loaded();
    }
    if (outdated()) return;
    if (tiles.failedIn(box)) {
      store.add(found());
      ctx.showStatus({ kind: "error", message: i18n.t("edit.error.network") });
      ctx.renderNav();
      return;
    }
    store.merge(found(), box);
    showReady();
  }

  async function loadLive({ box }) {
    controller = new AbortController();
    const { signal } = controller;
    ctx.showStatus({ kind: "loading" });
    inFlight += 1;
    try {
      const features = await osm.getMapData(boxString(box), { signal });
      if (signal.aborted) return;
      sourceIndex = mergeSourceIds(sourceIndex, sourceIds(features));
      store.merge(candidatesFromMapData(features), box);
      showReady();
    } catch (err) {
      if (signal.aborted) return;
      store.clear();
      ctx.showStatus({ kind: "error", message: errorMessage(err, i18n.t) });
      ctx.renderNav();
    } finally {
      inFlight -= 1;
    }
  }

  async function loadCandidates(given = null, { reuse = false } = {}) {
    if (!env.editEnabled) return;
    const request = given || currentRequest();
    if (reuse && !request.blocked && store.freshlyLoaded(request.box)) {
      if (inFlight) return;
      candidatesBlocked = null;
      showReady();
      return;
    }
    cancelLoading();
    candidatesBlocked = request.blocked || null;
    if (candidatesBlocked) return showBlocked(candidatesBlocked);
    return tiles ? loadFromTiles(request) : loadLive(request);
  }

  function loadAroundSelection() {
    const focus = candidateFocus();
    if (!ctx.map || !focus) return;
    const request = currentRequest(focus);
    if (request.blocked || !request.around || store.freshlyLoaded(request.box)) return;
    loadCandidates(request);
  }

  function scheduleCandidates({ reuse = true } = {}) {
    clearTimeout(timer);
    tilesRun += 1;
    timer = setTimeout(() => loadCandidates(null, { reuse }), LOAD_DELAY_MS);
  }

  function stopCandidates() {
    clearTimeout(timer);
    tilesRun += 1;
    cancelLoading();
    search.cancel();
  }

  function refreshCandidates() {
    store.redraw();
    store.syncQueuedState();
    if (ctx.map && !candidatesBlocked && !inFlight) return showReady();
    ctx.renderNav();
  }

  function forgetCandidates(ids) {
    if (tiles && store.forget([].concat(ids))) ctx.renderNav();
  }

  Object.assign(ctx, {
    liveFeatures: store.features,
    shownCandidates: store.shown,
    refreshCandidates,
    syncQueuedState: store.syncQueuedState,
    redrawCandidates: store.redraw,
    currentRequest,
    loadAroundSelection,
    loadCandidates,
    scheduleCandidates,
    forgetCandidates,
    stopCandidates,
    candidatesBlocked: () => candidatesBlocked,
    sourceTwins: id => [...(sourceIndex.get(id) || [])],
  });
  const search = installCandidateSearch(ctx, { store, tiles, load: loadCandidates });
}
