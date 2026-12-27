import { html } from "../../shared/html.js";
import { i18n } from "../../shared/i18n.js";
import { sendingView } from "../views/sending.js";

const STEPS = { changesetCreate: "create", upload: "upload", changesetClose: "close" };

function keepTabOpen(e) {
  e.preventDefault();
  e.returnValue = "";
}

export function installSending(ctx) {
  const { state } = ctx;
  const banner = ctx.el.sending;
  state.sending = null;

  function render() {
    banner.hidden = !state.sending;
    banner.innerHTML = html`${sendingView(state.sending, i18n)}`;
  }

  function update(changes) {
    state.sending = { ...state.sending, ...changes };
    render();
  }

  function startPreparing() {
    update({ wayIds: null, step: "check" });
  }

  function startSending(wayIds, total) {
    update({ wayIds: new Set(wayIds), step: "check", current: 1, total });
    window.addEventListener("beforeunload", keepTabOpen);
  }

  function stopSending() {
    state.sending = null;
    window.removeEventListener("beforeunload", keepTabOpen);
    render();
  }

  function noteApiCall(kind) {
    if (!ctx.isUploading() || kind === "map" || kind === "wayFull") return;
    const step = STEPS[kind] || "check";
    if (step !== state.sending.step) update({ step });
  }

  Object.assign(ctx, {
    startPreparing,
    startSending,
    stopSending,
    noteApiCall,
    noteChangeset: current => update({ current }),
    isUploading: () => Boolean(state.sending?.wayIds),
    isSending: wayId => Boolean(state.sending?.wayIds?.has(wayId)),
  });
}
