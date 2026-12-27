import { createGraphLoader } from "./graph-loader.js";
import { i18n } from "../shared/i18n.js";
import { store } from "./store.js";
import { hideRoutePanel, showRoutePanel } from "./panels.js";
import { buildAdjacency, buildRoute, computeMainComponent, groundSnappable, routeBetween, snapToNetwork } from "./routing.js";

const loader = createGraphLoader({
  fetchGraph: async () => {
    const response = await fetch(i18n.dataUrl("graph.json"));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  },
  prepare: data => ({
    data,
    adjacency: buildAdjacency(data),
    ground: groundSnappable(data),
    mainComponent: computeMainComponent(data.n.length, data.e),
  }),
});

let graph = null;
let opening = false;
let navMode = false, navStep = 0;
let startMarker = null, endMarker = null;
let startSnap = null, endSnap = null;

export function isNavigating() {
  return navMode;
}

export function isPickingRoute() {
  return navMode && navStep < 2;
}

function showButton(label, { busy = false } = {}) {
  const btn = document.getElementById("nav-btn");
  btn.classList.toggle("loading", busy);
  btn.classList.toggle("active", navMode);
  btn.setAttribute("aria-busy", String(busy));
  btn.setAttribute("aria-pressed", String(navMode));
  document.getElementById("nav-btn-label").textContent = label;
}

function setNavMode(on) {
  navMode = on;
  navStep = 0;
  showButton(on ? i18n.t("nav.exit") : i18n.t("nav.start"));
  document.getElementById("nav-hint").textContent = on ? i18n.t("nav.placeStart") : "";
  document.getElementById("map").classList.toggle("nav-mode-cursor", on);
}

async function openNavigation() {
  opening = true;
  showButton(i18n.t("nav.loadingGraph"), { busy: true });
  try {
    graph = await loader.load();
  } catch (err) {
    console.warn("graph.json not available:", err);
    if (opening) showButton(i18n.t("nav.unavailable"));
    opening = false;
    return;
  }
  if (!opening) return;
  opening = false;
  setNavMode(true);
}

export function stopNavigation() {
  if (!opening && !navMode) return;
  opening = false;
  setNavMode(false);
  clearRoute();
}

export function toggleNavMode() {
  if (opening || navMode) stopNavigation();
  else openNavigation();
}

export function clearRoute() {
  navStep = 0;
  if (startMarker) { startMarker.remove(); startMarker = null; }
  if (endMarker)   { endMarker.remove();   endMarker   = null; }
  hideRoutePanel();
  if (store.map) {
    const src = store.map.getSource("nav-route");
    if (src) src.setData({ type: "FeatureCollection", features: [] });
  }
  if (navMode) document.getElementById("nav-hint").textContent = i18n.t("nav.placeStart");
}

export function handleNavClick(e) {
  if (!navMode) return;
  const { lat, lng } = e.lngLat;
  if (navStep === 0) {
    startSnap = snapToNetwork(graph.data, lat, lng, graph.mainComponent, graph.ground);
    if (startMarker) startMarker.remove();
    startMarker = new maplibregl.Marker({ color: "#22c55e" }).setLngLat([lng, lat]).addTo(store.map);
    navStep = 1;
    document.getElementById("nav-hint").textContent = i18n.t("nav.placeEnd");
  } else if (navStep === 1) {
    endSnap = snapToNetwork(graph.data, lat, lng, graph.mainComponent, graph.ground);
    if (endMarker) endMarker.remove();
    endMarker = new maplibregl.Marker({ color: "#ef4444" }).setLngLat([lng, lat]).addTo(store.map);
    document.getElementById("nav-hint").textContent = i18n.t("nav.computing");
    requestAnimationFrame(() => {
      const t0 = performance.now();
      const found = startSnap && endSnap ? routeBetween(graph.data, graph.adjacency, startSnap, endSnap) : null;
      const dt = Math.round(performance.now() - t0);
      if (!found || found.legs.length === 0) {
        document.getElementById("nav-hint").textContent = i18n.t("nav.noRoute");
        navStep = 2; return;
      }
      const route = buildRoute(graph.data, found.legs);
      const src = store.map.getSource("nav-route");
      if (src) src.setData(route.geojson);
      document.getElementById("route-dist").textContent = route.totalM >= 1000
        ? `${i18n.number(route.totalM / 1000, { maximumFractionDigits: 2 })} km` : `${i18n.number(route.totalM)} m`;
      document.getElementById("route-time").textContent = i18n.t("route.walkTime", { minutes: route.walkMin });
      document.getElementById("bar-ped").style.width  = route.pedPct  + "%";
      document.getElementById("bar-road").style.width = route.roadPct + "%";
      document.getElementById("bar-cyc").style.width  = route.cycPct  + "%";
      const wholePct = { maximumFractionDigits: 0 };
      document.getElementById("stat-ped-m").textContent   = `${i18n.number(route.pedM)} m`;
      document.getElementById("stat-road-m").textContent  = `${i18n.number(route.roadM)} m`;
      document.getElementById("stat-cyc-m").textContent   = `${i18n.number(route.cycM)} m`;
      document.getElementById("stat-ped-pct").textContent  = i18n.percent(route.pedPct, wholePct);
      document.getElementById("stat-road-pct").textContent = i18n.percent(route.roadPct, wholePct);
      document.getElementById("stat-cyc-pct").textContent  = i18n.percent(route.cycPct, wholePct);
      showRoutePanel();
      document.getElementById("nav-hint").textContent = i18n.t("nav.computedIn", { ms: dt });
      navStep = 2;
    });
  } else {
    clearRoute();
    handleNavClick(e);
  }
}
