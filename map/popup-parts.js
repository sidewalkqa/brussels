import { html } from "../shared/html.js";

export const OSM = "https://www.openstreetmap.org";
export const JOSM = "http://127.0.0.1:8111";
export const ID_EDITOR = `${OSM}/edit?editor=id`;

export function popupTitle(color, text) {
  return html`<div class="popup-title">${color ? html`<span class="popup-swatch" style="--c:${color}"></span>` : ""}${text}</div>`;
}

export function popupRow(label, value, valueClass = "value") {
  return html`<div class="popup-row"><span class="label">${label}</span><span class="${valueClass}">${value}</span></div>`;
}

export function formatMeasure(i18n, value, options = { maximumFractionDigits: 1 }) {
  const number = Number(value);
  if (value === null || value === undefined || value === "" || !Number.isFinite(number)) return value;
  return i18n.number(number, options);
}

export function formatShare(i18n, value) {
  const number = Number(value ?? 0);
  if (value === "" || !Number.isFinite(number)) return `${value} %`;
  return i18n.percent(number);
}

export function link(href, text) {
  return html`<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
}

export function josmObjects(...objects) {
  return `${JOSM}/load_object?objects=${objects.filter(Boolean).join(",")}`;
}

export function nodeLinks(id) {
  return html`${link(`${OSM}/node/${id}`, `n${id}`)} · ${link(josmObjects(`n${id}`), "JOSM")} · ${link(`${ID_EDITOR}&node=${id}`, "iD")}`;
}

export function wayLinks(id) {
  return html`${link(`${OSM}/way/${id}`, `w${id}`)} · ${link(josmObjects(`w${id}`), "JOSM")} · ${link(`${ID_EDITOR}&way=${id}`, "iD")}`;
}

export function crossingWayLinks(id, partnerId) {
  return html`${link(`${OSM}/way/${id}`, `w${id}`)} · ${link(josmObjects(`w${id}`, partnerId > 0 && `w${partnerId}`), "JOSM")}`;
}

export function labelOf(labels, value) {
  return Object.prototype.hasOwnProperty.call(labels, value) ? labels[value] : null;
}
