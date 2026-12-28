import { html } from "../../shared/html.js";
import { tooLongMessage } from "../changeset.js";
import { tagSummary } from "../intent.js";

function dropReason(drop, t) {
  const reason = drop.reason;
  if (reason === "invalid") return t("edit.plan.invalid");
  if (reason === "deleted") return t("edit.plan.deleted");
  if (reason === "node_moved") return t("edit.plan.nodeMoved", { distance: Math.round(drop.shiftM) });
  if (reason === "node_unverified") return t("edit.plan.nodeUnverified");
  if (reason === "already_fixed") return t("edit.plan.alreadyFixed");
  if (reason === "geometry_changed") return t("edit.plan.geometryChanged");
  return t("edit.plan.modifiedMeanwhile");
}

function wayLabel(intent) {
  return intent.name ? `${intent.name} (w${intent.wayId})` : `w${intent.wayId}`;
}

function planView(plan, comments, i18n) {
  const { t } = i18n;
  if (!plan) return "";
  return html`
    <div class="edit-plan">
      ${plan.dropped.map(d => html`<p class="edit-note">${wayLabel(d.intent)} : ${dropReason(d, t)}</p>`)}
      ${plan.tooMany
        ? html`<p class="edit-note">${t("edit.plan.tooMany", { count: plan.groups.length, max: plan.max })}</p>`
        : plan.groups.length > 0 && html`<p>${t("edit.plan.changesets", { count: plan.groups.length, ways: plan.ready.length })}</p>
          <ol class="edit-comments">
            ${(comments || []).map((text, i) => html`<li><span class="edit-help">${t("edit.plan.comment", { n: i + 1 })}</span><br><span data-comment-group="${i}">${text}</span></li>`)}
          </ol>`}
    </div>
  `;
}

function resultView(result, i18n, webUrl) {
  const { t } = i18n;
  if (!result) return "";
  const ids = result.done.flatMap(d => d.changesetIds);
  const conflicts = result.conflictWayIds || [];
  return html`
    <div class="edit-result">
      ${ids.length > 0 && html`<p class="edit-ok">${t("edit.result.sent", { count: ids.length })}
        ${ids.map((id, i) => html`${i > 0 ? " · " : " "}<a href="${`${webUrl}/changeset/${id}`}" target="_blank" rel="noopener">${id}</a>`)}</p>`}
      ${result.retried > 0 && html`<p class="edit-help">${t("edit.result.retried", { count: result.retried })}</p>`}
      ${(result.dropped || []).map(d => html`<p class="edit-note">${wayLabel(d.intent)} : ${dropReason(d, t)}</p>`)}
      ${conflicts.length > 0 && html`<p class="edit-note">${t("edit.result.conflict", { count: conflicts.length, way: conflicts.map(id => `w${id}`).join(", ") })}</p>`}
      ${result.failed && !conflicts.length && html`<p class="edit-note">${t("edit.result.failed", { message: result.failed.message })}</p>`}
      ${result.closed && result.closed.length > 0 && html`<p class="edit-help">${t("edit.result.closedEmpty", { count: result.closed.length })}</p>`}
      ${result.error && html`<p class="edit-note">${result.error}</p>`}
    </div>
  `;
}

function fieldError(key, issues, t) {
  const issue = (issues || []).find(i => i.key === key);
  return html`<p class="edit-note" data-field-error="${key}" aria-live="polite">${issue ? tooLongMessage(issue, t) : ""}</p>`;
}

function uploadFormView(state, i18n, settings) {
  const { t } = i18n;
  const f = state.form;
  const invalid = (state.tooLong || []).length > 0;
  const blocked = !state.loggedIn || state.notAllowed || state.busy || invalid;
  return html`
    <fieldset class="edit-upload"${state.uploading ? html` disabled` : ""}>
      <label class="edit-field">${t("edit.upload.remark")}
        <input type="text" name="cs-remark" maxlength="120" value="${f.remark}" placeholder="${t("edit.upload.remarkPlaceholder")}">
      </label>
      <p class="edit-help">${t("edit.upload.commentHelp")}</p>
      <fieldset class="edit-field">
        <legend>${t("edit.upload.source")}</legend>
        ${settings.sourcePresets.map(v => html`<label class="edit-check"><input type="checkbox" name="cs-source" value="${v}"${f.sources.includes(v) ? html` checked` : ""}> ${v}</label>`)}
        <input type="text" name="cs-source-other" maxlength="${settings.maxTagLength || 255}" value="${f.sourceOther}" placeholder="${t("edit.upload.sourceOther")}">
        ${fieldError("source", state.tooLong, t)}
      </fieldset>
      <label class="edit-check"><input type="checkbox" name="cs-hashtags-on"${f.useHashtags ? html` checked` : ""}> ${t("edit.upload.hashtagsToggle")}</label>
      <label class="edit-field${f.useHashtags ? "" : " is-disabled"}" data-hashtags-field>${t("edit.upload.hashtags")}
        <input type="text" name="cs-hashtags" maxlength="${settings.maxTagLength || 255}" value="${f.hashtags}" placeholder="${t("edit.upload.hashtagsPlaceholder")}"${f.useHashtags ? "" : html` disabled`}>
      </label>
      ${fieldError("hashtags", state.tooLong, t)}
      <label class="edit-check"><input type="checkbox" name="cs-review"${f.review ? html` checked` : ""}> ${t("edit.upload.review")}</label>
      <div class="edit-actions">
        <button type="button" class="btn" data-edit-action="plan"${state.busy ? html` disabled` : ""}>${t("edit.upload.prepare")}</button>
        ${state.plan && !state.plan.tooMany && state.plan.groups.length > 0 && html`
          <button type="button" class="btn btn-primary edit-send" data-edit-action="send"${blocked ? html` disabled` : ""}>${t("edit.upload.send", { count: state.plan.groups.length })}</button>`}
      </div>
      ${!state.loggedIn && html`<p class="edit-warn" role="status" data-edit-send-blocked="login">${t("edit.upload.sendBlockedLogin")} <button type="button" class="edit-link" data-edit-action="goto-login">${t("edit.upload.gotoLogin")}</button></p>`}
      ${state.loggedIn && state.notAllowed && html`<p class="edit-warn" role="status" data-edit-access="send-blocked">${t("edit.upload.notAllowed")}</p>`}
    </fieldset>
  `;
}

function zonesView(state, i18n) {
  const { t } = i18n;
  if (!state.zones?.length) return "";
  const full = state.zones.length >= state.maxZones;
  return html`<p class="${full ? "edit-warn" : "edit-help"}" data-queue-zones>${t("edit.queue.zones", { count: state.zones.length, max: state.maxZones })}${full ? html` ${t("edit.queue.full")}` : ""}</p>`;
}

function itemsView(items, isSending, t) {
  return html`
    <ul class="edit-queue">
      ${items.map(i => html`<li>
        <span><button type="button" class="edit-open" data-edit-action="open-queued" data-way-id="${i.wayId}" title="${t("edit.queue.open")}">${wayLabel(i)}</button><br><span class="edit-help">${tagSummary(i.set)}</span></span>
        ${isSending(i.wayId)
          ? html`<span class="edit-help" data-edit-sending="${i.wayId}">${t("edit.queue.sending")}</span>`
          : html`<button type="button" class="edit-link" data-edit-action="dequeue" data-way-id="${i.wayId}">${t("edit.queue.remove")}</button>`}
      </li>`)}
    </ul>
  `;
}

function zoneActionsView(zone, { isSending, droppingZone }, t) {
  const [{ wayId }] = zone;
  if (zone.some(i => isSending(i.wayId))) return "";
  if (droppingZone !== wayId) return html`<button type="button" class="edit-link" data-edit-action="ask-drop-zone" data-way-id="${wayId}">${t("edit.queue.dropZone")}</button>`;
  return html`<span class="edit-zone-confirm">
    <button type="button" class="edit-link" data-edit-action="drop-zone" data-way-id="${wayId}">${t("edit.queue.dropZoneConfirm", { count: zone.length })}</button>
    <button type="button" class="edit-link" data-edit-action="keep-zone">${t("edit.queue.keepZone")}</button>
  </span>`;
}

function queuedItemsView(state, t) {
  const { items, zones = [], isSending } = state;
  if (zones.length < 2) return itemsView(items, isSending, t);
  const placed = new Set(zones.flat());
  const others = items.filter(i => !placed.has(i));
  return html`
    ${zones.map((zone, i) => html`
      <section class="edit-zone" data-queue-zone="${i + 1}">
        <div class="edit-zone-bar"><h4>${t("edit.queue.zone", { n: i + 1, size: zone.length })}</h4>${zoneActionsView(zone, state, t)}</div>
        ${itemsView(zone, isSending, t)}
      </section>`)}
    ${others.length > 0 && itemsView(others, isSending, t)}
  `;
}

export function queueView(state, i18n, webUrl, settings) {
  const { t } = i18n;
  const { isSending = () => false } = state;
  const items = state.items;
  return html`
    <h3>${t("edit.queue.title", { count: items.length })}</h3>
    ${zonesView(state, i18n)}
    ${items.length === 0 && html`<p class="edit-help">${t("edit.queue.empty")}</p>`}
    ${state.notSaved && html`<p class="edit-warn" data-edit-queue="unsaved">${t("edit.queue.notSaved")}</p>`}
    ${items.length > 0 && html`
      ${queuedItemsView({ ...state, isSending }, t)}
      ${items.some(i => !isSending(i.wayId)) && html`<button type="button" class="edit-link" data-edit-action="undo">${t("edit.queue.undo")}</button>`}
      ${uploadFormView(state, i18n, settings)}
    `}
    ${state.busy && html`<p class="edit-help">${t("edit.upload.busy")}</p>`}
    ${planView(state.plan, state.comments, i18n)}
    ${resultView(state.result, i18n, webUrl)}
  `;
}
