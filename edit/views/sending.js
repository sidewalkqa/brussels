import { html } from "../../shared/html.js";

const STEP_LABELS = {
  check: { labelKey: "edit.sending.step.check" },
  create: { labelKey: "edit.sending.step.create" },
  upload: { labelKey: "edit.sending.step.upload" },
  close: { labelKey: "edit.sending.step.close" },
};

export function sendingView(sending, i18n) {
  if (!sending) return "";
  const { t } = i18n;
  const { wayIds, step, current, total } = sending;
  const title = wayIds
    ? total > 1 ? t("edit.sending.titleMany", { current, total }) : t("edit.sending.title")
    : t("edit.sending.preparing");
  return html`
    <p><strong>${title}</strong> <span data-sending-step="${step}">${t(STEP_LABELS[step].labelKey)}</span></p>
    <p class="edit-sending-help">${t("edit.sending.continue")}</p>`;
}
