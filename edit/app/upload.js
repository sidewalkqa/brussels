import { i18n } from "../../shared/i18n.js";
import { isLoggedIn, logout } from "../auth.js";
import { tooLongMessage } from "../changeset.js";
import { APP_NAME, APP_VERSION } from "../env.js";
import { errorKind, errorMessage } from "../errors.js";
import { closeEmptyChangesets, planUpload, uploadGroups } from "../osm.js";
import { createChangesetForm } from "./changeset-form.js";
import { installQueuePanel } from "./queue-panel.js";
import { installSending } from "./sending.js";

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

  async function preparePlan(intents) {
    const plan = await planUpload(osm, intents, env);
    dropFromQueue(plan.dropped);
    refreshIfSelected(plan.dropped.map(d => d.intent.wayId));
    return { ...plan, max: env.maxChangesetsPerUpload };
  }

  async function withBusy(task) {
    state.busy = true;
    ctx.renderQueue();
    if (state.detail.kind === "way") ctx.renderDetail();
    try {
      await task();
    } finally {
      ctx.forgetReadings();
      ctx.stopSending();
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

  const stillQueued = ({ intent }) => JSON.stringify(queue.get(intent.wayId)) === JSON.stringify(intent);

  async function onPlan() {
    if (state.busy) return;
    state.result = null;
    ctx.startPreparing();
    await withBusy(async () => {
      try {
        const plan = await preparePlan(queue.list());
        const outdated = !plan.ready.every(stillQueued);
        state.plan = outdated ? null : plan;
        if (outdated) state.result = { done: [], error: i18n.t("edit.plan.outdated") };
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

  async function freshChangesetTags(group, groups) {
    const [{ way }] = group.entries;
    ctx.noteChangeset(1 + groups.findIndex(({ entries }) => entries.some(entry => entry.way.id === way.id)));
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

  async function sendPlan(announced, wayIds) {
    const plan = await preparePlan(queue.list().filter(({ wayId }) => wayIds.includes(wayId)));
    state.plan = plan;
    if (plan.tooMany || plan.groups.length !== announced || plan.dropped.length) {
      state.result = { done: [], error: i18n.t("edit.plan.changed") };
      return;
    }
    const outcome = await uploadGroups({ osm, groups: plan.groups, tagsFor: group => freshChangesetTags(group, plan.groups), settings: env });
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
    const { groups } = state.plan;
    const wayIds = groups.flatMap(({ entries }) => entries.map(({ way }) => way.id));
    ctx.startSending(wayIds, groups.length);
    await withBusy(() => sendPlan(groups.length, wayIds).catch(showFailure));
  }

  installSending(ctx);
  installQueuePanel(ctx, { form, onPlan, onSend });
  Object.assign(ctx, { onPlan });
}
