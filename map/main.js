import { currentBasemapId, loadBasemapPatterns, loadInitialBasemap, setBasemap, setupBasemapControl } from "./basemaps.js";
import { loadHeaderData } from "./header-data.js";
import { initMap } from "./map-view.js";
import { LAMBERT_WMS_PROTOCOL, lambertWmsTile } from "./lambert.js";
import { store } from "./store.js";
import { clearRoute, stopNavigation, toggleNavMode } from "./navigation.js";
import {
  collapsePanelsOnSmallScreens, hideRoutePanel, setHeaderOpen, setLegendOpen, showRoutePanel, toggleHeader, toggleLegend,
} from "./panels.js";
import { CLICK_LAYERS, HOVER_LAYERS } from "./popup-layers.js";

collapsePanelsOnSmallScreens();

document.addEventListener("keydown", (e) => { if (e.key === "Escape") stopNavigation(); });
document.getElementById("header-toggle").addEventListener("click", () => toggleHeader());
document.getElementById("legend-toggle").addEventListener("click", () => toggleLegend());
document.getElementById("nav-btn").addEventListener("click", () => toggleNavMode());
document.getElementById("route-clear").addEventListener("click", () => clearRoute());

window.BPNMap = Object.freeze({
  showRoutePanel,
  hideRoutePanel,
  setLegendOpen,
  toggleLegend,
  setHeaderOpen,
  toggleHeader,
  setBasemap,
  currentBasemap: currentBasemapId,
  hoverPopups: HOVER_LAYERS,
  clickPopups: CLICK_LAYERS,
});

loadHeaderData();

const protocol = new pmtiles.Protocol();
maplibregl.addProtocol("pmtiles", protocol.tile.bind(protocol));
maplibregl.addProtocol(LAMBERT_WMS_PROTOCOL, lambertWmsTile);

const { bm, style } = await loadInitialBasemap();
setupBasemapControl();
const map = initMap(style);
map.once("load", () => {
  store.mapReady = true;
  window.dispatchEvent(new CustomEvent("bpn:map-ready", { detail: map }));
});
if (bm.url) map.once("style.load", () => loadBasemapPatterns(map, style, bm.url));
