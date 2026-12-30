import { setVisibilityIfLayer } from "./filters.js";
import { i18n } from "../shared/i18n.js";

function element(className, props = {}) {
  return Object.assign(document.createElement("div"), { className, ...props });
}

function legendButton(className, swatch, label, labelClass) {
  const item = element(className);
  item.setAttribute("role", "button");
  item.setAttribute("tabindex", "0");
  const text = Object.assign(document.createElement("span"), { className: labelClass, textContent: label });
  item.append(swatch, text);
  return item;
}

function onPress(item, press) {
  item.onclick = press;
  item.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); press(e); } };
}

function showPressed(item, on) {
  item.classList.toggle("hidden", !on);
  item.setAttribute("aria-pressed", on);
}

function layerSwatch({ color, color2, swatchType, dashed }) {
  const swatch = element(`legend-${swatchType}`);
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
  return swatch;
}

function dotSwatch(className, color) {
  const dot = element(className);
  dot.style.background = color;
  return dot;
}

const isVisible = (map, layerId) => map.getLayoutProperty(layerId, "visibility") !== "none";

export function layerItem(map, { layerId, label, color, color2, swatchType = "line", dashed = false, linkedLayerIds = [], isLocked, onToggle = null }) {
  const item = legendButton("legend-item", layerSwatch({ color, color2, swatchType, dashed }), label, "legend-label");
  item.sync = () => showPressed(item, isVisible(map, layerId));
  onPress(item, () => {
    if (isLocked(layerId)) return;
    const shown = !isVisible(map, layerId);
    [layerId, ...linkedLayerIds].forEach(id => map.setLayoutProperty(id, "visibility", shown ? "visible" : "none"));
    item.sync();
    if (onToggle) onToggle(shown);
  });
  item.sync();
  return item;
}

export function typeItem(map, { layerId, filter: { active, update }, type: { value, label, color } }) {
  const item = legendButton("legend-item", dotSwatch("legend-dot", color), label, "legend-label");
  const sync = () => showPressed(item, active.has(value));
  onPress(item, () => {
    if (active.has(value)) active.delete(value);
    else active.add(value);
    sync();
    setVisibilityIfLayer(map, layerId, active.size > 0);
    update();
  });
  sync();
  return item;
}

function subItem({ label, color }, press) {
  const item = legendButton("legend-sub-item", dotSwatch("legend-sub-dot", color), label, "legend-sub-label");
  onPress(item, (e) => {
    e.stopPropagation();
    press();
  });
  return item;
}

export function subFilter(map, { filter: { items, active, update, only }, layerId, syncParent }) {
  const el = element("legend-sub");
  const header = element("legend-sub-header");
  const title = Object.assign(document.createElement("span"), { textContent: i18n.t("legend.filterByType") });
  const reset = Object.assign(document.createElement("button"), { className: "legend-sub-reset", type: "button" });
  header.append(title, reset);

  const onlyOn = () => Boolean(only) && only.state.isOn();
  const typesShown = () => isVisible(map, layerId) && !onlyOn();
  const allShown = () => typesShown() && active.size === items.length;

  const apply = () => {
    const visible = onlyOn() || active.size > 0;
    if (visible !== isVisible(map, layerId)) {
      map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
      syncParent();
    }
    update();
    refresh();
  };

  const typeButtons = items.map(({ value, label, color }) => [value, subItem({ label, color }, () => {
    if (!typesShown()) active.clear();
    if (active.has(value)) active.delete(value);
    else active.add(value);
    only?.state.set(false);
    apply();
  })]);

  const onlyButton = only && subItem(only, () => {
    only.state.set(!(onlyOn() && isVisible(map, layerId)));
    apply();
  });
  if (onlyButton) onlyButton.title = only.hint;

  reset.onclick = (e) => {
    e.stopPropagation();
    const clear = allShown();
    active.clear();
    if (!clear) items.forEach(({ value }) => active.add(value));
    only?.state.set(false);
    apply();
  };

  function refresh() {
    typeButtons.forEach(([value, item]) => showPressed(item, typesShown() && active.has(value)));
    if (onlyButton) showPressed(onlyButton, onlyOn() && isVisible(map, layerId));
    reset.textContent = allShown() ? i18n.t("legend.deselectAll") : i18n.t("legend.selectAll");
  }

  el.append(header, ...typeButtons.map(([, item]) => item), ...(onlyButton ? [onlyButton] : []));
  only?.state.onChange(refresh);
  refresh();
  return { el, refresh };
}
