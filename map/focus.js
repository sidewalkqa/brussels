export const FOCUS_PARAM = "layer";
export const FOCUS_LAYERS = Object.freeze([
  "missing-crossings",
  "footway-crossing-candidates",
  "sidewalk-gaps",
  "sidewalk-roads",
  "tactile-paving-issues",
  "kerb-issues",
  "graph-islands",
]);
export const UNFOCUSED_LAYERS = Object.freeze(["flow-ped", "flow-cycleway", "flow-road"]);

export function parseLayerFocus(search, typeFilters = {}) {
  const [layerId, wanted = ""] = (new URLSearchParams(search).get(FOCUS_PARAM) || "").split(":");
  if (!FOCUS_LAYERS.includes(layerId)) return null;
  const filter = typeFilters[layerId];
  if (!filter) return { layerId, types: [] };
  const known = filter.items.map(item => item.value);
  const asked = new Set(wanted.split(","));
  const types = known.filter(value => asked.has(value));
  return { layerId, types: types.length ? types : known };
}

export function focusZoom(focus, layers, fallback) {
  const layer = focus && layers.find(({ id }) => id === focus.layerId);
  return Math.max(fallback, (layer && layer.minzoom) || 0);
}

export function applyLayerFocus(map, focus, typeFilters = {}) {
  if (!focus) return;
  for (const id of UNFOCUSED_LAYERS) map.setLayoutProperty(id, "visibility", "none");
  const filter = typeFilters[focus.layerId];
  if (filter) {
    filter.active.clear();
    for (const type of focus.types) filter.active.add(type);
    filter.update();
  }
  map.setLayoutProperty(focus.layerId, "visibility", "visible");
}
