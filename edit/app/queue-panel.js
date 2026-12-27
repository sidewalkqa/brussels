import { html } from "../../shared/html.js";
import { i18n } from "../../shared/i18n.js";
import { MAX_TAG_LENGTH } from "../changeset.js";
import { choiceFromIntent } from "../intent.js";
import { zonesFor } from "../osm.js";
import { queueView } from "../views/queue.js";

export function installQueuePanel(ctx, { form, onPlan, onSend }) {
  const { env, queue, state } = ctx;
  const { auth: authEl, pending: pendingEl, queue: queueEl } = ctx.el;

  function renderPending() {
    const count = queue.size();
    pendingEl.hidden = count === 0;
    pendingEl.textContent = count ? i18n.t("edit.mode.pending", { count }) : "";
  }

  function renderQueue() {
    const items = queue.list();
    renderPending();
    queueEl.innerHTML = html`${queueView({
      items,
      zones: zonesFor(items, env),
      maxZones: env.maxChangesetsPerUpload,
      tooLong: form.issues(),
      form: state.form,
      plan: state.plan,
      comments: form.comments(),
      result: state.result,
      busy: state.busy,
      uploading: ctx.isUploading(),
      isSending: ctx.isSending,
      loggedIn: Boolean(state.user),
      notAllowed: Boolean(state.user) && !ctx.writeAllowed(),
      notSaved: items.length > 0 && !queue.persisted(),
    }, i18n, env.webUrl, { ...env, maxTagLength: MAX_TAG_LENGTH })}`;
  }

  function discardQueue() {
    queue.clear();
    state.plan = null;
    state.result = null;
    if (state.detail.kind === "way") state.detail = { ...state.detail, queued: null, choice: choiceFromIntent(null) };
    renderQueue();
    ctx.syncQueuedState();
  }

  function changeQueue(change) {
    change();
    state.plan = null;
    if (state.detail.kind === "way") {
      const queued = queue.get(state.detail.way.id);
      state.detail = { ...state.detail, queued, choice: queued ? choiceFromIntent(queued) : state.detail.choice };
    }
    ctx.renderDetail();
    renderQueue();
    ctx.syncQueuedState();
  }

  function dequeue(wayId) {
    if (!ctx.isSending(wayId)) changeQueue(() => queue.remove(wayId));
  }

  function openQueued(wayId) {
    if (Number.isSafeInteger(wayId) && wayId > 0) ctx.selectWay(wayId);
  }

  function goToLogin() {
    const button = authEl.querySelector('[data-edit-action="login"]');
    (button || authEl).scrollIntoView({ block: "center", behavior: "smooth" });
    button?.focus({ preventScroll: true });
  }

  const actions = new Map([
    ["open-queued", ({ wayId }) => openQueued(Number(wayId))],
    ["dequeue", ({ wayId }) => dequeue(Number(wayId))],
    ["undo", () => changeQueue(() => queue.undo(ctx.isSending))],
    ["plan", onPlan],
    ["send", onSend],
    ["goto-login", goToLogin],
  ]);

  queueEl.addEventListener("click", (e) => {
    const button = e.target.closest("[data-edit-action]");
    if (button) actions.get(button.dataset.editAction)?.(button.dataset);
  });

  Object.assign(ctx, { renderQueue, discardQueue });
}
