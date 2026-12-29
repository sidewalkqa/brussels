import { membershipFilter, setFilterIfLayer } from "./filters.js";
import { i18n } from "../shared/i18n.js";
import { PEDESTRIAN_LAYERS } from "./layers.js";
import { QUALITY_LAYERS } from "./quality-layers.js";
import { separateOnly } from "./separate-only.js";
import { store } from "./store.js";

function allOf(...filters) {
  const kept = filters.filter(Boolean);
  return kept.length > 1 ? ["all", ...kept] : kept[0] ?? null;
}

function typeFilter({ id, property, types, separateItems, separateOnly: only }) {
  const items = types.map(({ value, label, labelKey, color }) => ({ value, label: label || i18n.t(labelKey), color }));
  const active = new Set(separateItems ? [] : items.map(item => item.value));
  const wanted = () => only && separateOnly.isOn()
    ? ["==", ["get", only.property], true]
    : membershipFilter(property, active, items.length);
  const base = PEDESTRIAN_LAYERS.find(layer => layer.id === id).filter;
  const update = () => setFilterIfLayer(store.map, id, allOf(base, wanted()));
  if (!only) return { items, active, update };
  separateOnly.onChange(update);
  return { items, active, update, only: { ...only, label: i18n.t(only.labelKey), hint: i18n.t(only.hintKey), state: separateOnly } };
}

export const TYPE_FILTERS = Object.freeze(
  Object.fromEntries(QUALITY_LAYERS.filter(layer => layer.types).map(layer => [layer.id, typeFilter(layer)])),
);
