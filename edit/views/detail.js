function osmLink(webUrl, type, id) {
  return html`<a href="${`${webUrl}/${type}/${id}`}" target="_blank" rel="noopener">${type === "way" ? "w" : "n"}${id}</a>`;
}

const SIDE_VALUES = ["separate", "yes", "no"];

function valueLabel(value, t) {
  if (value === "separate") return t("edit.value.separate");
  if (value === "yes") return t("edit.value.yes");
  return t("edit.value.no");
}

function chips(side, selected, i18n, locked = false) {
  const { t } = i18n;
  return html`
    <div class="edit-chips" role="group">
      ${SIDE_VALUES.map(v => html`<button type="button" class="edit-chip${v === selected ? " active" : ""}" data-edit-action="choose" data-side="${side}" data-value="${v}" aria-pressed="${v === selected ? "true" : "false"}" title="${valueLabel(v, t)}"${locked ? html` disabled` : ""}><u>${v[0]}</u>${v.slice(1)}</button>`)}
    </div>
  `;
}

export function editLock(state) {
  if (state.sending) return "sending";
  if (state.fitting) return "moving";
  if (state.basemapOk === false) return "basemap";
  if (state.seenWhole === false) return "hidden";
  if (state.review && !state.review.done) return "detail";
  if (state.context && !state.context.done) return "context";
  if (state.paceLeftMs > 0 && !state.queued) return "pace";
  if (state.lookLeftMs > 0 && !state.queued && state.lookMode === "block") return "look";
  if (state.room && !state.room.fits && !state.queued) return "full";
  return null;
}

function lockView(lock, state, i18n) {
  const { t } = i18n;
  if (lock === "sending") return html`<p class="edit-warn" role="status">${t("edit.form.sending")}</p>`;
  if (lock === "moving") return html`<p class="edit-help" role="status">${t("edit.form.fitting")}</p>`;
  if (lock === "basemap") {
    return html`<div class="edit-lock" role="status">
      <p class="edit-warn">${t("edit.form.needOrtho")}</p>
      <button type="button" class="btn" data-edit-action="basemap">${t("edit.form.showOrtho")}</button>
    </div>`;
  }
  if (lock === "context") {
    const context = state.context;
    if (context.error) {
      return html`<div class="edit-lock" role="status">
      <p class="edit-warn">${t("edit.context.error", { message: context.error })}</p>
      <button type="button" class="btn" data-edit-action="context-retry">${t("edit.context.retry")}</button>
    </div>`;
    }
    if (context.paused) return html`<div class="edit-lock" role="status"><p class="edit-warn">${context.paused}</p></div>`;
    return html`<p class="edit-help" role="status">${t("edit.context.loading", { loaded: context.loaded, total: context.total })}</p>`;
  }
  if (lock === "pace") {
    return html`<div class="edit-lock" role="status">
      <p class="edit-warn">${t("edit.form.paceCooldown", { count: Math.ceil(state.paceLeftMs / 1000) })}</p>
    </div>`;
  }
  if (lock === "look") {
    return html`<p class="edit-help edit-look" role="status">${t("edit.form.lookTime", { count: Math.ceil(state.lookLeftMs / 1000) })}</p>`;
  }
  if (lock === "full") {
    return html`<div class="edit-lock" role="status">
      <p class="edit-warn">${t("edit.form.queueFull", { count: state.room.after, max: state.room.max })}</p>
      <button type="button" class="btn" data-edit-action="plan">${t("edit.upload.prepare")}</button>
    </div>`;
  }
  return "";
}

function gateView(lock, state, i18n) {
  const { t } = i18n;
  const review = state.review;
  const zoom = review ? i18n.number(review.zoom, { maximumFractionDigits: 1 }) : "";
  if (lock === "hidden") {
    return html`<div class="edit-gate edit-lock" role="status">
      <p class="edit-warn">${t("edit.form.notVisible")}</p>
      ${review && html`<progress class="edit-progress" max="100" value="0"></progress>`}
      <button type="button" class="btn" data-edit-action="fit">${t("edit.form.showWhole")}</button>
    </div>`;
  }
  if (lock === "detail") {
    return html`<div class="edit-gate edit-lock" role="status">
      <p class="edit-warn">${t("edit.form.reviewDetail", { zoom, percent: review.percent })}</p>
      <progress class="edit-progress" max="100" value="${review.percent}"></progress>
      <button type="button" class="btn" data-edit-action="review-next">${t("edit.form.reviewNext")}</button>
    </div>`;
  }
  if (lock === "moving" || state.seenWhole === false || (review && !review.done)) return "";
  return html`<div class="edit-gate" role="status">
    <p class="edit-ok">${review ? t("edit.form.reviewDone", { zoom }) : t("edit.form.wholeSeen")}</p>
    ${review && html`<progress class="edit-progress" max="100" value="100"></progress>`}
    <div class="btn edit-gate-done" aria-hidden="true">${t("edit.form.reviewFinished")}</div>
  </div>`;
}

export function tagSummary(set) {
  return Object.entries(set).map(([k, v]) => `${k}=${v}`).join(" · ");
}

export function editFormView(state, i18n, settings = {}) {
  const { t } = i18n;
  const choice = state.choice || { mode: "both", both: "", left: "", right: "" };
  const sides = choice.mode === "sides";
  const complete = sides ? Boolean(choice.left && choice.right) : Boolean(choice.both);
  const lock = editLock(state);
  const locked = Boolean(lock);
  return html`
    <div class="edit-form${locked ? " locked" : ""}">
      ${lockView(lock, state, i18n)}
      ${gateView(lock, state, i18n)}
      ${state.context && state.context.done && !lock && html`<p class="edit-help edit-context">${t("edit.context.shown")}</p>`}
      ${sides
        ? html`
          <p class="edit-help">${t("edit.form.direction")}</p>
          <div class="edit-side edit-side-left"><span class="edit-swatch"></span>${t("edit.form.left")}</div>
          ${chips("left", choice.left, i18n, locked)}
          <div class="edit-side edit-side-right"><span class="edit-swatch"></span>${t("edit.form.right")}</div>
          ${chips("right", choice.right, i18n, locked)}
          <button type="button" class="edit-link" data-edit-action="mode" data-mode="both">${t("edit.form.sameSides")} <kbd>b</kbd></button>`
        : html`
          <div class="edit-side">${t("edit.form.both")}</div>
          ${chips("both", choice.both, i18n, locked)}
          <button type="button" class="edit-link" data-edit-action="mode" data-mode="sides">${t("edit.form.differentSides")} <kbd>d</kbd></button>`}
      ${state.lookLeftMs > 0 && !state.queued && state.lookMode !== "block" && state.lookHasty && !lock && html`<p class="edit-help edit-look" role="status">${t("edit.form.lookTime", { count: Math.ceil(state.lookLeftMs / 1000) })}</p>`}
      ${state.tooFast && !lock && html`<p class="edit-warn" role="alert">${t("edit.form.tooFast")}</p>`}
      ${!settings.autoQueue && html`
        <button type="button" class="btn" data-edit-action="queue"${complete && !locked ? "" : html` disabled`}>${state.queued ? t("edit.form.update") : t("edit.form.add")}</button>`}
      ${state.queued && html`
        <p class="edit-ok edit-queued">${t("edit.form.queued", { tags: tagSummary(state.queued.set) })}
          ${!state.sending && html`<button type="button" class="edit-link" data-edit-action="unqueue">${t("edit.form.unqueue")}</button>`}</p>`}
      <div class="edit-step">
        <button type="button" class="edit-link" data-edit-action="skip">${t("edit.form.skip")} <kbd>p</kbd></button>
        <button type="button" class="edit-link" data-edit-action="next">${t("edit.form.next")} <kbd>→</kbd></button>
      </div>
      <details class="edit-shortcuts"><summary>${t("edit.form.shortcutsTitle")}</summary><p class="edit-help">${t("edit.form.shortcuts")}</p></details>
    </div>
  `;
}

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

export function detailView(state, i18n, webUrl, settings = {}) {
  const { t } = i18n;
  if (!state || state.kind === "none") return html``;
  if (state.kind === "loading") return html`<p>${t("edit.detail.loading")}</p>`;
  if (state.kind === "gone") return html`<p class="edit-note">${t("edit.detail.gone", { way: `w${state.wayId}` })}</p>`;
  if (state.kind === "error") {
    return html`<p class="edit-note">${t("edit.detail.error", { message: state.message || "" })}</p>
      <button type="button" class="btn" data-edit-action="retry-way">${t("edit.detail.retry")}</button>`;
  }
  const way = state.way;
  const tags = Object.entries(way.tags || {}).sort(([a], [b]) => a.localeCompare(b));
  return html`
    <div class="edit-way">
      <div class="edit-row"><span class="label">${t("popup.label.way")}</span><span class="value">${osmLink(webUrl, "way", way.id)}</span></div>
      <div class="edit-row"><span class="label">${t("edit.detail.version")}</span><span class="value">${way.version}</span></div>
      <div class="edit-row"><span class="label">${t("edit.detail.lastEdit")}</span><span class="value">${way.user || "?"} · ${way.timestamp ? i18n.date(way.timestamp, { dateStyle: "short", timeStyle: "short" }) : "?"}</span></div>
      <p class="${state.editable ? "edit-ok" : "edit-note"}">${state.editable ? t("edit.detail.editable") : t("edit.detail.alreadyFixed")}</p>
      ${state.editable && editFormView(state, i18n, settings)}
      <table class="edit-tags">
        <tbody>${tags.map(([k, v]) => html`<tr><th scope="row">${k}</th><td>${v}</td></tr>`)}</tbody>
      </table>
    </div>
  `;
}
