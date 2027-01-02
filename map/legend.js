import { i18n } from "../shared/i18n.js";
import { ELEVATOR_COLOR, ELEVATOR_LAYER_IDS, HIGHWAY_LAYERS } from "./layers.js";
import { layerItem, subFilter, typeItem } from "./legend-items.js";
import { QUALITY_LAYERS } from "./quality-layers.js";
import { TYPE_FILTERS } from "./type-filters.js";

let policy = null;
const registry = [];

function applyPolicy() {
  for (const { el, layerIds } of registry) {
    const required = Boolean(policy) && layerIds.some(id => policy.required.has(id));
    const allowed = !policy || required || layerIds.some(id => policy.optional.has(id));
    el.hidden = !allowed;
    if (typeof el.sync === "function") el.sync();
    el.classList.toggle("locked", required);
    if (el.classList.contains("legend-item")) {
      if (required) el.setAttribute("aria-disabled", "true");
      else el.removeAttribute("aria-disabled");
    }
  }
}

export function setLegendPolicy(next) {
  policy = next ? { required: new Set(next.required), optional: new Set(next.optional) } : null;
  applyPolicy();
}

export function legendLocked(layerId) {
  return Boolean(policy) && policy.required.has(layerId);
}

export function buildLegend(map) {
  const legendEl = document.getElementById("legend-content");
  let section = null;

  const add = (el, layerIds) => {
    legendEl.appendChild(el);
    registry.push({ el, layerIds });
    section.layerIds.push(...layerIds);
  };

  const addSection = (title) => {
    const el = Object.assign(document.createElement("div"), { className: "legend-section", textContent: title });
    legendEl.appendChild(el);
    section = { el, layerIds: [] };
    registry.push(section);
  };

  const addLayer = (layer) => {
    const item = layerItem(map, { ...layer, isLocked: legendLocked });
    add(item, [layer.layerId, ...(layer.linkedLayerIds || [])]);
    return item;
  };

  const addFilteredLayer = (layer, filter) => {
    const { layerId } = layer;
    let sub = null;
    const parent = addLayer({
      ...layer,
      onToggle: (shown) => {
        if (shown) {
          filter.items.forEach(({ value }) => filter.active.add(value));
          filter.update();
        }
        sub.refresh();
      },
    });
    sub = subFilter(map, { filter, layerId, syncParent: parent.sync });
    add(sub.el, [layerId]);
  };

  addSection(i18n.t("legend.section.routing"));
  addLayer({ layerId: "flow-ped", label: i18n.t("layer.flow.pedestrian"), color: "#bbf7d0", color2: "#14532d" });
  addLayer({ layerId: "flow-cycleway", label: i18n.t("layer.flow.cycleway"), color: "#bfdbfe", color2: "#3b0764" });
  addLayer({ layerId: "flow-road", label: i18n.t("layer.flow.road"), color: "#fdba74", color2: "#450a0a" });

  addSection(i18n.t("legend.section.quality"));
  for (const { id: layerId, labelKey, color, color2, swatchType, dashed, separateItems } of QUALITY_LAYERS) {
    const filter = TYPE_FILTERS[layerId];
    if (separateItems) {
      filter.items.forEach(type => add(typeItem(map, { layerId, filter, type }), [layerId]));
      continue;
    }
    const layer = { layerId, label: i18n.t(labelKey), color, color2, swatchType, dashed };
    if (filter) addFilteredLayer(layer, filter);
    else addLayer(layer);
  }

  addSection(i18n.t("legend.section.network"));
  HIGHWAY_LAYERS.forEach(({ id, label, color, dash }) => addLayer({ layerId: `highway-${id}`, label, color, dashed: dash }));
  addLayer({
    layerId: ELEVATOR_LAYER_IDS[0], linkedLayerIds: ELEVATOR_LAYER_IDS.slice(1),
    label: i18n.t("layer.elevator"), color: ELEVATOR_COLOR, swatchType: "dot",
  });
  applyPolicy();
}
