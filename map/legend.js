import { setVisibilityIfLayer } from "./filters.js";
import { html } from "../shared/html.js";
import { i18n } from "../shared/i18n.js";
import { ELEVATOR_COLOR, ELEVATOR_LAYER_IDS, HIGHWAY_LAYERS } from "./layers.js";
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
  const register = (el, layerIds) => {
    registry.push({ el, layerIds });
    if (section) section.layerIds.push(...layerIds);
  };
  const addSection = (txt) => {
    const s = document.createElement("div");
    s.className = "legend-section";
    s.textContent = txt;
    legendEl.appendChild(s);
    section = { el: s, layerIds: [] };
    registry.push(section);
  };

  const makeItem = ({ layerId, label, color, color2, swatchType = "line", dashed = false, onToggle = null, linkedLayerIds = [] }) => {
    const item = document.createElement("div");
    item.className = "legend-item";
    item.setAttribute("role", "button");
    item.setAttribute("tabindex", "0");

    const swatch = document.createElement("div");
    swatch.className = `legend-${swatchType}`;
    if (color2) {
      swatch.classList.add(swatchType === "dot" ? "gradient-dot" : "gradient");
      swatch.style.setProperty("--c1", color);
      swatch.style.setProperty("--c2", color2);
    } else if (dashed) {
      swatch.classList.add("dashed");
      swatch.style.setProperty("--c", color);
    } else {
      swatch.style.background = color;
    }
    const lbl = document.createElement("span");
    lbl.className = "legend-label";
    lbl.textContent = label;
    item.append(swatch, lbl);

    const updateState = (byUser = false, notify = true) => {
      const isHidden = map.getLayoutProperty(layerId, "visibility") === "none";
      item.classList.toggle("hidden", isHidden);
      item.setAttribute("aria-pressed", !isHidden);
      if (onToggle && notify) onToggle(!isHidden, byUser);
    };
    updateState();

    const toggle = () => {
      if (legendLocked(layerId)) return;
      const v = map.getLayoutProperty(layerId, "visibility") === "none" ? "visible" : "none";
      map.setLayoutProperty(layerId, "visibility", v);
      linkedLayerIds.forEach(id => map.setLayoutProperty(id, "visibility", v));
      updateState(true);
    };
    item.onclick = toggle;
    item.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } };
    item.sync = () => updateState(false, false);
    register(item, [layerId, ...linkedLayerIds]);
    return item;
  };

  const makeTypeItem = ({ layerId, filter: { active, update }, type: { value, label, color } }) => {
    const item = document.createElement("div");
    item.className = "legend-item";
    item.setAttribute("role", "button");
    item.setAttribute("tabindex", "0");

    const swatch = document.createElement("div");
    swatch.className = "legend-dot";
    swatch.style.background = color;

    const lbl = document.createElement("span");
    lbl.className = "legend-label";
    lbl.textContent = label;
    item.append(swatch, lbl);

    const updateState = () => {
      const isActive = active.has(value);
      item.classList.toggle("hidden", !isActive);
      item.setAttribute("aria-pressed", isActive);
    };
    updateState();

    const toggle = () => {
      if (active.has(value)) active.delete(value);
      else active.add(value);
      updateState();
      setVisibilityIfLayer(map, layerId, active.size > 0);
      update();
    };
    item.onclick = toggle;
    item.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } };
    register(item, [layerId]);
    return item;
  };

  const makeSubFilter = ({ filter: { items, active, update }, parentSub, layerId, parentItem }) => {
    const header = document.createElement("div");
    header.className = "legend-sub-header";
    header.innerHTML = html`<span>${i18n.t("legend.filterByType")}</span>`;

    const resetBtn = document.createElement("button");
    resetBtn.className = "legend-sub-reset";
    resetBtn.type = "button";

    const isLayerVisible = () => map.getLayoutProperty(layerId, "visibility") !== "none";

    const refresh = () => {
      const shown = isLayerVisible();
      parentSub.querySelectorAll(".legend-sub-item").forEach(el => {
        const on = shown && active.has(el.dataset.type);
        el.classList.toggle("hidden", !on);
        el.setAttribute("aria-pressed", on);
      });
      resetBtn.textContent = shown && active.size === items.length
        ? i18n.t("legend.deselectAll") : i18n.t("legend.selectAll");
    };

    const apply = () => {
      const visible = active.size > 0;
      if (visible !== isLayerVisible()) {
        map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
        parentItem.sync();
      }
      update();
      refresh();
    };

    resetBtn.onclick = (e) => {
      e.stopPropagation();
      const allOn = isLayerVisible() && active.size === items.length;
      active.clear();
      if (!allOn) items.forEach(it => active.add(it.value));
      apply();
    };
    header.appendChild(resetBtn);
    parentSub.appendChild(header);

    items.forEach(it => {
      const item = document.createElement("div");
      item.className = "legend-sub-item";
      item.dataset.type = it.value;
      item.setAttribute("role", "button");
      item.setAttribute("tabindex", "0");

      const dot = document.createElement("div");
      dot.className = "legend-sub-dot";
      dot.style.background = it.color;

      const lbl = document.createElement("span");
      lbl.className = "legend-sub-label";
      lbl.textContent = it.label;

      item.append(dot, lbl);

      const toggle = (e) => {
        e.stopPropagation();
        if (!isLayerVisible()) active.clear();
        if (active.has(it.value)) active.delete(it.value);
        else active.add(it.value);
        apply();
      };
      item.onclick = toggle;
      item.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(e); } };
      parentSub.appendChild(item);
    });

    refresh();
    return { refresh };
  };

  const addFilteredLayer = ({ layerId, label, color, color2, swatchType, filter }) => {
    const sub = document.createElement("div");
    sub.className = "legend-sub";
    let subFilter = null;
    const parentItem = makeItem({
      layerId, label, color, color2, swatchType,
      onToggle: (isVisible, byUser) => {
        if (isVisible && byUser) {
          filter.items.forEach(it => filter.active.add(it.value));
          filter.update();
        }
        if (subFilter) subFilter.refresh();
      }
    });
    legendEl.appendChild(parentItem);
    subFilter = makeSubFilter({ filter, parentSub: sub, layerId, parentItem });
    legendEl.appendChild(sub);
    register(sub, [layerId]);
  };

  addSection(i18n.t("legend.section.routing"));
  legendEl.appendChild(makeItem({ layerId: "flow-ped",      label: i18n.t("layer.flow.pedestrian"), color: "#bbf7d0", color2: "#14532d" }));
  legendEl.appendChild(makeItem({ layerId: "flow-cycleway",  label: i18n.t("layer.flow.cycleway"), color: "#bfdbfe", color2: "#3b0764" }));
  legendEl.appendChild(makeItem({ layerId: "flow-road",      label: i18n.t("layer.flow.road"), color: "#fdba74", color2: "#450a0a" }));

  addSection(i18n.t("legend.section.quality"));
  for (const { id: layerId, labelKey, color, color2, swatchType, dashed, separateItems } of QUALITY_LAYERS) {
    const filter = TYPE_FILTERS[layerId];
    if (separateItems) {
      filter.items.forEach(type => legendEl.appendChild(makeTypeItem({ layerId, filter, type })));
    } else if (filter) {
      addFilteredLayer({ layerId, label: i18n.t(labelKey), color, color2, swatchType, filter });
    } else {
      legendEl.appendChild(makeItem({ layerId, label: i18n.t(labelKey), color, swatchType, dashed }));
    }
  }

  addSection(i18n.t("legend.section.network"));
  HIGHWAY_LAYERS.forEach(l => legendEl.appendChild(makeItem({ layerId: `highway-${l.id}`, label: l.label, color: l.color, dashed: l.dash })));
  legendEl.appendChild(makeItem({
    layerId: ELEVATOR_LAYER_IDS[0], linkedLayerIds: ELEVATOR_LAYER_IDS.slice(1),
    label: i18n.t("layer.elevator"), color: ELEVATOR_COLOR, swatchType: "dot",
  }));
  section = null;
  applyPolicy();
}
