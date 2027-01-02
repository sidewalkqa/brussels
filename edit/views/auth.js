import { html } from "../../shared/html.js";

export function authView(state, i18n) {
  const { t } = i18n;
  if (state.kind === "disabled") return html`<p class="edit-note">${t("edit.auth.disabled")}</p>`;
  if (state.kind === "unconfigured") return html`<p class="edit-note">${t("edit.auth.unconfigured")}</p>`;
  if (state.kind === "logged") {
    return html`
      <p>${t("edit.auth.loggedAs", { name: state.name || "?" })}</p>
      ${state.restricted && html`<p class="edit-help" data-edit-access="allowed">${t("edit.auth.betaAllowed")}</p>`}
      <button type="button" class="btn" data-edit-action="logout">${t("edit.auth.logout")}</button>
    `;
  }
  if (state.kind === "forbidden") {
    return html`
      <p>${t("edit.auth.loggedAs", { name: state.name || "?" })}</p>
      <p class="edit-note" data-edit-access="forbidden">${t("edit.auth.notAllowed", { uid: String(state.uid ?? "?") })}</p>
      <button type="button" class="btn" data-edit-action="logout">${t("edit.auth.logout")}</button>
    `;
  }
  if (state.kind === "leaving") return html`<p class="edit-note">${t("edit.auth.leaving")}</p>`;
  if (state.kind === "waiting") {
    return html`
      <p class="edit-note">${t("edit.auth.waiting")}</p>
      <button type="button" class="btn" data-edit-action="login">${t("edit.auth.retry")}</button>
    `;
  }
  return html`
    ${state.message && html`<p class="edit-note">${state.message}</p>`}
    ${state.restricted && html`<p class="edit-help" data-edit-access="restricted">${t("edit.auth.betaRestricted")}</p>`}
    ${state.revokeFailed && html`<p class="edit-note" data-edit-revoke="failed">${t("edit.auth.revokeFailed")} <a href="${state.appsUrl}" target="_blank" rel="noopener">${t("edit.auth.authorizedApps")}</a></p>`}
    <button type="button" class="btn" data-edit-action="login"${state.kind === "pending" ? html` disabled` : ""}>
      ${state.kind === "pending" ? t("edit.auth.pending") : t("edit.auth.login")}
    </button>
    ${state.kind === "pending" && html`<p class="edit-help" data-edit-auth="pending-help">${t("edit.auth.pendingHelp", { minutes: state.minutes })}</p>`}
  `;
}
