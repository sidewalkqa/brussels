import { html } from "../../shared/html.js";

export function contextTags(properties) {
  try {
    const tags = JSON.parse((properties && properties.tags) || "{}");
    return tags && typeof tags === "object" && !Array.isArray(tags) ? tags : {};
  } catch {
    return {};
  }
}

export function contextTagsView(properties) {
  const id = Number(properties && properties.osm_id);
  const rows = Object.entries(contextTags(properties)).sort(([a], [b]) => a.localeCompare(b));
  return html`
    <div class="popup-title">${Number.isInteger(id) && id > 0 ? `w${id}` : "—"}</div>
    ${rows.map(([k, v]) => html`<div class="popup-row"><span class="label">${k}</span><span class="value">${String(v)}</span></div>`)}
  `;
}
