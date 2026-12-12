import { contextTagsView } from "../views/context.js";
import { CONTEXT } from "./layers.js";

export function installContextHover(ctx, map, { createPopup = () => new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "280px", offset: 12, className: "edit-context-popup" }) } = {}) {
  const popup = createPopup();
  let shownId = null;

  function hideContextTags() {
    shownId = null;
    popup.remove();
  }

  map.on("mousemove", CONTEXT, (e) => {
    const feature = ctx.active && e.features && e.features[0];
    if (!feature) return hideContextTags();
    const id = feature.properties.osm_id;
    if (id !== shownId) {
      shownId = id;
      popup.setHTML(String(contextTagsView(feature.properties)));
    }
    popup.setLngLat(e.lngLat);
    if (!popup.isOpen()) popup.addTo(map);
  });
  map.on("mouseleave", CONTEXT, hideContextTags);

  Object.assign(ctx, { hideContextTags });
}
