export function editLock(state) {
  if (state.sending) return "sending";
  if (state.fitting) return "moving";
  if (state.basemapOk === false) return "basemap";
  if (state.seenWhole === false) return "hidden";
  if (state.review && !state.review.done) return "detail";
  if (state.context && !state.context.done) return "context";
  if (state.paceLeftMs > 0 && !state.queued) return "pace";
  if (state.lookLeftMs > 0 && !state.queued && state.lookMode === "block") return "look";
  if (state.room && !state.room.fits && !state.queued) return "full";
  return null;
}
