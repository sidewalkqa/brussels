import { EMPTY_COLLECTION } from "../candidates.js";

export const SOURCE = "edit-candidates";
export const LAYER = "edit-candidates";
export const SELECTION = "edit-selection";
export const SELECTED = "edit-candidates-selected";
export const SELECTED_CASING = "edit-candidates-selected-casing";
export const SIDE_LEFT = "edit-candidates-left";
export const SIDE_RIGHT = "edit-candidates-right";
export const CONTEXT = "edit-context";
export const CONTEXT_ROADS = "edit-context-roads";
const CONTEXT_ROADS_CASING = "edit-context-roads-casing";
const CONTEXT_ONEWAY = "edit-context-oneway";
const CONTEXT_LAYERS = [CONTEXT_ROADS_CASING, CONTEXT_ROADS, CONTEXT_ONEWAY, CONTEXT];
const ARROW = "edit-oneway-arrow";
const ARROW_SIZE = 20;
const ROAD_COLOR = "#ffffff";
const ROAD_CASING_COLOR = "#334155";

function arrowImage() {
  const data = new Uint8ClampedArray(ARROW_SIZE * ARROW_SIZE * 4);
  for (let y = 0; y < ARROW_SIZE; y += 1) {
    const tip = ARROW_SIZE - Math.abs(2 * y + 1 - ARROW_SIZE);
    for (let x = 0; x < tip; x += 1) data.set([51, 65, 85, 255], (y * ARROW_SIZE + x) * 4);
  }
  return { width: ARROW_SIZE, height: ARROW_SIZE, data };
}

function addContextLayers(map) {
  const road = ["==", ["get", "road"], true];
  const layout = { "line-cap": "round", "line-join": "round" };
  map.setMissingStyleImageResolver(async (id) => {
    if (id === ARROW) map.addImage(ARROW, arrowImage(), { pixelRatio: 2 });
  });
  map.addSource(CONTEXT, { type: "geojson", data: EMPTY_COLLECTION });
  map.addLayer({
    id: CONTEXT_ROADS_CASING, type: "line", source: CONTEXT, filter: road, layout,
    paint: { "line-color": ROAD_CASING_COLOR, "line-width": ["interpolate", ["linear"], ["zoom"], 16, 5.5, 19, 11] },
  });
  map.addLayer({
    id: CONTEXT_ROADS, type: "line", source: CONTEXT, filter: road, layout,
    paint: { "line-color": ROAD_COLOR, "line-width": ["interpolate", ["linear"], ["zoom"], 16, 3.5, 19, 8] },
  });
  map.addLayer({
    id: CONTEXT_ONEWAY, type: "symbol", source: CONTEXT, filter: ["all", road, ["!=", ["get", "oneway"], 0]],
    layout: {
      "symbol-placement": "line", "symbol-spacing": 80, "icon-image": ARROW,
      "icon-rotate": ["case", ["==", ["get", "oneway"], -1], 180, 0],
      "icon-allow-overlap": true, "icon-ignore-placement": true,
    },
  });
  map.addLayer({
    id: CONTEXT, type: "line", source: CONTEXT, filter: ["!=", ["get", "road"], true],
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: {
      "line-color": ["match", ["get", "highway"], "cycleway", "#2563eb", "#06b6d4"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 16, 2, 19, 4],
      "line-dasharray": [2, 1.5],
    },
  });
}

export function addEditLayers(map) {
  const WIDTH = ["interpolate", ["linear"], ["zoom"], 16, 4, 19, 9];
  addContextLayers(map);
  map.addSource(SOURCE, { type: "geojson", data: EMPTY_COLLECTION, promoteId: "osm_id" });
  map.addLayer({
    id: LAYER, type: "line", source: SOURCE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["case", ["boolean", ["feature-state", "queued"], false], "#16a34a", ["boolean", ["feature-state", "skipped"], false], "#9ca3af", "#c026d3"],
      "line-width": WIDTH,
      "line-opacity": 0.85,
    },
  });
  map.addSource(SELECTION, { type: "geojson", data: EMPTY_COLLECTION });
  map.addLayer({
    id: SELECTED_CASING, type: "line", source: SELECTION,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#1f2421", "line-width": ["interpolate", ["linear"], ["zoom"], 16, 10, 19, 17], "line-opacity": 0.9 },
  });
  map.addLayer({
    id: SELECTED, type: "line", source: SELECTION,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["case", ["boolean", ["get", "queued"], false], "#16a34a", "#f5c518"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 16, 6, 19, 11],
    },
  });
  for (const [id, color, sign] of [[SIDE_LEFT, "#0284c7", -1], [SIDE_RIGHT, "#ea580c", 1]]) {
    map.addLayer({
      id, type: "line", source: SELECTION,
      layout: { "line-cap": "butt", "line-join": "round", visibility: "none" },
      paint: {
        "line-color": color,
        "line-width": ["interpolate", ["linear"], ["zoom"], 16, 4, 19, 6],
        "line-offset": ["interpolate", ["linear"], ["zoom"], 16, sign * 9, 19, sign * 16],
      },
    });
  }
}

export function installLayers(ctx) {
  let selectionCoords = null;

  function setEditLayersVisible(visible) {
    const map = ctx.map;
    if (!map) return;
    for (const id of [...CONTEXT_LAYERS, LAYER, SELECTED_CASING, SELECTED]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
    }
    if (!visible) for (const id of [SIDE_LEFT, SIDE_RIGHT]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
  }

  function showSideLines() {
    const map = ctx.map;
    if (!map || !map.getLayer(SIDE_LEFT)) return;
    const d = ctx.state.detail;
    const sides = d.kind === "way" && d.editable && d.choice && d.choice.mode === "sides";
    for (const id of [SIDE_LEFT, SIDE_RIGHT]) map.setLayoutProperty(id, "visibility", sides ? "visible" : "none");
  }

  function showSelection(coords) {
    selectionCoords = coords || null;
    const source = ctx.map && ctx.map.getSource(SELECTION);
    if (!source) return;
    const queued = ctx.state.detail.kind === "way" && Boolean(ctx.state.detail.queued);
    source.setData(coords
      ? { type: "FeatureCollection", features: [{ type: "Feature", properties: { queued }, geometry: { type: "LineString", coordinates: coords } }] }
      : EMPTY_COLLECTION);
  }

  function redrawSelection() {
    if (selectionCoords) showSelection(selectionCoords);
  }

  Object.assign(ctx, { setEditLayersVisible, showSideLines, showSelection, redrawSelection });
}
