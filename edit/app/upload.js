import { i18n } from "../../map/i18n.js";
import { isLoggedIn, logout } from "../auth.js";
import { APP_NAME, APP_VERSION } from "../env.js";
import { errorKind, errorMessage } from "../errors.js";
import { closeEmptyChangesets, planUpload, uploadGroups } from "../osm.js";
import { tooLongMessage } from "../views/queue.js";
import { createChangesetForm } from "./changeset-form.js";
import { installQueuePanel } from "./queue-panel.js";

const SETTLED_REASONS = new Set(["deleted", "already_fixed"]);

export function installUpload(ctx) {
  const { env, osm, storage, queue, state } = ctx;
  const form = createChangesetForm(ctx);
  let refreshSelected = null;

  const failure = err => i18n.t("edit.result.failed", { message: errorMessage(err, i18n.t) });

  function settle(ids) {
    if (!ids.length) return;
    ctx.handled.add(ids);
    ctx.forgetCandidates(ids);
  }

  function dropFromQueue(dropped) {
    queue.remove(dropped.map(d => d.intent.wayId));
    settle(dropped.filter(d => SETTLED_REASONS.has(d.reason)).map(d => d.intent.wayId));
  }

  function refreshIfSelected(ids) {
    if (state.detail.kind === "way" && ids.includes(state.detail.way.id)) refreshSelected = state.detail.way.id;
  }

  async function preparePlan() {
    const plan = await planUpload(osm, queue.list(), env);
    dropFromQueue(plan.dropped);
    refreshIfSelected(plan.dropped.map(d => d.intent.wayId));
    return { ...plan, max: env.maxChangesetsPerUpload };
  }

  async function withBusy(task) {
    state.busy = true;
    ctx.renderQueue();
    try {
      await task();
    } finally {
      ctx.forgetReadings();
      state.busy = false;
      ctx.renderQueue();
      ctx.syncQueuedState();
      if (state.detail.kind === "way") ctx.renderDetail();
      if (refreshSelected !== null) {
        const id = refreshSelected;
        refreshSelected = null;
        ctx.selectWay(id, { fresh: true });
      }
    }
  }

  function endSessionIfRevoked(err) {
    if (errorKind(err) !== "auth") return;
    const message = errorMessage(err, i18n.t);
    logout({ osm, storage, env }).then(outcome => {
      if (outcome === "failed") ctx.refreshAuth(message, ctx.revokeNotice(outcome));
    });
    ctx.refreshAuth(message);
  }

  function showFailure(err) {
    state.result = { done: [], error: failure(err) };
    endSessionIfRevoked(err);
  }

  async function onPlan() {
    state.result = null;
    await withBusy(async () => {
      try {
        state.plan = await preparePlan();
      } catch (err) {
        state.plan = null;
        showFailure(err);
      }
    });
  }

  function refusal() {
    if (!ctx.writeAllowed()) return i18n.t("edit.upload.notAllowed");
    const issues = form.issues();
    if (issues.length) return issues.map(issue => tooLongMessage(issue, i18n.t)).join(" ");
    try {
      state.plan.groups.forEach(group => form.tags(group, 0));
      return null;
    } catch (err) {
      return form.tagsError(err) || failure(err);
    }
  }

  async function freshChangesetTags(group) {
    const me = await osm.getUser("me");
    const count = me && me.changesets ? Number(me.changesets.count) : NaN;
    if (state.user && Number.isFinite(count)) state.user.changesetsCount = count;
    return form.tags(group, count);
  }

  function reportFailure(failed) {
    if (!failed) return { failed, conflictWayIds: [] };
    const err = { cause: failed.status, message: failed.message };
    const conflictWayIds = failed.conflictWayIds || [];
    if (conflictWayIds.length) queue.remove(conflictWayIds);
    endSessionIfRevoked(err);
    return { failed: { ...failed, message: errorMessage(err, i18n.t) }, conflictWayIds };
  }

  async function closeLeftovers({ failed, retried }) {
    const stillLoggedIn = failed && errorKind({ cause: failed.status }) !== "auth";
    if (!stillLoggedIn && !retried) return [];
    try {
      return await closeEmptyChangesets({ osm, uid: state.user.uid, createdBy: `${APP_NAME} ${APP_VERSION}` });
    } catch {
      return [];
    }
  }

  async function sendPlan(announced) {
    const plan = await preparePlan();
    state.plan = plan;
    if (plan.tooMany || plan.groups.length !== announced || plan.dropped.length) {
      state.result = { done: [], error: i18n.t("edit.plan.changed") };
      return;
    }
    const outcome = await uploadGroups({ osm, groups: plan.groups, tagsFor: freshChangesetTags, settings: env });
    const { done, dropped, retried } = outcome;
    const sent = done.flatMap(d => d.wayIds);
    queue.remove(sent);
    dropFromQueue(dropped);
    const { failed, conflictWayIds } = reportFailure(outcome.failed);
    const closed = await closeLeftovers(outcome);
    state.plan = null;
    state.result = { done, failed, conflictWayIds, closed, dropped, retried };
    ctx.scheduleCandidates({ reuse: false });
    settle(sent);
    refreshIfSelected([...sent, ...dropped.map(d => d.intent.wayId), ...conflictWayIds]);
  }

  async function onSend() {
    if (state.busy || !state.user || !state.plan) return;
    if (!isLoggedIn({ osm, storage, env })) {
      state.plan = null;
      await ctx.refreshAuth(i18n.t("edit.upload.loginFirst"));
      return;
    }
    const error = refusal();
    if (error) {
      state.result = { done: [], error };
      ctx.renderQueue();
      return;
    }
    const announced = state.plan.groups.length;
    await withBusy(() => sendPlan(announced).catch(showFailure));
  }

  installQueuePanel(ctx, { form, onPlan, onSend });
  Object.assign(ctx, { onPlan });
}
