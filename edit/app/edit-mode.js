import { i18n } from "../../shared/i18n.js";
import { store } from "../../map/store.js";
import { installDock } from "./dock.js";
import { installEditMap } from "./edit-map.js";

export function installEditMode(ctx) {
  const { env, queue, state } = ctx;
  const { dock, editBar, enterButton, exitButton, exitDialog, exitText } = ctx.el;
  const MODE_KEY = `bpn.editing.${env.name}`;
  let headerWasOpen = false;

  function setActive(active) {
    ctx.active = active;
    store.editing = active;
  }

  function showEditPanels(shown) {
    document.body.classList.toggle("is-editing", shown);
    editBar.hidden = !shown;
    dock.hidden = !shown;
  }

  function quietMap() {
    headerWasOpen = document.getElementById("header").classList.contains("open");
    if (!window.BPNMap) return;
    window.BPNMap.stopNavigation();
    window.BPNMap.closePopups();
    window.BPNMap.setHeaderOpen(false);
  }

  function enterEdit() {
    if (ctx.active || !env.editEnabled) return;
    setActive(true);
    try { window.sessionStorage.setItem(MODE_KEY, "1"); } catch {}
    showEditPanels(true);
    quietMap();
    ctx.foldSidePanel(dock.dataset.position);
    ctx.setDockOpen(true);
    ctx.startQualityTick();
    if (ctx.map) {
      ctx.applyEditMap();
      ctx.setEditLayersVisible(true);
      ctx.loadCandidates();
    }
  }

  function leaveEdit() {
    if (!ctx.active) return;
    setActive(false);
    try { window.sessionStorage.removeItem(MODE_KEY); } catch {}
    ctx.stopCandidates();
    ctx.deselect();
    ctx.stopContext();
    ctx.stopQualityTick();
    ctx.setEditLayersVisible(false);
    ctx.restoreEditMap();
    showEditPanels(false);
    if (headerWasOpen) window.BPNMap?.setHeaderOpen(true);
    enterButton.focus();
  }

  function requestExit() {
    if (!ctx.active || state.busy) return;
    const count = queue.size();
    if (!count) return leaveEdit();
    exitText.textContent = i18n.t("edit.mode.exitText", { count });
    exitDialog.showModal();
  }

  function restoreModeOnLoad() {
    enterButton.hidden = !env.editEnabled;
    try {
      if (!env.editEnabled) window.sessionStorage.removeItem(MODE_KEY);
      else if (window.sessionStorage.getItem(MODE_KEY) === "1") enterEdit();
    } catch {}
  }

  setActive(false);
  installDock(ctx);
  installEditMap(ctx);
  exitDialog.addEventListener("click", (e) => {
    const choice = e.target.closest("[data-exit-choice]")?.dataset.exitChoice;
    if (!choice) return;
    exitDialog.close();
    if (choice === "discard") ctx.discardQueue();
    if (choice === "keep" || choice === "discard") leaveEdit();
  });
  enterButton.addEventListener("click", enterEdit);
  exitButton.addEventListener("click", requestExit);

  Object.assign(ctx, { enterEdit, requestExit, restoreModeOnLoad });
}
