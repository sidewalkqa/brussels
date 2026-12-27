import { html } from "../shared/html.js";
import { ID_EDITOR, OSM, crossingWayLinks, formatMeasure, josmObjects, labelOf, link, nodeLinks, popupRow, popupTitle } from "./popup-parts.js";

export function formatWrongTagCrossing(p, i18n, color) {
  const { t } = i18n;
  const nid = parseInt(p.osm_id, 10) || 0;
  const wid = parseInt(p.way_osm_id, 10) || 0;
  const val = p.footway_value || "sidewalk";
  const objs = [nid > 0 && `n${nid}`, wid > 0 && `w${wid}`].filter(Boolean);
  return html`
    ${popupTitle(color, t("popup.missingCrossing.wrongTagTitle", { value: val }))}
    ${popupRow(t("popup.label.street"), p.name || "—")}
    ${popupRow(t("popup.label.problem"), t("popup.missingCrossing.wrongTagProblem", { value: val }))}
    ${nid > 0 && popupRow(t("popup.label.node"), link(`${OSM}/node/${nid}`, `n${nid}`))}
    ${wid > 0 && popupRow(t("popup.label.way"), html`${link(`${OSM}/way/${wid}`, `w${wid}`)} · ${link(`${ID_EDITOR}&way=${wid}`, "iD")}`)}
    ${objs.length > 0 && popupRow(t("popup.label.edit"), link(josmObjects(...objs), "JOSM"))}
  `;
}

export function crossingPopups({ targetColor }, i18n) {
  const { t } = i18n;
  const reasonLabels = {
    value_mismatch: t("popup.tactile.reason.valueMismatch"),
    incorrect_not_mixed: t("popup.tactile.reason.incorrectNotMixed"),
  };
  const absent = t("popup.value.absent");

  const click = [
    {
      ids: ["missing-crossings"],
      format: p => {
        if (p.type === "wrong_tag") return formatWrongTagCrossing(p, i18n, targetColor("missing-crossings:wrong_tag"));
        const isMissingWay = p.type === "missing_way";
        const nearM = (typeof p.nearest_tag_m === "number" && p.nearest_tag_m >= 0) ? p.nearest_tag_m : null;
        const radius = p.detect_radius || 3;
        const nid = parseInt(p.osm_id, 10) || 0;
        return html`
          ${isMissingWay ? popupTitle(targetColor("missing-crossings:missing_way"), t("popup.missingCrossing.missingWayTitle")) : popupTitle(targetColor("missing-crossings:missing_tag"), t("layer.missingCrossing.missingTag"))}
          ${popupRow(t("popup.label.street"), p.name || "—")}
          ${popupRow(t("popup.label.problem"), isMissingWay ? t("popup.missingCrossing.missingWayProblem") : t("popup.missingCrossing.missingTagProblem"))}
          ${nearM !== null && !isMissingWay && popupRow(t("popup.label.nearestCrossing"),
            html`${formatMeasure(i18n, nearM)} m <span class="popup-note">${t("popup.note.radius", { radius: formatMeasure(i18n, radius) })}</span>`)}
          ${nid > 0 && popupRow(t("popup.label.node"), nodeLinks(nid))}
        `;
      }
    },
    {
      ids: ["tactile-paving-issues"],
      format: p => {
        const nid = parseInt(p.osm_id, 10) || 0;
        const wid = parseInt(p.way_osm_id, 10) || 0;
        const pwid = parseInt(p.partner_way_osm_id, 10) || 0;
        const sidesChecked = parseInt(p.sides_checked, 10) || 2;
        return html`
          ${popupTitle(targetColor("tactile-paving-issues"), t("layer.tactilePaving"))}
          ${popupRow(t("popup.label.crossing"), `tactile_paving=${p.crossing_tp || "?"}`)}
          ${popupRow(t("popup.label.kerbSide", { side: 1 }), p.kerb1_tp || absent)}
          ${sidesChecked === 2
            ? popupRow(t("popup.label.kerbSide", { side: 2 }), p.kerb2_tp || absent)
            : popupRow(t("popup.label.kerbSide", { side: 2 }), t("popup.note.notChecked"), "value popup-note")}
          ${popupRow(t("popup.label.problem"), labelOf(reasonLabels, p.reason) || p.reason || "?")}
          ${nid > 0 && popupRow(t("popup.label.crossingNode"), nodeLinks(nid))}
          ${wid > 0 && popupRow(t("popup.label.crossingWay"), crossingWayLinks(wid, pwid))}
          ${pwid > 0 && popupRow(t("popup.label.adjacentWay"),
            html`${link(`${OSM}/way/${pwid}`, `w${pwid}`)} <span class="popup-note">${t("popup.note.sameCrossing")}</span>`)}
        `;
      }
    },
    {
      ids: ["kerb-issues"],
      format: p => {
        const isMissing = p.type === "kerb_missing";
        const cid = parseInt(p.crossing_osm_id, 10) || 0;
        const wid = parseInt(p.way_osm_id, 10) || 0;
        const kid = parseInt(p.kerb_osm_id, 10) || 0;
        const pwid = parseInt(p.partner_way_osm_id, 10) || 0;
        return html`
          ${isMissing ? popupTitle(targetColor("kerb-issues:kerb_missing"), t("layer.kerb.missing")) : popupTitle(targetColor("kerb-issues:kerb_untagged"), t("layer.kerb.untagged"))}
          ${popupRow(t("popup.label.problem"), isMissing ? t("popup.kerb.missingProblem") : t("popup.kerb.untaggedProblem"))}
          ${cid > 0 && popupRow(t("popup.label.crossing"), nodeLinks(cid))}
          ${!isMissing && kid > 0 && popupRow(t("popup.label.kerb"), nodeLinks(kid))}
          ${wid > 0 && popupRow(t("popup.label.crossingWay"), crossingWayLinks(wid, pwid))}
          ${pwid > 0 && popupRow(t("popup.label.adjacentWay"),
            html`${link(`${OSM}/way/${pwid}`, `w${pwid}`)} <span class="popup-note">${t("popup.note.sameCrossing")}</span>`)}
        `;
      }
    },
  ];

  return { hover: [], click };
}
