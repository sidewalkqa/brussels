import { setBasemap } from "../../map/api.js";

export function installDetailActions(ctx) {
  const { env, state } = ctx;

  function fitWay() {
    ctx.applyView(ctx.bringWholeWayIntoView(state.detail, true));
    state.detail = { ...state.detail, userFit: state.detail.fitting };
    ctx.renderDetail();
  }

  const actions = new Map([
    ["basemap", () => setBasemap(env.editBasemaps[0])],
    ["fit", fitWay],
    ["plan", () => ctx.onPlan()],
    ["review-next", () => ctx.goToUnseenPart()],
    ["context-retry", () => ctx.loadContext({ render: true })],
    ["choose", ({ side, value }) => ctx.applyValue(side, value)],
    ["mode", ({ mode }) => ctx.applyMode(mode)],
    ["queue", () => ctx.confirmChoice()],
    ["unqueue", () => ctx.clearChoice()],
    ["skip", () => ctx.skipSelected()],
    ["next", () => ctx.selectNext()],
  ]);

  ctx.el.detail.addEventListener("click", (e) => {
    const button = e.target.closest("[data-edit-action]");
    if (button?.dataset.editAction === "retry-way" && state.detail.kind === "error") ctx.selectWay(state.detail.wayId);
    if (!button || state.detail.kind !== "way" || !state.detail.editable) return;
    actions.get(button.dataset.editAction)?.(button.dataset);
  });
}
