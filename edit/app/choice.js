import { store } from "../../map/store.js";
import { chooseValue, completeChoice, makeIntent, switchMode } from "../intent.js";
import { editLock } from "../lock.js";

export function installChoice(ctx) {
  const { env, queue, skipped, state } = ctx;

  function editBlocked() {
    const d = state.detail;
    return d.kind !== "way" || !d.editable || ctx.isSending(d.way.id) || Boolean(editLock(d));
  }

  function queueChoice() {
    const d = state.detail;
    const sides = completeChoice(d.choice);
    if (!sides || editBlocked()) return false;
    const intent = makeIntent({ way: d.way, left: sides.left, right: sides.right, bbox: d.bbox, lengthM: d.lengthM, coords: d.coords, imagery: store.imagery });
    if (!d.queued) ctx.recordChoice(d);
    queue.put(intent);
    skipped.remove(intent.wayId);
    state.plan = null;
    state.result = null;
    state.detail = { ...d, queued: intent };
    ctx.renderQueue();
    ctx.syncQueuedState();
    return true;
  }

  function unqueue(choice) {
    const d = state.detail;
    queue.remove(d.way.id);
    state.plan = null;
    state.detail = { ...d, queued: null, choice };
    ctx.renderQueue();
    ctx.syncQueuedState();
  }

  const queueAndAdvance = () => queueChoice() && env.autoAdvance && ctx.selectNext();

  function confirmChoice() {
    if (!queueAndAdvance()) ctx.renderDetail();
  }

  function clearChoice() {
    if (ctx.isSending(state.detail.way.id)) return;
    unqueue({ mode: state.detail.choice.mode, both: "", left: "", right: "" });
    ctx.renderDetail();
  }

  function applyValue(side, value) {
    if (editBlocked()) return;
    const d = state.detail;
    const choice = chooseValue(d.choice, side, value);
    state.detail = { ...d, choice };
    if (env.autoQueue && completeChoice(choice)) return confirmChoice();
    if (env.autoQueue && d.queued) unqueue(choice);
    ctx.renderDetail();
  }

  function applyMode(mode) {
    if (editBlocked()) return;
    state.detail = { ...state.detail, choice: switchMode(state.detail.choice, mode) };
    ctx.renderDetail();
  }

  Object.assign(ctx, { editBlocked, applyValue, applyMode, confirmChoice, clearChoice });
}
