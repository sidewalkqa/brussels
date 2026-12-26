export function statusView(state, i18n) {
  const { t } = i18n;
  if (state.kind === "zoom" && state.kept > 0) return t("edit.status.zoomKept", { zoom: state.minZoom, count: state.kept });
  if (state.kind === "zoom") return t("edit.status.zoomIn", { zoom: state.minZoom });
  if (state.kind === "tooBig") return t("edit.error.tooBig");
  if (state.kind === "loading") return t("edit.status.loading");
  if (state.kind === "error") return t("edit.status.error", { message: state.message || "" });
  if (state.kind === "ready") return t("edit.status.candidates", { count: state.count });
  if (state.kind === "noMatch") return t("edit.status.noMatch");
  if (state.kind === "splitOnDev") return t("edit.status.splitOnDev", { count: state.count });
  return "";
}
