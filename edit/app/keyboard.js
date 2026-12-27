import { shortcutFor, sideForValue } from "../shortcuts.js";

export function installKeyboard(ctx) {
  let pendingKeys = [];

  function editableWay() {
    const d = ctx.state.detail;
    return d.kind === "way" && d.editable ? d : null;
  }

  function runEditKey(action) {
    const d = editableWay();
    if (!d) return;
    if (action.type === "value") ctx.applyValue(sideForValue(d.choice), action.value);
    else ctx.applyMode(action.mode);
  }

  function replayPendingKeys() {
    const keys = pendingKeys;
    pendingKeys = [];
    const wayId = editableWay()?.way.id;
    for (const key of keys) {
      if (editableWay()?.way.id !== wayId || ctx.editBlocked()) return;
      runEditKey(key);
    }
  }

  function clearPendingKeys() {
    pendingKeys = [];
  }

  function onEditKey(action) {
    if (ctx.isWidening()) return;
    if (editableWay()?.fitting) pendingKeys.push(action);
    else runEditKey(action);
  }

  const keys = {
    value: onEditKey,
    mode: onEditKey,
    next: (_, e) => {
      e.preventDefault();
      e.stopPropagation();
      ctx.selectNext();
    },
    deselect: () => { if (ctx.state.detail.kind !== "none") ctx.deselect(); },
    skip: () => { if (ctx.state.detail.kind === "way") ctx.skipSelected(); },
  };

  document.addEventListener("keydown", (e) => {
    const action = ctx.active && shortcutFor(e);
    if (action) keys[action.type]?.(action, e);
  }, true);

  Object.assign(ctx, { replayPendingKeys, clearPendingKeys });
}
