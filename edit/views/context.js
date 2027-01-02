import { html } from "../../shared/html.js";

export function contextTags(properties) {
  try {
    const tags = JSON.parse((properties && properties.tags) || "{}");
    return tags && typeof tags === "object" && !Array.isArray(tags) ? tags : {};
  } catch {
    return {};
  }
}

const ROAD_TAGS = ["highway", "name", "oneway"];

function shownTags(properties) {
  const tags = contextTags(properties);
  if (!properties?.road) return Object.entries(tags).sort(([a], [b]) => a.localeCompare(b));
  const sidewalk = Object.keys(tags).filter(k => k.startsWith("sidewalk")).sort();
  return [...ROAD_TAGS.filter(k => tags[k]), ...sidewalk].map(k => [k, tags[k]]).concat(sidewalk.length > 0 ? [] : [["sidewalk", "—"]]);
}

export function contextTagsView(properties) {
  const id = Number(properties && properties.osm_id);
  const rows = shownTags(properties);
  return html`
    <div class="popup-title">${Number.isInteger(id) && id > 0 ? `w${id}` : "—"}</div>
    ${rows.map(([k, v]) => html`<div class="popup-row"><span class="label">${k}</span><span class="value">${String(v)}</span></div>`)}
  `;
}
