import { html } from "../../shared/html.js";
import { i18n } from "../../shared/i18n.js";
import { roadTypesView } from "../views/road-types.js";
import { EDITABLE_HIGHWAYS } from "../whitelist.js";

export function installRoadTypesPanel({ el, roadTypes, refreshCandidates }) {
  function render() {
    el.innerHTML = html`${roadTypesView({ highways: EDITABLE_HIGHWAYS, chosen: roadTypes.list() }, i18n)}`;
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
