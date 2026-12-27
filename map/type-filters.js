import { makeMembershipFilterUpdater } from "./filters.js";
import { i18n } from "../shared/i18n.js";
import { QUALITY_LAYERS } from "./quality-layers.js";
import { store } from "./store.js";

function typeFilter({ id, property, types, separateItems }) {
  const items = types.map(({ value, label, labelKey, color }) => ({ value, label: label || i18n.t(labelKey), color }));
  const active = new Set(separateItems ? [] : items.map(item => item.value));
  return { items, active, update: makeMembershipFilterUpdater(() => store.map, id, property, active, items) };
}

export const TYPE_FILTERS = Object.freeze(
  Object.fromEntries(QUALITY_LAYERS.filter(layer => layer.types).map(layer => [layer.id, typeFilter(layer)])),
);
