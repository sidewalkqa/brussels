import { html } from "../shared/html.js";
import { ID_EDITOR, JOSM, OSM, formatMeasure, link, popupRow, popupTitle } from "./popup-parts.js";

const LEVEL_VALUES_SEPARATOR = "|";

export function formatLevels(p, i18n) {
  if (p.level_values == null) return "—";
  const untagged = i18n.t("popup.levels.untagged");
  const values = String(p.level_values).split(LEVEL_VALUES_SEPARATOR).map(v => v || untagged);
  const missing = String(p.level_missing ?? "");
  return missing ? i18n.t("popup.levels.missing", { values: values[0], level: missing }) : values.join(" ≠ ");
}

function islandEditLinks(p, ways, nodeId) {
  const pad = 0.0005;
  const w = Number(p.bbox_w) - pad, s = Number(p.bbox_s) - pad;
  const e = Number(p.bbox_e) + pad, n = Number(p.bbox_n) + pad;
  const hasBbox = [w, s, e, n].every(Number.isFinite);
  const selIds = ways.map(id => "w" + id).concat(nodeId > 0 ? ["n" + nodeId] : []);
  const select = selIds.length ? `&select=${selIds.join(",")}` : "";
  const josm = hasBbox
    ? `${JOSM}/load_and_zoom?left=${w.toFixed(6)}&right=${e.toFixed(6)}&top=${n.toFixed(6)}&bottom=${s.toFixed(6)}${select}`
    : null;
  const idLink = ways.length
    ? `${ID_EDITOR}&way=${ways[0]}`
    : (hasBbox ? `${ID_EDITOR}#map=19/${((s + n) / 2).toFixed(6)}/${((w + e) / 2).toFixed(6)}` : null);
  return [josm && link(josm, "JOSM"), idLink && link(idLink, "iD")].filter(Boolean);
}

export function islandPopups({ targetColor }, i18n) {
  const { t } = i18n;

  const click = [
    {
      ids: ["graph-islands"],
      format: p => {
        const isUnjoined = p.type === "unjoined";
        const isLevel = p.type === "level";
        const nodeId = parseInt(p.node_id, 10) || 0;
        const ways = String(p.way_ids || "").split(",").map(w => parseInt(w, 10)).filter(w => w > 0);
        const gap = (typeof p.gap_m === "number" && p.gap_m >= 0) ? p.gap_m : null;
        const editLinks = islandEditLinks(p, ways, nodeId);
        const wayList = ways.length
          ? html`${ways.slice(0, 5).map((id, i) => html`${i > 0 ? " " : ""}${link(`${OSM}/way/${id}`, `w${id}`)}`)}${ways.length > 5 ? ` +${ways.length - 5}` : ""}`
          : "—";
        return html`
          ${isLevel ? popupTitle(targetColor("graph-islands:level"), t("layer.island.level")) : isUnjoined ? popupTitle(targetColor("graph-islands:unjoined"), t("popup.island.unjoinedTitle")) : popupTitle(targetColor("graph-islands:isolated"), t("popup.island.isolatedTitle"))}
          ${popupRow(t("popup.label.problem"), isLevel ? t("popup.island.levelProblem") : isUnjoined ? t("popup.island.unjoinedProblem") : t("popup.island.isolatedProblem"))}
          ${isLevel
            ? html`${popupRow(t("popup.label.levels"), formatLevels(p, i18n))}
          ${nodeId > 0 && popupRow(t("popup.label.node"), link(`${OSM}/node/${nodeId}`, `n${nodeId}`))}`
            : popupRow(t("popup.label.gapToNetwork"), gap !== null ? `${formatMeasure(i18n, gap)} m` : "—")}
          ${popupRow(t("popup.label.length"), `${formatMeasure(i18n, Math.round(Number(p.length_m) || 0))} m`)}
          ${popupRow(t("popup.label.types"), p.highways || "—")}
          ${popupRow(t("popup.label.ways"), wayList)}
          ${editLinks.length > 0 && popupRow(t("popup.label.edit"), editLinks.map((l, i) => html`${i > 0 ? " · " : ""}${l}`))}
        `;
      }
    },
  ];

  return { hover: [], click };
}
