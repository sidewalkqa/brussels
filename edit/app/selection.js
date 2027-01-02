import { html } from "../../shared/html.js";
import { i18n } from "../../shared/i18n.js";
import { errorMessage } from "../errors.js";
import { bboxOf, lineLengthM } from "../geo.js";
import { choiceFromIntent } from "../intent.js";
import { editLock } from "../lock.js";
import { lookTimeMs } from "../look.js";
import { queueRoom } from "../osm.js";
import { createSteadyView } from "../steady-view.js";
import { detailView } from "../views/detail.js";
import { isEditableCandidate } from "../whitelist.js";
import { installChoice } from "./choice.js";
import { installDetailActions } from "./detail-actions.js";
import { createWayReader, wayWithCoords } from "./way-reader.js";

const lockSignature = d => [d.visible, d.fitting, d.seenWhole, d.review && d.review.percent, d.review && d.review.done].join("|");

export function installSelection(ctx) {
  const { env, queue, reviews, state } = ctx;
  const detailEl = ctx.el.detail;
  const panel = createSteadyView(detailEl);
  const reader = createWayReader(ctx);
  let selectionRun = 0;

  function roomFor(detail) {
    return queueRoom(queue.list(), { wayId: detail.way.id, bbox: detail.bbox }, env);
  }

  function renderDetail() {
    const d = state.detail;
    if (d.kind === "way" && d.editable) state.detail = { ...d, ...ctx.qualityNow(), room: roomFor(d), sending: ctx.isSending(d.way.id) };
    panel.render(html`${detailView(state.detail, i18n, env.webUrl, env)}`);
    ctx.showSideLines();
    ctx.redrawSelection();
  }

  function deselect() {
    selectionRun += 1;
    reader.dropWaiting();
    ctx.clearPendingKeys();
    state.detail = { kind: "none" };
    ctx.showSelection(null);
    renderDetail();
    ctx.renderNav();
  }

  function updateVisibility(settled = false) {
    const d = state.detail;
    if (d.kind !== "way" || !d.editable) return;
    if (d.fitting && !settled && ctx.map.isMoving()) return;
    const visible = ctx.wholeWayVisible(d.coords) || Boolean(d.userFit && d.fitting && settled);
    const before = lockSignature(d);
    state.detail = { ...d, visible, fitting: false, userFit: false };
    ctx.noteReview();
    if (lockSignature(state.detail) === before) return;
    renderDetail();
    if (!editLock(state.detail)) ctx.replayPendingKeys();
    else ctx.clearPendingKeys();
  }

  function markHandled(id) {
    ctx.handled.add(id);
    ctx.forgetCandidates(id);
  }

  function reframeSelected() {
    ctx.setDockOpen(true);
    ctx.applyView(ctx.frameWay(state.detail));
    renderDetail();
    ctx.renderNav();
  }

  function showLoading(id) {
    ctx.clearPendingKeys();
    const known = ctx.liveFeatures.get(id);
    ctx.showSelection(known && known.geometry.type === "LineString" ? known.geometry.coordinates : null);
    ctx.setDockOpen(true);
    ctx.markVisited(id);
    state.detail = { kind: "loading", wayId: id };
    renderDetail();
  }

  function wayDetail({ way, coords }, readAt) {
    const lengthM = lineLengthM(coords);
    const queued = queue.get(way.id);
    return {
      kind: "way",
      way,
      readAt,
      editable: isEditableCandidate(way.tags),
      bbox: bboxOf(coords),
      coords,
      lengthM,
      queued,
      choice: choiceFromIntent(queued),
      lookLeftMs: queued ? 0 : lookTimeMs(lengthM, env),
      ...ctx.qualityNow(),
      seenWhole: reviews.seenWhole(way.id, way.version),
      review: ctx.reviewState(reviews.seenDetail(way.id, way.version)),
    };
  }

  function showWay({ elements, at }, id) {
    const found = wayWithCoords(elements, id);
    ctx.showSelection(found.coords);
    ctx.startReview(found.coords);
    const detail = wayDetail(found, at);
    if (!detail.editable) markHandled(id);
    const view = ctx.frameWay(detail);
    state.detail = { ...detail, fitting: view === "moving", visible: view === "visible" };
    ctx.noteReview();
    ctx.loadContext();
  }

  function showReadingError(err, id) {
    if (err && (err.cause === 404 || err.cause === 410)) {
      state.detail = { kind: "gone", wayId: id };
      ctx.showSelection(null);
      markHandled(id);
    } else {
      state.detail = { kind: "error", wayId: id, message: errorMessage(err, i18n.t) };
    }
  }

  function isShown(id) {
    const d = state.detail;
    return d.kind === "way" && d.way.id === id && reader.isFresh(d.readAt);
  }

  async function selectWay(id, { fresh = false } = {}) {
    if (!fresh && state.detail.kind === "loading" && state.detail.wayId === id) return;
    if (!fresh && isShown(id)) return reframeSelected();
    const run = ++selectionRun;
    if (fresh) reader.clear();
    reader.dropWaiting(id);
    ctx.dropWaitingContext();
    showLoading(id);
    try {
      const reading = await reader.read(id);
      if (run !== selectionRun) return;
      showWay(reading, id);
    } catch (err) {
      reader.forget(id);
      if (run !== selectionRun) return;
      showReadingError(err, id);
    }
    renderDetail();
    ctx.renderNav();
    (detailEl.querySelector(".edit-form") || detailEl).scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (state.detail.kind === "way" && !state.detail.fitting) ctx.loadAroundSelection();
  }

  installChoice(ctx);
  installDetailActions(ctx);
  Object.assign(ctx, { renderDetail, deselect, updateVisibility, selectWay, forgetReadings: reader.clear });
}
