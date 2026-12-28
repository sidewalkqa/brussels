import { html } from "../../shared/html.js";
import { i18n } from "../../shared/i18n.js";
import { roadTypesView } from "../views/road-types.js";
import { ROAD_FAMILIES } from "../whitelist.js";

export function installRoadTypesPanel({ el, roadTypes, refreshCandidates }) {
  function render() {
    el.innerHTML = html`${roadTypesView({ families: ROAD_FAMILIES, chosen: roadTypes.list() }, i18n)}`;
  }

  el.addEventListener("change", ({ target }) => {
    if (target.name !== "edit-type") return;
    roadTypes.choose(target.value, target.checked);
    render();
    el.querySelector(`input[value="${target.value}"]`)?.focus();
    refreshCandidates();
  });

  render();
}
