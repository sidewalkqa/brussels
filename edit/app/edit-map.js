import { DEV_SOURCE } from "../dev-data.js";

const GOVERNED_SOURCES = ["pedestrian", DEV_SOURCE];

export function installEditMap(ctx) {
  const { env } = ctx;
  const PREV_BASEMAP_KEY = `bpn.editPrevBasemap.${env.name}`;
  let layerSnapshot = null;

  function wantedVisibility(id, now) {
    if (env.editRequiredLayers.includes(id)) return "visible";
    return env.editOptionalLayers.includes(id) ? now : "none";
  }

  function enforceEditLayers() {
    const map = ctx.map;
    if (!map) return;
    layerSnapshot = layerSnapshot || {};
    for (const { id, source } of map.getStyle().layers) {
      if (!GOVERNED_SOURCES.includes(source)) continue;
      const now = map.getLayoutProperty(id, "visibility") || "visible";
      if (!(id in layerSnapshot)) layerSnapshot[id] = now;
      const wanted = wantedVisibility(id, now);
      if (wanted !== now) map.setLayoutProperty(id, "visibility", wanted);
    }
  }

  function restoreLayers() {
    for (const [id, visibility] of Object.entries(layerSnapshot || {})) {
      if (ctx.map.getLayer(id)) ctx.map.setLayoutProperty(id, "visibility", visibility);
    }
    layerSnapshot = null;
  }

  function takePreviousBasemap() {
    try {
      const previous = window.sessionStorage.getItem(PREV_BASEMAP_KEY);
      window.sessionStorage.removeItem(PREV_BASEMAP_KEY);
      return previous;
    } catch {
      return null;
    }
  }

  function applyEditMap() {
    if (!ctx.map || !window.BPNMap) return;
    const current = window.BPNMap.currentBasemap();
    if (!env.editBasemaps.includes(current)) {
      try { window.sessionStorage.setItem(PREV_BASEMAP_KEY, current); } catch {}
      window.BPNMap.setBasemap(env.editBasemaps[0]);
    }
    window.BPNMap.setBasemapWhitelist(env.editBasemaps);
    enforceEditLayers();
    window.BPNMap.setLegendPolicy({ required: env.editRequiredLayers, optional: env.editOptionalLayers });
  }

  function restoreEditMap() {
    if (!ctx.map || !window.BPNMap) return;
    window.BPNMap.setBasemapWhitelist(null);
    restoreLayers();
    window.BPNMap.setLegendPolicy(null);
    const previous = takePreviousBasemap();
    if (previous && previous !== window.BPNMap.currentBasemap()) window.BPNMap.setBasemap(previous);
  }

  Object.assign(ctx, { applyEditMap, restoreEditMap, enforceEditLayers });
}
