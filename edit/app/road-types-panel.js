import { html } from "../../shared/html.js";
import { i18n } from "../../shared/i18n.js";
import { roadTypesView } from "../views/road-types.js";
import { EDITABLE_HIGHWAYS } from "../whitelist.js";

export function installRoadTypesPanel({ el, roadTypes, separateOnly = null, refreshCandidates }) {
  function render() {
    const view = { highways: EDITABLE_HIGHWAYS, chosen: roadTypes.list(), separateOnly: separateOnly && separateOnly.isOn() };
    el.innerHTML = html`${roadTypesView(view, i18n)}`;
  }

  function redraw() {
    const focused = el.contains(document.activeElement) ? document.activeElement.value : null;
    render();
    if (focused) el.querySelector(`input[value="${focused}"]`)?.focus();
    refreshCandidates();
  }

  el.addEventListener("change", ({ target }) => {
    if (target.name === "edit-separate-only") return separateOnly.set(target.checked);
    if (target.name !== "edit-type") return;
    roadTypes.choose(target.value, target.checked);
    redraw();
  });

  separateOnly?.onChange(redraw);
  render();
}
