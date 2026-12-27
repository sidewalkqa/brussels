import { html } from "../shared/html.js";
import { formatShare, labelOf, popupRow, popupTitle } from "./popup-parts.js";

export function networkPopups({ flowColors, highwayLayers, elevatorColor, elevatorLayerIds }, i18n) {
  const { t } = i18n;
  const infraLabels = {
    pedestrian: t("popup.infra.pedestrian"),
    road: t("popup.infra.road"),
    cycleway_foot_yes: t("popup.infra.cyclewayFootYes"),
    cycleway_no_foot: t("popup.infra.cyclewayNoFoot"),
  };

  const hover = [
    {
      ids: ["flow-ped", "flow-cycleway", "flow-road"],
      format: p => html`
        ${popupTitle(flowColors[p.infra_type], t("popup.flow.title"))}
        ${popupRow(t("popup.label.infrastructure"), labelOf(infraLabels, p.infra_type) || String(p.infra_type || "—").replace(/_/g, " "))}
        ${popupRow("highway", p.highway || "—")}
        ${popupRow(t("popup.label.relativeFlow"), formatShare(i18n, p.flow_pct))}
      `
    },
    {
      ids: highwayLayers.map(l => `highway-${l.id}`).concat(["highway-crossing"], elevatorLayerIds),
      format: p => {
        const entries = Object.entries(p).filter(([k]) => !k.startsWith("@") && k !== "tippecanoe");
        const isElevator = p.highway === "elevator" || p.amenity === "elevator";
        const titleColor = isElevator ? elevatorColor : ((highwayLayers.find(l => l.id === p.highway) || {}).color || "#15803d");
        return html`
          ${popupTitle(titleColor, p.highway || (isElevator ? "elevator" : t("popup.label.infrastructure")))}
          ${entries.map(([k, v]) => popupRow(k, v))}
        `;
      }
    },
  ];

  return { hover, click: [] };
}
