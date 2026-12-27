import { html } from "../../shared/html.js";

export function navView(state, i18n) {
  const { t } = i18n;
  return html`
    <div class="edit-nav">
      ${state.candidates > 0 && !state.selected && html`<button type="button" class="edit-link" data-edit-action="next">${t("edit.nav.next")} <kbd>→</kbd></button>`}
      ${state.skipped > 0 && html`<span class="edit-help">${t("edit.nav.skipped", { count: state.skipped })}
        <button type="button" class="edit-link" data-edit-action="reset-skipped">${t("edit.nav.resetSkipped")}</button></span>`}
      ${state.hint && html`<p class="edit-help">${state.hint}</p>`}
    </div>
  `;
}
