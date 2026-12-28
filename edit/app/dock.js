import { setHeaderOpen, setLegendOpen } from "../../map/api.js";
import { DEFAULT_DOCK, DOCK_KEY, DOCK_POSITIONS, readDockPosition } from "../viewport.js";

export function installDock(ctx) {
  const { storage, state } = ctx;
  const { dock, dockToggle, dockButtons } = ctx.el;

  function narrowScreen() {
    return typeof window.matchMedia === "function" && window.matchMedia("(max-width: 600px)").matches;
  }

  function foldSidePanel(position) {
    if (position === "left") setHeaderOpen(false);
    if (position === "right" || narrowScreen()) setLegendOpen(false);
  }

  function afterLayoutChange() {
    const d = state.detail;
    if (!ctx.map || d.kind !== "way") return;
    const view = ctx.bringWholeWayIntoView(d);
    if (view === "moving") {
      ctx.applyView(view);
      ctx.renderDetail();
    } else {
      ctx.updateVisibility(true);
    }
  }

  function showDockPosition(position) {
    dock.dataset.position = position;
    for (const button of dockButtons) button.setAttribute("aria-pressed", String(button.dataset.dock === position));
  }

  function moveDock(wanted) {
    const position = DOCK_POSITIONS.includes(wanted) ? wanted : DEFAULT_DOCK;
    showDockPosition(position);
    try { storage.setItem(DOCK_KEY, position); } catch {}
    if (ctx.active) foldSidePanel(position);
    afterLayoutChange();
  }

  function setDockOpen(open) {
    dock.classList.toggle("open", open);
    dock.classList.toggle("closed", !open);
    dockToggle.setAttribute("aria-expanded", String(open));
  }

  for (const button of dockButtons) button.addEventListener("click", () => moveDock(button.dataset.dock));
  dockToggle.addEventListener("click", () => {
    setDockOpen(!dock.classList.contains("open"));
    afterLayoutChange();
  });
  showDockPosition(readDockPosition(storage));

  Object.assign(ctx, { setDockOpen, foldSidePanel });
}
