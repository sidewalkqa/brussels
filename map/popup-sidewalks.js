import { html } from "../shared/html.js";
import { formatMeasure, labelOf, popupRow, popupTitle, wayLinks } from "./popup-parts.js";

export function sidewalkPopups({ sidewalkStatuses, targetColor, editHere }, i18n) {
  const { t } = i18n;
  const sidewalkLabels = {
    separate: "sidewalk:both=separate",
    yes: t("popup.sidewalk.yes"),
    documented: t("popup.sidewalk.documented"),
    partial: t("popup.sidewalk.partial"),
    unknown: t("popup.sidewalk.unknown"),
  };
  const statusColor = status => (sidewalkStatuses.find(s => s.value === status) || {}).color;
  const editableWay = (p, id) => editHere(p)
    ? html`${wayLinks(id)} · <button type="button" class="popup-edit" data-bpn-edit-way="${id}">${t("popup.editHere")}</button>`
    : wayLinks(id);

  const hover = [
    {
      ids: ["sidewalk-gaps"],
      format: p => html`
        ${popupTitle(targetColor("sidewalk-gaps"), t("layer.sidewalkGaps"))}
        ${popupRow(t("popup.label.street"), p.name || "—")}
      `
    },
    {
      ids: ["footway-crossing-candidates"],
      format: p => html`
        ${popupTitle(targetColor("footway-crossing-candidates"), t("layer.crossingCandidates"))}
        ${popupRow(t("popup.label.crossedStreet"), p.name || "—")}
        ${popupRow(t("popup.label.length"), `${formatMeasure(i18n, p.length_m)} m`)}
      `
    },
    {
      ids: ["sidewalk-roads"],
      format: p => html`
        ${popupTitle(statusColor(p.sw), t("layer.sidewalkTags"))}
        ${popupRow(t("popup.label.street"), p.name || "—")}
        ${popupRow(t("popup.label.status"), labelOf(sidewalkLabels, p.sw) || p.sw || "?")}
      `
    },
  ];

  const click = [
    {
      ids: ["sidewalk-roads"],
      format: p => {
        const wid = parseInt(p.osm_id, 10) || 0;
        const length = Number(p.length_m);
        return html`
          ${popupTitle(statusColor(p.sw), t("layer.sidewalkTags"))}
          ${popupRow(t("popup.label.street"), p.name || "—")}
          ${popupRow(t("popup.label.status"), labelOf(sidewalkLabels, p.sw) || p.sw || "?")}
          ${popupRow("highway", p.highway || "—")}
          ${Number.isFinite(length) && length > 0 && popupRow(t("popup.label.length"), `${formatMeasure(i18n, Math.round(length))} m`)}
          ${wid > 0 && popupRow(t("popup.label.way"), editableWay(p, wid))}
        `;
      }
    },
    {
      ids: ["footway-crossing-candidates"],
      format: p => {
        const wid = parseInt(p.osm_id, 10) || 0;
        return html`
          ${popupTitle(targetColor("footway-crossing-candidates"), t("layer.crossingCandidates"))}
          ${popupRow(t("popup.label.crossedStreet"), p.name || "—")}
          ${popupRow(t("popup.label.length"), `${formatMeasure(i18n, p.length_m)} m`)}
          ${popupRow(t("popup.label.problem"), t("popup.crossingCandidate.problem"))}
          ${wid > 0 && popupRow(t("popup.label.way"), editableWay(p, wid))}
        `;
      }
    },
  ];

  return { hover, click };
}
